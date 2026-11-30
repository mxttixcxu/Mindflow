import React, { useEffect } from 'react';
import { useUI, ToastType } from '../context/UIContext';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

const TOAST_STYLES: Record<ToastType, { icon: React.ElementType; color: string; border: string; bg: string; bar: string }> = {
  success: {
    icon: CheckCircle2,
    color: 'text-emerald-400',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/10',
    bar: 'bg-emerald-500',
  },
  error: {
    icon: AlertCircle,
    color: 'text-rose-400',
    border: 'border-rose-500/30',
    bg: 'bg-rose-500/10',
    bar: 'bg-rose-500',
  },
  warning: {
    icon: AlertTriangle,
    color: 'text-amber-400',
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/10',
    bar: 'bg-amber-500',
  },
  info: {
    icon: Info,
    color: 'text-violet-400',
    border: 'border-violet-500/30',
    bg: 'bg-violet-500/10',
    bar: 'bg-violet-500',
  },
};

const UIOverlay: React.FC = () => {
  const { toasts, dismissToast, activeConfirm, resolveConfirm } = useUI();

  // Keyboard navigation for Confirm Modal (Esc = Cancel, Enter = Confirm for non-destructive modals only)
  useEffect(() => {
    if (!activeConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        resolveConfirm(false);
      } else if (e.key === 'Enter' && activeConfirm.variant !== 'danger') {
        e.stopImmediatePropagation();
        e.preventDefault();
        resolveConfirm(true);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeConfirm, resolveConfirm]);

  return (
    <>
      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-[calc(1rem+env(safe-area-inset-top))] right-4 sm:right-5 z-[200] flex flex-col gap-2.5 w-80 max-w-[calc(100vw-2rem)] pointer-events-none"
        >
          {toasts.map(toast => {
            const cfg = TOAST_STYLES[toast.type];
            const Icon = cfg.icon;
            return (
              <div
                key={toast.id}
                className={`pointer-events-auto bg-[var(--bg-card)]/95 backdrop-blur-xl border ${cfg.border} rounded-2xl shadow-2xl overflow-hidden animate-slide-up`}
              >
                <div className="p-3.5 flex items-start gap-3">
                  <div className={`p-1.5 rounded-xl ${cfg.bg} ${cfg.color} shrink-0 mt-0.5`}>
                    <Icon size={16} />
                  </div>
                  <div className="flex-1 min-w-0">
                    {toast.title && (
                      <div className="text-xs font-bold text-[var(--text-main)] mb-0.5">
                        {toast.title}
                      </div>
                    )}
                    <p className="text-xs text-[var(--text-main)]/90 leading-relaxed whitespace-pre-line break-words">
                      {toast.message}
                    </p>
                    {toast.action && (
                      <button
                        onClick={() => {
                          try { toast.action?.onClick(); } catch {}
                          dismissToast(toast.id);
                        }}
                        className="mt-2 inline-flex items-center px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-bold transition-colors"
                      >
                        {toast.action.label}
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => dismissToast(toast.id)}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-lg hover:bg-[var(--bg-input)] transition-colors shrink-0"
                    aria-label="Close notification"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="h-0.5 w-full bg-[var(--bg-input)]">
                  <div
                    className={`h-full ${cfg.bar}`}
                    style={{ animation: `toastShrink ${toast.duration}ms linear forwards` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Confirm Modal */}
      {activeConfirm && (
        <div
          onClick={() => resolveConfirm(false)}
          className="fixed inset-0 z-[210] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 animate-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden animate-scale-in"
          >
            <div className="p-6">
              <div className="flex items-start gap-3.5">
                <div
                  className={`p-2.5 rounded-xl shrink-0 ${
                    activeConfirm.variant === 'danger'
                      ? 'bg-rose-500/15 text-rose-400 border border-rose-500/25'
                      : 'bg-violet-500/15 text-violet-400 border border-violet-500/25'
                  }`}
                >
                  {activeConfirm.variant === 'danger' ? <AlertTriangle size={20} /> : <Info size={20} />}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-[var(--text-main)]">
                    {activeConfirm.title || (activeConfirm.variant === 'danger' ? 'Conferma Azione' : 'Conferma')}
                  </h3>
                  <p className="text-sm text-[var(--text-muted)] mt-1.5 leading-relaxed whitespace-pre-line">
                    {activeConfirm.message}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 mt-6">
                <button
                  autoFocus={activeConfirm.variant === 'danger'}
                  onClick={() => resolveConfirm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border)] transition-colors"
                >
                  {activeConfirm.cancelLabel || 'Annulla'}
                </button>
                <button
                  autoFocus={activeConfirm.variant !== 'danger'}
                  onClick={() => resolveConfirm(true)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-all shadow-lg ${
                    activeConfirm.variant === 'danger'
                      ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-500/20'
                      : 'bg-violet-600 hover:bg-violet-500 shadow-violet-500/20'
                  }`}
                >
                  {activeConfirm.confirmLabel || 'Conferma'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default UIOverlay;
