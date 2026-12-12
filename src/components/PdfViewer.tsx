import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileWarning, LoaderCircle, Minus, Plus } from 'lucide-react';

interface PdfViewerProps {
  fileId: string;
}

export function PdfViewer({ fileId }: PdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const measure = () => setContainerWidth(node.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [loading]);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: any = null;
    setLoading(true);
    setError(null);
    setDoc(null);
    setPage(1);
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = await import('pdfjs-dist/build/pdf.worker.min.js?url');
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const bytes = await window.kura.files.bytes(fileId);
        const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBufferLike);
        loadedDoc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
        if (cancelled) {
          loadedDoc.destroy();
          return;
        }
        setDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'PDF 加载失败');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      loadedDoc?.destroy?.();
    };
  }, [fileId]);

  useEffect(() => {
    if (!doc || !canvasRef.current || !containerWidth) return;
    let cancelled = false;
    let task: any = null;
    (async () => {
      try {
        setRendering(true);
        const pdfPage = await doc.getPage(page);
        const base = pdfPage.getViewport({ scale: 1 });
        const fit = Math.max(0.35, Math.min(2.2, (containerWidth - 48) / base.width));
        const viewport = pdfPage.getViewport({ scale: fit * zoom });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext('2d');
        if (!context) return;
        task = pdfPage.render({ canvasContext: context, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
        await task.promise;
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) setError(err?.message || '页面渲染失败');
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();
    return () => {
      cancelled = true;
      try {
        task?.cancel();
      } catch {
        // ignore
      }
    };
  }, [doc, page, zoom, containerWidth]);

  if (loading) {
    return (
      <div className="preview-loading pdf-loading">
        <LoaderCircle className="spin" size={24} />
        <span>正在解析 PDF…</span>
        <p>本地渲染，文件不会上传</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="preview-state">
        <FileWarning size={30} />
        <strong>PDF 无法预览</strong>
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <div className="pdf-pager">
          <button type="button" className="icon-button" onClick={() => setPage((prev) => Math.max(1, prev - 1))} disabled={page <= 1}>
            <ChevronLeft size={16} />
          </button>
          <span>
            <strong>{page}</strong> / {numPages}
          </span>
          <button type="button" className="icon-button" onClick={() => setPage((prev) => Math.min(numPages, prev + 1))} disabled={page >= numPages}>
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="pdf-zoom">
          <button type="button" className="icon-button" onClick={() => setZoom((prev) => Math.max(0.6, prev - 0.15))} disabled={zoom <= 0.6}>
            <Minus size={15} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button" onClick={() => setZoom((prev) => Math.min(2.4, prev + 0.15))} disabled={zoom >= 2.4}>
            <Plus size={15} />
          </button>
        </div>
        {rendering ? <span className="pdf-render-hint"><span className="spinner tiny" /> 渲染中</span> : null}
      </div>
      <div className="pdf-stage" ref={containerRef}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
