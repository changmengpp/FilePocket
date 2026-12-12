import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Tag } from '../types';

export type TagSize = 'xs' | 'sm' | 'md' | 'lg';

interface TagChipProps {
  tag: Tag;
  active?: boolean;
  size?: TagSize;
  count?: number;
  index?: number;
  onClick?: (tag: Tag) => void;
  className?: string;
  title?: string;
}

export function TagChip({ tag, active = false, size = 'sm', count, index = 0, onClick, className = '', title }: TagChipProps) {
  const style = {
    '--tag-color': tag.color,
    '--chip-index': index,
  } as CSSProperties;

  const content = (
    <>
      <span className="tag-dot" />
      <span className="tag-name">{tag.name}</span>
      {tag.source === 'ai' ? <Sparkles className="tag-ai-mark" size={10} /> : null}
      {typeof count === 'number' ? <span className="tag-count">{count}</span> : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        style={style}
        data-tag-id={tag.id}
        className={`tag-chip tag-${size} ${active ? 'active' : ''} ${className}`}
        onClick={() => onClick(tag)}
        title={title || `筛选标签：${tag.name}`}
        aria-pressed={active}
      >
        {content}
      </button>
    );
  }

  return (
    <span style={style} data-tag-id={tag.id} className={`tag-chip tag-${size} ${active ? 'active' : ''} ${className}`} title={title || tag.description || tag.name}>
      {content}
    </span>
  );
}
