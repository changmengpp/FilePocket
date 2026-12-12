export type TagCategory = '主题' | '技术' | '学科' | '项目' | '状态' | '来源' | '自定义' | string;

export interface Tag {
  id: string;
  name: string;
  color: string;
  category: TagCategory;
  description: string;
  source: 'user' | 'heuristic' | 'ai' | 'curated' | string;
  usage?: number;
  createdAt?: number;
}

export interface FileItem {
  id: string;
  path: string;
  name: string;
  ext: string;
  category: string;
  actualCategory: string;
  categoryOverride: string | null;
  size: number;
  mtime: number;
  addedAt: number;
  openedAt: number | null;
  favorite: boolean;
  missing: boolean;
  trashState: 'active' | 'trashed' | 'system';
  deletedAt: number | null;
  aiTaggedAt: number | null;
  aiSummary: string;
  aiSummaryAt: number | null;
  anomalyKind: '' | 'empty' | 'garbled' | string;
  anomalyReason: string;
  contentLength: number;
  isLongContent: boolean;
  isOversize: boolean;
  relativePath: string;
  rootPath: string;
  summary: string;
  hasContent: boolean;
  contentPreview: string;
  tags: Tag[];
}

export interface FileDetail extends FileItem {
  contentText: string;
}

export interface Stats {
  totalFiles: number;
  totalSize: number;
  trashCount: number;
  missingCount: number;
  addedToday: number;
  tagCount: number;
  taggedFiles: number;
  exts: { ext: string; count: number }[];
  categories: { category: string; count: number }[];
}

export interface AiConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  autoTagOnImport: boolean;
  promptLanguage: 'zh' | 'en';
}

export interface TypographyConfig {
  globalScale: number;
  sections: {
    sidebar: number;
    library: number;
    tags: number;
    detail: number;
    settings: number;
  };
}

export interface AppConfig {
  version: number;
  libraryRoots: string[];
  libraryRoot: string;
  watchPath: string;
  autoIndex: {
    rulesVersion: number;
    initialCompleted: boolean;
    completedAt: number | null;
    autoRoots: string[];
    shallowRoots: string[];
  };
  watch: { enabled: boolean; usePolling: boolean; debounceMs: number };
  ignoredDirs: string[];
  skipHidden: boolean;
  trashRetentionDays: number;
  theme: 'light' | 'dark' | 'system';
  defaultView: 'grid' | 'list';
  ui: {
    hideHelpText: boolean;
    closeBehavior: 'ask' | 'tray' | 'quit';
    animations: boolean;
  };
  ai: AiConfig;
  typography: TypographyConfig;
  preview: { maxFileSizeMB: number; maxTextChars: number };
  scan: { maxContentFileSizeMB: number; contentConcurrency: number };
}

export interface LibraryStatus {
  root: string;
  roots: string[];
  autoRoots: string[];
  shallowRoots?: string[];
  initialIndexCompleted: boolean;
  watchPath: string;
  watchEnabled: boolean;
  watching: boolean;
  scanning: boolean;
  indexedThisScan: number;
  totalFilesThisScan?: number | null;
  pendingContent: number;
  lastScanAt: number | null;
  lastError: string | null;
}

export interface Activity {
  id: number;
  type: string;
  file_id: string | null;
  detail: string | null;
  created_at: number;
}

export interface Bootstrap {
  config: AppConfig;
  stats: Stats;
  tags: Tag[];
  status: LibraryStatus;
  activity: Activity[];
  paths: { dataDir: string; configPath: string; databasePath: string };
  version: string;
  platform: string;
}

export interface FileFilters {
  scope: 'all' | 'recent' | 'favorites';
  query: string;
  type: string | null;
  category: string | null;
  tagIds: string[];
  tagMode: 'any' | 'all';
  sort: 'added' | 'opened' | 'modified' | 'name' | 'size';
  direction: 'asc' | 'desc';
  limit?: number;
  rootPath?: string | null;
}

export type PreviewPayload =
  | { kind: 'pdf'; url: string; ext: string }
  | { kind: 'image'; url: string; ext: string }
  | { kind: 'media'; url: string; ext: string; mime: string }
  | { kind: 'html'; html: string; warnings: string[] }
  | { kind: 'sheet'; sheets: { name: string; rows: (string | number | boolean)[][]; columns: number; truncated: boolean }[]; workbookName?: string }
  | { kind: 'slides'; slides: { index: number; title: string; lines: string[]; images: { src: string; alt: string }[] }[]; slideCount: number }
  | { kind: 'text'; text: string; ext: string; language: string }
  | { kind: 'markdown'; text: string; ext: string; language: string }
  | { kind: 'unsupported' | 'missing' | 'too-large' | 'error'; message: string };

export interface SocialAccount {
  id: string;
  platform: 'wechat' | 'qq';
  name: string;
  running: boolean;
}

export interface SocialFile {
  id: string;
  platform: 'wechat' | 'qq';
  accountId: string;
  accountName: string;
  fileName: string;
  ext: string;
  size: number;
  sentAt: number;
  sender: string;
  conversationId: string;
  conversationName: string;
  conversationType: 'group' | 'private' | 'unknown';
}

export interface SocialScanResult {
  accounts: SocialAccount[];
  files: SocialFile[];
  warnings: string[];
  scannedAt: number;
  supported: { wechat: boolean; qq: boolean };
}

