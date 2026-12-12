import { useEffect, useState } from 'react';
import { LockKeyhole, Minus, Moon, Square, Sun, X } from 'lucide-react';
import { LogoMark } from './Logo';

interface TitleBarProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function TitleBar({ theme, onToggleTheme }: TitleBarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!window.kura) return;
    window.kura.windowState().then((state) => setMaximized(state.maximized));
    return window.kura.on('window:maximized', (value) => setMaximized(Boolean(value)));
  }, []);

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <LogoMark size={27} />
        <div className="brand-word">
          <strong>FilePocket</strong>
        </div>
      </div>
      <div className="titlebar-drag">
        <span className="local-chip">
          <LockKeyhole size={11} />
          本地模式 · 文件不离开这台电脑
        </span>
      </div>
      <div className="titlebar-actions">
        <button type="button" className="icon-button title-theme" onClick={onToggleTheme} title={theme === 'dark' ? '切换浅色' : '切换深色'}>
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <div className="window-controls">
          <button type="button" className="window-button" onClick={() => window.kura.windowControl('minimize')} aria-label="最小化">
            <Minus size={15} />
          </button>
          <button type="button" className="window-button" onClick={() => window.kura.windowControl('maximize')} aria-label="最大化">
            {maximized ? <span className="restore-glyph" /> : <Square size={12} />}
          </button>
          <button type="button" className="window-button close" onClick={() => window.kura.windowControl('close')} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
