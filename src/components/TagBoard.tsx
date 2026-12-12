import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Tags } from 'lucide-react';
import type { Tag } from '../types';
import { sortTagGroups, tagCategoryMeta } from '../lib/visuals';
import { TagChip, type TagSize } from './TagChip';

interface TagScrollerProps {
  children: ReactNode;
  expanded: boolean;
}

function TagScroller({ children, expanded }: TagScrollerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });

  const update = () => {
    const node = ref.current;
    if (!node || expanded) {
      setOverflow((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const next = {
      left: node.scrollLeft > 4,
      right: node.scrollLeft + node.clientWidth < node.scrollWidth - 4,
    };
    setOverflow((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  };

  useEffect(() => {
    update();
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    node.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', update);
    };
  }, [expanded]);

  useEffect(() => {
    update();
  });

  const scroll = (direction: number) => {
    ref.current?.scrollBy({ left: direction * 320, behavior: 'auto' });
  };

  return (
    <div className={`tag-scroller-wrap ${expanded ? 'is-expanded' : ''}`}>
      {overflow.left ? (
        <button type="button" className="tag-scroll-button left" onClick={() => scroll(-1)} aria-label="向左滚动标签">
          <ChevronLeft size={15} />
        </button>
      ) : null}
      <div ref={ref} className={`tag-scroller ${overflow.right ? 'fade-right' : ''}`}>
        {children}
      </div>
      {overflow.right ? (
        <button type="button" className="tag-scroll-button right" onClick={() => scroll(1)} aria-label="向右滚动标签">
          <ChevronRight size={15} />
        </button>
      ) : null}
    </div>
  );
}

interface TagBoardProps {
  tags: Tag[];
  selectedIds?: string[];
  onToggle?: (tag: Tag) => void;
  expanded?: boolean;
  variant?: 'filters' | 'detail';
  size?: TagSize;
  showCounts?: boolean;
  emptyText?: string;
}

export function TagBoard({
  tags,
  selectedIds = [],
  onToggle,
  expanded = false,
  variant = 'filters',
  size,
  showCounts = true,
  emptyText = '还没有标签。导入文档后会自动生成，也可以手动创建。',
}: TagBoardProps) {
  const groups = sortTagGroups(tags);
  const chipSize: TagSize = size || (variant === 'detail' ? 'md' : 'sm');

  if (!groups.length) {
    return (
      <div className="tag-board-empty">
        <span className="empty-tag-icon">
          <Tags size={18} />
        </span>
        <p>{emptyText}</p>
      </div>
    );
  }

  return (
    <div className={`tag-board ${expanded ? 'is-expanded' : 'is-collapsed'} variant-${variant}`}>
      {groups.map((group, groupIndex) => {
        const meta = tagCategoryMeta(group.category);
        const sorted = [...group.tags].sort((a, b) => {
          const selectedDelta = Number(selectedIds.includes(b.id)) - Number(selectedIds.includes(a.id));
          if (selectedDelta !== 0) return selectedDelta;
          return (b.usage || 0) - (a.usage || 0) || a.name.localeCompare(b.name, 'zh-CN');
        });
        return (
          <section className="tag-group" key={group.category} style={{ '--group-color': meta.color } as React.CSSProperties}>
            <div className="tag-group-label">
              <span className="group-bar" />
              <div>
                <strong>{meta.label}</strong>
                <em>{sorted.length}</em>
              </div>
            </div>
            <TagScroller expanded={expanded}>
              {sorted.map((tag, index) => (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  size={chipSize}
                  active={selectedIds.includes(tag.id)}
                  count={showCounts ? tag.usage : undefined}
                  index={index + groupIndex}
                  onClick={onToggle}
                />
              ))}
            </TagScroller>
          </section>
        );
      })}
    </div>
  );
}
