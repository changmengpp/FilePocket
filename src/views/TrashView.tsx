import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  CalendarClock,
  Check,
  Clock3,
  FolderSearch,
  LoaderCircle,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { Bootstrap, FileItem } from '../types';
import { FileGlyph } from '../components/FileVisual';
import { TagChip } from '../components/TagChip';
import { ConfirmDialog, Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { errorMessage, formatBytes, formatDate, formatFullDate, relativePath } from '../lib/format';

interface TrashViewProps {
  boot: Bootstrap;
  onRefresh: () => Promise<void>;
}

type Pending = { mode: 'system' | 'purge' | 'delete'; ids: string[]; label: string } | null;

export function TrashView({ boot, onRefresh }: TrashViewProps) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [expired, setExpired] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'trashed' | 'system'>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [expiredOpen, setExpiredOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const toast = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const [items, expiredResult] = await Promise.all([window.kura.trash.list(), window.kura.trash.expired()]);
      setFiles(items);
      setExpired(expiredResult.files);
      setSelected((prev) => prev.filter((id) => items.some((item) => item.id === id && item.trashState === 'trashed')));
    } catch (error) {
      toast('读取回收站失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    let timer = 0;
    const off = window.kura.on('library:changed', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 500);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(
    () => files.filter((file) => (tab === 'all' ? true : file.trashState === tab)),
    [files, tab]
  );
  const softFiles = files.filter((file) => file.trashState === 'trashed');
  const systemFiles = files.filter((file) => file.trashState === 'system');
  const selectedItems = files.filter((file) => selected.includes(file.id) && file.trashState === 'trashed');
  const allSelected = filtered.filter((file) => file.trashState === 'trashed').length > 0 &&
    filtered.filter((file) => file.trashState === 'trashed').every((file) => selected.includes(file.id));

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleAll = () => {
    const restorable = filtered.filter((file) => file.trashState === 'trashed').map((file) => file.id);
    setSelected(allSelected ? [] : restorable);
  };

  const refreshAll = async () => {
    await load();
    await onRefresh();
  };

  const restore = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      await window.kura.files.restore(ids);
      toast(`已恢复 ${ids.length} 份文档的索引`, { tone: 'success', detail: '文件会重新出现在主列表。' });
      setSelected([]);
      await refreshAll();
    } catch (error) {
      toast('恢复失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const runPending = async () => {
    if (!pending) return;
    if (pending.mode === 'delete' && !ack) {
      toast('请先勾选确认项', { tone: 'error', detail: '永久删除原始文件需要明确确认。' });
      return;
    }
    setBusy(true);
    try {
      if (pending.mode === 'system') {
        const result = await window.kura.files.systemTrash(pending.ids);
        if (result.failed.length) {
          toast('部分文件未能移动', { tone: 'error', detail: result.failed[0].message });
        } else {
          toast('已移入 Windows 系统回收站', { tone: 'success' });
        }
      } else if (pending.mode === 'purge') {
        await window.kura.files.purgeIndex(pending.ids);
        toast('已从索引移除', { tone: 'success', detail: '原始文件仍保留在磁盘原位置。' });
      } else {
        const result = await window.kura.files.deletePermanent(pending.ids);
        if (result.failed.length) {
          toast('部分文件删除失败', { tone: 'error', detail: result.failed[0].message });
        } else {
          toast(`已永久删除 ${result.deleted.length} 个文件`, { tone: 'success', detail: '此操作已同时删除原文件与索引。' });
        }
      }
      setPending(null);
      setAck(false);
      setSelected([]);
      setExpiredOpen(false);
      await refreshAll();
    } catch (error) {
      toast('操作失败', { tone: 'error', detail: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const remaining = (file: FileItem) => {
    if (!file.deletedAt) return '—';
    const end = file.deletedAt + boot.config.trashRetentionDays * 86400_000;
    const days = Math.ceil((end - Date.now()) / 86400_000);
    return days >= 0 ? `还剩 ${days} 天` : `已到期 ${Math.abs(days)} 天`;
  };

  return (
    <div className="view trash-view">
      <header className="view-head">
        <div className="view-title">
          <span className="eyebrow">
            <span className="eyebrow-rule" />
            RECYCLE BIN
          </span>
          <h1>
            回收站
            <span className="count-badge">{files.length}</span>
          </h1>
          <p>默认删除只隐藏索引，原文件不动。只有你明确选择时，才会调用系统回收站或删除原文件。</p>
        </div>
        <div className="view-actions">
          <button type="button" className="button ghost small" onClick={() => setExpiredOpen(true)} disabled={!expired.length}>
            <CalendarClock size={14} />
            到期项 {expired.length ? `(${expired.length})` : ''}
          </button>
        </div>
      </header>

      <div className="trash-policy">
        <span className="policy-icon"><ShieldAlert size={18} /></span>
        <div>
          <strong>保留 {boot.config.trashRetentionDays} 天，但绝不自动删除</strong>
          <p>到期后 FilePocket 只会提示你确认。你可以选择仅移除索引（保留文件）或永久删除文件；不做任何选择时，文件会一直保留。</p>
        </div>
        {expired.length ? (
          <button type="button" className="button soft small" onClick={() => setExpiredOpen(true)}>
            查看 {expired.length} 个到期项
          </button>
        ) : null}
      </div>

      <div className="trash-tabs">
        <button type="button" className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>
          全部 <em>{files.length}</em>
        </button>
        <button type="button" className={tab === 'trashed' ? 'active' : ''} onClick={() => setTab('trashed')}>
          <ArchiveRestore size={14} /> 软件回收站 <em>{softFiles.length}</em>
        </button>
        <button type="button" className={tab === 'system' ? 'active' : ''} onClick={() => setTab('system')}>
          <Trash2 size={14} /> 系统回收站 <em>{systemFiles.length}</em>
        </button>
        <span className="trash-tabs-hint"><Clock3 size={12} /> 删除时间倒序</span>
      </div>

      {selectedItems.length ? (
        <div className="trash-actionbar">
          <span>已选择 {selectedItems.length} 项</span>
          <button type="button" className="button small soft" onClick={() => restore(selectedItems.map((file) => file.id))} disabled={busy}>
            <RotateCcw size={14} /> 恢复索引
          </button>
          <button
            type="button"
            className="button small ghost"
            onClick={() =>
              setPending({ mode: 'system', ids: selectedItems.map((file) => file.id), label: `${selectedItems.length} 个文件` })
            }
            disabled={busy}
          >
            <Trash2 size={14} /> 移入系统回收站
          </button>
          <button
            type="button"
            className="button small danger-ghost"
            onClick={() => setPending({ mode: 'purge', ids: selectedItems.map((file) => file.id), label: `${selectedItems.length} 个文件` })}
            disabled={busy}
          >
            仅移除索引
          </button>
          <button type="button" className="icon-button" onClick={() => setSelected([])} aria-label="取消选择">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="trash-loading"><LoaderCircle size={22} className="spin" /> 正在读取回收站…</div>
      ) : !filtered.length ? (
        <div className="empty-state">
          <ArchiveRestore size={32} />
          <strong>这里空空的</strong>
          <p>{tab === 'system' ? '还没有文件被移入 Windows 系统回收站。' : '被排除的文档会出现在这里，原始文件始终保持原位。'}</p>
        </div>
      ) : (
        <div className="trash-list">
          <div className="trash-list-head">
            <button type="button" className={`row-checkbox ${allSelected ? 'selected' : ''}`} onClick={toggleAll} aria-label="全选可恢复项">
              {allSelected ? <Check size={10} /> : null}
            </button>
            <span>文件</span>
            <span>标签</span>
            <span>删除时间</span>
            <span>保留状态</span>
            <span />
          </div>
          {filtered.map((file) => (
            <div className="trash-row" key={file.id} data-trash-item>
              <button
                type="button"
                className={`row-checkbox ${selected.includes(file.id) ? 'selected' : ''}`}
                onClick={() => file.trashState === 'trashed' && toggle(file.id)}
                disabled={file.trashState !== 'trashed'}
                aria-label="选择"
              >
                {selected.includes(file.id) ? <Check size={10} /> : null}
              </button>
              <div className="trash-file">
                <FileGlyph file={file} size={40} />
                <div>
                  <strong>{file.name}</strong>
                  <span title={file.path}>{file.relativePath} · {formatBytes(file.size)}</span>
                </div>
              </div>
              <div className="trash-tags">
                {file.tags.slice(0, 3).map((tag) => (
                  <TagChip key={tag.id} tag={tag} size="xs" />
                ))}
                {file.tags.length > 3 ? <span className="tag-more">+{file.tags.length - 3}</span> : null}
                {!file.tags.length ? <span className="tag-empty">未标记</span> : null}
              </div>
              <div className="trash-date" title={formatFullDate(file.deletedAt)}>
                {formatDate(file.deletedAt)}
              </div>
              <div className="trash-retention">
                {file.trashState === 'trashed' ? (
                  <span className={remaining(file).startsWith('已到期') ? 'overdue' : ''}>
                    <Clock3 size={12} /> {remaining(file)}
                  </span>
                ) : (
                  <span className="system-state"><Trash2 size={12} /> 系统回收站</span>
                )}
              </div>
              <div className="trash-actions">
                {file.trashState === 'trashed' ? (
                  <>
                    <button type="button" className="text-button" onClick={() => restore([file.id])} disabled={busy}>
                      <RotateCcw size={13} /> 恢复
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      title="仅移除索引，保留原文件"
                      onClick={() => setPending({ mode: 'purge', ids: [file.id], label: file.name })}
                      disabled={busy}
                    >
                      <FolderSearch size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-button danger-hover"
                      title="永久删除原文件"
                      onClick={() => setPending({ mode: 'delete', ids: [file.id], label: file.name })}
                      disabled={busy}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setPending({ mode: 'purge', ids: [file.id], label: file.name })}
                  >
                    仅移除索引
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {pending ? (
        <ConfirmDialog
          title={
            pending.mode === 'system'
              ? '移入 Windows 系统回收站？'
              : pending.mode === 'purge'
                ? '仅移除索引？'
                : '永久删除原始文件？'
          }
          danger={pending.mode !== 'purge'}
          busy={busy}
          confirmLabel={
            pending.mode === 'system' ? '调用系统回收站' : pending.mode === 'purge' ? '移除索引' : '永久删除文件'
          }
          description={
            <>
              <p>
                操作对象：<strong>{pending.label}</strong>
              </p>
              {pending.mode === 'system' ? (
                <p>会调用 Windows 系统回收站 API 移动原始文件，FilePocket 无法直接恢复。</p>
              ) : pending.mode === 'purge' ? (
                <p>只删除 FilePocket 索引与标签关联，<strong>原始文件仍然完整保留</strong>在磁盘上。</p>
              ) : (
                <p className="danger-copy">将从磁盘永久删除原始文件与索引，无法通过 FilePocket 或系统回收站恢复。</p>
              )}
            </>
          }
          extra={
            pending.mode === 'delete' ? (
              <label className="ack-check">
                <input type="checkbox" checked={ack} onChange={(event) => setAck(event.target.checked)} />
                <span>我了解这会永久删除原文件，且无法撤销。</span>
              </label>
            ) : null
          }
          onCancel={() => {
            setPending(null);
            setAck(false);
          }}
          onConfirm={runPending}
        />
      ) : null}

      {expiredOpen ? (
        <Modal
          title={`有 ${expired.length} 项超过保留期`}
          subtitle={`保留策略为 ${boot.config.trashRetentionDays} 天。FilePocket 没有自动删除任何文件。`}
          onClose={() => setExpiredOpen(false)}
          width={640}
          footer={
            <>
              <button type="button" className="button ghost" onClick={() => setExpiredOpen(false)}>
                暂不处理
              </button>
              <button
                type="button"
                className="button soft"
                disabled={!expired.length || busy}
                onClick={() => {
                  setExpiredOpen(false);
                  setPending({ mode: 'purge', ids: expired.map((file) => file.id), label: `${expired.length} 个到期项` });
                }}
              >
                仅移除索引
              </button>
              <button
                type="button"
                className="button danger"
                disabled={!expired.length || busy}
                onClick={() => {
                  setExpiredOpen(false);
                  setPending({ mode: 'delete', ids: expired.map((file) => file.id), label: `${expired.length} 个到期项` });
                }}
              >
                永久删除文件…
              </button>
            </>
          }
        >
          {expired.length ? (
            <div className="expired-list">
              <div className="expired-warning">
                <AlertTriangle size={16} />
                <p>这些文档的索引已在回收站中超过 {boot.config.trashRetentionDays} 天。请逐一确认，不会自动删除。</p>
              </div>
              {expired.slice(0, 12).map((file) => (
                <div key={file.id} className="expired-item">
                  <FileGlyph file={file} size={34} />
                  <div>
                    <strong>{file.name}</strong>
                    <span>{file.relativePath}</span>
                  </div>
                  <em>{remaining(file)}</em>
                </div>
              ))}
              {expired.length > 12 ? <p className="preview-note">还有 {expired.length - 12} 项未显示。</p> : null}
            </div>
          ) : (
            <p className="preview-note">已没有到期项。</p>
          )}
        </Modal>
      ) : null}
    </div>
  );
}