export interface KuraApi {
  bootstrap: () => Promise<Bootstrap>;
  saveConfig: (patch: Partial<AppConfig>) => Promise<{ config: AppConfig; status: LibraryStatus }>;
  openDataDir: () => Promise<{ ok: boolean; error?: string }>;
  openConfigFile: () => Promise<{ ok: boolean; error?: string }>;
  openExternal: (url: string) => Promise<boolean>;
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<boolean>;
  windowState: () => Promise<{ maximized: boolean }>;
  library: {
    status: () => Promise<LibraryStatus>;
    chooseRoot: () => Promise<string | null>;
    addRoot: (rootPath: string) => Promise<{
      result: { indexed: number; roots: string[]; durationMs: number; added: boolean; status: LibraryStatus };
      bootstrap: Bootstrap;
    }>;
    removeRoot: (rootPath: string) => Promise<{
      result: { removed: boolean; root: string; roots: string[]; marked: number; status: LibraryStatus };
      bootstrap: Bootstrap;
    }>;
    pickRoot: () => Promise<{ status: LibraryStatus; bootstrap: Bootstrap } | null>;
    rescan: () => Promise<{ result: { indexed: number; roots: string[]; durationMs: number }; bootstrap: Bootstrap }>;
    restartWatch: () => Promise<LibraryStatus>;
    openRoot: (rootPath?: string) => Promise<{ ok: boolean; error?: string }>;
  };
  files: {
    list: (options: FileFilters) => Promise<{ files: FileItem[]; count: number }>;
    get: (id: string) => Promise<FileDetail>;
    preview: (id: string) => Promise<PreviewPayload>;
    bytes: (id: string) => Promise<Uint8Array>;
    open: (id: string) => Promise<{ openedAt: number }>;
    reveal: (id: string) => Promise<boolean>;
    favorite: (id: string, favorite: boolean) => Promise<FileDetail>;
    category: (id: string, category: string | null) => Promise<FileDetail>;
    updateTags: (id: string, tagIds: string[]) => Promise<Tag[]>;
    softDelete: (ids: string[]) => Promise<{ count: number }>;
    restore: (ids: string[]) => Promise<{ count: number }>;
    systemTrash: (ids: string[]) => Promise<{ moved: string[]; failed: { id: string; name: string; message: string }[] }>;
    purgeIndex: (ids: string[]) => Promise<{ removed: number }>;
    deletePermanent: (ids: string[]) => Promise<{ deleted: string[]; failed: { id: string; name: string; message: string }[] }>;
    archive: (ids: string[]) => Promise<{ canceled: boolean; path?: string; count?: number; bytes?: number }>;
  };
  trash: {
    list: () => Promise<FileItem[]>;
    expired: () => Promise<{ days: number; cutoff: number; files: FileItem[] }>;
  };
  tags: {
    list: () => Promise<Tag[]>;
    create: (payload: { name: string; color: string; category: string; description?: string }) => Promise<Tag>;
    update: (id: string, patch: Partial<Tag>) => Promise<Tag>;
    delete: (id: string) => Promise<boolean>;
    apply: (payload: { fileIds: string[]; tagIds: string[]; mode: 'add' | 'remove' }) => Promise<{
      count: number;
      mode: 'add' | 'remove';
      files: number;
      tags: number;
    }>;
    merge: (payload: {
      canonicalName: string;
      aliasIds: string[];
      color?: string;
      category?: string;
    }) => Promise<{ canonical: Tag; affectedFiles: number; merged: number }>;
  };
  ai: {
    test: (draft?: Partial<AiConfig>) => Promise<{ ok: boolean; latencyMs: number; model: string; sampleTags: string[] }>;
    tagFile: (id: string) => Promise<{
      fileId: string;
      skipped?: boolean;
      kind?: string;
      reason?: string;
      tags: Tag[];
      aiTags?: string[];
      summary?: string;
      latencyMs?: number;
      usage?: unknown;
    }>;
    tagFiles: (ids: string[]) => Promise<{
      succeeded: number;
      failed: { fileId: string; name: string; message: string }[];
      skipped: { fileId: string; name: string; reason: string }[];
      total: number;
    }>;
    ask: (payload: {
      fileId: string;
      question: string;
      history?: { role: 'user' | 'assistant'; content: string }[];
    }) => Promise<{ answer: string; latencyMs: number; model: string; usage?: unknown }>;
    summarize: (fileId: string) => Promise<{
      summary: string;
      latencyMs: number;
      usage?: unknown;
      hasContent: boolean;
      contentLength: number;
    }>;
    suggestTagMerges: () => Promise<{
      suggestions: { canonical: string; aliases: string[]; reason: string }[];
      latencyMs: number;
      usage?: unknown;
    }>;
  };
  stats: () => Promise<Stats>;
  social: {
    scan: () => Promise<SocialScanResult>;
    exclude: (id: string) => Promise<{ ok: boolean }>;
    download: (id: string) => Promise<{ canceled: boolean; name?: string; path?: string; size?: number }>;
    clear: () => Promise<{ ok: boolean }>;
  };
  loadDemo: () => Promise<{ result: { root: string; files: number }; bootstrap: Bootstrap }>;
  on: (channel: string, callback: (payload: unknown) => void) => () => void;
}

declare global {
  interface Window {
    kura: KuraApi;
  }
}
