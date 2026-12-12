import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, ExternalLink, FolderOpen, MoreHorizontal, Star, Trash2, Undo2 } from 'lucide-react';

interface FileMenuProps {
  onOpen: () => void;
  onReveal: () => void;
  onFavorite?: () => void;
  favorite?: boolean;
  onArchive?: () => void;
  onSoftDelete?: () => void;
  onSystemTrash?: () => void;
  onRestore?: () => void;
  triggerClassName?: string;
}

export function FileMenu({
  onOpen,
  onReveal,
  onFavorite,
  favorite,
  onArchive,
  onSoftDelete,
  onSystemTrash,
  onRestore,
  triggerClassName = 'icon-button',
}: FileMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const show = (event: React.MouseEvent) => {
    event.stopPropagation();
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 216;
    const height = 280;
    setPosition({
      top: Math.min(window.innerHeight - height - 12, rect.bottom + 6),
      left: Math.min(window.innerWidth - width - 12, Math.max(12, rect.right - width)),
    });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', () => setOpen(false), { once: true });
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const run = (action?: () => void) => {
    setOpen(false);
    action?.();
  };

  return (
    <>
      <button ref={buttonRef} type="button" className={triggerClassName} onClick={show} aria-label="更多操作" title="更多操作">
        <MoreHorizontal size={16} />
      </button>
      {open
        ? createPortal(
            <div ref={menuRef} className="context-menu" style={{ top: position.top, left: position.left }} role="menu">
              <button type="button" onClick={() => run(onOpen)}>
                <ExternalLink size={15} /> 用默认程序打开
              </button>
              <button type="button" onClick={() => run(onReveal)}>
                <FolderOpen size={15} /> 在文件夹中显示
              </button>
              {onFavorite ? (
                <button type="button" onClick={() => run(onFavorite)}>
                  <Star size={15} /> {favorite ? '取消收藏' : '收藏'}
                </button>
              ) : null}
              {onArchive ? (
                <button type="button" onClick={() => run(onArchive)}>
                  <Archive size={15} /> 打包为 ZIP
                </button>
              ) : null}
              <span className="menu-separator" />
              {onRestore ? (
                <button type="button" onClick={() => run(onRestore)}>
                  <Undo2 size={15} /> 从回收站恢复
                </button>
              ) : null}
              {onSoftDelete ? (
                <button type="button" onClick={() => run(onSoftDelete)}>
                  <Trash2 size={15} /> 排除该项目
                </button>
              ) : null}
              {onSystemTrash ? (
                <button type="button" className="danger" onClick={() => run(onSystemTrash)}>
                  <Trash2 size={15} /> 移入系统回收站…
                </button>
              ) : null}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
