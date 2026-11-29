import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  message: string;
  title?: string;
  type: ToastType;
  duration: number;
  action?: ToastAction;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
}

interface ActiveConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

interface UIContextType {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType, title?: string, duration?: number, action?: ToastAction) => void;
  dismissToast: (id: string) => void;
  confirmDialog: (options: ConfirmOptions | string) => Promise<boolean>;
  activeConfirm: ActiveConfirm | null;
  resolveConfirm: (accepted: boolean) => void;
}

const UIContext = createContext<UIContextType | undefined>(undefined);

// Module-level bridge so non-React services (e.g. DatabaseService) can emit styled toasts
type ToastListener = (message: string, type?: ToastType, title?: string) => void;
const toastListeners = new Set<ToastListener>();

export function notifyToast(message: string, type: ToastType = 'info', title?: string) {
  toastListeners.forEach(fn => fn(message, type, title));
}

export const UIProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeConfirm, setActiveConfirm] = useState<ActiveConfirm | null>(null);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', title?: string, duration = 4200, action?: ToastAction) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const effectiveDuration = action ? Math.max(duration, 6500) : duration;
      setToasts(prev => [...prev.slice(-4), { id, message, title, type, duration: effectiveDuration, action }]);

      const timer = setTimeout(() => {
        dismissToast(id);
      }, effectiveDuration);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const listener: ToastListener = (msg, type, title) => showToast(msg, type, title);
    toastListeners.add(listener);
    return () => {
      toastListeners.delete(listener);
    };
  }, [showToast]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(t => clearTimeout(t));
      timersRef.current.clear();
    };
  }, []);

  const confirmDialog = useCallback((options: ConfirmOptions | string): Promise<boolean> => {
    const normalized: ConfirmOptions = typeof options === 'string' ? { message: options } : options;
    return new Promise<boolean>((resolve) => {
      setActiveConfirm({ ...normalized, resolve });
    });
  }, []);

  const resolveConfirm = useCallback((accepted: boolean) => {
    setActiveConfirm(prev => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  }, []);

  return (
    <UIContext.Provider value={{ toasts, showToast, dismissToast, confirmDialog, activeConfirm, resolveConfirm }}>
      {children}
    </UIContext.Provider>
  );
};

export const useUI = () => {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used within a UIProvider');
  return ctx;
};
