import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderOpen,
  LayoutGrid,
  List,
  LoaderCircle,
  RefreshCw,
  Search,
  SearchX,
  Sparkles,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import type { Bootstrap, FileFilters, FileItem, Tag } from '../types';
import type { FileAction } from '../components/FileCard';
import { FileCard } from '../components/FileCard';
import { FileRow } from '../components/FileRow';
import { TagBoard } from '../components/TagBoard';
import { BatchTagModal } from '../components/BatchTagModal';
import { Segmented, ConfirmDialog } from '../components/Modal';
import { useToast } from '../components/Toast';
import { errorMessage } from '../lib/format';
import { categoryVisual } from '../lib/visuals';

interface LibraryViewProps {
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
  embedded?: boolean;
}

const EXT_CATEGORY: Record<string, string> = {
  pdf: 'pdf',
  doc: 'doc',
  docx: 'doc',
  txt: 'doc',
  md: 'doc',
  rtf: 'doc',
  odt: 'doc',
  xls: 'sheet',
  xlsx: 'sheet',
  csv: 'sheet',
  ods: 'sheet',
  ppt: 'slides',
  pptx: 'slides',
  odp: 'slides',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  svg: 'image',
  bmp: 'image',
  avif: 'image',
  py: 'code',
  js: 'code',
  ts: 'code',
  tsx: 'code',
  jsx: 'code',
  json: 'code',
  html: 'code',
  css: 'code',
  go: 'code',
  rs: 'code',
  java: 'code',
  c: 'code',
  cpp: 'code',
  sql: 'code',
  sh: 'code',
  ps1: 'code',
  xml: 'code',
  yml: 'code',
  yaml: 'code',
  zip: 'archive',
  rar: 'archive',
  ['7z']: 'archive',
  tar: 'archive',
  gz: 'archive',
  exe: 'app',
  msi: 'app',
  apk: 'app',
  mp4: 'media',
  mkv: 'media',
  mov: 'media',
  mp3: 'media',
  wav: 'media',
};

const EXT_LABELS: Record<string, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  doc: 'DOC',
  xlsx: 'XLSX',
  xls: 'XLS',
  pptx: 'PPTX',
  ppt: 'PPT',
  md: 'Markdown',
  py: 'Python',
  js: 'JavaScript',
  ts: 'TypeScript',
  exe: 'EXE',
  csv: 'CSV',
  json: 'JSON',
};

function scopeCopy(scope: FileFilters['scope'], activeRoot?: string | null) {
  if (activeRoot) {
    const name = activeRoot.split(/[\\/]/).filter(Boolean).pop() || activeRoot;
    return {
      title: name,
      eyebrow: '资料库文件夹',
      lead: activeRoot,
    };
  }
  if (scope === 'recent') return { title: '最近打开', eyebrow: '时间维度', lead: '按最近打开时间排列，快速回到手头的工作。' };
  if (scope === 'favorites') return { title: '收藏', eyebrow: '你的选择', lead: '钉在资料库顶部的重要文档。' };
  return { title: '全部文档', eyebrow: '资料库', lead: '所有文件保持原位，FilePocket 只建立索引与标签。' };
}

