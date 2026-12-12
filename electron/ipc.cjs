/**
 * 主进程 IPC 路由。
 * 渲染进程只能通过 preload 暴露的白名单 API 访问这些能力；
 * 所有路径相关操作都在主进程校验，前端无法直接要求“删除任意路径”。
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { ipcMain, dialog, shell, BrowserWindow, app } = require('electron');

const { CATEGORIES } = require('./fileTypes.cjs');
const { getPreview, readFileBytes, MAX_PREVIEW_BYTES } = require('./preview.cjs');
const { extractText, detectAnomaly } = require('./textExtract.cjs');
const {
  generateTags: aiGenerateTags,
  summarizeDocument,
  generateImageInsight,
  pickExistingTag,
  testConnection,
  askDocument,
  suggestTagMerges,
} = require('./ai.cjs');
const { normalizeConfig } = require('./config.cjs');
const {
  createArchive,
  openFile,
  revealFile,
  moveToSystemTrash,
  deletePermanently,
  purgeIndexOnly,
} = require('./actions.cjs');
const { loadDemoLibrary } = require('./demo.cjs');
const { scanSocialFiles, downloadSocialFile, clearSocialCache } = require('./social.cjs');

const MAX_BATCH = 200;

function cleanIds(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((id) => typeof id === 'string' && id.length < 80))).slice(0, MAX_BATCH);
}

function cleanPatch(patch) {
  return patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
}

function registerIpc({ db, configStore, library, dataDir, getWindow }) {
  const send = (channel, payload) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };

  const bootstrap = () => ({
    config: configStore.get(),
    stats: db.getStats(),
    tags: db.listTags(),
    status: library.getStatus(),
    activity: db.recentActivity(7),
    paths: {
      dataDir,
      configPath: path.join(dataDir, 'config.json'),
      databasePath: path.join(dataDir, 'kuradocs.db'),
    },
    version: app.getVersion(),
    platform: process.platform,
  });

  const notifyLibrary = () => send('library:changed', { type: 'mutation' });

  // 用户修改类操作先落盘，再通知渲染进程刷新。失败时抛出，界面不会假装成功。
  const persistDb = () => {
    try {
      db.persist();
    } catch (error) {
      throw new Error(`数据保存失败，修改尚未写入磁盘：${error?.message || error}`);
    }
  };

  function decoratedPath(file, roots) {
    if (!file) return file;
    const target = path.resolve(file.path);
    const root = roots.find((item) => {
      const relative = path.relative(item, target);
      return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    });
    return {
      ...file,
      rootPath: root || '',
      relativePath: root ? path.relative(root, target) : file.path,
    };
  }

  function decorateFile(file) {
    if (!file) return file;
    const config = configStore.get();
    const roots = (config.libraryRoots || []).map((item) => path.resolve(item));
    const withPath = decoratedPath(file, roots);
    // 只有文件本身超过有效预览上限（用户设置与硬上限取较小值）时，才用内容速览替代智能预览。
    const limitBytes = Math.min(
      Number(config.preview.maxFileSizeMB || 80) * 1024 * 1024,
      MAX_PREVIEW_BYTES
    );
    const isOversize = Number(file.size) > limitBytes;
    return { ...withPath, isOversize, isLongContent: isOversize };
  }

  const decorateFiles = (files) => files.map((file) => decorateFile(file));

  ipcMain.handle('app:bootstrap', () => bootstrap());

  ipcMain.handle('app:saveConfig', async (_event, patch) => {
    const previous = configStore.get();
    const nextPatch = cleanPatch(patch);
    const next = configStore.save(nextPatch);

    if (
      previous.watch.enabled !== next.watch.enabled ||
      previous.watch.usePolling !== next.watch.usePolling ||
      previous.watch.debounceMs !== next.watch.debounceMs
    ) {
      await library.restartWatcher();
    }
    return { config: next, status: library.getStatus() };
  });

  ipcMain.handle('app:openDataDir', async () => {
    const error = await shell.openPath(dataDir);
    return { ok: !error, error };
  });

  ipcMain.handle('app:openConfigFile', async () => {
    const configPath = path.join(dataDir, 'config.json');
    if (!fs.existsSync(configPath)) configStore.save({});
    const error = await shell.openPath(configPath);
    return { ok: !error, error };
  });

  ipcMain.handle('app:openExternal', async (_event, url) => {
    if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('仅允许打开 http(s) 链接');
    await shell.openExternal(String(url));
    return true;
  });

  ipcMain.handle('app:windowControl', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (action === 'close') win.close();
    return true;
  });

  ipcMain.handle('app:windowState', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return { maximized: win ? win.isMaximized() : false };
  });

  ipcMain.handle('library:status', () => library.getStatus());

  ipcMain.handle('library:chooseRoot', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
      title: '添加资料库文件夹',
      buttonLabel: '添加此文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('library:addRoot', async (_event, rootPath) => {
    if (typeof rootPath !== 'string' || !rootPath.trim()) throw new Error('未选择文件夹');
    const scan = await library.addRoot(rootPath);
    notifyLibrary();
    return { result: scan, bootstrap: bootstrap() };
  });

  ipcMain.handle('library:removeRoot', async (_event, rootPath) => {
    if (typeof rootPath !== 'string' || !rootPath.trim()) throw new Error('未指定文件夹');
    const result = await library.removeRoot(rootPath);
    notifyLibrary();
    return { result, bootstrap: bootstrap() };
  });

  // 保留旧 IPC：语义从“切换”改为“追加”，避免旧调用方丢数据。
  ipcMain.handle('library:pickRoot', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
      title: '添加资料库文件夹',
      buttonLabel: '添加此文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const scan = await library.addRoot(result.filePaths[0]);
    notifyLibrary();
    return { status: scan.status, bootstrap: bootstrap() };
  });

  ipcMain.handle('library:rescan', async () => {
    const result = await library.rescan();
    notifyLibrary();
    return { result, bootstrap: bootstrap() };
  });

  ipcMain.handle('library:openRoot', async (_event, requestedRoot) => {
    const roots = configStore.get().libraryRoots || [];
    const root =
      typeof requestedRoot === 'string' && requestedRoot
        ? roots.find((item) => path.resolve(item).toLowerCase() === path.resolve(requestedRoot).toLowerCase())
        : roots[0];
    if (!root || !fs.existsSync(root)) throw new Error('资料库文件夹不存在');
    const error = await shell.openPath(root);
    return { ok: !error, error };
  });

  ipcMain.handle('library:restartWatch', async () => {
    await library.restartWatcher();
    return library.getStatus();
  });

  ipcMain.handle('files:list', (_event, options) => {
    const files = decorateFiles(db.listFiles(cleanPatch(options)));
    return { files, count: files.length };
  });

  ipcMain.handle('files:get', (_event, id) => {
    const file = db.getFileDetail(id);
    if (!file) throw new Error('文件不存在');
    return decorateFile(file);
  });

  ipcMain.handle('files:preview', (_event, id) => {
    const row = db.getFile(id);
    if (!row) throw new Error('文件不存在');
    return getPreview(row, configStore.get());
  });

  ipcMain.handle('files:bytes', (_event, id) => {
    const row = db.getFile(id);
    if (!row) throw new Error('文件不存在');
    return readFileBytes(row, configStore.get());
  });

  ipcMain.handle('files:open', async (_event, id) => {
    const result = await openFile(db, id);
    persistDb();
    notifyLibrary();
    return result;
  });

  ipcMain.handle('files:reveal', (_event, id) => revealFile(db, id));

  ipcMain.handle('files:favorite', (_event, id, favorite) => {
    db.setFavorite(id, Boolean(favorite));
    persistDb();
    notifyLibrary();
    return decorateFile(db.getFileDetail(id));
  });

  ipcMain.handle('files:category', (_event, id, category) => {
    if (category !== null && category !== '' && !CATEGORIES[category]) throw new Error('未知类型');
    db.setCategoryOverride(id, category || null);
    persistDb();
    notifyLibrary();
    return decorateFile(db.getFileDetail(id));
  });

  ipcMain.handle('files:updateTags', (_event, id, tagIds) => {
    const clean = cleanIds(tagIds);
    const tags = db.setFileTags(id, clean, 'manual');
    persistDb();
    notifyLibrary();
    return tags;
  });

  ipcMain.handle('files:softDelete', (_event, ids) => {
    const clean = cleanIds(ids);
    db.softDelete(clean);
    persistDb();
    notifyLibrary();
    return { count: clean.length };
  });

  ipcMain.handle('files:restore', (_event, ids) => {
    const clean = cleanIds(ids);
    db.restore(clean);
    persistDb();
    notifyLibrary();
    return { count: clean.length };
  });

  ipcMain.handle('files:systemTrash', async (_event, ids) => {
    const result = await moveToSystemTrash({ db, config: configStore.get(), ids: cleanIds(ids) });
    persistDb();
    notifyLibrary();
    return result;
  });

  ipcMain.handle('files:purgeIndex', (_event, ids) => {
    const clean = cleanIds(ids);
    const rows = clean.map((id) => db.getFile(id)).filter(Boolean);
    if (rows.some((row) => row.trash_state === 'active')) {
      throw new Error('只能清理回收站中的索引项');
    }
    const result = purgeIndexOnly({ db, ids: clean });
    persistDb();
    notifyLibrary();
    return result;
  });

  ipcMain.handle('files:deletePermanent', async (_event, ids) => {
    const clean = cleanIds(ids);
    const rows = clean.map((id) => db.getFile(id)).filter(Boolean);
    if (rows.some((row) => row.trash_state === 'active')) {
      throw new Error('只能永久删除回收站中的文件');
    }
    const result = await deletePermanently({ db, config: configStore.get(), ids: clean });
    persistDb();
    notifyLibrary();
    return result;
  });

  ipcMain.handle('files:archive', async (event, ids) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return createArchive({ db, config: configStore.get(), ids: cleanIds(ids), browserWindow: win });
  });

  ipcMain.handle('trash:list', () => decorateFiles(db.listTrash()));

  ipcMain.handle('trash:expired', () => {
    const days = configStore.get().trashRetentionDays;
    const cutoff = Date.now() - days * 24 * 3600 * 1000;
    const files = decorateFiles(db.listExpiredTrash(cutoff));
    return { days, cutoff, files };
  });

  ipcMain.handle('tags:list', () => db.listTags());

  ipcMain.handle('tags:create', (_event, payload) => {
    const tag = db.createTag(cleanPatch(payload));
    persistDb();
    notifyLibrary();
    return tag;
  });

  ipcMain.handle('tags:update', (_event, id, patch) => {
    const tag = db.updateTag(id, cleanPatch(patch));
    persistDb();
    notifyLibrary();
    return tag;
  });

  ipcMain.handle('tags:delete', (_event, id) => {
    db.deleteTag(id);
    persistDb();
    notifyLibrary();
    return true;
  });

  ipcMain.handle('stats:get', () => db.getStats());

  ipcMain.handle('demo:load', async () => {
    const result = await loadDemoLibrary({
      app,
      db,
      library,
      configStore,
      dataDir,
    });
    notifyLibrary();
    return { result, bootstrap: bootstrap() };
  });

  // ------------------------------------------------------------------ AI

  async function aiConfigForDraft(draft) {
    const current = configStore.get();
    return normalizeConfig({ ...current, ai: { ...current.ai, ...(cleanPatch(draft) || {}) } }).ai;
  }

  ipcMain.handle('ai:test', async (_event, draft) => {
    const config = await aiConfigForDraft(draft);
    return testConnection(config);
  });

  const IMAGE_MIME = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
  };

  async function ocrImageForAi(row, aiConfig) {
    const ext = String(row.ext || '').toLowerCase();
    const mime = IMAGE_MIME[ext];
    if (!mime || !aiConfig?.enabled) return null;
    if (Number(row.size) > 12 * 1024 * 1024) return null;
    try {
      const buffer = await fsp.readFile(row.path);
      const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
      return await generateImageInsight(aiConfig, {
        fileName: row.name,
        ext,
        dataUrl,
        existingTags: [],
        existingOnly: false,
      });
    } catch (error) {
      // OCR 失败必须保持“待整理”，不抛出、不改异常状态。
      console.warn('[ocr] 识别失败', row.name, error.message);
      return null;
    }
  }

  async function readAnalyzableText(row, aiConfig = null) {
    let text = String(row.content_text || '');
    let parser = '';
    let ocrSummary = '';
    const maxBytes = Number(configStore.get().scan.maxContentFileSizeMB || 25) * 1024 * 1024;
    if (!text && Number(row.size) > maxBytes) {
      return {
        ok: false,
        kind: '',
        reason: `文件超过 ${configStore.get().scan.maxContentFileSizeMB} MB 的正文提取上限，未进行 AI 分析。`,
        text,
      };
    }
    if (!text) {
      const extracted = await extractText(row.path, row.ext, {
        maxChars: 60000,
        maxBytes: configStore.get().scan.maxContentFileSizeMB,
      });
      text = extracted.text || '';
      parser = extracted.parser || '';
      if (text) db.updateContent(row.id, text, text.slice(0, 200));
    }
    // 图片/扫描件没有正文时优先尝试 AI OCR；失败则保持待整理，不做任何修改。
    if (!text && aiConfig?.enabled) {
      const ocr = await ocrImageForAi(row, aiConfig);
      if (ocr) {
        text = String(ocr.text || '').trim();
        ocrSummary = String(ocr.summary || '').trim();
        if (text) db.updateContent(row.id, text, text.slice(0, 200));
        if (ocrSummary) db.setAiSummary(row.id, ocrSummary);
      }
    }
    const anomaly = detectAnomaly(text, row.ext, parser);
    db.setAnomaly(row.id, anomaly.kind, anomaly.reason);
    if (anomaly.kind) {
      return { ok: false, kind: anomaly.kind, reason: anomaly.reason, text, ocrSummary };
    }
    if (!text.trim()) {
      return {
        ok: false,
        kind: 'empty',
        reason: '没有可分析的正文（图片、程序、压缩包或扫描件不在 AI 文本分析范围内）。',
        text,
        ocrSummary,
      };
    }
    return { ok: true, text, ocrSummary };
  }

  async function tagOne(fileId, aiConfig) {
    const row = db.getFile(fileId);
    if (!row) throw new Error('文件不存在');
    const content = await readAnalyzableText(row, aiConfig);
    if (!content.ok) {
      return { fileId, skipped: true, kind: content.kind, reason: content.reason, tags: db.getTagsForFile(fileId) };
    }
    const result = await aiGenerateTags(
      aiConfig,
      {
        fileName: row.name,
        ext: row.ext,
        text: content.text,
        existingTags: db.getTagsForFile(fileId),
      },
      { includeSummary: false }
    );
    // 单文件 AI 标签只生成标签；摘要由独立的 AI 内容提炼模块负责。
    db.removeFileTagsBySource(fileId, 'ai');
    const tagIds = [];
    for (const item of result.tags) {
      const tag = db.ensureTag({ ...item, source: 'ai' });
      if (tag) tagIds.push(tag.id);
    }
    db.addTagsToFile(fileId, tagIds, 'ai');
    db.setAiTagged(fileId);
    if (tagIds.length) db.removePlaceholderTags([fileId]);
    return {
      fileId,
      skipped: false,
      tags: db.getTagsForFile(fileId),
      aiTags: result.tags.map((tag) => tag.name),
      summary: '',
      usage: result.usage,
      latencyMs: result.latencyMs,
    };
  }

  async function tagExistingOne(fileId, aiConfig, libraryTags) {
    const row = db.getFile(fileId);
    if (!row) throw new Error('文件不存在');
    const content = await readAnalyzableText(row, aiConfig);
    if (!content.ok) {
      return { fileId, skipped: true, reason: content.reason, tags: db.getTagsForFile(fileId) };
    }
    if (!libraryTags.length) {
      return { fileId, skipped: true, reason: '现有标签库为空，请先创建标签', tags: db.getTagsForFile(fileId) };
    }
    const picked = await pickExistingTag(aiConfig, {
      fileName: row.name,
      text: content.text,
      tags: libraryTags,
    });
    if (!picked) {
      return { fileId, skipped: true, reason: '没有匹配的已有标签', tags: db.getTagsForFile(fileId) };
    }
    db.removeFileTagsBySource(fileId, 'ai');
    db.addTagsToFile(fileId, [picked.id], 'ai');
    db.setAiTagged(fileId);
    db.removePlaceholderTags([fileId]);
    return {
      fileId,
      skipped: false,
      tags: db.getTagsForFile(fileId),
      aiTags: [picked.name],
      summary: '',
      latencyMs: 0,
      usage: null,
    };
  }

  ipcMain.handle('ai:tagFile', async (_event, id) => {
    const config = await aiConfigForDraft(null);
    if (!config.enabled) throw new Error('请先在设置中开启 AI 标签');
    const result = await tagOne(id, config);
    persistDb();
    notifyLibrary();
    return result;
  });

  ipcMain.handle('ai:tagFiles', async (event, ids) => {
    const config = await aiConfigForDraft(null);
    if (!config.enabled) throw new Error('请先在设置中开启 AI 标签');
    const clean = cleanIds(ids);
    const libraryTags = db.listTags().filter((tag) => tag.name);
    const results = [];
    const failed = [];
    const skipped = [];
    for (let index = 0; index < clean.length; index += 1) {
      const id = clean[index];
      const row = db.getFile(id);
      send('ai:progress', {
        current: index + 1,
        total: clean.length,
        fileId: id,
        fileName: row?.name || '',
      });
      try {
        const result = await tagExistingOne(id, config, libraryTags);
        if (result.skipped) skipped.push({ fileId: id, name: row?.name || '', reason: result.reason });
        else results.push(result);
      } catch (error) {
        failed.push({ fileId: id, name: row?.name || '', message: error.message });
        break;
      }
    }
    persistDb();
    notifyLibrary();
    send('ai:complete', { succeeded: results.length, failed: failed.length, skipped: skipped.length });
    return { succeeded: results.length, failed, skipped, total: clean.length };
  });

  ipcMain.handle('ai:summarize', async (_event, id) => {
    const config = await aiConfigForDraft(null);
    if (!config.enabled) throw new Error('请先在设置中开启 AI 功能');
    const row = db.getFile(id);
    if (!row) throw new Error('文件不存在');
    const content = await readAnalyzableText(row, config);
    if (!content.ok) throw new Error(content.reason);
    let summary = String(content.ocrSummary || '').trim();
    let latencyMs = 0;
    let usage = null;
    if (!summary) {
      const result = await summarizeDocument(config, {
        fileName: row.name,
        text: content.text,
      });
      summary = result.summary;
      latencyMs = result.latencyMs;
      usage = result.usage;
    }
    db.setAiSummary(id, summary);
    persistDb();
    const latest = db.getFileDetail(id);
    notifyLibrary();
    return {
      summary,
      latencyMs,
      usage,
      hasContent: Boolean(latest?.hasContent),
      contentLength: latest?.contentLength || content.text.length,
    };
  });

  ipcMain.handle('ai:ask', async (_event, payload) => {
    const config = await aiConfigForDraft(null);
    if (!config.enabled) throw new Error('请先在设置中开启 AI 功能');
    const fileId = String(cleanPatch(payload).fileId || '');
    const question = String(cleanPatch(payload).question || '').trim();
    if (!fileId || !question) throw new Error('请选择文档并输入问题');
    const row = db.getFile(fileId);
    if (!row) throw new Error('文件不存在');
    const content = await readAnalyzableText(row, config);
    if (!content.ok) throw new Error(content.reason);
    const history = Array.isArray(payload?.history) ? payload.history : [];
    const answer = await askDocument(config, {
      fileName: row.name,
      text: content.text,
      question,
      history,
    });
    // readAnalyzableText 可能写入了 OCR 正文或摘要。
    persistDb();
    return answer;
  });

  ipcMain.handle('ai:suggestTagMerges', async () => {
    const config = await aiConfigForDraft(null);
    if (!config.enabled) throw new Error('请先在设置中开启 AI 功能');
    const tags = db.listTags().filter((tag) => (tag.usage || 0) > 0);
    if (tags.length < 2) return { suggestions: [], latencyMs: 0, usage: null };
    return suggestTagMerges(config, tags);
  });

  ipcMain.handle('tags:apply', (_event, payload) => {
    const data = cleanPatch(payload);
    const fileIds = cleanIds(data.fileIds);
    const tagIds = cleanIds(data.tagIds);
    const mode = data.mode === 'remove' ? 'remove' : 'add';
    if (!fileIds.length) throw new Error('请选择文档');
    if (!tagIds.length) throw new Error('请选择标签');
    const count =
      mode === 'remove'
        ? db.removeTagsFromFiles(fileIds, tagIds)
        : db.addTagsToFiles(fileIds, tagIds, 'manual');
    if (mode === 'add') db.removePlaceholderTags(fileIds);
    persistDb();
    notifyLibrary();
    return { count, mode, files: fileIds.length, tags: tagIds.length };
  });

  ipcMain.handle('social:scan', async () => scanSocialFiles({ db }));

  ipcMain.handle('social:exclude', (_event, id) => {
    const key = String(id || '').trim();
    if (!key) throw new Error('文件标识无效');
    db.addSocialExclusion(key);
    persistDb();
    return { ok: true };
  });

  ipcMain.handle('social:download', async (event, id) => {
    const key = String(id || '').trim();
    if (!key) throw new Error('文件标识无效');
    const win = BrowserWindow.fromWebContents(event.sender);
    const picked = await dialog.showOpenDialog(win, {
      title: '选择下载目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
    return { canceled: false, ...downloadSocialFile(key, picked.filePaths[0]) };
  });

  ipcMain.handle('social:clear', () => {
    clearSocialCache();
    return { ok: true };
  });

  ipcMain.handle('tags:merge', (_event, payload) => {
    const data = cleanPatch(payload);
    const canonicalName = String(data.canonicalName || '').trim().slice(0, 32);
    if (!canonicalName) throw new Error('规范标签名不能为空');
    const aliasIds = cleanIds(data.aliasIds);
    if (!aliasIds.length) throw new Error('请选择要合并的标签');
    let canonical = db.findTagByName(canonicalName);
    if (!canonical) {
      canonical = db.createTag({
        name: canonicalName,
        color: data.color || '#4F7CFF',
        category: data.category || '主题',
        source: 'user',
        description: '由标签规整合并创建',
      });
    }
    const result = db.mergeTags(canonical.id, aliasIds);
    persistDb();
    notifyLibrary();
    return result;
  });
}

module.exports = { registerIpc };
