import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';

type Tone = 'default' | 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  detail?: string;
  tone: Tone;
}

interface ToastContextValue {
  toast: (message: string, options?: { tone?: Tone; detail?: string }) => void;
}

const ToastContext = createContext<ToastContextValue['toast']>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const toast = useCallback<ToastContextValue['toast']>(
    (message, options) => {
      counter.current += 1;
      const id = counter.current;
      const item: ToastItem = { id, message, detail: options?.detail, tone: options?.tone || 'default' };
      setItems((prev) => [...prev.slice(-3), item]);
      const timer = window.setTimeout(() => dismiss(id), options?.tone === 'error' ? 6000 : 3800);
      timers.current.set(id, timer);
    },
    [dismiss]
  );

  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast-${item.tone}`}>
            <span className="toast-icon">
              {item.tone === 'success' ? <CheckCircle2 size={17} /> : item.tone === 'error' ? <AlertTriangle size={17} /> : <Info size={17} />}
            </span>
            <div className="toast-copy">
              <strong>{item.message}</strong>
              {item.detail ? <span>{item.detail}</span> : null}
            </div>
            <button type="button" className="icon-button toast-close" onClick={() => dismiss(item.id)} aria-label="关闭提示">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
