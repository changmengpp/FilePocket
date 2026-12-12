import { useMemo, useState } from 'react';
import { Check, Plus, Search, Sparkles, X } from 'lucide-react';
import type { Tag } from '../types';
import { TAG_CATEGORY_META, TAG_PALETTE, sortTagGroups, tagCategoryMeta } from '../lib/visuals';
import { Modal } from './Modal';
import { useToast } from './Toast';
import { errorMessage } from '../lib/format';

interface TagPickerProps {
  tags: Tag[];
  selectedIds: string[];
  fileName: string;
  onClose: () => void;
  onSave: (ids: string[]) => Promise<void>;
  onCreated: (tag: Tag) => void;
}

const NEW_CATEGORIES = Object.keys(TAG_CATEGORY_META);

export function TagPicker({ tags, selectedIds, fileName, onClose, onSave, onCreated }: TagPickerProps) {
  const [working, setWorking] = useState<string[]>(selectedIds);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localTags, setLocalTags] = useState(tags);
  const [draft, setDraft] = useState({
    name: '',
    category: '主题',
    color: TAG_PALETTE[6],
    description: '',
  });
  const toast = useToast();

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return localTags;
    return localTags.filter(
      (tag) =>
        tag.name.toLowerCase().includes(term) ||
        tag.category.toLowerCase().includes(term) ||
        tag.description.toLowerCase().includes(term)
    );
  }, [localTags, query]);

  const groups = sortTagGroups(filtered);

  const toggle = (id: string) => {
    setWorking((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const createTag = async () => {
    const name = draft.name.trim();
    if (!name) {
      toast('给标签起一个名字', { tone: 'error' });
      return;
    }
    try {
      const tag = await window.kura.tags.create({
        name,
        color: draft.color,
        category: draft.category,
        description: draft.description,
      });
      setLocalTags((prev) => [...prev, tag]);
      setWorking((prev) => [...prev, tag.id]);
      onCreated(tag);
      setDraft({ name: '', category: draft.category, color: draft.color, description: '' });
      setCreating(false);
      toast(`已创建标签「${tag.name}」`, { tone: 'success' });
    } catch (error) {
      toast('创建标签失败', { tone: 'error', detail: errorMessage(error) });
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSave(working);
      onClose();
    } catch (error) {
      toast('保存标签失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="编辑文件标签"
      subtitle={fileName}
      onClose={onClose}
      width={620}
      footer={
        <>
          <span className="modal-footer-note">已选 {working.length} 个标签 · 只写入本地索引</span>
          <button type="button" className="button ghost" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button type="button" className="button primary" onClick={save} disabled={saving}>
            {saving ? '保存中…' : `保存标签 (${working.length})`}
          </button>
        </>
      }
    >
      <div className="tag-picker-toolbar">
        <label className="search-field compact">
          <Search size={15} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索标签、分类或说明" autoFocus />
          {query ? (
            <button type="button" className="clear-search" onClick={() => setQuery('')} aria-label="清空搜索">
              <X size={13} />
            </button>
          ) : null}
        </label>
        <button type="button" className={`button small ${creating ? 'ghost' : 'soft'}`} onClick={() => setCreating((prev) => !prev)}>
          {creating ? '收起' : <><Plus size={14} /> 新建</>}
        </button>
      </div>

      {creating ? (
        <div className="inline-create-tag">
          <div className="form-row two">
            <label className="field">
              <span>标签名</span>
              <input
                value={draft.name}
                maxLength={24}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder="例如：合同审查"
                onKeyDown={(event) => event.key === 'Enter' && createTag()}
              />
            </label>
            <label className="field">
              <span>分类</span>
              <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
                {NEW_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {TAG_CATEGORY_META[category].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="color-picker-row">
            <span>颜色</span>
            <div className="color-swatches small">
              {TAG_PALETTE.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`color-swatch ${draft.color === color ? 'selected' : ''}`}
                  style={{ background: color }}
                  onClick={() => setDraft({ ...draft, color })}
                  aria-label={`选择颜色 ${color}`}
                >
                  {draft.color === color ? <Check size={10} /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="inline-create-actions">
            <button type="button" className="button small primary" onClick={createTag}>
              创建并勾选
            </button>
          </div>
        </div>
      ) : null}

      <div className="tag-picker-list">
        {groups.map((group) => {
          const meta = tagCategoryMeta(group.category);
          return (
            <section key={group.category} className="tag-picker-group">
              <div className="tag-picker-group-head">
                <span style={{ background: meta.color }} />
                <strong>{meta.label}</strong>
                <em>{group.tags.length}</em>
              </div>
              <div className="tag-picker-options">
                {group.tags.map((tag) => {
                  const checked = working.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      className={`tag-option ${checked ? 'checked' : ''}`}
                      style={{ '--tag-color': tag.color } as React.CSSProperties}
                      onClick={() => toggle(tag.id)}
                    >
                      <span className="tag-option-check">{checked ? <Check size={12} /> : null}</span>
                      <span className="tag-option-name">{tag.name}</span>
                      {tag.source === 'ai' ? <Sparkles size={10} className="tag-option-ai" /> : null}
                      <span className="tag-option-count">{tag.usage || 0}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
        {!groups.length ? <p className="picker-empty">没有匹配的标签，换个词试试，或直接新建。</p> : null}
      </div>
    </Modal>
  );
}
