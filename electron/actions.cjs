/**
 * 文件动作：打开、定位、打包 ZIP、系统回收站、永久删除。
 * 所有会触碰磁盘的操作都必须经过 assertManagedPath()，防止误伤资料库之外的文件。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { shell, dialog } = require('electron');

function managedRoots(config) {
  const candidates =
    Array.isArray(config.libraryRoots) && config.libraryRoots.length
      ? config.libraryRoots
      : [config.libraryRoot, config.watchPath].filter(Boolean);
  return candidates.map((item) => path.resolve(item));
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function assertManagedPath(row, config) {
  const target = path.resolve(row.path);
  const ok = managedRoots(config).some((root) => target === root || isInside(root, target));
  if (!ok) throw new Error('出于安全考虑，该文件不在资料库目录内，操作已拒绝');
  return target;
}

function uniqueEntryName(used, relative) {
  const normalized = relative.split(path.sep).join('/');
  if (!used.has(normalized)) {
    used.add(normalized);
    return normalized;
  }
  const ext = path.extname(normalized);
  const base = normalized.slice(0, normalized.length - ext.length);
  let index = 2;
  let candidate = `${base} (${index})${ext}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${base} (${index})${ext}`;
  }
  used.add(candidate);
  return candidate;
}

function defaultArchiveName() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `KuraDocs-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(
    now.getMinutes()
  )}.zip`;
}

async function createArchive({ db, config, ids, browserWindow }) {
  const files = (ids || [])
    .map((id) => db.getFile(id))
    .filter(Boolean)
    .filter((row) => row.trash_state === 'active' && !row.missing);
  if (!files.length) throw new Error('没有可打包的活动文件');
  const firstRoot = managedRoots(config)[0] || process.cwd();
  const result = await dialog.showSaveDialog(browserWindow, {
    title: '导出压缩包',
    defaultPath: path.join(firstRoot, defaultArchiveName()),
    filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const zip = new JSZip();
  const used = new Set();
  let totalBytes = 0;
  for (const row of files) {
    if (!fs.existsSync(row.path)) continue;
    const root = managedRoots(config).find((item) => row.path === item || isInside(item, row.path));
    const relative = root ? path.relative(root, row.path) : path.basename(row.path);
    const entry = uniqueEntryName(used, relative);
    const data = await fs.promises.readFile(row.path);
    totalBytes += data.length;
    zip.file(entry, data);
  }
  if (!used.size) throw new Error('选中的文件都已不在磁盘上');
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    streamFiles: true,
  });
  await fs.promises.writeFile(result.filePath, buffer);
  return { canceled: false, path: result.filePath, count: used.size, bytes: totalBytes };
}

async function openFile(db, id) {
  const row = db.getFile(id);
  if (!row) throw new Error('文件不存在');
  if (!fs.existsSync(row.path)) throw new Error('原始文件已不在原路径');
  const error = await shell.openPath(row.path);
  if (error) throw new Error(error);
  db.touchOpened(id);
  return { openedAt: Date.now() };
}

function revealFile(db, id) {
  const row = db.getFile(id);
  if (!row) throw new Error('文件不存在');
  if (!fs.existsSync(row.path)) throw new Error('原始文件已不在原路径');
  shell.showItemInFolder(row.path);
  return true;
}

/** 仅用户明确点击“移入系统回收站”时调用。 */
async function moveToSystemTrash({ db, config, ids }) {
  const moved = [];
  const failed = [];
  for (const id of ids) {
    const row = db.getFile(id);
    if (!row) continue;
    try {
      assertManagedPath(row, config);
      if (!fs.existsSync(row.path)) throw new Error('文件已不存在');
      await shell.trashItem(row.path);
      moved.push(id);
    } catch (error) {
      failed.push({ id, name: row.name, message: error.message });
    }
  }
  if (moved.length) db.markSystemTrashed(moved);
  return { moved, failed };
}

/** 永久删除磁盘文件；调用方必须在 UI 中做二次确认。 */
async function deletePermanently({ db, config, ids }) {
  const deleted = [];
  const failed = [];
  for (const id of ids) {
    const row = db.getFile(id);
    if (!row) continue;
    try {
      assertManagedPath(row, config);
      if (fs.existsSync(row.path)) fs.rmSync(row.path, { force: true });
      deleted.push(id);
    } catch (error) {
      failed.push({ id, name: row.name, message: error.message });
    }
  }
  if (deleted.length) db.purgeIndex(deleted);
  return { deleted, failed };
}

/** 只从索引移除，磁盘上的原文件保持不变。 */
function purgeIndexOnly({ db, ids }) {
  db.purgeIndex(ids);
  return { removed: ids.length };
}

module.exports = {
  createArchive,
  openFile,
  revealFile,
  moveToSystemTrash,
  deletePermanently,
  purgeIndexOnly,
  assertManagedPath,
  managedRoots,
};
