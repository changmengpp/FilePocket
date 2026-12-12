/**
 * 资料库索引与监控服务。
 *
 * 原则：
 *  1. 只读取文件元数据/正文，绝不移动、重命名或修改原文件；
 *  2. 数据库是“可丢弃的索引”，删掉 KuraData 不会影响任何文档；
 *  3. 新文件先进入列表，再异步提取正文与标签，避免大目录阻塞 UI；
 *  4. 文件消失只标记 missing，不清空标签；文件回来后自动恢复。
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const chokidar = require('chokidar');

const { fileMeta, DEFAULT_IGNORED_DIRS } = require('./fileTypes.cjs');
const { extractText, summarizeText, detectAnomaly } = require('./textExtract.cjs');
const { generateHeuristicTags } = require('./tagging.cjs');
const { generateTags, generateImageInsight } = require('./ai.cjs');

const OCR_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

const IGNORED_FILE_PATTERNS = [
  /^~\$/,
  /\.tmp$/i,
  /\.temp$/i,
  /\.part$/i,
  /\.crdownload$/i,
  /^desktop\.ini$/i,
  /^thumbs\.db$/i,
  /^\.ds_store$/i,
];

function isIgnoredFile(name) {
  return IGNORED_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

class LibraryService {
  constructor({ db, configStore, dataDir, emit }) {
    this.db = db;
    this.configStore = configStore;
    this.dataDir = dataDir;
    this.emit = emit || (() => {});
    this.watcher = null;
    this.watchers = [];
    this.scanPromise = null;
    this.scanning = false;
    this.lastScanAt = null;
    this.lastError = null;
    this.indexedThisScan = 0;
    this.scanTotalFiles = null;
    this.queue = [];
    this.queued = new Set();
    this.activeContentJobs = 0;
    this.contentPaused = false;
    this.contentWaiters = [];
    this.contentNotifyTimer = null;
    this.watchTimers = new Map();
    this.seen = new Set();
    this.roots = [];
    this.started = false;
    this.lastProgressAt = 0;
    this.loopCount = 0;
  }

  getRoots() {
    const config = this.configStore.get();
    const candidates = Array.isArray(config.libraryRoots) && config.libraryRoots.length
      ? config.libraryRoots
      : [config.libraryRoot, config.watchPath].filter(Boolean);
    const roots = [];
    const seen = new Set();
    for (const item of candidates) {
      const resolved = path.resolve(String(item));
      const key = resolved.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      roots.push(resolved);
    }
    return roots;
  }

  getStatus() {
    const config = this.configStore.get();
    const roots = this.getRoots();
    const autoRoots = config.autoIndex?.autoRoots || [];
    return {
      root: roots[0] || '',
      roots,
      autoRoots,
      shallowRoots: config.autoIndex?.shallowRoots || [],
      initialIndexCompleted: Boolean(config.autoIndex?.initialCompleted),
      watchPath: '',
      watchEnabled: config.watch.enabled,
      watching: this.watchers.length > 0,
      scanning: this.scanning,
      indexedThisScan: this.indexedThisScan,
      totalFilesThisScan: this.scanTotalFiles,
      pendingContent: this.queue.length + this.activeContentJobs,
      lastScanAt: this.lastScanAt,
      lastError: this.lastError,
    };
  }

  getShallowRoots() {
    const config = this.configStore.get();
    const candidates = config.autoIndex?.shallowRoots?.length
      ? config.autoIndex.shallowRoots
      : config.autoIndex?.autoRoots || [];
    return new Set(candidates.map((root) => path.resolve(String(root)).toLowerCase()));
  }

  isShallowRoot(root) {
    return this.getShallowRoots().has(path.resolve(String(root)).toLowerCase());
  }

  /**
   * 自动目录只收录“直接放在目录下”的文件；手动目录可以递归。
   * 一个文件可能同时位于自动目录和手动子目录下，只要任一手动来源覆盖即可放行。
   */
  isFileInScanScope(filePath) {
    const target = path.resolve(filePath);
    const shallowRoots = this.getShallowRoots();
    for (const root of this.getRoots()) {
      const relative = path.relative(root, target);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) continue;
      if (!shallowRoots.has(root.toLowerCase())) return true;
      if (path.dirname(target).toLowerCase() === root.toLowerCase()) return true;
    }
    return false;
  }

  async start() {
    if (this.started) return;
    this.started = true;
    const roots = this.getRoots();
    const valid = roots.filter((root) => {
      try {
        return fs.statSync(root).isDirectory();
      } catch {
        return false;
      }
    });
    if (!valid.length) {
      this.lastError = '尚未选择有效的资料库文件夹';
      return;
    }
    await this.scan({ reason: 'startup' });
    await this.startWatcher();
  }

  async stop() {
    for (const watcher of this.watchers) {
      try {
        await watcher.close();
      } catch {
        // ignore
      }
    }
    this.watchers = [];
    this.watcher = null;
    for (const timer of this.watchTimers.values()) clearTimeout(timer);
    this.watchTimers.clear();
    if (this.contentNotifyTimer) {
      clearTimeout(this.contentNotifyTimer);
      this.contentNotifyTimer = null;
    }
    this.started = false;
  }

  async setRoot(root) {
    const resolved = path.resolve(root);
    const stat = await fsp.stat(resolved);
    if (!stat.isDirectory()) throw new Error('选择的路径不是文件夹');
    // 兼容旧调用：真正切换到单个来源。新 UI 使用 addRoot 追加。
    this.configStore.save({ libraryRoots: [resolved] });
    await this.stop();
    this.started = true;
    await this.scan({ reason: 'root-change' });
    await this.startWatcher();
    return this.getStatus();
  }

  /**
   * 把一个新文件夹追加到“同一个总资料库”。
   * 原有来源、数据库标签、AI 配置全部保留；只增加根目录并重新扫描。
   */
  async addRoot(root) {
    const resolved = path.resolve(String(root || ''));
    if (!resolved) throw new Error('未选择文件夹');
    const stat = await fsp.stat(resolved);
    if (!stat.isDirectory()) throw new Error('选择的路径不是文件夹');

    const current = this.getRoots();
    const already = current.some((item) => item.toLowerCase() === resolved.toLowerCase());
    if (!already) {
      const next = [...current, resolved];
      this.configStore.save({ libraryRoots: next });
    }

    // 如果已有扫描正在跑，先等它结束，保证本次新增来源也能被扫到。
    if (this.scanPromise) await this.scanPromise;

    const result = await this.scan({ reason: already ? 'root-rescan' : 'root-add' });
    await this.startWatcher();
    return { ...result, added: !already, roots: this.getRoots(), status: this.getStatus() };
  }

  /**
   * 删除一个资料库来源记录。只隐藏该来源下、且不再被其他保留来源覆盖的索引项；
   * 原始文件保持原位，标签记录保留在数据库里，重新添加同一目录可恢复。
   */
  async removeRoot(rootPath) {
    const resolved = path.resolve(String(rootPath || ''));
    if (!resolved) throw new Error('未指定文件夹');
    const current = this.getRoots();
    const next = current.filter((root) => root.toLowerCase() !== resolved.toLowerCase());
    if (next.length === current.length) throw new Error('该文件夹不在资料库中');

    // 避免与正在进行的扫描竞争：先等扫描结束，再从索引隐藏该来源。
    if (this.scanPromise) await this.scanPromise;

    const config = this.configStore.get();
    const autoRoots = (config.autoIndex?.autoRoots || []).filter(
      (root) => path.resolve(String(root)).toLowerCase() !== resolved.toLowerCase()
    );
    const shallowRoots = (config.autoIndex?.shallowRoots || []).filter(
      (root) => path.resolve(String(root)).toLowerCase() !== resolved.toLowerCase()
    );
    const marked = this.db.markMissingForRoot(resolved, next);
    this.configStore.save({
      libraryRoots: next,
      autoIndex: {
        ...config.autoIndex,
        autoRoots,
        shallowRoots,
        initialCompleted: true,
      },
    });
    this.lastError = next.length ? null : '资料库中没有文件夹';
    await this.startWatcher();
    this.emit('library:changed', { type: 'remove-root', root: resolved, marked });
    return { removed: true, root: resolved, roots: next, marked, status: this.getStatus() };
  }

  async startWatcher() {
    for (const watcher of this.watchers) {
      try {
        await watcher.close();
      } catch {
        // ignore
      }
    }
    this.watchers = [];
    this.watcher = null;

    const config = this.configStore.get();
    if (!config.watch.enabled) return;
    const roots = this.getRoots().filter((root) => {
      try {
        return fs.statSync(root).isDirectory();
      } catch {
        return false;
      }
    });
    if (!roots.length) return;

    const shallowRoots = this.getShallowRoots();
    const shallow = roots.filter((root) => shallowRoots.has(root.toLowerCase()));
    const deep = roots.filter((root) => !shallowRoots.has(root.toLowerCase()));
    const baseOptions = {
      ignoreInitial: true,
      persistent: true,
      followSymlinks: false,
      usePolling: config.watch.usePolling,
      interval: 1200,
      awaitWriteFinish: { stabilityThreshold: 800, pollInterval: 180 },
      ignored: (candidate) => this.isIgnoredPath(candidate),
    };

    const attach = (watcher) => {
      watcher.on('add', (filePath) => this.scheduleWatch(filePath, 'add'));
      watcher.on('change', (filePath) => this.scheduleWatch(filePath, 'change'));
      watcher.on('unlink', (filePath) => {
        try {
          if (!this.isFileInScanScope(filePath)) return;
          this.db.markMissing(filePath);
          this.emit('library:changed', { type: 'unlink', path: filePath });
        } catch (error) {
          console.warn('[watch] unlink 处理失败', error.message);
        }
      });
      watcher.on('error', (error) => {
        this.lastError = `监控失败：${error.message}`;
        this.emit('library:error', { message: this.lastError });
      });
      this.watchers.push(watcher);
    };

    // 自动来源只看根层文件，避免 Downloads/Pictures 下的子目录被误扫；
    // 手动来源仍递归监控。分成两个 watcher 才能同时满足两种深度。
    if (shallow.length) attach(chokidar.watch(shallow, { ...baseOptions, depth: 0 }));
    if (deep.length) attach(chokidar.watch(deep, baseOptions));
    this.watcher = this.watchers[0] || null;
    this.emit('library:status', this.getStatus());
  }

  scheduleWatch(filePath, type) {
    const key = `${type}:${filePath}`;
    if (this.watchTimers.has(key)) clearTimeout(this.watchTimers.get(key));
    const delay = this.configStore.get().watch.debounceMs || 900;
    const timer = setTimeout(async () => {
      this.watchTimers.delete(key);
      try {
        if (!this.isFileInScanScope(filePath)) return;
        if (type === 'change') {
          const exists = fs.existsSync(filePath);
          if (!exists) return;
        }
        const result = await this.indexOne(filePath, { source: 'watch' });
        if (result) this.emit('library:changed', { type, file: result.file });
      } catch (error) {
        console.warn('[watch] 索引失败', filePath, error.message);
      }
    }, delay);
    this.watchTimers.set(key, timer);
  }

  isIgnoredPath(candidate) {
    const config = this.configStore.get();
    const ignored = new Set(
      [...DEFAULT_IGNORED_DIRS, ...(config.ignoredDirs || [])].map((item) => String(item).toLowerCase())
    );
    const resolved = path.resolve(candidate);
    const roots = this.getRoots();
    const insideRoot = roots.some((root) => resolved === root || resolved.startsWith(root + path.sep));

    // 数据目录默认永不索引；但示例资料库位于 KuraData/demo-library，
    // 当它被显式选为资料库根目录时必须放行，否则示例会索引为空。
    if (resolved === this.dataDir) return true;
    const rootIsDataDir = roots.some((root) => root === this.dataDir);
    if (rootIsDataDir) return true;
    if (!rootIsDataDir && !insideRoot && (resolved === this.dataDir || resolved.startsWith(this.dataDir + path.sep))) {
      return true;
    }
    if (!insideRoot) return true;
    const relative = roots
      .map((root) => path.relative(root, resolved))
      .find((item) => !item.startsWith('..') && !path.isAbsolute(item));
    if (!relative) return false;
    const segments = relative.split(path.sep).filter(Boolean);
    if (segments.some((segment) => ignored.has(segment.toLowerCase()))) return true;
    if (config.skipHidden && segments.some((segment) => segment.startsWith('.'))) return true;
    const base = path.basename(resolved);
    if (config.skipHidden && base.startsWith('.')) return true;
    return isIgnoredFile(base);
  }

  async scan({ reason = 'manual', awaitContent = false } = {}) {
    if (this.scanPromise) return this.scanPromise;
    this.scanPromise = this._scan({ reason, awaitContent }).finally(() => {
      this.scanPromise = null;
    });
    return this.scanPromise;
  }

  async _scan({ reason, awaitContent }) {
    const roots = this.getRoots();
    this.scanning = true;
    this.indexedThisScan = 0;
    this.scanTotalFiles = null;
    this.lastError = null;
    this.seen.clear();
    this.loopCount = 0;
    this.lastProgressAt = 0;
    this.contentPaused = true;
    // 自动目录是浅层扫描，可以在开始前低成本数出总数，用于真实进度条。
    if (roots.length && roots.every((root) => this.isShallowRoot(root))) {
      let total = 0;
      for (const root of roots) {
        try {
          const entries = await fsp.readdir(root, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.isFile() && !this.isIgnoredPath(path.join(root, entry.name)) && !isIgnoredFile(entry.name)) total += 1;
          }
        } catch {
          // 无权限/消失的目录不计入总数
        }
      }
      this.scanTotalFiles = total;
    }
    this.emit('scan:state', {
      scanning: true,
      reason,
      roots,
      indexed: 0,
      rootIndex: 0,
      rootTotal: roots.length,
      totalFiles: this.scanTotalFiles,
    });
    const startedAt = Date.now();
    try {
      for (let index = 0; index < roots.length; index += 1) {
        const root = roots[index];
        let stat;
        try {
          stat = await fsp.stat(root);
        } catch {
          continue;
        }
        if (!stat.isDirectory()) continue;
        this.emitScanProgress(root, index, roots.length, true);
        await this.walk(root, { shallow: this.isShallowRoot(root), rootIndex: index, rootTotal: roots.length });
      }
      this.db.syncSeen(Array.from(this.seen));
      this.lastScanAt = Date.now();
      this.emit('scan:progress', {
        indexed: this.indexedThisScan,
        current: '',
        roots,
        phase: 'scan',
        rootIndex: roots.length,
        rootTotal: roots.length,
      });
      this.emit('scan:state', {
        scanning: false,
        reason,
        roots,
        indexed: this.indexedThisScan,
        rootIndex: roots.length,
        rootTotal: roots.length,
        totalFiles: this.scanTotalFiles,
        durationMs: this.lastScanAt - startedAt,
      });
      this.emit('library:changed', { type: 'scan', count: this.indexedThisScan });
      // 元数据扫描结束后再启动正文解析，避免扫描与 PDF/Office 解析争抢 CPU。
      this.contentPaused = false;
      this.pumpContent();
      if (awaitContent) await this.waitForContent();
      return { indexed: this.indexedThisScan, roots, durationMs: Date.now() - startedAt };
    } catch (error) {
      this.lastError = error.message;
      this.emit('scan:state', { scanning: false, reason, error: error.message });
      this.emit('library:error', { message: error.message });
      throw error;
    } finally {
      this.scanning = false;
      this.contentPaused = false;
      this.pumpContent();
    }
  }

  emitScanProgress(current, rootIndex, rootTotal, force = false) {
    const now = Date.now();
    if (!force && now - this.lastProgressAt < 180) return;
    this.lastProgressAt = now;
    this.emit('scan:progress', {
      indexed: this.indexedThisScan,
      current,
      roots: this.getRoots(),
      phase: 'scan',
      rootIndex,
      rootTotal,
      totalFiles: this.scanTotalFiles,
    });
  }

  async walk(dir, { shallow = false, rootIndex = 0, rootTotal = 1 } = {}) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      console.warn('[scan] 无法读取目录', dir, error.message);
      return;
    }
    for (const entry of entries) {
      this.loopCount += 1;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (this.isIgnoredPath(full)) continue;
      if (entry.isDirectory()) {
        // 自动来源只索引根层文件；桌面和子文件夹不会被自动扫描。
        if (!shallow) await this.walk(full, { shallow, rootIndex, rootTotal });
      } else if (entry.isFile()) {
        if (isIgnoredFile(entry.name)) continue;
        await this.indexOne(full, { source: 'scan' });
        this.emitScanProgress(full, rootIndex, rootTotal);
      }
      // 每处理一批让出事件循环，避免大批量扫描独占主进程。
      if (this.loopCount % 120 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  }

  async indexOne(filePath, { source = 'scan' } = {}) {
    if (!this.isFileInScanScope(filePath)) return null;
    let stat;
    try {
      stat = await fsp.stat(filePath);
    } catch {
      return null;
    }
    if (!stat.isFile() || stat.size === 0) return null;
    const meta = fileMeta(filePath, stat);
    const { file, isNew, changed } = this.db.upsertFile(meta);
    const maxContentBytes = Number(this.configStore.get().scan.maxContentFileSizeMB || 25) * 1024 * 1024;
    if (stat.size > maxContentBytes) this.db.setAnomaly(file.id, '', '');
    this.seen.add(file.id);
    this.indexedThisScan += 1;
    if (isNew || changed) {
      this.enqueueContent(file, { isNew, source });
    }
    return { file: this.db.getFileDetail(file.id), isNew, changed };
  }

  enqueueContent(file, { isNew, source }) {
    if (this.queued.has(file.id)) return;
    this.queued.add(file.id);
    this.queue.push({ id: file.id, isNew, source });
    this.pumpContent();
  }

  pumpContent() {
    if (this.contentPaused) return;
    const config = this.configStore.get();
    const concurrency = Math.max(1, config.scan.contentConcurrency || 2);
    while (this.activeContentJobs < concurrency && this.queue.length) {
      const job = this.queue.shift();
      this.activeContentJobs += 1;
      this.processContent(job)
        .catch((error) => console.warn('[content] 处理失败', job.id, error.message))
        .finally(() => {
          this.activeContentJobs -= 1;
          this.queued.delete(job.id);
          this.pumpContent();
          if (!this.queue.length && this.activeContentJobs === 0) {
            for (const resolve of this.contentWaiters.splice(0)) resolve();
          }
        });
    }
    if (!this.queue.length && this.activeContentJobs === 0) {
      for (const resolve of this.contentWaiters.splice(0)) resolve();
    }
  }

  waitForContent() {
    if (!this.queue.length && this.activeContentJobs === 0) return Promise.resolve();
    return new Promise((resolve) => this.contentWaiters.push(resolve));
  }

  scheduleContentNotify() {
    if (this.contentNotifyTimer) return;
    this.contentNotifyTimer = setTimeout(() => {
      this.contentNotifyTimer = null;
      this.emit('library:changed', { type: 'content-batch' });
      this.emit('library:status', this.getStatus());
    }, 450);
  }

  async processContent({ id, isNew }) {
    const row = this.db.getFile(id);
    if (!row) return;
    const config = this.configStore.get();
    const maxBytes = Number(config.scan.maxContentFileSizeMB || 25) * 1024 * 1024;
    // 超大文件超过正文提取上限时，不把它误判成“空文档/乱码”；只是没有正文可解析。
    if (Number(row.size) > maxBytes) {
      this.db.setAnomaly(id, '', '');
      this.scheduleContentNotify();
      return;
    }
    const { text: extractedText, parser } = await extractText(row.path, row.ext, {
      maxChars: 60000,
      maxBytes: config.scan.maxContentFileSizeMB,
    });
    let text = extractedText;
    if (!this.db.getFile(id)) return;
    const anomaly = detectAnomaly(text, row.ext, parser);
    this.db.updateContent(id, text, summarizeText(text, 200));
    this.db.setAnomaly(id, anomaly.kind, anomaly.reason);

    const existing = this.db.getTagsForFile(id);
    const hasSmartTags = existing.some((tag) => tag.source === 'ai' || tag.source === 'heuristic');
    if (!hasSmartTags || existing.length < 3) {
      const heuristic = generateHeuristicTags({ name: row.name, path: row.path, ext: row.ext }, text);
      const tagIds = [];
      for (const item of heuristic) {
        const tag = this.db.ensureTag({
          name: item.name,
          color: item.color,
          category: item.category,
          source: 'heuristic',
        });
        if (tag) tagIds.push(tag.id);
      }
      this.db.addTagsToFile(id, tagIds, 'heuristic');
    }

    // 自动 AI 打标是显式 opt-in；空/乱码文档直接跳过，避免浪费额度。
    if (config.ai.enabled && config.ai.autoTagOnImport && isNew && !anomaly.kind) {
      const imageMime = OCR_MIME[String(row.ext || '').toLowerCase()];
      if (!text.trim() && imageMime && Number(row.size) <= 12 * 1024 * 1024) {
        // 图片/扫描件优先尝试 AI OCR；失败保持原样（待整理）。
        try {
          const buffer = await fsp.readFile(row.path);
          const ocr = await generateImageInsight(config.ai, {
            fileName: row.name,
            ext: row.ext,
            dataUrl: `data:${imageMime};base64,${buffer.toString('base64')}`,
            existingTags: [],
            existingOnly: false,
          });
          if (ocr.text) {
            text = ocr.text;
            this.db.updateContent(id, text, summarizeText(text, 200));
          }
          if (ocr.summary) this.db.setAiSummary(id, ocr.summary);
          if (ocr.tags.length) {
            const tagIds = ocr.tags.map((tag) => this.db.ensureTag({ ...tag, source: 'ai' })?.id).filter(Boolean);
            this.db.removeFileTagsBySource(id, 'ai');
            this.db.addTagsToFile(id, tagIds, 'ai');
            this.db.removePlaceholderTags([id]);
            this.db.setAiTagged(id);
            this.emit('ai:complete', { fileId: id, tags: ocr.tags.map((tag) => tag.name) });
          }
        } catch (error) {
          // OCR 失败：不写异常、不改“待整理”，只记录日志。
          console.warn('[ocr] 自动识别失败', row.name, error.message);
        }
      } else if (text.trim()) {
        try {
          const result = await generateTags(config.ai, {
            fileName: row.name,
            ext: row.ext,
            text,
            existingTags: this.db.getTagsForFile(id),
          });
          const tagIds = result.tags.map((tag) => {
            const created = this.db.ensureTag({ ...tag, source: 'ai' });
            return created?.id;
          });
          this.db.addTagsToFile(id, tagIds, 'ai');
          this.db.setAiTagged(id);
          if (tagIds.length) this.db.removePlaceholderTags([id]);
          if (result.summary) this.db.setAiSummary(id, result.summary);
          this.emit('ai:complete', { fileId: id, tags: result.tags.map((tag) => tag.name) });
        } catch (error) {
          this.emit('ai:error', { fileId: id, message: error.message });
        }
      }
    }

    this.scheduleContentNotify();
  }
  async rescan() {
    return this.scan({ reason: 'manual' });
  }

  async restartWatcher() {
    await this.startWatcher();
  }
}

module.exports = { LibraryService, isIgnoredFile };
