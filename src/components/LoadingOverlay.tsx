import { HardDrive, Search } from 'lucide-react';

interface LoadingOverlayProps {
  open: boolean;
  title: string;
  subtitle?: string;
  indexed?: number;
  pending?: number;
  current?: string;
  mode?: 'initial' | 'folder' | 'rescan';
  rootIndex?: number;
  rootTotal?: number;
  total?: number;
}

export function LoadingOverlay({
  open,
  title,
  subtitle,
  indexed = 0,
  pending = 0,
  current = '',
  mode = 'folder',
  rootIndex = 0,
  rootTotal = 0,
  total = 0,
}: LoadingOverlayProps) {
  if (!open) return null;
  const percent = total > 0
    ? Math.max(2, Math.min(100, Math.round((indexed / total) * 100)))
    : rootTotal > 0
      ? Math.max(4, Math.min(100, Math.round((rootIndex / rootTotal) * 100)))
      : 0;
  return (
    <div className="scan-panel" role="status" aria-live="polite">
      <div className="scan-dialog">
        <div className="scan-dialog-head">
          <span className="scan-icon">{mode === 'initial' ? <HardDrive size={20} /> : <Search size={20} />}</span>
          <div>
            <strong>{title}</strong>
            <span>{subtitle || '正在扫描文件并写入本地索引，不会移动或修改任何原文件。'}</span>
          </div>
        </div>

        <div className="scan-progress-block">
          <div className="scan-progress-meta">
            <span>已索引</span>
            <strong>{indexed.toLocaleString()}{total > 0 ? ` / ${total.toLocaleString()}` : ''} 个文件</strong>
            {pending > 0 ? <em>· 待解析正文 {pending}</em> : null}
            {rootTotal > 0 ? <em>· 文件夹 {Math.min(rootIndex + 1, rootTotal)}/{rootTotal}</em> : null}
          </div>
          <div className="scan-progress-track">
            <i style={{ width: `${percent}%` }} />
          </div>
          <p className="scan-current" title={current}>
            {current || '正在准备目录…'}
          </p>
        </div>

        <div className="scan-dialog-foot">
          <span className="scan-dot" />
          后台扫描中 · 可以继续浏览 · 原始文件位置不变
        </div>
      </div>
    </div>
  );
}
