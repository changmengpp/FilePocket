import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle, RotateCcw, Sparkles } from 'lucide-react';
import type { Bootstrap, FileFilters, FileItem, Tag } from './types';
import { TitleBar } from './components/TitleBar';
import { Sidebar, type Page, type Scope } from './components/Sidebar';
import { Modal, ConfirmDialog } from './components/Modal';
import { LoadingOverlay } from './components/LoadingOverlay';
import { LogoMark } from './components/Logo';
import { useToast } from './components/Toast';
import { Onboarding } from './views/Onboarding';
import { LibraryView } from './views/LibraryView';
import { RootsView } from './views/RootsView';
import { SocialView } from './views/SocialView';
import { DetailView } from './views/DetailView';
import { TagsView } from './views/TagsView';
import { TrashView } from './views/TrashView';
import { SettingsView } from './views/SettingsView';
import { errorMessage } from './lib/format';
import { applyTypography } from './lib/typography';

function makeFilters(scope: Scope, rootPath: string | null = null): FileFilters {
  return {
    scope,
    query: '',
    type: null,
    category: null,
    tagIds: [],
    tagMode: 'any',
    sort: scope === 'recent' ? 'opened' : 'added',
    direction: 'desc',
    limit: 600,
    rootPath,
  };
}

function resolveTheme(setting: 'light' | 'dark' | 'system'): 'light' | 'dark' {
  if (setting !== 'system') return setting;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [page, setPage] = useState<Page>('library');
  const [scope, setScope] = useState<Scope>('all');
  const [activeRoot, setActiveRoot] = useState<string | null>(null);
  const [filters, setFilters] = useState<FileFilters>(() => makeFilters('all'));
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('kura:view') === 'list' ? 'list' : 'grid'));
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [returnPage, setReturnPage] = useState<Page>('library');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [busyOnboarding, setBusyOnboarding] = useState(false);
  const [aiProgress, setAiProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [expiry, setExpiry] = useState<{ files: FileItem[]; days: number } | null>(null);
  const [folderLoading, setFolderLoading] = useState<{ title: string; path: string } | null>(null);
  const [autoIndexing, setAutoIndexing] = useState(false);
  const [scanProgress, setScanProgress] = useState({ indexed: 0, pending: 0, current: '', rootIndex: 0, rootTotal: 0, total: 0 });
  const [rootRemoval, setRootRemoval] = useState<string | null>(null);
  const [removingRoot, setRemovingRoot] = useState(false);
  const workspaceRef = useRef<HTMLElement>(null);
  const bootRef = useRef<Bootstrap | null>(null);
  const toast = useToast();

  useEffect(() => {
    bootRef.current = boot;
  }, [boot]);

  useEffect(() => {
    if (!boot || !activeRoot) return;
    const exists = (boot.config.libraryRoots || []).some(
      (root) => root.toLowerCase() === activeRoot.toLowerCase()
    );
    if (!exists) {
      setActiveRoot(null);
      setFilters((prev) => ({ ...prev, rootPath: null }));
    }
  }, [boot, activeRoot]);

  const refresh = useCallback(async () => {
    try {
      const next = await window.kura.bootstrap();
      setBoot(next);
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    if (!window.kura) {
      setFatal('无法加载 Electron 预加载桥接。请通过 FilePocket 桌面程序启动，而不是直接在浏览器打开。');
      return;
    }
    refresh()
      .catch((error) => setFatal(errorMessage(error)));
  }, [refresh]);

  useEffect(() => {
    if (!boot) return;
    const apply = () => {
      const resolved = resolveTheme(boot.config.theme);
      setTheme(resolved);
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [boot]);

  useEffect(() => {
    if (!boot) return;
    applyTypography(boot.config.typography);
  }, [boot?.config.typography]);

  useEffect(() => {
    document.documentElement.dataset.hints = boot?.config.ui?.hideHelpText ? 'off' : 'on';
    document.documentElement.dataset.motion = boot?.config.ui?.animations === false ? 'off' : 'on';
  }, [boot?.config.ui?.hideHelpText, boot?.config.ui?.animations]);

  useEffect(() => {
    if (!boot) return;
    setScanProgress((prev) => ({
      indexed: Number.isFinite(boot.status.indexedThisScan) ? boot.status.indexedThisScan : prev.indexed,
      pending: boot.status.pendingContent || 0,
      current: prev.current,
      rootIndex: prev.rootIndex,
      rootTotal: prev.rootTotal,
      total: boot.status.totalFilesThisScan || prev.total,
    }));
    if (boot.config.autoIndex?.initialCompleted) {
      setAutoIndexing(false);
    } else if (boot.status.scanning && (boot.config.libraryRoots || []).length) {
      setAutoIndexing(true);
    }
  }, [boot?.config.autoIndex?.initialCompleted, boot?.status.scanning, boot?.status.indexedThisScan, boot?.status.pendingContent]);


  useEffect(() => {
    if (!boot || !window.kura) return;
    let disposed = false;
    const check = async () => {
      if (!boot.stats.trashCount) return;
      try {
        const result = await window.kura.trash.expired();
        if (disposed || !result.files.length) return;
        const dismissed = localStorage.getItem('kura:expiry-dismissed');
        if (dismissed === new Date().toDateString()) return;
        setExpiry((prev) => prev || { files: result.files, days: result.days });
      } catch {
        // 到期提示失败不应影响主界面；回收站页面仍会显示真实状态。
      }
    };
    check();
    const timer = window.setInterval(check, 6 * 3600 * 1000);
    window.addEventListener('focus', check);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [boot?.config.libraryRoots?.length, boot?.config.trashRetentionDays, boot?.stats.trashCount]);

  useEffect(() => {
    if (!window.kura) return;
    let timer = 0;
    let aiTimer = 0;
    const scheduleRefresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => refresh(), 550);
    };
    const offs = [
      window.kura.on('library:changed', scheduleRefresh),
      window.kura.on('library:status', scheduleRefresh),
      window.kura.on('scan:state', (payload) => {
        const data = payload as { scanning?: boolean; totalFiles?: number; rootTotal?: number };
        if (data?.scanning) {
          const current = bootRef.current;
          if (current && !current.config.autoIndex?.initialCompleted && (current.config.libraryRoots || []).length) {
            setAutoIndexing(true);
          }
          setScanProgress({
            indexed: 0,
            pending: 0,
            current: '',
            rootIndex: 0,
            rootTotal: Number(data?.rootTotal || 0),
            total: Number(data?.totalFiles || 0),
          });
        } else {
          setAutoIndexing(false);
        }
        scheduleRefresh();
      }),
      window.kura.on('scan:progress', (payload) => {
        const data = payload as { indexed?: number; current?: string; pending?: number; rootIndex?: number; rootTotal?: number; totalFiles?: number };
        setScanProgress((prev) => ({
          indexed: Number(data?.indexed || 0),
          pending: Number(data?.pending || prev.pending || 0),
          current: data?.current || prev.current,
          rootIndex: Number(data?.rootIndex || 0),
          rootTotal: Number(data?.rootTotal || prev.rootTotal || 0),
          total: Number(data?.totalFiles || prev.total || 0),
        }));
        scheduleRefresh();
      }),
      window.kura.on('library:error', (payload) => {
        const data = payload as { message?: string };
        toast('资料库监控出错', { tone: 'error', detail: data?.message });
      }),
      window.kura.on('ai:progress', (payload) => {
        setAiProgress(payload as { current: number; total: number; fileName: string });
      }),
      window.kura.on('ai:complete', () => {
        window.clearTimeout(aiTimer);
        aiTimer = window.setTimeout(() => setAiProgress(null), 900);
      }),
      window.kura.on('ai:error', (payload) => {
        const data = payload as { message?: string };
        toast('AI 自动打标失败', { tone: 'error', detail: data?.message });
      }),
      window.kura.on('db:saveError', (payload) => {
        const data = payload as { message?: string };
        toast('数据保存失败', { tone: 'error', detail: data?.message });
      }),
    ];
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(aiTimer);
      offs.forEach((off) => off());
    };
  }, [refresh, toast]);

  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0 });
  }, [page, selectedFileId]);

  useEffect(() => {
    // 防止同一按钮在极短时间内重复触发网络/扫描/保存等重操作。
    // 不同按钮、标签、文件卡片不受影响。
    let lastTarget: Element | null = null;
    let lastAt = 0;
    const onClick = (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest?.(
        'button, [role="switch"], [role="tab"]'
      );
      if (!target) return;
      if (
        target.classList.contains('tag-scroll-button') ||
        target.classList.contains('window-button')
      ) {
        return;
      }
      const now = Date.now();
      if (target === lastTarget && now - lastAt < 300) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      lastTarget = target;
      lastAt = now;
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  const navigate = (next: Page) => {
    if (next === 'roots' && boot) {
      const roots = boot.config.libraryRoots || [];
      const hasActive = activeRoot && roots.some((root) => root.toLowerCase() === activeRoot.toLowerCase());
      if (!hasActive && roots[0]) {
        setActiveRoot(roots[0]);
        setFilters(makeFilters('all', roots[0]));
      }
    }
    setPage(next);
    setSelectedFileId(null);
  };

  const selectRootPage = (root: string | null) => {
    setActiveRoot(root);
    setScope('all');
    setFilters(makeFilters('all', root));
    setSelectedFileId(null);
  };

  const changeScope = (nextScope: Scope) => {
    setScope(nextScope);
    setActiveRoot(null);
    setFilters(makeFilters(nextScope));
    setPage('library');
    setSelectedFileId(null);
  };

  const selectRoot = (root: string | null) => {
    setActiveRoot(root);
    setScope('all');
    setFilters(makeFilters('all', root));
    setPage('library');
    setSelectedFileId(null);
    workspaceRef.current?.scrollTo({ top: 0 });
  };

  const filterByTag = (tag: Tag) => {
    const next = makeFilters('all', activeRoot);
    next.tagIds = [tag.id];
    setFilters(next);
    setScope('all');
    setPage('library');
    setSelectedFileId(null);
  };

  const removeRoot = async () => {
    if (!rootRemoval) return;
    setRemovingRoot(true);
    try {
      const target = rootRemoval;
      const result = await window.kura.library.removeRoot(target);
      setBoot(result.bootstrap);
      if (activeRoot?.toLowerCase() === target.toLowerCase()) {
        const nextRoot = page === 'roots' ? result.bootstrap.config.libraryRoots[0] || null : null;
        setActiveRoot(nextRoot);
        setFilters((prev) => ({ ...prev, rootPath: nextRoot, scope: 'all' }));
        setScope('all');
      }
      toast('文件夹记录已删除', {
        tone: 'success',
        detail: '只移除了该目录的索引记录，原始文件仍保留在原位置。',
      });
      setRootRemoval(null);
    } catch (error) {
      toast('删除文件夹记录失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setRemovingRoot(false);
    }
  };

  const pickRoot = async () => {
    try {
      const chosen = await window.kura.library.chooseRoot();
      if (!chosen) return;
      setFolderLoading({ title: '正在添加资料库文件夹', path: chosen });
      setScanProgress({ indexed: 0, pending: 0, current: chosen, rootIndex: 0, rootTotal: 0, total: 0 });
      const startedAt = Date.now();
      const result = await window.kura.library.addRoot(chosen);
      // 即使目录很小，也保留一段明确的加载反馈，避免“一闪而过”。
      const remaining = 700 - (Date.now() - startedAt);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      setBoot(result.bootstrap);
      toast(result.result.added ? '文件夹已加入总资料库' : '该文件夹已在资料库中', {
        tone: 'success',
        detail: `${chosen} · 本次索引 ${result.result.indexed} 个文件；原文件位置未改变。`,
      });
    } catch (error) {
      toast('添加资料库文件夹失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setFolderLoading(null);
      setBusyOnboarding(false);
    }
  };

  const loadDemo = async () => {
    setBusyOnboarding(true);
    try {
      const result = await window.kura.loadDemo();
      setBoot(result.bootstrap);
      setPage('library');
      setScope('all');
      setFilters(makeFilters('all'));
      toast('示例资料库已就绪', { tone: 'success', detail: `${result.result.files} 份原创示例文档，存放在 FilePocketData/demo-library` });
    } catch (error) {
      toast('载入示例失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusyOnboarding(false);
    }
  };

  const openDetail = (file: FileItem) => {
    setReturnPage(page === 'detail' ? 'library' : page);
    setSelectedFileId(file.id);
    setPage('detail');
  };

  const changeView = (next: 'grid' | 'list') => {
    setView(next);
    localStorage.setItem('kura:view', next);
  };

  const toggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      await window.kura.saveConfig({ theme: next });
      await refresh();
    } catch (error) {
      toast('切换主题失败', { tone: 'error', detail: errorMessage(error) });
    }
  };

  const dismissExpiry = () => {
    localStorage.setItem('kura:expiry-dismissed', new Date().toDateString());
    setExpiry(null);
  };

  const goTrash = () => {
    dismissExpiry();
    navigate('trash');
  };

  const content = useMemo(() => {
    if (!boot) return null;
    if (page === 'roots') {
      return (
        <RootsView
          boot={boot}
          filters={filters}
          setFilters={setFilters}
          view={view}
          onViewChange={changeView}
          onOpenDetail={openDetail}
          onTagClick={filterByTag}
          onRefresh={refresh}
          onPickRoot={pickRoot}
          onOpenSettings={() => navigate('settings')}
          activeRoot={activeRoot}
          onSelectRoot={selectRootPage}
          onRootRemove={setRootRemoval}
        />
      );
    }
    if (page === 'social') {
      return <SocialView />;
    }
    if (page === 'detail' && selectedFileId) {
      return (
        <DetailView
          key={selectedFileId}
          fileId={selectedFileId}
          boot={boot}
          onBack={() => {
            setPage(returnPage === 'detail' ? 'library' : returnPage);
            setSelectedFileId(null);
            refresh();
          }}
          onTagFilter={filterByTag}
          onRefresh={refresh}
          onDeleted={() => {
            setPage('library');
            setSelectedFileId(null);
          }}
          onOpenSettings={() => navigate('settings')}
        />
      );
    }
    if (page === 'trash') return <TrashView boot={boot} onRefresh={refresh} />;
    if (page === 'tags') {
      return (
        <TagsView
          boot={boot}
          onRefresh={refresh}
          onFilterTag={filterByTag}
          onOpenSettings={() => navigate('settings')}
        />
      );
    }
    if (page === 'settings') {
      return <SettingsView boot={boot} onRefresh={refresh} onPickRoot={pickRoot} onLoadDemo={loadDemo} />;
    }
    return (
      <LibraryView
        boot={boot}
        filters={filters}
        setFilters={setFilters}
        view={view}
        onViewChange={changeView}
        onOpenDetail={openDetail}
        onTagClick={filterByTag}
        onRefresh={refresh}
        onPickRoot={pickRoot}
        onOpenSettings={() => navigate('settings')}
        activeRoot={activeRoot}
      />
    );
  }, [boot, page, selectedFileId, filters, view, returnPage, refresh, theme, activeRoot]);

  if (fatal) {
    return (
      <div className="app-frame">
        <TitleBar theme={theme} onToggleTheme={() => {}} />
        <div className="fatal-screen">
          <LogoMark size={46} />
          <h1>FilePocket 启动失败</h1>
          <p>{fatal}</p>
          <button type="button" className="button primary" onClick={() => window.location.reload()}>
            <RotateCcw size={15} /> 重新加载
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-frame">
      <TitleBar theme={theme} onToggleTheme={toggleTheme} />
      {!boot ? (
        <div className="splash-screen">
          <LogoMark size={50} />
          <h1>File<span>Pocket</span></h1>
          <p>正在打开本地资料库…</p>
          <span className="splash-loader"><i /></span>
        </div>
      ) : !(boot.config.libraryRoots || []).length ? (
        <Onboarding
          busy={busyOnboarding}
          onPickRoot={pickRoot}
          onLoadDemo={loadDemo}
        />
      ) : (
        <div className="app-body">
          <Sidebar
            boot={boot}
            page={page}
            scope={scope}
            activeRoot={activeRoot}
            onNavigate={navigate}
            onScope={changeScope}
            onRootSelect={selectRoot}
            onRootRemove={setRootRemoval}
            onTagClick={filterByTag}
            onPickRoot={pickRoot}
          />
          <main className="workspace" ref={workspaceRef}>
            {content}
          </main>
        </div>
      )}

      <LoadingOverlay
        open={Boolean(boot && (folderLoading || autoIndexing))}
        mode={folderLoading ? 'folder' : 'initial'}
        title={folderLoading?.title || '正在建立总资料库索引'}
        subtitle={
          folderLoading
            ? `正在索引 ${folderLoading.path}，完成后会把文件追加到同一个总资料库；期间可以继续操作。`
            : '首次启动只扫描「下载 / 图片 / 音乐 / 视频」的根层文件，跳过桌面和子文件夹；只建立索引，不移动或修改原文件。'
        }
        indexed={Math.max(scanProgress.indexed, boot?.status.indexedThisScan || 0)}
        pending={scanProgress.pending || boot?.status.pendingContent || 0}
        current={scanProgress.current || (autoIndexing ? '正在扫描用户文件夹…' : '')}
        rootIndex={scanProgress.rootIndex}
        rootTotal={scanProgress.rootTotal}
        total={scanProgress.total}
      />

      {aiProgress ? (
        <div className="ai-floating">
          <span className="ai-orb on"><Sparkles size={15} /></span>
          <div>
            <strong>AI 正在阅读文档</strong>
            <span>{aiProgress.fileName || '准备中…'}</span>
            <div className="ai-progress-track">
              <i style={{ width: `${Math.round((aiProgress.current / Math.max(1, aiProgress.total)) * 100)}%` }} />
            </div>
          </div>
          <em>{aiProgress.current}/{aiProgress.total}</em>
        </div>
      ) : null}

      {expiry ? (
        <Modal
          title={`回收站有 ${expiry.files.length} 个到期项`}
          subtitle={`内部回收站保留 ${expiry.days} 天。FilePocket 不会自动删除任何文件，需要你确认。`}
          onClose={dismissExpiry}
          width={540}
          footer={
            <>
              <button type="button" className="button ghost" onClick={dismissExpiry}>
                稍后处理
              </button>
              <button type="button" className="button primary" onClick={goTrash}>
                前往回收站确认
              </button>
            </>
          }
        >
          <div className="expiry-summary">
            <span className="expiry-icon"><LoaderCircle size={20} /></span>
            <p>
              这些文档的软删除时间已超过保留期。请在回收站中逐项选择「仅移除索引」或「永久删除文件」，
              或继续保留。
            </p>
          </div>
          <div className="expired-mini-list">
            {expiry.files.slice(0, 5).map((file) => (
              <div key={file.id}>
                <span>{file.name}</span>
                <em>已到期</em>
              </div>
            ))}
            {expiry.files.length > 5 ? <p>还有 {expiry.files.length - 5} 项…</p> : null}
          </div>
        </Modal>
      ) : null}

      {rootRemoval ? (
        <ConfirmDialog
          title="删除这条文件夹记录？"
          danger
          busy={removingRoot}
          confirmLabel="删除文件夹记录"
          description={
            <div className="root-remove-confirm">
              <p className="root-remove-path">{rootRemoval}</p>
              <p>
                只会从总资料库移除这个文件夹的索引记录，<strong>不会移动、删除或修改原始文件</strong>。
                其他文件夹的索引会完整保留；重新添加同一文件夹可以恢复索引。
              </p>
            </div>
          }
          onCancel={() => setRootRemoval(null)}
          onConfirm={removeRoot}
        />
      ) : null}
    </div>
  );
}
