/**
 * 文件类型与图标语义。
 * 主进程负责“事实归类”，渲染进程只负责展示样式，避免两端判断不一致。
 */
'use strict';

const path = require('node:path');

const CATEGORIES = {
  doc: { key: 'doc', label: '文档', color: '#4F7CFF', icon: 'file-text' },
  sheet: { key: 'sheet', label: '表格', color: '#12A594', icon: 'table' },
  slides: { key: 'slides', label: '演示', color: '#F08A4B', icon: 'presentation' },
  pdf: { key: 'pdf', label: 'PDF', color: '#E05252', icon: 'file-pdf' },
  image: { key: 'image', label: '图片', color: '#8B5CF6', icon: 'image' },
  code: { key: 'code', label: '代码', color: '#0F9E87', icon: 'code' },
  archive: { key: 'archive', label: '压缩包', color: '#B08968', icon: 'archive' },
  app: { key: 'app', label: '程序', color: '#64748B', icon: 'app' },
  media: { key: 'media', label: '媒体', color: '#C0569C', icon: 'play' },
  other: { key: 'other', label: '其他', color: '#94A3B8', icon: 'file' },
};

const EXT_CATEGORY = {
  pdf: 'pdf',
  doc: 'doc',
  docx: 'doc',
  rtf: 'doc',
  odt: 'doc',
  txt: 'doc',
  md: 'doc',
  markdown: 'doc',
  mdx: 'doc',
  tex: 'doc',
  pages: 'doc',
  xls: 'sheet',
  xlsx: 'sheet',
  xlsm: 'sheet',
  csv: 'sheet',
  tsv: 'sheet',
  ods: 'sheet',
  numbers: 'sheet',
  ppt: 'slides',
  pptx: 'slides',
  pps: 'slides',
  ppsx: 'slides',
  odp: 'slides',
  key: 'slides',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  svg: 'image',
  bmp: 'image',
  ico: 'image',
  tif: 'image',
  tiff: 'image',
  heic: 'image',
  avif: 'image',
  py: 'code',
  pyw: 'code',
  js: 'code',
  mjs: 'code',
  cjs: 'code',
  ts: 'code',
  tsx: 'code',
  jsx: 'code',
  json: 'code',
  jsonc: 'code',
  html: 'code',
  htm: 'code',
  css: 'code',
  scss: 'code',
  less: 'code',
  vue: 'code',
  svelte: 'code',
  go: 'code',
  rs: 'code',
  java: 'code',
  kt: 'code',
  c: 'code',
  h: 'code',
  cc: 'code',
  cpp: 'code',
  hpp: 'code',
  cs: 'code',
  php: 'code',
  rb: 'code',
  swift: 'code',
  lua: 'code',
  r: 'code',
  sql: 'code',
  sh: 'code',
  bash: 'code',
  zsh: 'code',
  ps1: 'code',
  bat: 'code',
  cmd: 'code',
  yml: 'code',
  yaml: 'code',
  toml: 'code',
  ini: 'code',
  conf: 'code',
  env: 'code',
  xml: 'code',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  gz: 'archive',
  bz2: 'archive',
  xz: 'archive',
  iso: 'archive',
  exe: 'app',
  msi: 'app',
  msix: 'app',
  appx: 'app',
  apk: 'app',
  dmg: 'app',
  pkg: 'app',
  deb: 'app',
  mp3: 'media',
  wav: 'media',
  flac: 'media',
  m4a: 'media',
  ogg: 'media',
  mp4: 'media',
  mkv: 'media',
  mov: 'media',
  webm: 'media',
  avi: 'media',
};

// 扫描时忽略的系统/工程/软件目录。可在 config.ignoredDirs 中扩展。
const DEFAULT_IGNORED_DIRS = [
  // 开发/包管理器目录
  'node_modules',
  '.git',
  '.svn',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.cache',
  // Windows 系统与程序安装目录
  'Windows',
  'WindowsApps',
  'Program Files',
  'Program Files (x86)',
  'ProgramData',
  'AppData',
  'Application Data',
  'Local Settings',
  'Recovery',
  'PerfLogs',
  '$Recycle.Bin',
  '$WinREAgent',
  'System Volume Information',
  // 用户主目录中的敏感配置/软件缓存
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '.docker',
  '.npm',
  '.pnpm-store',
  '.cargo',
  '.rustup',
  '.gradle',
  '.m2',
  '.nuget',
  '.android',
  '.ollama',
  '.vscode',
  '.cursor',
  'scoop',
  'chocolatey',
  'miniconda3',
  'anaconda3',
  'KuraData',
];

const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'mdx', 'json', 'jsonc', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py',
  'html', 'htm', 'css', 'scss', 'less', 'csv', 'tsv', 'yml', 'yaml', 'toml', 'ini', 'conf', 'env',
  'xml', 'sql', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'log', 'tex', 'r', 'go', 'rs', 'java', 'c', 'h',
  'cpp', 'hpp', 'cs', 'php', 'rb', 'swift', 'lua', 'kt', 'vue', 'svelte', 'gitignore', 'dockerfile',
]);

const PREVIEW_EXTS = new Set([
  ...TEXT_EXTS,
  'pdf', 'docx', 'xlsx', 'pptx', 'csv',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif',
]);

function getExtension(name) {
  const base = path.basename(String(name || '')).toLowerCase();
  if (!base.includes('.')) return base.startsWith('.') ? base.slice(1) : '';
  return base.split('.').pop() || '';
}

function classifyExt(ext) {
  const key = EXT_CATEGORY[String(ext || '').toLowerCase()] || 'other';
  return CATEGORIES[key];
}

function fileMeta(filePath, stat) {
  const name = path.basename(filePath);
  const ext = getExtension(name);
  const info = classifyExt(ext);
  return {
    path: filePath,
    name,
    ext,
    category: info.key,
    size: stat?.size || 0,
    mtime: stat?.mtimeMs ? Math.round(stat.mtimeMs) : Date.now(),
  };
}

function canPreview(ext) {
  return PREVIEW_EXTS.has(String(ext || '').toLowerCase());
}

module.exports = {
  CATEGORIES,
  EXT_CATEGORY,
  DEFAULT_IGNORED_DIRS,
  TEXT_EXTS,
  PREVIEW_EXTS,
  getExtension,
  classifyExt,
  fileMeta,
  canPreview,
};
