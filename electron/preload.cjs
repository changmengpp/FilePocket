/**
 * Preload：只暴露白名单能力。
 * 渲染进程没有 Node.js / fs / child_process 权限。
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const EVENT_CHANNELS = new Set([
  'library:changed',
  'library:status',
  'library:error',
  'scan:state',
  'scan:progress',
  'ai:progress',
  'ai:complete',
  'ai:error',
  'window:maximized',
]);

function subscribe(channel, callback) {
  if (!EVENT_CHANNELS.has(channel) || typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  saveConfig: (patch) => ipcRenderer.invoke('app:saveConfig', patch),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  openConfigFile: () => ipcRenderer.invoke('app:openConfigFile'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  windowControl: (action) => ipcRenderer.invoke('app:windowControl', action),
  windowState: () => ipcRenderer.invoke('app:windowState'),

  library: {
    status: () => ipcRenderer.invoke('library:status'),
    chooseRoot: () => ipcRenderer.invoke('library:chooseRoot'),
    addRoot: (rootPath) => ipcRenderer.invoke('library:addRoot', rootPath),
    removeRoot: (rootPath) => ipcRenderer.invoke('library:removeRoot', rootPath),
    pickRoot: () => ipcRenderer.invoke('library:pickRoot'),
    rescan: () => ipcRenderer.invoke('library:rescan'),
    restartWatch: () => ipcRenderer.invoke('library:restartWatch'),
    openRoot: (rootPath) => ipcRenderer.invoke('library:openRoot', rootPath),
  },

  files: {
    list: (options) => ipcRenderer.invoke('files:list', options),
    get: (id) => ipcRenderer.invoke('files:get', id),
    preview: (id) => ipcRenderer.invoke('files:preview', id),
    bytes: (id) => ipcRenderer.invoke('files:bytes', id),
    open: (id) => ipcRenderer.invoke('files:open', id),
    reveal: (id) => ipcRenderer.invoke('files:reveal', id),
    favorite: (id, favorite) => ipcRenderer.invoke('files:favorite', id, favorite),
    category: (id, category) => ipcRenderer.invoke('files:category', id, category),
    updateTags: (id, tagIds) => ipcRenderer.invoke('files:updateTags', id, tagIds),
    softDelete: (ids) => ipcRenderer.invoke('files:softDelete', ids),
    restore: (ids) => ipcRenderer.invoke('files:restore', ids),
    systemTrash: (ids) => ipcRenderer.invoke('files:systemTrash', ids),
    purgeIndex: (ids) => ipcRenderer.invoke('files:purgeIndex', ids),
    deletePermanent: (ids) => ipcRenderer.invoke('files:deletePermanent', ids),
    archive: (ids) => ipcRenderer.invoke('files:archive', ids),
  },

  trash: {
    list: () => ipcRenderer.invoke('trash:list'),
    expired: () => ipcRenderer.invoke('trash:expired'),
  },

  tags: {
    list: () => ipcRenderer.invoke('tags:list'),
    create: (payload) => ipcRenderer.invoke('tags:create', payload),
    update: (id, patch) => ipcRenderer.invoke('tags:update', id, patch),
    delete: (id) => ipcRenderer.invoke('tags:delete', id),
    merge: (payload) => ipcRenderer.invoke('tags:merge', payload),
    apply: (payload) => ipcRenderer.invoke('tags:apply', payload),
  },

  ai: {
    test: (draft) => ipcRenderer.invoke('ai:test', draft),
    tagFile: (id) => ipcRenderer.invoke('ai:tagFile', id),
    tagFiles: (ids) => ipcRenderer.invoke('ai:tagFiles', ids),
    ask: (payload) => ipcRenderer.invoke('ai:ask', payload),
    summarize: (id) => ipcRenderer.invoke('ai:summarize', id),
    suggestTagMerges: () => ipcRenderer.invoke('ai:suggestTagMerges'),
  },

  stats: () => ipcRenderer.invoke('stats:get'),
  social: {
    scan: () => ipcRenderer.invoke('social:scan'),
    exclude: (id) => ipcRenderer.invoke('social:exclude', id),
    download: (id) => ipcRenderer.invoke('social:download', id),
    clear: () => ipcRenderer.invoke('social:clear'),
  },
  loadDemo: () => ipcRenderer.invoke('demo:load'),
  on: subscribe,
};

contextBridge.exposeInMainWorld('kura', api);
