import type { CSSProperties } from 'react';
import type { FileItem } from '../types';
import { categoryVisual } from '../lib/visuals';
import { extLabel } from '../lib/format';
import { CategoryIcon } from './Logo';

export function fileImageUrl(id: string) {
  return `kura://file/${encodeURIComponent(id)}`;
}

export function FileGlyph({ file, size = 44 }: { file: FileItem; size?: number }) {
  const visual = categoryVisual(file.category);
  return (
    <span
      className="file-glyph"
      style={
        {
          width: size,
          height: size,
          '--glyph-color': visual.color,
          '--glyph-a': visual.coverA,
          '--glyph-b': visual.coverB,
        } as CSSProperties
      }
    >
      <CategoryIcon category={file.category} size={Math.round(size * 0.44)} />
    </span>
  );
}

export function CoverArt({ file }: { file: FileItem }) {
  const visual = categoryVisual(file.category);
  const style = { '--cover-a': visual.coverA, '--cover-b': visual.coverB, '--cover-color': visual.color } as CSSProperties;
  const ext = extLabel(file.ext);

  if (file.category === 'image') {
    return (
      <div className="cover-art cover-image" style={style}>
        <img src={fileImageUrl(file.id)} alt="" loading="lazy" draggable={false} />
        <span className="cover-shade" />
      </div>
    );
  }

  if (file.category === 'pdf') {
    return (
      <div className="cover-art cover-pdf" style={style}>
        <div className="paper paper-back" />
        <div className="paper">
          <span className="pdf-corner">PDF</span>
          <span className="paper-line w80" />
          <span className="paper-line w64" />
          <span className="paper-line w72" />
          <span className="paper-line w46" />
          <span className="paper-block" />
        </div>
        <span className="cover-ext">{ext}</span>
      </div>
    );
  }

  if (file.category === 'code') {
    return (
      <div className="cover-art cover-code" style={style}>
        <div className="code-window">
          <div className="code-dots">
            <i /><i /><i />
          </div>
          <span className="code-line w58" />
          <span className="code-line w76" />
          <span className="code-line w42 accent" />
          <span className="code-line w68" />
          <span className="code-line w34" />
        </div>
        <span className="cover-ext">{ext}</span>
      </div>
    );
  }

  if (file.category === 'sheet') {
    return (
      <div className="cover-art cover-sheet" style={style}>
        <div className="sheet-grid">
          {Array.from({ length: 16 }).map((_, index) => (
            <span key={index} className={index < 4 ? 'head' : index % 5 === 0 ? 'accent' : ''} />
          ))}
        </div>
        <span className="cover-ext">{ext}</span>
      </div>
    );
  }

  if (file.category === 'slides') {
    return (
      <div className="cover-art cover-slides" style={style}>
        <div className="slide-card back" />
        <div className="slide-card mid" />
        <div className="slide-card front">
          <span className="slide-kicker" />
          <span className="slide-title" />
          <span className="slide-title short" />
        </div>
        <span className="cover-ext">{ext}</span>
      </div>
    );
  }

  if (file.category === 'app') {
    return (
      <div className="cover-art cover-app" style={style}>
        <div className="app-tile">
          <CategoryIcon category="app" size={28} />
          <span>{ext}</span>
        </div>
        <span className="cover-ext">APP</span>
      </div>
    );
  }

  if (file.category === 'archive') {
    return (
      <div className="cover-art cover-archive" style={style}>
        <div className="archive-stack">
          <span /><span /><span />
          <CategoryIcon category="archive" size={30} />
        </div>
        <span className="cover-ext">{ext}</span>
      </div>
    );
  }

  return (
    <div className="cover-art cover-doc" style={style}>
      <div className="doc-page">
        <span className="doc-kicker" />
        <span className="doc-heading" />
        <span className="doc-line w84" />
        <span className="doc-line w68" />
        <span className="doc-line w76" />
        <span className="doc-line w52" />
        <span className="doc-stamp" style={{ background: visual.color }}>
          <CategoryIcon category={file.category} size={14} />
        </span>
      </div>
      <span className="cover-ext">{ext}</span>
    </div>
  );
}
