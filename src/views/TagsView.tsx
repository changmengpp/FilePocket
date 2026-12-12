import { useMemo, useState } from 'react';
import {
  Check,
  Cpu,
  Edit3,
  Filter,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  UserRound,
  WandSparkles,
  X,
} from 'lucide-react';
import type { Bootstrap, Tag } from '../types';
import { TAG_CATEGORY_META, TAG_PALETTE, TAG_CATEGORY_ORDER, sortTagGroups, tagCategoryMeta } from '../lib/visuals';
import { Modal, ConfirmDialog } from '../components/Modal';
import { TagMergeModal } from '../components/TagMergeModal';
import { useToast } from '../components/Toast';
import { errorMessage, formatDate } from '../lib/format';
import { TagChip } from '../components/TagChip';

interface TagsViewProps {
  boot: Bootstrap;
  onRefresh: () => Promise<void>;
  onFilterTag: (tag: Tag) => void;
  onOpenSettings: () => void;
}

function sourceMeta(source: string) {
  if (source === 'ai') return { label: 'AI 生成', icon: Sparkles, className: 'ai' };
  if (source === 'heuristic') return { label: '规则预生成', icon: Cpu, className: 'rule' };
  if (source === 'curated') return { label: '示例标签', icon: Check, className: 'curated' };
  return { label: '手动创建', icon: UserRound, className: 'manual' };
}

