import { useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import { AlertTriangle, ExternalLink, FileQuestion, FileWarning, LoaderCircle } from 'lucide-react';
import type { FileItem, PreviewPayload } from '../types';
import { PdfViewer } from './PdfViewer';
import { CodePreview, MarkdownPreview, PlainTextPreview } from './TextPreview';

interface PreviewPaneProps {
  file: FileItem;
  onOpen: () => void;
}

function PreviewState({ kind, message, onOpen }: { kind: string; message: string; onOpen: () => void }) {
  const icon =
    kind === 'missing' ? <FileWarning size={32} /> : kind === 'error' ? <AlertTriangle size={32} /> : <FileQuestion size={32} />;
  return (
    <div className="preview-state">
      {icon}
      <strong>{kind === 'missing' ? '原始文件不在这里了' : kind === 'too-large' ? '文件较大' : '暂无内置预览'}</strong>
      <p>{message}</p>
      <button type="button" className="button soft small" onClick={onOpen}>
        <ExternalLink size={14} /> 用默认程序打开
      </button>
      <span className="preview-safety">FilePocket 不会为了预览而转换或修改原文件。</span>
    </div>
  );
}

function SheetPreview({ payload }: { payload: Extract<PreviewPayload, { kind: 'sheet' }> }) {
  const [active, setActive] = useState(0);
  const sheet = payload.sheets[active];
  if (!sheet) return <div className="preview-state"><p>工作簿没有可见工作表。</p></div>;
  return (
    <div className="sheet-preview">
      {payload.sheets.length > 1 ? (
        <div className="sheet-tabs">
          {payload.sheets.map((item, index) => (
            <button key={`${item.name}-${index}`} type="button" className={index === active ? 'active' : ''} onClick={() => setActive(index)}>
              {item.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="sheet-scroll">
        <table>
          <tbody>
            {sheet.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className={rowIndex === 0 ? 'sheet-head' : ''}>
                <th className="row-number">{rowIndex + 1}</th>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} title={String(cell ?? '')}>
                    {String(cell ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!sheet.rows.length ? <p className="sheet-empty">这个工作表是空的。</p> : null}
      </div>
      <div className="sheet-foot">
        <span>{sheet.rows.length} 行 × {sheet.columns} 列</span>
        {sheet.truncated ? <span>仅预览前 300 行</span> : null}
      </div>
    </div>
  );
}

function SlidesPreview({ payload }: { payload: Extract<PreviewPayload, { kind: 'slides' }> }) {
  return (
    <div className="slides-preview">
      {payload.slides.map((slide) => (
        <article key={slide.index} className="slide-card-big">
          <span className="slide-number">{String(slide.index).padStart(2, '0')}</span>
          <div className="slide-canvas">
            <div className="slide-copy">
              <h3>{slide.title}</h3>
              {slide.lines.slice(1, 7).map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </div>
            {slide.images[0] ? <img src={slide.images[0].src} alt={slide.images[0].alt} /> : <span className="slide-orbit" />}
          </div>
        </article>
      ))}
      {!payload.slides.length ? <p className="preview-empty">演示文稿中没有可读取的幻灯片。</p> : null}
      {payload.slideCount > payload.slides.length ? (
        <p className="preview-note">仅预览前 {payload.slides.length} 页，共 {payload.slideCount} 页。</p>
      ) : null}
    </div>
  );
}

export function PreviewPane({ file, onOpen }: PreviewPaneProps) {
  const [payload, setPayload] = useState<PreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPayload(null);
    window.kura.files
      .preview(file.id)
      .then((result) => {
        if (!cancelled) setPayload(result);
      })
      .catch((error) => {
        if (!cancelled) setPayload({ kind: 'error', message: error instanceof Error ? error.message : '预览加载失败' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.id]);

  if (loading) {
    return (
      <div className="preview-loading">
        <LoaderCircle className="spin" size={26} />
        <strong>正在准备智能预览</strong>
        <span>本地解析，文件不会上传</span>
        <div className="loading-skeleton">
          <i /><i /><i /><i />
        </div>
      </div>
    );
  }

  if (!payload) return null;

  if (payload.kind === 'pdf') {
    return <PdfViewer fileId={file.id} />;
  }

  if (payload.kind === 'html') {
    const clean = DOMPurify.sanitize(payload.html, { USE_PROFILES: { html: true }, ADD_ATTR: ['target'] });
    return (
      <div className="document-preview-wrap">
        {payload.warnings.length ? (
          <div className="preview-warning">
            <AlertTriangle size={13} />
            {payload.warnings[0]}
          </div>
        ) : null}
        <div className="docx-preview prose" dangerouslySetInnerHTML={{ __html: clean }} />
      </div>
    );
  }

  if (payload.kind === 'sheet') return <SheetPreview payload={payload} />;
  if (payload.kind === 'slides') return <SlidesPreview payload={payload} />;

  if (payload.kind === 'image') {
    return (
      <div className="image-preview">
        <div className="image-checker">
          <img src={payload.url} alt={file.name} />
        </div>
        <span className="image-hint">双击卡片或点击「打开」使用系统查看器</span>
      </div>
    );
  }

  if (payload.kind === 'media') {
    return (
      <div className="media-preview">
        {payload.mime.startsWith('video') ? <video src={payload.url} controls /> : <audio src={payload.url} controls />}
      </div>
    );
  }

  if (payload.kind === 'markdown') return <MarkdownPreview text={payload.text} />;
  if (payload.kind === 'text') {
    const codeExts = ['py', 'js', 'ts', 'tsx', 'jsx', 'json', 'html', 'css', 'sh', 'ps1', 'sql', 'yml', 'yaml', 'go', 'rs', 'java', 'c', 'cpp'];
    return codeExts.includes(file.ext.toLowerCase()) ? (
      <CodePreview text={payload.text} ext={file.ext} />
    ) : (
      <PlainTextPreview text={payload.text} />
    );
  }

  return <PreviewState kind={payload.kind} message={payload.message} onOpen={onOpen} />;
}
