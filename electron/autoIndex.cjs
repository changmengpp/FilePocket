/**
 * 首次启动的“总资料库”初始化。
 *
 * 规则（2026-12 迭代）：
 *  - 首次启动只扫描 Windows 用户目录下的 下载 / 图片 / 音乐 / 视频；
 *  - 这四类目录只索引“直接放在目录下”的文件，不递归子文件夹；
 *  - 不扫描桌面、文档、整个用户目录、整个 C 盘；
 *  - 手动添加的文件夹仍然递归扫描，并追加到同一个总资料库；
 *  - 不移动、不重命名、不修改任何原文件。
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const RULES_VERSION = 2;

function existingDirs(candidates) {
  const result = [];
  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate) continue;
    const resolved = path.resolve(String(candidate));
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    try {
      if (fs.statSync(resolved).isDirectory()) {
        seen.add(key);
        result.push(resolved);
      }
    } catch {
      // 目录不存在或没有权限，直接跳过。
    }
  }
  return result;
}

function normalizeKey(value) {
  return path.resolve(String(value || '')).toLowerCase().replace(/[\\/]+$/, '');
}

/**
 * 返回首启应自动加入的四个用户目录。
 * 允许开发/CI 用环境变量覆盖，但正常发行版只认这四个目录。
 *
 *   KURADOCS_DISABLE_AUTO_INDEX=1
 *   KURADOCS_AUTO_ROOTS=D:\test\Downloads;D:\test\Pictures
 */
function detectAutoRoots() {
  if (process.env.KURADOCS_DISABLE_AUTO_INDEX === '1') return [];
  if (process.env.KURADOCS_AUTO_ROOTS) {
    return existingDirs(String(process.env.KURADOCS_AUTO_ROOTS).split(path.delimiter));
  }

  const home = process.env.KURADOCS_SCAN_HOME || os.homedir();
  // 同时兼容英文物理目录名和中文系统常见的本地化目录名。
  const names = ['Downloads', 'Pictures', 'Music', 'Videos', '下载', '图片', '音乐', '视频'];
  return existingDirs(names.map((name) => path.join(home, name)));
}

function mergeRoots(manuals, autos) {
  const result = [];
  const seen = new Set();
  for (const item of [...manuals, ...autos]) {
    const value = String(item || '').trim();
    if (!value) continue;
    const key = normalizeKey(value);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

function isLegacyBroadRoot(root) {
  const resolved = path.resolve(String(root || ''));
  const home = path.resolve(process.env.KURADOCS_SCAN_HOME || os.homedir());
  const desktop = path.join(home, 'Desktop');
  const parsed = path.parse(resolved);
  if (parsed.root && path.resolve(parsed.root) === resolved) return true; // C:\
  if (resolved === home) return true;
  if (resolved === desktop) return true;
  if (resolved === path.dirname(home)) return true; // C:\Users
  return false;
}

/**
 * 为新安装初始化；同时把上一版“整个用户目录/全盘”自动根迁移为四目录规则。
 * 只执行一次；已有来源且规则版本已更新的用户不会被再次干预。
 * @param {import('./config.cjs').ConfigStore} configStore
 */
function ensureInitialLibrary(configStore) {
  const config = configStore.get();
  const detected = detectAutoRoots();

  if (process.env.KURADOCS_DISABLE_AUTO_INDEX === '1') {
    return { initialized: false, roots: config.libraryRoots || [], detected };
  }

  const currentRoots = Array.isArray(config.libraryRoots) ? config.libraryRoots : [];
  const oldAutoRoots = Array.isArray(config.autoIndex?.autoRoots) ? config.autoIndex.autoRoots : [];
  const rulesVersion = Number(config.autoIndex?.rulesVersion || 0);
  const needsRuleMigration = rulesVersion < RULES_VERSION;
  const needsFirstRun = !config.autoIndex?.initialCompleted && !currentRoots.length;

  if (!needsRuleMigration && !needsFirstRun) {
    return { initialized: false, roots: currentRoots, detected };
  }

  // 上一版自动根可能是整个 C:\Users\xxx，必须先移除，避免继续递归扫描。
  // 即使旧配置的 autoRoots 丢失，也要根据“宽根”特征兜底识别。
  const legacyKeys = new Set([
    ...oldAutoRoots.map(normalizeKey),
    ...currentRoots.filter((root) => isLegacyBroadRoot(root)).map(normalizeKey),
  ]);
  const autoKeys = legacyKeys;
  const manualRoots = currentRoots.filter((root) => !autoKeys.has(normalizeKey(root)));
  const roots = mergeRoots(manualRoots, detected);

  const changed =
    roots.length !== currentRoots.length ||
    roots.some((root, index) => normalizeKey(root) !== normalizeKey(currentRoots[index] || ''));
  const shouldResetCompletion = detected.length > 0 || changed;

  configStore.save({
    libraryRoots: roots,
    autoIndex: {
      ...config.autoIndex,
      rulesVersion: RULES_VERSION,
      autoRoots: detected,
      shallowRoots: detected,
      initialCompleted: shouldResetCompletion ? false : Boolean(config.autoIndex?.initialCompleted),
      completedAt: shouldResetCompletion ? null : config.autoIndex?.completedAt || null,
    },
  });

  const removedLegacy = currentRoots.filter((root) => autoKeys.has(normalizeKey(root)));

  return {
    initialized: detected.length > 0 || changed,
    roots,
    detected,
    removedLegacy,
  };
}

function markInitialLibraryComplete(configStore) {
  const config = configStore.get();
  if (config.autoIndex?.initialCompleted) return;
  configStore.save({
    autoIndex: {
      ...config.autoIndex,
      rulesVersion: RULES_VERSION,
      initialCompleted: true,
      completedAt: Date.now(),
    },
  });
}

module.exports = {
  RULES_VERSION,
  detectAutoRoots,
  ensureInitialLibrary,
  markInitialLibraryComplete,
};
