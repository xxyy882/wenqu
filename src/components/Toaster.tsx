import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastDetail, ToastType } from '../lib/toast';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

let counter = 0;

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<ToastDetail>).detail;
      if (!detail?.message) return;
      counter += 1;
      const item = { id: counter, message: detail.message, type: detail.type ?? 'info' };
      setItems((current) => [...current.slice(-3), item]);
      window.setTimeout(() => {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
      }, item.type === 'error' ? 5200 : 3200);
    };
    window.addEventListener('wenqu:toast', onToast);
    return () => window.removeEventListener('wenqu:toast', onToast);
  }, []);

  if (!items.length) return null;

  return (
    <div className="toaster" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <div className={`toast toast-${item.type}`} key={item.id}>
          {item.type === 'success' ? <CheckCircle2 size={17} /> : item.type === 'error' ? <AlertCircle size={17} /> : <Info size={17} />}
          <span>{item.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
            aria-label="关闭提示"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
