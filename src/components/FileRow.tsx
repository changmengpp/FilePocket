import type { CSSProperties } from 'react';
import { Star } from 'lucide-react';
import type { FileItem, Tag } from '../types';
import { categoryVisual } from '../lib/visuals';
import { formatBytes, formatDate } from '../lib/format';
import { TagChip } from './TagChip';
import { FileMenu } from './FileMenu';
import { fileImageUrl } from './FileVisual';
import { CategoryIcon } from './Logo';
import type { FileAction } from './FileCard';

interface FileRowProps {
  file: FileItem;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  onOpenDetail: (file: FileItem) => void;
  onTagClick: (tag: Tag) => void;
  onAction: (action: FileAction, file: FileItem) => void;
  index?: number;
}

export function FileRow({ file, selected, onSelect, onOpenDetail, onTagClick, onAction, index = 0 }: FileRowProps) {
  const visual = categoryVisual(file.category);
  const visibleTags = file.tags.slice(0, 3);

  return (
    <div
      className={`file-row ${selected ? 'selected' : ''}`}
      style={{ '--enter-index': index } as CSSProperties}
      onClick={() => onOpenDetail(file)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onAction('open', file);
      }}
      role="row"
      tabIndex={0}
      onKeyDown={(event) => event.key === 'Enter' && onOpenDetail(file)}
    >
      <div className="row-check" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          className={`row-checkbox ${selected ? 'selected' : ''}`}
          onClick={() => onSelect(file.id, !selected)}
          aria-label={selected ? '取消选择' : '选择文件'}
          aria-pressed={selected}
        >
          {selected ? (
            <svg viewBox="0 0 12 12" width="10" height="10" fill="none">
              <path d="M2.2 6.1L4.7 8.6L9.8 3.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}
        </button>
      </div>

      <div className="row-name">
        <span className="row-thumb" style={{ '--row-color': visual.color } as CSSProperties}>
          {file.category === 'image' ? (
            <img src={fileImageUrl(file.id)} alt="" loading="lazy" />
          ) : (
            <CategoryIcon category={file.category} size={18} />
          )}
        </span>
        <div>
          <strong title={file.name}>{file.name}</strong>
          <span title={file.path}>{file.relativePath}</span>
        </div>
      </div>

      <div className="row-tags" onClick={(event) => event.stopPropagation()}>
        {visibleTags.length ? (
          visibleTags.map((tag) => <TagChip key={tag.id} tag={tag} size="xs" onClick={onTagClick} />)
        ) : (
          <span className="tag-empty">未标记</span>
        )}
        {file.tags.length > visibleTags.length ? <span className="tag-more">+{file.tags.length - visibleTags.length}</span> : null}
      </div>

      <div className="row-type">
        <span style={{ color: visual.color }}>{visual.label}</span>
        <em>.{file.ext || 'file'}</em>
      </div>

      <div className="row-size">{formatBytes(file.size)}</div>
      <div className="row-date" title={new Date(file.addedAt).toLocaleString()}>
        {formatDate(file.addedAt)}
      </div>

      <div className="row-actions" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          className={`icon-button row-star ${file.favorite ? 'active' : ''}`}
          onClick={() => onAction('favorite', file)}
          title={file.favorite ? '取消收藏' : '收藏'}
        >
          <Star size={14} fill={file.favorite ? 'currentColor' : 'none'} />
        </button>
        <FileMenu
          onOpen={() => onAction('open', file)}
          onReveal={() => onAction('reveal', file)}
          onFavorite={() => onAction('favorite', file)}
          favorite={file.favorite}
          onArchive={() => onAction('archive', file)}
          onSoftDelete={() => onAction('softDelete', file)}
          onSystemTrash={() => onAction('systemTrash', file)}
        />
      </div>
    </div>
  );
}