function TagFormModal({
  tag,
  onClose,
  onSaved,
}: {
  tag?: Tag;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState({
    name: tag?.name || '',
    category: tag?.category || '主题',
    color: tag?.color || TAG_PALETTE[6],
    description: tag?.description || '',
  });
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const save = async () => {
    if (!draft.name.trim()) {
      toast('标签名不能为空', { tone: 'error' });
      return;
    }
    setBusy(true);
    try {
      if (tag) {
        await window.kura.tags.update(tag.id, draft);
        toast('标签已更新', { tone: 'success' });
      } else {
        await window.kura.tags.create(draft);
        toast('标签已创建', { tone: 'success' });
      }
      await onSaved();
      onClose();
    } catch (error) {
      toast(tag ? '更新标签失败' : '创建标签失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={tag ? '编辑标签' : '新建标签'}
      subtitle={tag ? `已有 ${tag.usage || 0} 份文档使用此标签` : '标签只写入 FilePocket 索引，不会修改原始文件'}
      onClose={onClose}
      width={540}
      footer={
        <>
          <span className="modal-footer-note">颜色会用于整个标签墙</span>
          <button type="button" className="button ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="button primary" onClick={save} disabled={busy}>
            {busy ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}
            {tag ? '保存修改' : '创建标签'}
          </button>
        </>
      }
    >
      <div className="tag-form">
        <label className="field">
          <span>标签名</span>
          <input
            value={draft.name}
            maxLength={24}
            autoFocus
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            placeholder="例如：合同审查、React、2024 归档"
          />
        </label>
        <div className="form-row two">
          <label className="field">
            <span>分类</span>
            <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
              {TAG_CATEGORY_ORDER.map((category) => (
                <option key={category} value={category}>
                  {TAG_CATEGORY_META[category].label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>说明（可选）</span>
            <input
              value={draft.description}
              maxLength={200}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder="这个标签代表什么"
            />
          </label>
        </div>
        <div className="field">
          <span>标签颜色</span>
          <div className="color-swatches">
            {TAG_PALETTE.map((color) => (
              <button
                key={color}
                type="button"
                className={`color-swatch ${draft.color === color ? 'selected' : ''}`}
                style={{ background: color }}
                onClick={() => setDraft({ ...draft, color })}
                aria-label={`选择颜色 ${color}`}
              >
                {draft.color === color ? <Check size={12} /> : null}
              </button>
            ))}
          </div>
        </div>
        <div className="tag-preview-box">
          <span>预览</span>
          <TagChip
            tag={{ id: 'preview', name: draft.name || '标签预览', color: draft.color, category: draft.category, description: '', source: tag?.source || 'user' }}
            size="lg"
          />
          <em>{tagCategoryMeta(draft.category).label}</em>
        </div>
      </div>
    </Modal>
  );
}

export function TagsView({ boot, onRefresh, onFilterTag, onOpenSettings }: TagsViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editor, setEditor] = useState<{ tag?: Tag } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const toast = useToast();

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const tag of boot.tags) map.set(tag.category, (map.get(tag.category) || 0) + 1);
    return map;
  }, [boot.tags]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return boot.tags
      .filter((tag) => category === 'all' || tag.category === category)
      .filter(
        (tag) =>
          !term ||
          tag.name.toLowerCase().includes(term) ||
          tag.description.toLowerCase().includes(term) ||
          tag.category.toLowerCase().includes(term)
      )
      .sort((a, b) => (b.usage || 0) - (a.usage || 0) || a.name.localeCompare(b.name, 'zh-CN'));
  }, [boot.tags, category, search]);

  const groups = sortTagGroups(filtered);
  const aiCount = boot.tags.filter((tag) => tag.source === 'ai').length;
  const manualCount = boot.tags.filter((tag) => tag.source === 'user').length;

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await window.kura.tags.delete(deleteTarget.id);
      toast(`标签「${deleteTarget.name}」已删除`, {
        tone: 'success',
        detail: '只移除索引中的标签关联，所有原始文件保持不变。',
      });
      setDeleteTarget(null);
      await onRefresh();
    } catch (error) {
      toast('删除标签失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="view tags-view">
      <header className="view-head">
        <div className="view-title">
          <span className="eyebrow">
            <span className="eyebrow-rule" />
            TAG LIBRARY
          </span>
          <h1>
            标签库
            <span className="count-badge">{boot.tags.length}</span>
          </h1>
          <p>标签是独立于文件的内容层。删掉标签，只会失去检索线索，不会碰到原文件。</p>
        </div>
        <div className="view-actions">
          {boot.config.ai.enabled ? (
            <button type="button" className="button ghost small" onClick={() => setMergeOpen(true)}>
              <WandSparkles size={14} />
              AI 规整
            </button>
          ) : (
            <button type="button" className="button ghost small" onClick={onOpenSettings}>
              <WandSparkles size={14} />
              接入 AI
            </button>
          )}
          <button type="button" className="button primary small" onClick={() => setEditor({})}>
            <Plus size={15} />
            新建标签
          </button>
        </div>
      </header>

      <div className="tag-stats-row">
        <div className="tag-stat">
          <span className="tag-stat-icon coral"><TagIcon size={17} /></span>
          <div><strong>{boot.tags.length}</strong><span>全部标签</span></div>
        </div>
        <div className="tag-stat">
          <span className="tag-stat-icon teal"><Filter size={17} /></span>
          <div><strong>{boot.stats.taggedFiles}</strong><span>已标记文档</span></div>
        </div>
        <div className="tag-stat">
          <span className="tag-stat-icon violet"><Sparkles size={17} /></span>
          <div><strong>{aiCount}</strong><span>AI 生成</span></div>
        </div>
        <div className="tag-stat">
          <span className="tag-stat-icon gold"><UserRound size={17} /></span>
          <div><strong>{manualCount}</strong><span>手动创建</span></div>
        </div>
      </div>

      <div className="tag-library-toolbar">
        <label className="search-field compact">
          <Search size={15} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索标签或说明" />
          {search ? (
            <button type="button" className="clear-search" onClick={() => setSearch('')} aria-label="清空">
              <X size={13} />
            </button>
          ) : null}
        </label>
        <div className="tag-category-filters">
          <button type="button" className={`category-pill ${category === 'all' ? 'active' : ''}`} onClick={() => setCategory('all')}>
            全部 <em>{boot.tags.length}</em>
          </button>
          {TAG_CATEGORY_ORDER.filter((item) => categoryCounts.has(item)).map((item) => (
            <button
              key={item}
              type="button"
              className={`category-pill ${category === item ? 'active' : ''}`}
              onClick={() => setCategory(item)}
            >
              <i style={{ background: tagCategoryMeta(item).color }} />
              {TAG_CATEGORY_META[item].label} <em>{categoryCounts.get(item)}</em>
            </button>
          ))}
        </div>
      </div>

      {!filtered.length ? (
        <div className="empty-state">
          <TagIcon size={30} />
          <strong>{boot.tags.length ? '没有匹配的标签' : '还没有任何标签'}</strong>
          <p>{boot.tags.length ? '换个关键词或分类试试。' : '导入文档会自动生成主题标签，也可以现在手动创建。'}</p>
          <button type="button" className="button primary small" onClick={() => setEditor({})}>
            <Plus size={14} /> 新建标签
          </button>
        </div>
      ) : (
        <div className="tag-library-groups">
          {groups.map((group) => {
            const meta = tagCategoryMeta(group.category);
            return (
              <section key={group.category} className="tag-library-group">
                <header className="tag-library-group-head">
                  <span className="group-rule" style={{ background: meta.color }} />
                  <div>
                    <h2>{meta.label}</h2>
                    <p>{meta.description}</p>
                  </div>
                  <span>{group.tags.length}</span>
                </header>
                <div className="tag-card-grid">
                  {group.tags.map((tag) => {
                    const source = sourceMeta(tag.source);
                    const SourceIcon = source.icon;
                    const fallback =
                      tag.source === 'ai'
                        ? 'AI 阅读文档后提炼的检索标签。'
                        : tag.source === 'heuristic'
                          ? '根据文件名、路径与正文关键词自动生成。'
                          : tag.source === 'curated'
                            ? '示例资料库中的精选标签。'
                            : '手动创建，可用于项目、状态或个人分类。';
                    return (
                      <article key={tag.id} className="tag-library-card" style={{ '--tag-color': tag.color } as React.CSSProperties}>
                        <div className="tag-card-accent" />
                        <div className="tag-card-top">
                          <TagChip tag={tag} size="md" />
                          <span className={`source-pill ${source.className}`}>
                            <SourceIcon size={10} />
                            {source.label}
                          </span>
                        </div>
                        <p>{tag.description || fallback}</p>
                        <div className="tag-card-meta">
                          <span><strong>{tag.usage || 0}</strong> 份文档</span>
                          {tag.createdAt ? <span>{formatDate(tag.createdAt)} 创建</span> : null}
                        </div>
                        <footer className="tag-card-actions">
                          <button type="button" className="text-button" onClick={() => onFilterTag(tag)}>
                            <Filter size={12} /> 查看文档
                          </button>
                          <div>
                            <button type="button" className="icon-button" onClick={() => setEditor({ tag })} title="编辑标签">
                              <Edit3 size={14} />
                            </button>
                            <button type="button" className="icon-button danger-hover" onClick={() => setDeleteTarget(tag)} title="删除标签">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </footer>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {editor ? (
        <TagFormModal
          key={editor.tag?.id || 'new'}
          tag={editor.tag}
          onClose={() => setEditor(null)}
          onSaved={onRefresh}
        />
      ) : null}

      {mergeOpen ? (
        <TagMergeModal
          tags={boot.tags}
          onClose={() => setMergeOpen(false)}
          onRefresh={onRefresh}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`删除标签「${deleteTarget.name}」？`}
          danger
          busy={deleting}
          confirmLabel="删除标签"
          description={
            <>
              <p>
                这个标签正被 <strong>{deleteTarget.usage || 0}</strong> 份文档使用。
              </p>
              <ul className="confirm-points">
                <li>会从所有文档中移除该标签关联。</li>
                <li>不会删除、移动或修改任何原始文件。</li>
                <li>标签删除后无法恢复，但可以重新创建同名标签。</li>
              </ul>
            </>
          }
          onCancel={() => setDeleteTarget(null)}
          onConfirm={remove}
        />
      ) : null}
    </div>
  );
}
