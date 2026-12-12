import { useEffect, useMemo, useState } from 'react';
import { Check, LoaderCircle, Merge, Tags, TriangleAlert } from 'lucide-react';
import type { Tag } from '../types';
import { Modal } from './Modal';
import { useToast } from './Toast';
import { errorMessage } from '../lib/format';

interface TagMergeModalProps {
  tags: Tag[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

interface Suggestion {
  canonical: string;
  aliases: string[];
  reason: string;
}

export function TagMergeModal({ tags, onClose, onRefresh }: TagMergeModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [merging, setMerging] = useState(false);
  const toast = useToast();

  const tagByName = useMemo(() => {
    const map = new Map<string, Tag>();
    for (const tag of tags) map.set(tag.name.toLowerCase(), tag);
    return map;
  }, [tags]);

  useEffect(() => {
    let cancelled = false;
    window.kura.ai
      .suggestTagMerges()
      .then((result) => {
        if (cancelled) return;
        setSuggestions(result.suggestions || []);
        setSelected((result.suggestions || []).map((_, index) => index));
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
  }, []);

  const toggle = (index: number) => {
    setSelected((prev) => (prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index]));
  };

  const mergeSelected = async () => {
    const chosen = suggestions.filter((_, index) => selected.includes(index));
    if (!chosen.length) return;
    setMerging(true);
    let mergedGroups = 0;
    let affected = 0;
    try {
      for (const suggestion of chosen) {
        const canonicalExisting = tagByName.get(suggestion.canonical.toLowerCase());
        const aliasTags = suggestion.aliases
          .map((name) => tagByName.get(name.toLowerCase()))
          .filter((tag): tag is Tag => Boolean(tag));
        const aliasIds = aliasTags.filter((tag) => tag.id !== canonicalExisting?.id).map((tag) => tag.id);
        if (!aliasIds.length) continue;
        const first = aliasTags[0];
        const result = await window.kura.tags.merge({
          canonicalName: suggestion.canonical,
          aliasIds,
          color: canonicalExisting?.color || first.color,
          category: canonicalExisting?.category || first.category,
        });
        mergedGroups += 1;
        affected += result.affectedFiles || 0;
      }
      await onRefresh();
      toast(`已合并 ${mergedGroups} 组标签`, {
        tone: 'success',
        detail: `影响 ${affected} 份文档；原始文件没有任何改动。`,
      });
      onClose();
    } catch (err) {
      toast('合并标签失败', { tone: 'error', detail: errorMessage(err) });
    } finally {
      setMerging(false);
    }
  };

  return (
    <Modal
      title="AI 标签规整建议"
      subtitle="识别同义、近义、错别字和缩写不一致，合并只影响索引，不会修改原文件"
      onClose={onClose}
      width={680}
      footer={
        <>
          <span className="modal-footer-note">已选 {selected.length} 组 · 标签名会合并到规范名称</span>
          <button type="button" className="button ghost" onClick={onClose} disabled={merging}>
            取消
          </button>
          <button
            type="button"
            className="button primary"
            onClick={mergeSelected}
            disabled={merging || loading || !selected.length}
          >
            {merging ? <LoaderCircle size={14} className="spin" /> : <Merge size={14} />}
            {merging ? '合并中…' : '合并所选'}
          </button>
        </>
      }
    >
      {loading ? (
        <div className="merge-state">
          <LoaderCircle size={22} className="spin" />
          <strong>AI 正在检查标签同义词…</strong>
          <span>只发送标签名和分类，不发送文档正文。</span>
        </div>
      ) : error ? (
        <div className="merge-state error">
          <TriangleAlert size={23} />
          <strong>生成建议失败</strong>
          <p>{error}</p>
        </div>
      ) : !suggestions.length ? (
        <div className="merge-state">
          <Tags size={24} />
          <strong>没有发现明显的同义标签</strong>
          <span>标签命名已经比较统一，或标签数量太少。</span>
        </div>
      ) : (
        <div className="merge-list">
          {suggestions.map((suggestion, index) => {
            const checked = selected.includes(index);
            return (
              <div className={`merge-card ${checked ? 'selected' : ''}`} key={`${suggestion.canonical}-${index}`}>
                <button
                  type="button"
                  className={`merge-check ${checked ? 'selected' : ''}`}
                  onClick={() => toggle(index)}
                  aria-pressed={checked}
                >
                  {checked ? <Check size={12} /> : null}
                </button>
                <div className="merge-copy">
                  <div className="merge-line">
                    {suggestion.aliases.map((alias) => (
                      <span className="merge-alias" key={alias}>{alias}</span>
                    ))}
                    <span className="merge-arrow">→</span>
                    <strong>{suggestion.canonical}</strong>
                  </div>
                  <p>{suggestion.reason || '同义/近义标签，建议统一命名。'}</p>
                  <span className="merge-hint">合并后保留规范标签，删除别名，文档关联不会丢失</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