function defaultFilters(scope: FileFilters['scope'], rootPath: string | null = null): FileFilters {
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

export function LibraryView({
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
  embedded = false,
}: LibraryViewProps) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(filters.query);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  const [rescanning, setRescanning] = useState(false);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ mode: 'soft' | 'system'; ids: string[]; label: string } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [batchTagOpen, setBatchTagOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const copy = scopeCopy(filters.scope, activeRoot);

  useEffect(() => {
    setQuery(filters.query);
  }, [filters.query]);

  useEffect(() => {
    if (query === filters.query) return;
    const timer = window.setTimeout(() => {
      setFilters((prev) => ({ ...prev, query }));
    }, 260);
    return () => window.clearTimeout(timer);
  }, [query, filters.query, setFilters]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    // 切换筛选时释放上一批卡片数据，避免旧列表和新列表同时驻留。
    setFiles([]);
    window.kura.files
      .list(filters)
      .then((result) => {
        if (!cancelled) setFiles(result.files);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters, reloadToken]);

  useEffect(() => {
    setSelectedIds([]);
  }, [filters]);

  useEffect(() => {
    let timer = 0;
    const off = window.kura.on('library:changed', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setReloadToken((value) => value + 1), 550);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const tagsForBoard = useMemo(
    () => boot.tags.filter((tag) => (tag.usage || 0) > 0 || filters.tagIds.includes(tag.id)),
    [boot.tags, filters.tagIds]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = files.length > 0 && files.every((file) => selectedSet.has(file.id));

  const toggleSelect = (id: string, selected: boolean) => {
    setSelectedIds((prev) => (selected ? Array.from(new Set([...prev, id])) : prev.filter((item) => item !== id)));
  };

  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : files.map((file) => file.id));
  };

  const toggleTag = (tag: Tag) => {
    setFilters((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(tag.id) ? prev.tagIds.filter((id) => id !== tag.id) : [...prev.tagIds, tag.id],
    }));
  };

  const resetFilters = () => {
    setFilters(defaultFilters(filters.scope, filters.rootPath || null));
    setQuery('');
  };

  const reload = async () => {
    setReloadToken((value) => value + 1);
    await onRefresh();
  };

  const doRescan = async () => {
    setRescanning(true);
    try {
      const result = await window.kura.library.rescan();
      setReloadToken((value) => value + 1);
      await onRefresh();
      toast(`扫描完成，索引了 ${result.result.indexed} 个文件`, {
        tone: 'success',
        detail: `耗时 ${(result.result.durationMs / 1000).toFixed(1)} 秒`,
      });
    } catch (err) {
      toast('重新扫描失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setRescanning(false);
    }
  };

  const openRoot = async () => {
    try {
      const result = await window.kura.library.openRoot(activeRoot || undefined);
      if (!result.ok) throw new Error(result.error || '无法打开资料库');
    } catch (err) {
      toast('无法打开资料库文件夹', { tone: 'error', detail: errorMessage(err) });
    }
  };

  const archive = async (ids: string[]) => {
    setBulkBusy('archive');
    try {
      const result = await window.kura.files.archive(ids);
      if (!result.canceled) {
        toast(`已打包 ${result.count} 个文件`, { tone: 'success', detail: result.path });
      }
    } catch (err) {
      toast('打包失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setBulkBusy(null);
    }
  };

  const runAction = async (action: FileAction, file: FileItem) => {
    try {
      if (action === 'open') {
        await window.kura.files.open(file.id);
        await onRefresh();
        setReloadToken((value) => value + 1);
      } else if (action === 'reveal') {
        await window.kura.files.reveal(file.id);
      } else if (action === 'favorite') {
        const next = await window.kura.files.favorite(file.id, !file.favorite);
        setFiles((prev) =>
          prev.map((item) => (item.id === file.id ? { ...item, favorite: next.favorite } : item))
        );
        await onRefresh();
        toast(next.favorite ? '已收藏' : '已取消收藏', { tone: 'success' });
      } else if (action === 'archive') {
        await archive([file.id]);
      } else if (action === 'softDelete') {
        setPendingDelete({ mode: 'soft', ids: [file.id], label: file.name });
      } else if (action === 'systemTrash') {
        setPendingDelete({ mode: 'system', ids: [file.id], label: file.name });
      }
    } catch (err) {
      toast('操作失败', { tone: 'error', detail: errorMessage(err) });
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setConfirmBusy(true);
    try {
      if (pendingDelete.mode === 'soft') {
        await window.kura.files.softDelete(pendingDelete.ids);
        toast(`已排除${pendingDelete.ids.length > 1 ? ` ${pendingDelete.ids.length} 个项目` : '该项目'}`, {
          tone: 'success',
          detail: '只从索引列表隐藏，原文件仍保留在原路径，可在回收站恢复。',
        });
      } else {
        const result = await window.kura.files.systemTrash(pendingDelete.ids);
        if (result.failed.length) {
          toast('部分文件未能移入系统回收站', { tone: 'error', detail: result.failed[0].message });
        } else {
          toast('已调用系统回收站 API', { tone: 'success', detail: '文件由 Windows 移入系统回收站。' });
        }
      }
      setPendingDelete(null);
      setSelectedIds([]);
      setReloadToken((value) => value + 1);
      await onRefresh();
    } catch (err) {
      toast('删除操作失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setConfirmBusy(false);
    }
  };

  const activeTagObjects = filters.tagIds.map((id) => boot.tags.find((tag) => tag.id === id)).filter(Boolean) as Tag[];
  const hasFilters = Boolean(filters.query || filters.type || filters.tagIds.length || filters.category);

  const typeOptions = useMemo(() => {
    if (!activeRoot) return [{ ext: '', count: boot.stats.totalFiles }, ...boot.stats.exts.filter((item) => item.ext)];
    const counts = new Map<string, number>();
    for (const file of files) counts.set(file.ext, (counts.get(file.ext) || 0) + 1);
    return [
      { ext: '', count: files.length },
      ...boot.stats.exts
        .filter((item) => item.ext && (counts.get(item.ext) || 0) > 0)
        .map((item) => ({ ...item, count: counts.get(item.ext) || 0 })),
    ];
  }, [activeRoot, boot.stats.totalFiles, boot.stats.exts, files]);

  const resultsKey = [
    filters.scope,
    filters.rootPath || '',
    filters.type || '',
    filters.category || '',
    filters.sort,
    filters.direction,
    filters.tagMode,
    filters.tagIds.join(','),
    view,
  ].join('|');

  return (
    <div className={`view library-view ${embedded ? 'embedded' : ''}`}>
      {!embedded ? (
      <header className="view-head">
        <div className="view-title">
          <span className="eyebrow">
            <span className="eyebrow-rule" />
            {copy.eyebrow}
          </span>
          <h1>
            {copy.title}
            <span className="count-badge">{activeRoot ? files.length : boot.stats.totalFiles}</span>
          </h1>
          <p className={activeRoot ? 'view-path-lead' : ''}>{copy.lead}</p>
        </div>
        <div className="view-actions">
          {boot.status.scanning ? (
            <span className="scan-chip">
              <span className="spinner tiny" />
              索引中 {boot.status.indexedThisScan}
            </span>
          ) : null}
          <button type="button" className="button ghost small" onClick={doRescan} disabled={rescanning || boot.status.scanning}>
            {rescanning ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
            重新扫描
          </button>
          <button type="button" className="button primary small" onClick={openRoot}>
            <FolderOpen size={15} />
            打开资料库
          </button>
        </div>
      </header>
      ) : null}

      <div className="commandbar">
        <label className="search-field library-search">
          <Search size={17} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索文件名、标签、全文内容…"
            spellCheck={false}
          />
          {query ? (
            <button type="button" className="clear-search" onClick={() => setQuery('')} aria-label="清空搜索">
              <X size={14} />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>
        <div className="command-tools">
          <label className="select-wrap" title="排序方式">
            <select
              value={filters.sort}
              onChange={(event) => setFilters((prev) => ({ ...prev, sort: event.target.value as FileFilters['sort'] }))}
            >
              <option value="added">最近添加</option>
              <option value="opened">最近打开</option>
              <option value="modified">修改时间</option>
              <option value="name">文件名</option>
              <option value="size">文件大小</option>
            </select>
            <ChevronDown size={13} />
          </label>
          <button
            type="button"
            className="icon-button direction-button"
            onClick={() => setFilters((prev) => ({ ...prev, direction: prev.direction === 'desc' ? 'asc' : 'desc' }))}
            title={filters.direction === 'desc' ? '降序，点击切换升序' : '升序，点击切换降序'}
          >
            {filters.direction === 'desc' ? <ArrowDown size={15} /> : <ArrowUp size={15} />}
          </button>
          <Segmented
            value={view}
            onChange={(next) => onViewChange(next)}
            options={[
              { value: 'grid', label: <LayoutGrid size={16} />, title: '卡片视图' },
              { value: 'list', label: <List size={17} />, title: '列表视图' },
            ]}
            className="view-toggle"
          />
        </div>
      </div>

      <div className="type-rail" role="group" aria-label="按文件类型筛选">
        {typeOptions.map((item) => {
          const active = (filters.type || '') === item.ext;
          const category = item.ext ? EXT_CATEGORY[item.ext] || 'other' : 'all';
          const visual = category === 'all' ? { color: 'var(--ink-soft)' } : categoryVisual(category);
          return (
            <button
              key={item.ext || 'all'}
              type="button"
              className={`type-chip ${active ? 'active' : ''}`}
              style={{ '--type-color': visual.color } as React.CSSProperties}
              onClick={() => setFilters((prev) => ({ ...prev, type: item.ext || null }))}
            >
              <i />
              <span>{item.ext ? EXT_LABELS[item.ext] || item.ext.toUpperCase() : '全部类型'}</span>
              <em>{item.count}</em>
            </button>
          );
        })}
        {!boot.stats.exts.length ? <span className="type-rail-empty">导入文件后，这里会按后缀自动归类。</span> : null}
      </div>

      {hasFilters ? (
        <div className="active-filters">
          <span>筛选</span>
          {filters.type ? (
            <button type="button" className="active-filter" onClick={() => setFilters((prev) => ({ ...prev, type: null }))}>
              类型：{EXT_LABELS[filters.type] || filters.type.toUpperCase()} <X size={12} />
            </button>
          ) : null}
          {filters.query ? (
            <button type="button" className="active-filter" onClick={() => setQuery('')}>
              “{filters.query}” <X size={12} />
            </button>
          ) : null}
          {activeTagObjects.map((tag) => (
            <button key={tag.id} type="button" className="active-filter tag" onClick={() => toggleTag(tag)}>
              <i style={{ background: tag.color }} />
              {tag.name} <X size={12} />
            </button>
          ))}
          <button type="button" className="clear-filters" onClick={resetFilters}>
            清除全部
          </button>
        </div>
      ) : null}

      <section className={`tag-filter-panel ${tagsExpanded ? 'expanded' : ''}`}>
        <div className="tag-panel-head">
          <div className="tag-panel-title">
            <span className="tag-panel-icon">
              <Tags size={16} />
            </span>
            <div>
              <strong>内容标签</strong>
              <span>{tagsForBoard.length} 个标签 · 点击即可叠加筛选</span>
            </div>
          </div>
          <div className="tag-panel-tools">
            <Segmented
              value={filters.tagMode}
              onChange={(mode) => setFilters((prev) => ({ ...prev, tagMode: mode }))}
              options={[
                { value: 'any', label: '任一', title: '命中任意一个标签' },
                { value: 'all', label: '全部', title: '同时命中所有选中标签' },
              ]}
              className="mini-segmented"
            />
            {tagsForBoard.length > 18 ? (
              <button type="button" className="text-button" onClick={() => setTagsExpanded((prev) => !prev)}>
                {tagsExpanded ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
                {tagsExpanded ? '收起标签' : `更多标签 (${tagsForBoard.length})`}
              </button>
            ) : null}
          </div>
        </div>
        <TagBoard
          key={tagsExpanded ? 'expanded' : 'collapsed'}
          tags={tagsForBoard}
          selectedIds={filters.tagIds}
          onToggle={toggleTag}
          expanded={tagsExpanded}
        />
      </section>

      <div className="result-bar">
        <div>
          <strong>{filters.query ? `“${filters.query}” 的结果` : copy.title}</strong>
          <span>{loading ? '正在检索…' : `${files.length} 个文件${files.length >= 600 ? '（上限 600）' : ''}`}</span>
        </div>
        <div className="result-hints">
          <span><Archive size={13} /> 勾选后可批量打包</span>
          <span><Sparkles size={13} /> 批量标签可选</span>
        </div>
      </div>

      <div key={resultsKey} className={`results ${loading ? 'is-loading' : ''} ${view} ${files.length > 80 ? 'many' : ''}`}>
        {error ? (
          <div className="empty-state">
            <SearchX size={30} />
            <strong>无法读取资料库</strong>
            <p>{error}</p>
            <button type="button" className="button soft" onClick={() => setReloadToken((value) => value + 1)}>
              重试
            </button>
          </div>
        ) : loading && !files.length ? (
          view === 'grid' ? (
            <div className="card-skeleton-grid">
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="card-skeleton" style={{ animationDelay: `${index * 60}ms` }}>
                  <i />
                  <span />
                  <span className="short" />
                </div>
              ))}
            </div>
          ) : (
            <div className="list-skeleton">
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="row-skeleton" style={{ animationDelay: `${index * 45}ms` }} />
              ))}
            </div>
          )
        ) : !files.length ? (
          <div className="empty-state library-empty">
            <span className="empty-illustration">
              {hasFilters ? <SearchX size={30} /> : <FolderOpen size={30} />}
            </span>
            <strong>{hasFilters ? '没有找到匹配的文档' : boot.status.scanning ? '正在扫描资料库…' : '资料库还是空的'}</strong>
            <p>
              {hasFilters
                ? '试试减少标签组合、清空搜索，或切换标签匹配方式。'
                : activeRoot
                  ? '这个文件夹里还没有符合当前条件的文件，可直接把文件放在该目录下，或使用「重新扫描」。'
                : boot.config.libraryRoots?.length
                  ? '把你想要整理的文档放进任一资料库文件夹，FilePocket 会自动索引。原文件不会被移动。'
                  : '先选择一个现有文件夹，或载入示例资料库。'}
            </p>
            {hasFilters ? (
              <button type="button" className="button primary small" onClick={resetFilters}>
                清除筛选
              </button>
            ) : !(boot.config.libraryRoots || []).length ? (
              <button type="button" className="button primary small" onClick={onPickRoot}>
                <FolderOpen size={14} /> 选择文件夹
              </button>
            ) : (
              <div className="empty-actions">
                <button type="button" className="button soft small" onClick={openRoot}>
                  <FolderOpen size={14} /> 打开文件夹
                </button>
                <button type="button" className="button ghost small" onClick={doRescan}>
                  <RefreshCw size={14} /> 重新扫描
                </button>
              </div>
            )}
          </div>
        ) : view === 'grid' ? (
          <div className="file-grid">
            {files.map((file, index) => (
              <FileCard
                key={file.id}
                index={index}
                file={file}
                selected={selectedSet.has(file.id)}
                onSelect={toggleSelect}
                onOpenDetail={onOpenDetail}
                onTagClick={onTagClick}
                onAction={runAction}
              />
            ))}
          </div>
        ) : (
          <div className="file-list">
            <div className="file-list-head">
              <span className="row-head-check" />
              <span>名称</span>
              <span>标签</span>
              <span>类型</span>
              <span>大小</span>
              <span>添加时间</span>
              <span />
            </div>
            {files.map((file, index) => (
              <FileRow
                key={file.id}
                index={index}
                file={file}
                selected={selectedSet.has(file.id)}
                onSelect={toggleSelect}
                onOpenDetail={onOpenDetail}
                onTagClick={onTagClick}
                onAction={runAction}
              />
            ))}
          </div>
        )}
      </div>

      {selectedIds.length ? (
        <div className="selection-dock">
          <div className="selection-count">
            <span>{selectedIds.length}</span>
            已选择
          </div>
          <button type="button" className="dock-link" onClick={toggleAll}>
            {allSelected ? '取消全选' : '全选当前'}
          </button>
          <span className="dock-sep" />
          <button type="button" className="dock-action" onClick={() => archive(selectedIds)} disabled={Boolean(bulkBusy)}>
            {bulkBusy === 'archive' ? <LoaderCircle size={15} className="spin" /> : <Archive size={15} />}
            打包 ZIP
          </button>
          <button type="button" className="dock-action" onClick={() => setBatchTagOpen(true)} disabled={Boolean(bulkBusy)}>
            <Tags size={15} />
            标签
          </button>
          <button
            type="button"
            className="dock-action danger"
            onClick={() => setPendingDelete({ mode: 'soft', ids: selectedIds, label: `${selectedIds.length} 个文件` })}
            disabled={Boolean(bulkBusy)}
          >
            <Trash2 size={15} />
            排除
          </button>
          <button type="button" className="dock-close" onClick={() => setSelectedIds([])} aria-label="取消选择">
            <X size={15} />
          </button>
        </div>
      ) : null}

      {batchTagOpen ? (
        <BatchTagModal
          fileIds={selectedIds}
          tags={boot.tags}
          aiEnabled={boot.config.ai.enabled}
          onClose={() => setBatchTagOpen(false)}
          onApplied={async () => {
            setReloadToken((value) => value + 1);
            await onRefresh();
            setSelectedIds([]);
          }}
          onOpenSettings={onOpenSettings}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={pendingDelete.mode === 'soft' ? '排除所选项目？' : '移入 Windows 系统回收站？'}
          danger={pendingDelete.mode === 'system'}
          busy={confirmBusy}
          confirmLabel={pendingDelete.mode === 'soft' ? '排除' : '调用系统回收站'}
          description={
            pendingDelete.mode === 'soft' ? (
              <>
                <p>
                  即将把 <strong>{pendingDelete.label}</strong> 从主列表隐藏。
                </p>
                <ul className="confirm-points">
                  <li>原始文件仍然保留在原路径，不会被移动或修改。</li>
                  <li>可以在「回收站」页面恢复索引。</li>
                  <li>到期后只会提示，不会自动删除任何文件。</li>
                </ul>
              </>
            ) : (
              <>
                <p>
                  即将对 <strong>{pendingDelete.label}</strong> 调用 Windows 系统回收站 API。
                </p>
                <ul className="confirm-points">
                  <li>这是唯一会移动原始文件的操作，文件会进入 Windows 回收站。</li>
                  <li>移动后 FilePocket 无法直接恢复，需要到系统回收站还原。</li>
                  <li>如果只是想从列表隐藏，请选择「排除」。</li>
                </ul>
              </>
            )
          }
          onCancel={() => setPendingDelete(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </div>
  );
}
