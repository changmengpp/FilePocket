import { useEffect } from 'react';
import { FolderOpen, FolderPlus, Layers, Plus, X } from 'lucide-react';
import type { Bootstrap, FileFilters, FileItem, Tag } from '../types';
import { LibraryView } from './LibraryView';

interface RootsViewProps {
  boot: Bootstrap;
  filters: FileFilters;
  setFilters: React.Dispatch<React.SetStateAction<FileFilters>>;
  view: 'grid' | 'list';
  onViewChange: (view: 'grid' | 'list') => void;
  onOpenDetail: (file: FileItem) => void;
  onTagClick: (tag: Tag) => void;
  onRefresh: () => Promise<void>;
  onPickRoot: () => void;
  onOpenSettings: () => void;
  activeRoot: string | null;
  onSelectRoot: (root: string | null) => void;
  onRootRemove: (root: string) => void;
}

export function RootsView({
  boot,
  filters,
  setFilters,
  view,
  onViewChange,
  onOpenDetail,
  onTagClick,
  onRefresh,
  onPickRoot,
  onOpenSettings,
  activeRoot,
  onSelectRoot,
  onRootRemove,
}: RootsViewProps) {
  const roots = boot.config.libraryRoots || [];
  const autoRoots = new Set((boot.config.autoIndex?.autoRoots || []).map((root) => root.toLowerCase()));
  const selected = activeRoot || roots[0] || null;

  useEffect(() => {
    if (!activeRoot && roots[0]) onSelectRoot(roots[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoot, roots.length]);

  const selectedName = selected ? selected.split(/[\\/]/).filter(Boolean).pop() || selected : '';

  return (
    <div className="view roots-view">
      <header className="roots-hero">
        <div>
          <span className="eyebrow"><span className="eyebrow-rule" /> LIBRARY ROOTS</span>
          <h1>
            总资料库
            <span className="count-badge">{roots.length}</span>
          </h1>
          <p>管理所有索引来源。切换来源只改变下方文档视图，不会丢失其他文件夹的索引。</p>
        </div>
        <div className="roots-hero-actions">
          <button type="button" className="button primary" onClick={onPickRoot}>
            <FolderPlus size={16} />
            添加文件夹
          </button>
        </div>
      </header>

      <section className="roots-folders">
        <header className="roots-section-head">
          <div>
            <span className="section-kicker">FOLDERS</span>
            <h2><Layers size={17} /> 文件夹</h2>
          </div>
          <span>{roots.length} 个位置 · 自动目录只索引根层文件</span>
        </header>
        <div className="roots-grid">
          {roots.map((root) => {
            const isActive = selected?.toLowerCase() === root.toLowerCase();
            const isAuto = autoRoots.has(root.toLowerCase());
            const name = root.split(/[\\/]/).filter(Boolean).pop() || root;
            return (
              <div className={`root-folder-card ${isActive ? 'active' : ''}`} key={root}>
                <button type="button" className="root-folder-main" onClick={() => onSelectRoot(root)} title={root}>
                  <span className="root-folder-icon"><FolderOpen size={18} /></span>
                  <span className="root-folder-copy">
                    <strong>{name}</strong>
                    <code>{root}</code>
                    {isAuto ? <em>自动扫描 · 根层</em> : <em>手动添加 · 递归</em>}
                  </span>
                </button>
                <button
                  type="button"
                  className="root-folder-remove"
                  title="删除这条文件夹记录（原文件不动）"
                  onClick={() => onRootRemove(root)}
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
          <button type="button" className="root-folder-add" onClick={onPickRoot}>
            <Plus size={18} />
            <strong>添加文件夹</strong>
            <span>把其他位置追加到总资料库</span>
          </button>
        </div>
      </section>

      {selected ? (
        <section className="roots-documents">
          <header className="roots-docs-head">
            <div>
              <span className="section-kicker">DOCUMENTS</span>
              <h2>{selectedName}</h2>
              <code title={selected}>{selected}</code>
            </div>
            <span className="roots-docs-hint">仅显示该来源下的文档 · 打开详情后返回本页</span>
          </header>
          <LibraryView
            boot={boot}
            filters={filters}
            setFilters={setFilters}
            view={view}
            onViewChange={onViewChange}
            onOpenDetail={onOpenDetail}
            onTagClick={onTagClick}
            onRefresh={onRefresh}
            onPickRoot={onPickRoot}
            onOpenSettings={onOpenSettings}
            activeRoot={selected}
            embedded
          />
        </section>
      ) : (
        <div className="roots-empty">
          <FolderOpen size={30} />
          <strong>还没有文件夹</strong>
          <p>添加一个现有文件夹，FilePocket 会把它追加到总资料库；原文件不会移动。</p>
          <button type="button" className="button primary small" onClick={onPickRoot}>
            <FolderPlus size={14} /> 添加文件夹
          </button>
        </div>
      )}
    </div>
  );
}
