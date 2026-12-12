import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock3,
  CloudDownload,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LibraryBig,
  Settings2,
  Sparkles,
  Star,
  Tags,
  Trash2,
  WandSparkles,
  X,
} from 'lucide-react';
import type { Bootstrap, Tag } from '../types';
import { formatBytes } from '../lib/format';

export type Page = 'library' | 'roots' | 'social' | 'trash' | 'tags' | 'settings' | 'detail';
export type Scope = 'all' | 'recent' | 'favorites';

interface SidebarProps {
  boot: Bootstrap;
  page: Page;
  scope: Scope;
  activeRoot: string | null;
  onNavigate: (page: Page) => void;
  onScope: (scope: Scope) => void;
  onRootSelect: (root: string | null) => void;
  onRootRemove: (root: string) => void;
  onTagClick: (tag: Tag) => void;
  onPickRoot: () => void;
}

export function Sidebar({
  boot,
  page,
  scope,
  activeRoot,
  onNavigate,
  onScope,
  onRootSelect,
  onRootRemove,
  onTagClick,
  onPickRoot,
}: SidebarProps) {
  const roots = boot.config.libraryRoots || [];
  const autoRoots = new Set((boot.config.autoIndex?.autoRoots || []).map((root) => root.toLowerCase()));
  const rootName = activeRoot
    ? activeRoot.split(/[\\/]/).filter(Boolean).pop() || activeRoot
    : roots.length
      ? '全部文档'
      : '未添加文件夹';
  const quickTags = boot.tags.filter((tag) => (tag.usage || 0) > 0).slice(0, 6);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <section className={`root-card ${page === 'roots' ? 'roots-active' : ''}`} ref={menuRef}>
          <div className="root-head">
            <span className={`status-dot ${boot.status.watching ? 'live' : boot.status.lastError ? 'error' : ''}`} />
            <button type="button" className="root-label" onClick={() => onNavigate('roots')} title="打开总资料库管理页">
              总资料库
            </button>
            <button type="button" className="root-change" onClick={onPickRoot} title="添加一个文件夹到总资料库">
              添加
            </button>
          </div>
          <button
            type="button"
            className={`root-name ${menuOpen ? 'open' : ''}`}
            onClick={() => setMenuOpen((value) => !value)}
            aria-expanded={menuOpen}
            title={activeRoot || roots.join('\n') || '尚未添加资料库文件夹'}
          >
            <FolderOpen size={15} />
            <strong>{rootName}</strong>
            {roots.length > 1 ? <em>{roots.length}</em> : null}
            <ChevronDown size={14} className="root-chevron" />
          </button>
          <p>{boot.stats.totalFiles.toLocaleString()} 个文件 · {formatBytes(boot.stats.totalSize)}</p>
          {boot.status.scanning ? (
            <div className="root-scanning">
              <span className="spinner tiny" /> 正在索引 {boot.status.indexedThisScan}
            </div>
          ) : null}

          {menuOpen ? (
            <div className="root-menu" onMouseDown={(event) => event.stopPropagation()}>
              <div className="root-menu-head">
                <span>切换文件夹</span>
                <button type="button" onClick={onPickRoot} title="添加文件夹">
                  <FolderPlus size={13} /> 添加
                </button>
              </div>
              <button
                type="button"
                className={`root-menu-item ${!activeRoot ? 'active' : ''}`}
                onClick={() => {
                  onRootSelect(null);
                  setMenuOpen(false);
                }}
              >
                <LibraryBig size={15} />
                <span>全部文档</span>
                <em>{boot.stats.totalFiles}</em>
                {!activeRoot ? <Check size={13} /> : null}
              </button>
              <div className="root-menu-label">已添加文件夹 · {roots.length}</div>
              {roots.map((root) => {
                const isActive = activeRoot?.toLowerCase() === root.toLowerCase();
                const isAuto = autoRoots.has(root.toLowerCase());
                const name = root.split(/[\\/]/).filter(Boolean).pop() || root;
                return (
                  <div className={`root-menu-row ${isActive ? 'active' : ''}`} key={root}>
                    <button
                      type="button"
                      className="root-menu-main"
                      onClick={() => {
                        onRootSelect(root);
                        setMenuOpen(false);
                      }}
              title={root}
                    >
                      <FolderOpen size={14} />
                      <span>
                        <strong>{name}</strong>
                        <small>{root}</small>
                      </span>
                      {isAuto ? <em className="root-auto">自动</em> : null}
                      {isActive ? <Check size={13} /> : null}
                    </button>
                    <button
                      type="button"
                      className="root-menu-remove"
                      title="删除这条文件夹记录（原文件不动）"
                      onClick={() => onRootRemove(root)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
              {!roots.length ? <p className="root-menu-empty">还没有添加文件夹。</p> : null}
              <p className="root-menu-note">切换文件夹只改变当前视图，其他文件夹的索引仍然保留；删除只移除文件夹记录与该目录的索引项。</p>
            </div>
          ) : null}
        </section>

        <nav className="nav-block" aria-label="资料库导航">
          <span className="nav-eyebrow">资料库</span>
          <button
            type="button"
            data-nav="library"
            className={`nav-item ${page === 'library' && scope === 'all' && !activeRoot ? 'active' : ''}`}
            onClick={() => onScope('all')}
            title="全部文档"
          >
            <LibraryBig size={17} />
            <span>全部文档</span>
            <em>{boot.stats.totalFiles}</em>
          </button>
          <button
            type="button"
            data-nav="recent"
            className={`nav-item ${page === 'library' && scope === 'recent' ? 'active' : ''}`}
            onClick={() => onScope('recent')}
            title="最近打开"
          >
            <Clock3 size={17} />
            <span>最近打开</span>
          </button>
          <button
            type="button"
            data-nav="social"
            className={`nav-item ${page === 'social' ? 'active' : ''}`}
            onClick={() => onNavigate('social')}
            title="QQ / 微信本机会话文件"
          >
            <CloudDownload size={17} />
            <span>线上文件</span>
          </button>
          <button
            type="button"
            data-nav="favorites"
            className={`nav-item ${page === 'library' && scope === 'favorites' ? 'active' : ''}`}
            onClick={() => onScope('favorites')}
            title="收藏"
          >
            <Star size={17} />
            <span>收藏</span>
          </button>
          <button
            type="button"
            data-nav="tags"
            className={`nav-item ${page === 'tags' ? 'active' : ''}`}
            onClick={() => onNavigate('tags')}
            title="标签库"
          >
            <Tags size={17} />
            <span>标签库</span>
            <em>{boot.stats.tagCount}</em>
          </button>
          <button
            type="button"
            data-nav="trash"
            className={`nav-item ${page === 'trash' ? 'active' : ''}`}
            onClick={() => onNavigate('trash')}
            title="回收站"
          >
            <Trash2 size={17} />
            <span>回收站</span>
            {boot.stats.trashCount > 0 ? <em className="warn">{boot.stats.trashCount}</em> : null}
          </button>
        </nav>

        <section className="quick-tags">
          <div className="quick-head">
            <span className="nav-eyebrow">快捷标签</span>
            <button type="button" onClick={() => onNavigate('tags')}>
              全部
            </button>
          </div>
          <div className="quick-list">
            {quickTags.map((tag) => (
              <button key={tag.id} type="button" className="quick-tag" onClick={() => onTagClick(tag)} title={`筛选：${tag.name}`}>
                <span className="tag-dot" style={{ background: tag.color }} />
                <span>{tag.name}</span>
                <em>{tag.usage}</em>
              </button>
            ))}
            {!quickTags.length ? <p className="quick-empty">导入文档后，这里会出现常用标签。</p> : null}
          </div>
        </section>
      </div>

      <div className="sidebar-bottom">
        <button type="button" className="ai-status-card" onClick={() => onNavigate('settings')}>
          <span className={`ai-orb ${boot.config.ai.enabled ? 'on' : ''}`}>
            {boot.config.ai.enabled ? <WandSparkles size={15} /> : <Sparkles size={15} />}
          </span>
          <span>
            <strong>{boot.config.ai.enabled ? 'AI 已开启' : 'AI 未配置'}</strong>
            <small>{boot.config.ai.enabled ? boot.config.ai.model : '接入 DSH / DeepSeek API'}</small>
          </span>
        </button>
        <button
          type="button"
          data-nav="settings"
          className={`nav-item settings ${page === 'settings' ? 'active' : ''}`}
          onClick={() => onNavigate('settings')}
        >
          <Settings2 size={17} />
          <span>设置</span>
          <small>v{boot.version}</small>
        </button>
        <div className="sidebar-footnote">
          <HardDrive size={12} />
          索引保存在本地数据目录，原文零改动
        </div>
      </div>
    </aside>
  );
}
