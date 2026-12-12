import type { CSSProperties } from 'react';
import { Star } from 'lucide-react';
import type { FileItem, Tag } from '../types';
import { categoryVisual } from '../lib/visuals';
import { formatBytes, formatDate, folderOf } from '../lib/format';
import { TagChip } from './TagChip';
import { FileMenu } from './FileMenu';
import { CoverArt } from './FileVisual';

export type FileAction = 'open' | 'reveal' | 'favorite' | 'archive' | 'softDelete' | 'systemTrash';

interface FileCardProps {
  file: FileItem;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  onOpenDetail: (file: FileItem) => void;
  onTagClick: (tag: Tag) => void;
  onAction: (action: FileAction, file: FileItem) => void;
  index?: number;
}

export function FileCard({ file, selected, onSelect, onOpenDetail, onTagClick, onAction, index = 0 }: FileCardProps) {
  const visual = categoryVisual(file.category);
  const relativeFolder = folderOf(file.relativePath);
  const tags = file.tags.slice(0, 4);

  return (
    <article
      data-file-card
      style={{ '--enter-index': index } as CSSProperties}
      className={`file-card ${selected ? 'selected' : ''}`}
      tabIndex={0}
      onClick={() => onOpenDetail(file)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onAction('open', file);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpenDetail(file);
      }}
      aria-label={file.name}
    >
      <div className="card-cover" style={{ '--cover-color': visual.color } as CSSProperties}>
        <CoverArt file={file} />
        <button
          type="button"
          className={`select-toggle ${selected ? 'selected' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(file.id, !selected);
          }}
          aria-label={selected ? '取消选择' : '选择文件'}
          aria-pressed={selected}
        >
          {selected ? (
            <svg viewBox="0 0 12 12" width="11" height="11" fill="none">
              <path d="M2.2 6.1L4.7 8.6L9.8 3.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}
        </button>
        <div className="card-top-actions">
          <button
            type="button"
            className={`icon-button card-star ${file.favorite ? 'active' : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              onAction('favorite', file);
            }}
            title={file.favorite ? '取消收藏' : '收藏'}
          >
            <Star size={15} fill={file.favorite ? 'currentColor' : 'none'} />
          </button>
          <FileMenu
            onOpen={() => onAction('open', file)}
            onReveal={() => onAction('reveal', file)}
            onFavorite={() => onAction('favorite', file)}
            favorite={file.favorite}
            onArchive={() => onAction('archive', file)}
            onSoftDelete={() => onAction('softDelete', file)}
            onSystemTrash={() => onAction('systemTrash', file)}
            triggerClassName="icon-button card-menu-trigger"
          />
        </div>
      </div>

      <div className="card-body">
        <div className="card-heading">
          <h3 title={file.name}>{file.name}</h3>
          <span className="card-folder" title={file.path}>
            {relativeFolder || '资料库根目录'}
          </span>
        </div>

        {file.isOversize ? (
          <div className="card-summary">
            <p>{file.aiSummary || file.summary || '文件超过预览上限，暂无摘要。可打开文件后使用 AI 提炼摘要。'}</p>
            <span>内容过长，仅展示摘要</span>
          </div>
        ) : null}

        {file.anomalyKind ? (
          <span className="card-anomaly">
            {file.anomalyKind === 'empty' ? '空文档 / 无可读正文' : '疑似乱码文档'}
          </span>
        ) : null}

        <div className="card-tags">
          {tags.length ? (
            <>
              {tags.map((tag) => (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  size="xs"
                  onClick={(item) => {
                    onTagClick(item);
                  }}
                />
              ))}
              {file.tags.length > tags.length ? <span className="tag-more">+{file.tags.length - tags.length}</span> : null}
            </>
          ) : (
            <span className="tag-empty">尚无标签</span>
          )}
        </div>

        <footer className="card-meta">
          <span className="meta-type" style={{ color: visual.color }}>
            <i style={{ background: visual.color }} />
            {visual.label}
          </span>
          <span>{formatDate(file.addedAt)}</span>
          <span>{formatBytes(file.size)}</span>
        </footer>
      </div>
    </article>
  );
}
