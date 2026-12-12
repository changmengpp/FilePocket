import { useMemo, useState } from 'react';
import { Check, LoaderCircle, Search, Sparkles, Tag as TagIcon, WandSparkles } from 'lucide-react';
import type { Tag } from '../types';
import { Modal } from './Modal';
import { TagChip } from './TagChip';
import { useToast } from './Toast';
import { errorMessage } from '../lib/format';

interface BatchTagModalProps {
  fileIds: string[];
  tags: Tag[];
  aiEnabled: boolean;
  onClose: () => void;
  onApplied: () => Promise<void>;
  onOpenSettings: () => void;
}

export function BatchTagModal({ fileIds, tags, aiEnabled, onClose, onApplied, onOpenSettings }: BatchTagModalProps) {
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<'ai' | 'apply' | null>(null);
  const toast = useToast();

  const visible = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return tags;
    return tags.filter((tag) => tag.name.toLowerCase().includes(value) || tag.category.toLowerCase().includes(value));
  }, [tags, query]);

  const toggle = (tag: Tag) => {
    setSelectedIds((prev) => (prev.includes(tag.id) ? prev.filter((id) => id !== tag.id) : [...prev, tag.id]));
  };

  const runAi = async () => {
    if (!aiEnabled) {
      toast('AI 功能未开启', { tone: 'error', detail: '请先在设置中开启全局 AI。' });
      onOpenSettings();
      return;
    }
    setBusy('ai');
    try {
      const result = await window.kura.ai.tagFiles(fileIds);
      await onApplied();
      toast(`AI 已匹配 ${result.succeeded} 个文件`, {
        tone: 'success',
        detail: `只使用已有标签，不新建；${result.skipped.length} 个文件没有匹配项。`,
      });
      onClose();
    } catch (error) {
      toast('批量 AI 标签失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    if (!selectedIds.length) return;
    setBusy('apply');
    try {
      const result = await window.kura.tags.apply({
        fileIds,
        tagIds: selectedIds,
        mode,
      });
      await onApplied();
      toast(mode === 'add' ? '批量标签已添加' : '批量标签已移除', {
        tone: 'success',
        detail: `${fileIds.length} 个文件 · ${selectedIds.length} 个已有标签`,
      });
      onClose();
    } catch (error) {
      toast('批量标签操作失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title="批量标签"
      subtitle={`${fileIds.length} 个文件 · 只操作已有标签库，不会自动创建新标签`}
      onClose={onClose}
      width={660}
      footer={
        <>
          <span className="modal-footer-note">已选 {selectedIds.length} 个标签</span>
          <button type="button" className="button ghost" onClick={onClose} disabled={Boolean(busy)}>
            取消
          </button>
          <button type="button" className="button primary" onClick={apply} disabled={!selectedIds.length || Boolean(busy)}>
            {busy === 'apply' ? <LoaderCircle size={14} className="spin" /> : mode === 'add' ? <Check size={14} /> : <TagIcon size={14} />}
            {mode === 'add' ? '批量赋予' : '批量移除'}
          </button>
        </>
      }
    >
      <div className="batch-tag-modal">
        <div className="batch-tag-ai">
          <div>
            <strong><Sparkles size={14} /> AI 自动匹配已有标签</strong>
            <span>AI 只从当前标签库中选择，不新增标签；没有匹配则保持原样。</span>
          </div>
          <button type="button" className="button soft small" onClick={runAi} disabled={Boolean(busy)}>
            {busy === 'ai' ? <LoaderCircle size={14} className="spin" /> : <WandSparkles size={14} />}
            {busy === 'ai' ? '匹配中…' : 'AI 匹配'}
          </button>
        </div>

        <div className="batch-tag-toolbar">
          <div className="segmented mini-segmented" role="group" aria-label="批量标签模式">
            <button type="button" className={mode === 'add' ? 'active' : ''} onClick={() => setMode('add')}>
              赋予标签
            </button>
            <button type="button" className={mode === 'remove' ? 'active' : ''} onClick={() => setMode('remove')}>
              移除标签
            </button>
          </div>
          <label className="search-field compact">
            <Search size={14} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索已有标签…" />
          </label>
        </div>

        <div className="batch-tag-list">
          {visible.map((tag, index) => (
            <TagChip
              key={tag.id}
              tag={tag}
              size="md"
              index={index}
              count={tag.usage}
              active={selectedIds.includes(tag.id)}
              onClick={toggle}
            />
          ))}
          {!visible.length ? <p className="batch-tag-empty">没有匹配的已有标签。请先在标签库中创建标签。</p> : null}
        </div>
        <p className="batch-tag-hint">
          「赋予」会补充标签，不删除文件原有标签；「移除」只会移除选中的标签关联，不会修改原文件。
        </p>
      </div>
    </Modal>
  );
}
