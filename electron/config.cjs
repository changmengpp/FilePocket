/**
 * 配置与数据目录。
 *
 * 便携版优先把数据放在 EXE 同级的 FilePocketData/ 中；目录不可写时明确报错并提示用户，
 * 如果目录不可写（例如放进 Program Files），明确报错并提示用户处理。
 * 开发模式放在仓库的 dev-data/，不污染用户数据。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_CONFIG = Object.freeze({
  version: 2,
  // libraryRoots 是当前唯一事实来源；libraryRoot / watchPath 仅为旧配置迁移兼容字段。
  libraryRoots: [],
  libraryRoot: '',
  watchPath: '',
  autoIndex: {
    rulesVersion: 0,
    initialCompleted: false,
    completedAt: null,
    autoRoots: [],
    shallowRoots: [],
  },
  watch: {
    enabled: true,
    usePolling: false,
    debounceMs: 900,
  },
  ignoredDirs: ['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information'],
  skipHidden: true,
  trashRetentionDays: 30,
  theme: 'light',
  defaultView: 'grid',
  ui: {
    hideHelpText: false,
    closeBehavior: 'ask',
    animations: true,
  },
  ai: {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-flash',
    temperature: 0.3,
    maxTokens: 320,
    timeoutMs: 60000,
    autoTagOnImport: false,
    promptLanguage: 'zh',
  },
  typography: {
    globalScale: 1,
    sections: {
      sidebar: 1,
      library: 1,
      tags: 1,
      detail: 1,
      settings: 1.08,
    },
  },
  preview: {
    maxFileSizeMB: 80,
    maxTextChars: 200000,
  },
  scan: {
    maxContentFileSizeMB: 25,
    contentConcurrency: 2,
  },
});

const OLD_AI_DEFAULTS = {
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
};

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object') {
      out[key] = deepMerge(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampScale(value, fallback = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1.35, Math.max(0.8, Math.round(n * 100) / 100));
}

function normalizeRoots(...groups) {
  const roots = [];
  const seen = new Set();
  for (const group of groups) {
    if (!group) continue;
    const items = Array.isArray(group) ? group : [group];
    for (const item of items) {
      const value = String(item || '').trim();
      if (!value) continue;
      const key = value.toLowerCase().replace(/[\\/]+$/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      roots.push(value);
    }
  }
  return roots;
}

function normalizeConfig(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const cfg = deepMerge(structuredClone(DEFAULT_CONFIG), raw);

  // 旧版只有 libraryRoot / watchPath；统一迁移为 libraryRoots。
  // 如果 raw 已显式提供 libraryRoots（包括空数组），只以它为准，避免
  // 旧的镜像字段 libraryRoot 在保存时又被追加回来。
  const rawRoots = Array.isArray(raw.libraryRoots)
    ? normalizeRoots(raw.libraryRoots)
    : normalizeRoots(raw.libraryRoot, raw.watchPath);
  cfg.libraryRoots = rawRoots.length ? rawRoots : normalizeRoots(cfg.libraryRoots);
  cfg.libraryRoot = cfg.libraryRoots[0] || '';
  cfg.watchPath = '';

  cfg.trashRetentionDays = clampInt(cfg.trashRetentionDays, 1, 3650, 30);
  cfg.theme = ['light', 'dark', 'system'].includes(cfg.theme) ? cfg.theme : 'light';
  cfg.defaultView = ['grid', 'list'].includes(cfg.defaultView) ? cfg.defaultView : 'grid';
  cfg.ui = {
    hideHelpText: Boolean(cfg.ui?.hideHelpText),
    closeBehavior: ['ask', 'tray', 'quit'].includes(cfg.ui?.closeBehavior) ? cfg.ui.closeBehavior : 'ask',
    animations: cfg.ui?.animations !== false,
  };
  cfg.watch.enabled = Boolean(cfg.watch.enabled);
  cfg.watch.usePolling = Boolean(cfg.watch.usePolling);
  cfg.watch.debounceMs = clampInt(cfg.watch.debounceMs, 200, 10000, 900);
  cfg.skipHidden = cfg.skipHidden !== false;
  cfg.ignoredDirs = Array.isArray(cfg.ignoredDirs)
    ? cfg.ignoredDirs.map((item) => String(item).trim()).filter(Boolean).slice(0, 80)
    : DEFAULT_CONFIG.ignoredDirs;

  cfg.autoIndex = {
    rulesVersion: Math.max(0, Number(cfg.autoIndex?.rulesVersion || 0)),
    initialCompleted: Boolean(cfg.autoIndex?.initialCompleted),
    completedAt: cfg.autoIndex?.completedAt ? Number(cfg.autoIndex.completedAt) : null,
    autoRoots: normalizeRoots(cfg.autoIndex?.autoRoots || []),
    shallowRoots: normalizeRoots(cfg.autoIndex?.shallowRoots || []),
  };

  // v1 -> v2：仅当用户仍在使用旧的 OpenAI 默认值且没有 Key 时迁移到 DeepSeek。
  const rawVersion = Number(raw.version || 1);
  const rawAi = raw.ai && typeof raw.ai === 'object' ? raw.ai : null;
  const usedOldDefaults =
    rawAi &&
    String(rawAi.baseUrl || '').replace(/\/+$/, '') === OLD_AI_DEFAULTS.baseUrl &&
    String(rawAi.model || '') === OLD_AI_DEFAULTS.model &&
    !String(rawAi.apiKey || '').trim();
  if (rawVersion < 2 && usedOldDefaults) {
    cfg.ai.baseUrl = 'https://api.deepseek.com/v1';
    cfg.ai.model = 'deepseek-flash';
  }

  cfg.ai.enabled = Boolean(cfg.ai.enabled);
  cfg.ai.baseUrl = String(cfg.ai.baseUrl || DEFAULT_CONFIG.ai.baseUrl).trim().replace(/\/+$/, '');
  cfg.ai.apiKey = String(cfg.ai.apiKey || '').trim();
  cfg.ai.model = String(cfg.ai.model || DEFAULT_CONFIG.ai.model).trim();
  cfg.ai.temperature = Math.min(2, Math.max(0, Number(cfg.ai.temperature) || 0.3));
  cfg.ai.maxTokens = clampInt(cfg.ai.maxTokens, 64, 4000, 320);
  cfg.ai.timeoutMs = clampInt(cfg.ai.timeoutMs, 5000, 300000, 60000);
  cfg.ai.autoTagOnImport = Boolean(cfg.ai.autoTagOnImport);
  cfg.ai.promptLanguage = ['zh', 'en'].includes(cfg.ai.promptLanguage) ? cfg.ai.promptLanguage : 'zh';

  cfg.typography = {
    globalScale: clampScale(cfg.typography?.globalScale, 1),
    sections: {
      sidebar: clampScale(cfg.typography?.sections?.sidebar, 1),
      library: clampScale(cfg.typography?.sections?.library, 1),
      tags: clampScale(cfg.typography?.sections?.tags, 1),
      detail: clampScale(cfg.typography?.sections?.detail, 1),
      settings: clampScale(cfg.typography?.sections?.settings, 1.08),
    },
  };

  cfg.preview.maxFileSizeMB = clampInt(cfg.preview.maxFileSizeMB, 1, 1024, 80);
  cfg.preview.maxTextChars = clampInt(cfg.preview.maxTextChars, 2000, 1000000, 200000);
  cfg.scan.maxContentFileSizeMB = clampInt(cfg.scan.maxContentFileSizeMB, 1, 200, 25);
  cfg.scan.contentConcurrency = clampInt(cfg.scan.contentConcurrency, 1, 8, 2);
  cfg.version = 2;
  return cfg;
}

function isWritableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {import('electron').App} app
 */
