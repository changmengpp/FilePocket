/**
 * QQ / 微信本机客户端文件元信息扫描。
 *
 * 边界：
 *  - 不连接任何第三方接口，不调用客户端私有协议；
 *  - 只读取当前 Windows 用户目录下客户端已落盘的可见文件；
 *  - 只返回元信息，不自动下载/复制文件；
 *  - 客户端没有暴露会话信息时，文件仍可列出，但会话归类为“未识别会话”；
 *  - 受客户端版本/加密限制无法读取的文件直接跳过，不阻塞整页。
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const MAX_FILES_PER_ACCOUNT = 700;
const MAX_FILES_TOTAL = 2200;
const SKIP_DIRS = new Set([
  'cache',
  'thumb',
  'thumbs',
  'temp',
  'tmp',
  'tempfile',
  'video',
  'voice',
  'emoji',
  'avatar',
  'headimg',
  'image',
  'images',
  'sns',
  'applet',
  'wmpf',
  'plugins',
  'radium',
  'web',
  'backup',
  'nt_qq_temp',
]);
const FILE_EXTS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'pps', 'ppsx',
  'txt', 'md', 'markdown', 'csv', 'json', 'xml', 'rtf',
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2',
  'exe', 'msi', 'apk', 'dmg', 'iso',
  'mp3', 'wav', 'flac', 'aac', 'mp4', 'mov', 'avi', 'mkv', 'webm',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'tif', 'tiff', 'psd', 'ai',
  'ttf', 'otf', 'woff', 'woff2', 'epub', 'mobi',
]);
const SKIP_EXTS = new Set(['dat', 'db', 'db-wal', 'db-shm', 'ini', 'tmp', 'temp', 'bak']);

let lastScanFiles = new Map();

function existingDirs(candidates) {
  const out = [];
  const seen = new Set();
  for (const item of candidates) {
    if (!item) continue;
    const resolved = path.resolve(item);
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    try {
      if (fs.statSync(resolved).isDirectory()) {
        seen.add(key);
        out.push(resolved);
      }
    } catch {
      // ignore
    }
  }
  return out;
}

function clientRunning(names) {
  if (process.env.KURADOCS_SOCIAL_ASSUME_RUNNING === '1') return true;
  try {
    const output = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    }).toLowerCase();
    return names.some((name) => output.includes(name.toLowerCase()));
  } catch {
    // 无法读取进程列表时不要假装“未登录”，继续按目录做保守扫描。
    return null;
  }
}

function isHidden(name) {
  return name.startsWith('.') || name.startsWith('~$') || /^desktop\.ini$/i.test(name);
}

function fileKey(platform, accountId, sourcePath) {
  return crypto.createHash('sha1').update(`${platform}|${accountId}|${sourcePath.toLowerCase()}`).digest('hex');
}

function fileExt(name) {
  return path.extname(String(name || '')).replace('.', '').toLowerCase();
}

function classifyWechat(accountRoot, sourcePath) {
  const relative = path.relative(accountRoot, sourcePath);
  const parts = relative.split(path.sep).filter(Boolean);
  const lower = parts.map((item) => item.toLowerCase());

  const groupMarker = lower.findIndex((item) => item === 'group' || item === '群' || item === '群聊' || item === '群文件');
  if (groupMarker >= 0) {
    const chat = parts[groupMarker + 1];
    return {
      conversationId: `wechat-group-${chat || 'local'}`,
      conversationName: chat && !fileExt(chat) ? chat : '微信群聊',
      conversationType: 'group',
      sender: '未知',
    };
  }
  const privateMarker = lower.findIndex((item) => item === 'private' || item === '私聊' || item === '个人' || item === '好友');
  if (privateMarker >= 0) {
    const chat = parts[privateMarker + 1];
    return {
      conversationId: `wechat-private-${chat || 'local'}`,
      conversationName: chat && !fileExt(chat) ? chat : '微信个人聊天',
      conversationType: 'private',
      sender: '未知',
    };
  }

  // 新版微信把收到的文件放在 FileStorage/MsgAttach/<chat>/file（3.x）
  // 或 msg/attach/<chat>/<YYYY-MM>/File（4.x）。
  // chat 有时直接是 wxid_xxx / xxx@chatroom，有时是 md5；md5 无法反解，只能标记未识别。
  const attachIndex = lower.findIndex((item) => item === 'msgattach' || item === 'attach');
  if (attachIndex >= 0) {
    const chat = parts[attachIndex + 1];
    if (chat && !/^\d{4}[-_]\d{0,2}$/.test(chat) && !/^(file|img|image|thumb|video|voice)$/i.test(chat)) {
      if (/^[0-9a-f]{32}$/i.test(chat)) {
        return {
          conversationId: `wechat-unknown-${chat}`,
          conversationName: '微信会话（客户端加密 ID）',
          conversationType: 'unknown',
          sender: '未知',
        };
      }
      if (/@chatroom$/i.test(chat)) {
        return {
          conversationId: `wechat-group-${chat}`,
          conversationName: `微信群聊（${chat.replace(/@chatroom$/i, '').slice(-8)}）`,
          conversationType: 'group',
          sender: '未知',
        };
      }
      if (/^wxid_/i.test(chat) || /^[a-z][\w-]{4,}$/i.test(chat)) {
        return {
          conversationId: `wechat-private-${chat}`,
          conversationName: chat,
          conversationType: 'private',
          sender: '未知',
        };
      }
      return {
        conversationId: `wechat-unknown-${chat}`,
        conversationName: '微信会话（客户端加密 ID）',
        conversationType: 'unknown',
        sender: '未知',
      };
    }
  }

  return {
    conversationId: 'wechat-unknown',
    conversationName: '微信文件（客户端未提供会话名）',
    conversationType: 'unknown',
    sender: '未知',
  };
}

function classifyQq(accountRoot, sourcePath) {
  const relative = path.relative(accountRoot, sourcePath);
  const parts = relative.split(path.sep).filter(Boolean);
  const lower = parts.map((item) => item.toLowerCase());
  const groupIndex = lower.findIndex((item) => item === 'group' || item === '群' || item === '群文件' || item === '群聊');
  if (groupIndex >= 0) {
    const name = parts[groupIndex + 1] || 'QQ 群文件';
    return {
      conversationId: `qq-group-${name}`,
      conversationName: name,
      conversationType: 'group',
      sender: '未知',
    };
  }
  const fileRecvIndex = lower.indexOf('filerecv');
  if (fileRecvIndex >= 0) {
    const folder = parts[fileRecvIndex + 1];
    if (folder && !fileExt(folder) && !/^\d{4}[-_]?\d{0,2}/.test(folder)) {
      return {
        conversationId: `qq-private-${folder}`,
        conversationName: folder,
        conversationType: 'private',
        sender: '未知',
      };
    }
    // FileRecv 根目录通常是个人接收文件；不再丢进“未识别”，否则整页会看起来空白。
    return {
      conversationId: 'qq-private',
      conversationName: 'QQ 个人文件',
      conversationType: 'private',
      sender: '未知',
    };
  }
  if (lower.some((item) => item.includes('group') || item.includes('群'))) {
    return {
      conversationId: 'qq-group',
      conversationName: 'QQ 群文件',
      conversationType: 'group',
      sender: '未知',
    };
  }
  return {
    conversationId: 'qq-private',
    conversationName: 'QQ 个人文件',
    conversationType: 'private',
    sender: '未知',
  };
}

function scanRootsForWechat(accountRoot) {
  return existingDirs([
    path.join(accountRoot, 'FileStorage', 'MsgAttach'),
    path.join(accountRoot, 'FileStorage', 'File'),
    path.join(accountRoot, 'msg', 'attach'),
    path.join(accountRoot, 'msg', 'file'),
  ]);
}

function scanRootsForQq(accountRoot) {
  const known = existingDirs([
    path.join(accountRoot, 'FileRecv'),
    path.join(accountRoot, 'nt_qq', 'nt_data', 'File'),
  ]);
  return known.length ? known : [accountRoot];
}

function detectWechatAccounts() {
  const home = process.env.KURADOCS_SOCIAL_HOME || os.homedir();
  const docs = [
    path.join(home, 'Documents'),
    path.join(home, 'OneDrive', 'Documents'),
    path.join(home, 'OneDrive'),
  ];
  const bases = existingDirs(docs.flatMap((dir) => [path.join(dir, 'WeChat Files'), path.join(dir, 'xwechat_files')]));
  const accounts = [];
  for (const base of bases) {
    let entries = [];
    try {
      entries = fs.readdirSync(base, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || isHidden(entry.name)) continue;
      if (/^(all users|applet|wmpf|plugins|radium)$/i.test(entry.name)) continue;
      const root = path.join(base, entry.name);
      if (!scanRootsForWechat(root).length) continue;
      accounts.push({ platform: 'wechat', id: `wechat-${entry.name}`, name: entry.name, root });
    }
  }
  return accounts;
}

function detectQqAccounts() {
  const home = process.env.KURADOCS_SOCIAL_HOME || os.homedir();
  const bases = existingDirs([path.join(home, 'Documents', 'Tencent Files'), path.join(home, 'OneDrive', 'Documents', 'Tencent Files')]);
  const accounts = [];
  for (const base of bases) {
    // 新版 QQ NT 的数据可能放在 Tencent Files 根层，而不是某个 QQ 号目录。
    if (existingDirs([path.join(base, 'nt_qq', 'nt_data', 'File')]).length) {
      accounts.push({ platform: 'qq', id: 'qq-nt-global', name: 'QQ 本机文件', root: base });
    }
    let entries = [];
    try {
      entries = fs.readdirSync(base, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || isHidden(entry.name)) continue;
      // QQ 账号目录通常是数字；其他目录交给全局 NT 目录处理，避免把缓存当账号。
      if (!/^\d{5,12}$/.test(entry.name)) continue;
      const root = path.join(base, entry.name);
      accounts.push({ platform: 'qq', id: `qq-${entry.name}`, name: entry.name, root });
    }
  }
  return accounts;
}

async function walkFiles(root, options, state) {
  if (state.total >= MAX_FILES_TOTAL) return;
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (state.total >= MAX_FILES_TOTAL || state.accountCount >= MAX_FILES_PER_ACCOUNT) return;
    if (entry.isSymbolicLink()) continue;
    if (isHidden(entry.name)) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      if (options.depth >= 5) continue;
      await walkFiles(full, { ...options, depth: options.depth + 1 }, state);
      if (state.loop % 100 === 0) await new Promise((resolve) => setImmediate(resolve));
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = fileExt(entry.name);
    if (!ext || SKIP_EXTS.has(ext) || !FILE_EXTS.has(ext)) continue;
    let stat;
    try {
      stat = await fsp.stat(full);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size === 0) continue;
    const key = fileKey(options.platform, options.accountId, full);
    if (options.excluded.has(key) || state.seen.has(key)) continue;
    state.seen.add(key);
    const classified = options.platform === 'wechat' ? classifyWechat(options.accountRoot, full) : classifyQq(options.accountRoot, full);
    const file = {
      id: key,
      platform: options.platform,
      accountId: options.accountId,
      accountName: options.accountName,
      fileName: entry.name,
      ext,
      size: Number(stat.size),
      sentAt: Number(stat.mtimeMs || Date.now()),
      sender: classified.sender,
      conversationId: classified.conversationId,
      conversationName: classified.conversationName,
      conversationType: classified.conversationType,
      sourcePath: full,
    };
    state.items.push(file);
    state.total += 1;
    state.accountCount += 1;
    state.loop += 1;
  }
}

async function scanSocialFiles({ db }) {
  const exclusions = new Set(typeof db.listSocialExclusions === 'function' ? db.listSocialExclusions() : []);
  const wechatRunning = clientRunning(['WeChat.exe', 'Weixin.exe', 'WeChatAppEx.exe']);
  const qqRunning = clientRunning(['QQ.exe', 'QQNT.exe', 'QQScLauncher.exe']);
  const warnings = [];
  const accounts = [];
  const files = [];
  lastScanFiles = new Map();

  const scanPlatform = async (platform, detected, running) => {
    if (!detected.length) {
      if (running === false) warnings.push(`${platform === 'wechat' ? '微信' : 'QQ'} 客户端未运行或未登录`);
      else warnings.push(`没有发现${platform === 'wechat' ? '微信' : 'QQ'}登录账号目录`);
      return;
    }
    for (const account of detected) {
      accounts.push({
        id: account.id,
        platform,
        name: account.name,
        running: running !== false,
      });
      if (running === false) continue;
      const roots = platform === 'wechat' ? scanRootsForWechat(account.root) : scanRootsForQq(account.root);
      if (!roots.length) continue;
      const state = { items: [], total: files.length, accountCount: 0, loop: 0, seen: new Set() };
      for (const root of roots) {
        await walkFiles(root, {
          platform,
          accountId: account.id,
          accountName: account.name,
          accountRoot: account.root,
          depth: 0,
          excluded: exclusions,
        }, state);
      }
      // 同一份文件可能同时在 FileStorage/File（无会话）和 MsgAttach（带会话）里。
      // 用文件名+大小把能确定的会话回填给无会话副本。
      const knownByFile = new Map();
      for (const item of state.items) {
        if (item.conversationType !== 'unknown') {
          knownByFile.set(`${item.fileName}|${item.size}`, item);
        }
      }
      for (const item of state.items) {
        if (item.conversationType !== 'unknown') continue;
        const known = knownByFile.get(`${item.fileName}|${item.size}`);
        if (known) {
          item.conversationId = known.conversationId;
          item.conversationName = known.conversationName;
          item.conversationType = known.conversationType;
        }
      }
      for (const file of state.items) {
        lastScanFiles.set(file.id, file);
        const publicFile = { ...file };
        delete publicFile.sourcePath;
        files.push(publicFile);
      }
    }
  };

  try {
    await scanPlatform('wechat', detectWechatAccounts(), wechatRunning);
  } catch {
    warnings.push('微信文件读取遇到问题，已跳过该平台，不影响 QQ 页面');
  }
  const beforeQqAccounts = accounts.length;
  const beforeQq = files.length;
  try {
    await scanPlatform('qq', detectQqAccounts(), qqRunning);
  } catch {
    warnings.push('QQ 文件读取遇到问题，已保留微信可用文件，不影响整个板块');
  }
  if (qqRunning !== false && accounts.length > beforeQqAccounts && files.length === beforeQq) {
    warnings.push('QQ 账号目录已发现，但本次没有读取到可展示文件；微信可用文件已保留');
  }
  if (!accounts.length) warnings.push('未发现可读取的 QQ / 微信会话文件；请确认客户端已登录并产生过文件收发记录。');
  files.sort((a, b) => b.sentAt - a.sentAt);

  return {
    accounts,
    files,
    warnings: Array.from(new Set(warnings)),
    scannedAt: Date.now(),
    supported: { wechat: wechatRunning !== false, qq: qqRunning !== false },
  };
}

function downloadSocialFile(id, targetDir) {
  const file = lastScanFiles.get(String(id || ''));
  if (!file) throw new Error('文件元信息已失效，请重新扫描');
  if (!fs.existsSync(file.sourcePath)) throw new Error('客户端文件已不存在，可能已被清理');
  const dir = path.resolve(String(targetDir || ''));
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('目标目录不存在');
  const base = path.basename(file.fileName);
  const ext = path.extname(base);
  const stem = path.basename(base, ext);
  let target = path.join(dir, base);
  let index = 1;
  while (fs.existsSync(target)) {
    target = path.join(dir, `${stem} (${index})${ext}`);
    index += 1;
  }
  fs.copyFileSync(file.sourcePath, target);
  return { name: path.basename(target), path: target, size: file.size };
}

function clearSocialCache() {
  lastScanFiles = new Map();
}

module.exports = {
  detectWechatAccounts,
  detectQqAccounts,
  scanSocialFiles,
  downloadSocialFile,
  clearSocialCache,
};
