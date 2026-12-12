/**
 * KuraDocs 主进程入口。
 * 负责：窗口、便携数据目录、SQLite、资料库监控、预览协议与 IPC。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, protocol, shell, session, Tray } = require('electron');

const { FilePocketDatabase } = require('./db.cjs');
const { ConfigStore, resolveDataDir } = require('./config.cjs');
const { LibraryService } = require('./indexer.cjs');
const { registerIpc } = require('./ipc.cjs');
const { mimeFor } = require('./preview.cjs');
const { loadDemoLibrary } = require('./demo.cjs');
const { ensureInitialLibrary, markInitialLibraryComplete } = require('./autoIndex.cjs');

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kura',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false },
  },
]);

app.setName('FilePocket');
if (process.platform === 'win32') app.setAppUserModelId('io.filepocket.app');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let closePromptOpen = false;
let db = null;
let configStore = null;
let library = null;
let dataDir = null;

function getWindow() {
  return mainWindow;
}

const ICON_PATH = path.join(__dirname, 'assets', 'icon.ico');

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray || !fs.existsSync(ICON_PATH)) return;
  try {
    tray = new Tray(ICON_PATH);
    tray.setToolTip('FilePocket');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: '打开主界面',
          click: () => showMainWindow(),
        },
        { type: 'separator' },
        {
          label: '退出 FilePocket',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
  } catch (error) {
    tray = null;
    console.error('[tray] 创建托盘失败', error);
  }
}

function registerFileProtocol() {
  protocol.handle('kura', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host !== 'file') return new Response('Not found', { status: 404 });
      const id = decodeURIComponent(url.pathname.replace(/^\//, ''));
      const row = db.getFile(id);
      if (!row || !fs.existsSync(row.path)) return new Response('Not found', { status: 404 });
      const stat = fs.statSync(row.path);
      const total = stat.size;
      const contentType = mimeFor(row.ext);
      const range = request.headers.get('range');
      const baseHeaders = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      };
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
        if (match) {
          let start = match[1] ? Number(match[1]) : 0;
          let end = match[2] ? Number(match[2]) : total - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
            return new Response('Range not satisfiable', {
              status: 416,
              headers: { 'Content-Range': `bytes */${total}` },
            });
          }
          end = Math.min(end, total - 1);
          const chunk = fs.readFileSync(row.path).subarray(start, end + 1);
          return new Response(chunk, {
            status: 206,
            headers: {
              ...baseHeaders,
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Content-Length': String(end - start + 1),
            },
          });
        }
      }
      const buffer = fs.readFileSync(row.path);
      return new Response(buffer, {
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': String(total) },
      });
    } catch (error) {
      console.error('[protocol] 读取文件失败', error);
      return new Response('Error', { status: 500 });
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#f3efe6',
    title: 'FilePocket',
    ...(fs.existsSync(ICON_PATH) ? { icon: ICON_PATH } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: isDev || !app.isPackaged,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false));
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    if (!tray) {
      isQuitting = true;
      return;
    }
    const behavior = configStore?.get()?.ui?.closeBehavior || 'ask';
    if (behavior === 'tray') {
      event.preventDefault();
      mainWindow?.hide();
      return;
    }
    if (behavior === 'quit') {
      isQuitting = true;
      return;
    }
    event.preventDefault();
    if (closePromptOpen) return;
    closePromptOpen = true;
    dialog
      .showMessageBox(mainWindow, {
        type: 'question',
        title: 'FilePocket',
        message: '关闭 FilePocket 时如何处理？',
        detail: '选择后会保存为默认行为，可在「设置 → 外观」中随时修改。',
        buttons: ['最小化到托盘', '直接退出程序'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      .then(({ response }) => {
        closePromptOpen = false;
        const nextBehavior = response === 1 ? 'quit' : 'tray';
        try {
          configStore.save({ ui: { closeBehavior: nextBehavior } });
        } catch {
          dialog.showErrorBox('关闭设置未保存', '无法写入配置，请检查 FilePocketData 目录权限。');
        }
        if (response === 1) {
          isQuitting = true;
          mainWindow?.close();
        } else {
          mainWindow?.hide();
        }
      })
      .catch(() => {
        closePromptOpen = false;
      });
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (!app.isPackaged) {
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      console.log(`[renderer:${level}] ${message}`);
    });
  }
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL() || '';
    const allowed = isDev ? url.startsWith(process.env.VITE_DEV_SERVER_URL) : url.startsWith('file://');
    if (!allowed && url !== current) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  if (process.env.KURA_SCREENSHOT_PATH) {
    mainWindow.webContents.once('did-finish-load', () => {
      const capture = async () => {
        try {
          const delay = Number(process.env.KURA_SCREENSHOT_DELAY || 4500);
          await new Promise((resolve) => setTimeout(resolve, delay));
          const target = process.env.KURA_SCREENSHOT_TARGET;
          if (target === 'detail') {
            await mainWindow.webContents.executeJavaScript(
              "document.querySelector('[data-file-card]')?.click(); true;"
            );
            await new Promise((resolve) => setTimeout(resolve, 1800));
          } else if (target === 'tags') {
            await mainWindow.webContents.executeJavaScript(
              "document.querySelector('[data-nav=\"tags\"]')?.click(); true;"
            );
            await new Promise((resolve) => setTimeout(resolve, 900));
          } else if (target === 'trash') {
            await mainWindow.webContents.executeJavaScript(
              "document.querySelector('[data-nav=\"trash\"]')?.click(); true;"
            );
            await new Promise((resolve) => setTimeout(resolve, 900));
          } else if (target === 'settings') {
            await mainWindow.webContents.executeJavaScript(
              "document.querySelector('[data-nav=\"settings\"]')?.click(); true;"
            );
            await new Promise((resolve) => setTimeout(resolve, 900));
          } else if (process.env.KURA_SCREENSHOT_SEARCH_TEXT) {
            const needle = JSON.stringify(process.env.KURA_SCREENSHOT_SEARCH_TEXT);
            await mainWindow.webContents.executeJavaScript(
              `(() => { const cards = [...document.querySelectorAll('[data-file-card]')]; const card = cards.find((item) => item.textContent?.includes(${needle})); card?.click(); return Boolean(card); })()`
            );
            await new Promise((resolve) => setTimeout(resolve, 4200));
          } else if (process.env.KURA_SCREENSHOT_CLICK_TAG) {
            const needle = JSON.stringify(process.env.KURA_SCREENSHOT_CLICK_TAG);
            await mainWindow.webContents.executeJavaScript(
              `(() => { const tags = [...document.querySelectorAll('[data-tag-id]')]; const tag = tags.find((item) => item.textContent?.includes(${needle})); tag?.click(); return Boolean(tag); })()`
            );
            await new Promise((resolve) => setTimeout(resolve, 2200));
          }
          if (process.env.KURA_SCREENSHOT_SCROLL_Y) {
            await mainWindow.webContents.executeJavaScript(
              `document.querySelector('.workspace')?.scrollTo(0, ${Number(process.env.KURA_SCREENSHOT_SCROLL_Y) || 0}); true;`
            );
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
          if (process.env.KURA_SCREENSHOT_JS) {
            await mainWindow.webContents.executeJavaScript(process.env.KURA_SCREENSHOT_JS);
            await new Promise((resolve) => setTimeout(resolve, 1200));
          }
          const image = await mainWindow.webContents.capturePage();
          fs.mkdirSync(path.dirname(process.env.KURA_SCREENSHOT_PATH), { recursive: true });
          fs.writeFileSync(process.env.KURA_SCREENSHOT_PATH, image.toPNG());
          if (process.env.KURA_SCREENSHOT_DEBUG) {
            const debug = await mainWindow.webContents.executeJavaScript(`(() => {
              const canvas = document.querySelector('.pdf-stage canvas');
              const stage = document.querySelector('.pdf-stage');
              let nonWhite = 0;
              if (canvas) {
                try {
                  const ctx = canvas.getContext('2d');
                  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                  for (let i = 0; i < data.length; i += 40) {
                    if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) nonWhite += 1;
                  }
                } catch (error) {}
              }
              return {
                canvas: canvas ? { width: canvas.width, height: canvas.height, cssWidth: canvas.style.width, cssHeight: canvas.style.height, nonWhite } : null,
                stage: stage ? { width: stage.clientWidth, height: stage.clientHeight } : null,
                error: document.querySelector('.preview-state')?.textContent || '',
                bodyText: document.body.innerText.slice(0, 300),
              };
            })()`);
            fs.writeFileSync(`${process.env.KURA_SCREENSHOT_PATH}.json`, JSON.stringify(debug, null, 2), 'utf8');
          }
          console.log('[screenshot] saved', process.env.KURA_SCREENSHOT_PATH);
        } catch (error) {
          console.error('[screenshot] failed', error);
        } finally {
          if (process.env.KURA_SCREENSHOT_QUIT !== '0') app.quit();
        }
      };
      capture();
    });
  }
}

async function bootstrap() {
  Menu.setApplicationMenu(null);
  dataDir = resolveDataDir(app);
  configStore = new ConfigStore(dataDir);
  db = await FilePocketDatabase.open(path.join(dataDir, 'kuradocs.db'));
  db.setSaveErrorHandler((error) => {
    const message = `数据库保存失败：${error?.message || error}\n请检查 FilePocketData 目录权限或磁盘空间。标签/索引修改可能尚未写入磁盘。`;
    if (mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow, {
        type: 'error',
        title: 'FilePocket 保存失败',
        message: '数据库保存失败',
        detail: message,
        buttons: ['知道了'],
        noLink: true,
      }).catch(() => {});
      mainWindow.webContents.send('db:saveError', { message });
    } else {
      dialog.showErrorBox('FilePocket 保存失败', message);
    }
  });

  library = new LibraryService({
    db,
    configStore,
    dataDir,
    emit: (channel, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
    },
  });

  registerIpc({ db, configStore, library, dataDir, getWindow });
  registerFileProtocol();

  // 首次启动只建立「下载 / 图片 / 音乐 / 视频」的浅层总索引；
  // 旧版本的整个用户目录/全盘自动根会在 ensureInitialLibrary 中迁移掉。
  // 开发截图模式跳过自动扫描，避免把开发机全部文件加入测试库。
  let initialLibrary = { initialized: false, roots: [] };
  if (process.env.KURA_AUTO_DEMO !== '1') {
    initialLibrary = ensureInitialLibrary(configStore);
    // 立刻隐藏旧版误扫的整个用户目录/桌面索引，不必等待下一次扫描完成。
    for (const legacyRoot of initialLibrary.removedLegacy || []) {
      try {
        db.markMissingForRoot(legacyRoot, configStore.get().libraryRoots || []);
      } catch (error) {
        console.warn('[library] 旧自动索引清理失败', error.message);
      }
    }
  }

  // 仅用于开发截图/演示环境，普通用户不会触发。
  if (process.env.KURA_AUTO_DEMO === '1' && !(configStore.get().libraryRoots || []).length) {
    try {
      await loadDemoLibrary({ app, db, library, configStore, dataDir });
      library.started = true;
    } catch (error) {
      console.error('[demo] 加载失败', error);
    }
  }

  createWindow();
  createTray();

  // 窗口先出现，扫描在后台推进；大目录也不会卡住首屏。
  library
    .start()
    .then(() => {
      const current = configStore.get();
      const needsCompletion =
        !current.autoIndex?.initialCompleted && (current.libraryRoots || []).length > 0;
      if (initialLibrary.initialized || needsCompletion) {
        markInitialLibraryComplete(configStore);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('library:status', library.getStatus());
        }
      }
    })
    .catch((error) => {
      console.error('[library] 启动失败', error);
      if (mainWindow) mainWindow.webContents.send('library:error', { message: error.message });
    });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  try {
    await bootstrap();
  } catch (error) {
    console.error('[app] 初始化失败', error);
    dialog.showErrorBox(
      'FilePocket 启动失败',
      String(error?.message || error || '未知错误')
    );
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('activate', () => {
  showMainWindow();
});

app.on('window-all-closed', () => {
  if (!tray || isQuitting) app.quit();
});

app.on('will-quit', () => {
  try {
    if (tray) {
      tray.destroy();
      tray = null;
    }
    if (library) library.stop().catch(() => {});
    if (db) {
      db.flush();
      db.close();
    }
  } catch (error) {
    console.error('[app] 退出清理失败', error);
  }
});