function migrateLegacyDataDir(legacyDir, targetDir) {
  if (!fs.existsSync(legacyDir)) return false;
  if (fs.existsSync(targetDir)) return false;
  try {
    fs.renameSync(legacyDir, targetDir);
    return true;
  } catch {
    try {
      fs.cpSync(legacyDir, targetDir, { recursive: true, force: false, errorOnExist: false });
      return true;
    } catch (error) {
      const wrapped = new Error(
        `旧数据目录迁移失败：${legacyDir} → ${targetDir}。请关闭占用文件的程序，或手动移动该目录后重试。`
      );
      wrapped.cause = error;
      throw wrapped;
    }
  }
}

function resolveDataDir(app) {
  if (process.env.KURADOCS_DATA_DIR) {
    const custom = path.resolve(process.env.KURADOCS_DATA_DIR);
    fs.mkdirSync(custom, { recursive: true });
    return custom;
  }

  if (app.isPackaged) {
    // 便携版和安装版都优先使用 EXE 同级的 FilePocketData。
    // 不可写时明确报错，不再静默切换到用户目录，避免用户找不到自己的标签索引。
    const baseDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'));
    const targetDir = path.join(baseDir, 'FilePocketData');
    const legacyDir = path.join(baseDir, 'KuraData');
    migrateLegacyDataDir(legacyDir, targetDir);
    if (!fs.existsSync(targetDir)) {
      // 兼容旧版本在只读安装目录时回退到系统用户目录留下的数据。
      let appData = null;
      try {
        appData = app.getPath('appData');
      } catch {
        appData = null;
      }
      if (appData) {
        for (const candidate of [
          path.join(appData, 'KuraDocs', 'KuraData'),
          path.join(appData, 'FilePocket', 'KuraData'),
        ]) {
          if (fs.existsSync(candidate)) {
            migrateLegacyDataDir(candidate, targetDir);
            break;
          }
        }
      }
    }
    if (!isWritableDir(targetDir)) {
      const error = new Error(
        `FilePocketData 目录不可写：${targetDir}\n请把 FilePocket 放到可写目录，或为该目录授予写权限后重新启动。`
      );
      error.code = 'DATA_DIR_UNWRITABLE';
      throw error;
    }
    return targetDir;
  }

  const dev = path.join(path.resolve(__dirname, '..'), 'dev-data');
  fs.mkdirSync(dev, { recursive: true });
  return dev;
}

class ConfigStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'config.json');
    this.config = normalizeConfig({});
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        this.config = normalizeConfig(raw);
      } else {
        this.config = normalizeConfig({});
        this.save(this.config);
      }
    } catch (error) {
      console.error('[config] 读取失败，使用默认配置', error);
      this.config = normalizeConfig({});
    }
    return this.config;
  }

  get() {
    return structuredClone(this.config);
  }

  save(patch) {
    const next = normalizeConfig(deepMerge(this.config, patch || {}));
    this.write(next);
    this.config = next;
    return this.get();
  }

  write(next) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    const payload = JSON.stringify(next, null, 2);
    let tmpReady = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        fs.writeFileSync(tmp, payload, 'utf8');
        tmpReady = true;
        break;
      } catch {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          // ignore
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
      }
    }
    if (!tmpReady) {
      // 临时文件不可写时，直接覆盖配置，避免整个保存失败。
      fs.writeFileSync(this.filePath, payload, 'utf8');
      return;
    }
    try {
      fs.renameSync(tmp, this.filePath);
      return;
    } catch (error) {
      // Windows 上杀毒软件/文件索引器可能短暂占用 config.json，rename 会 EBUSY。
      // 配置很小，退回直接覆盖写，并做短重试，避免用户设置丢失。
      let lastError = error;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          fs.writeFileSync(this.filePath, payload, 'utf8');
          try {
            fs.rmSync(tmp, { force: true });
          } catch {
            // 临时文件留给系统清理即可。
          }
          return;
        } catch (fallbackError) {
          lastError = fallbackError;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
        }
      }
      console.error('[config] 保存失败', error, lastError);
      throw lastError;
    }
  }
}

module.exports = {
  DEFAULT_CONFIG,
  ConfigStore,
  resolveDataDir,
  normalizeConfig,
  deepMerge,
  isWritableDir,
};
