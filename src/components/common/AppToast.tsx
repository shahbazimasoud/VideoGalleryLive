import React from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface AppToastMessage {
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface AppToastProps {
  toast: AppToastMessage | null;
  isLightMode?: boolean;
  isRtl?: boolean;
  onDismiss: () => void;
}

/**
 * Portal-rendered floating toast notification (replaces raw alert() & prevents scrolled-away inline banners).
 * Anchored at bottom-10 so it always stays cleanly above the h-8 footer bar.
 */
export const AppToast: React.FC<AppToastProps> = ({
  toast,
  isLightMode = false,
  isRtl = true,
  onDismiss,
}) => {
  if (!toast || typeof document === 'undefined') return null;

  const toneCls =
    toast.type === 'success'
      ? isLightMode
        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
        : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-100'
      : toast.type === 'error'
      ? isLightMode
        ? 'bg-rose-50 border-rose-300 text-rose-900'
        : 'bg-rose-950/95 border-rose-500/40 text-rose-100'
      : isLightMode
      ? 'bg-blue-50 border-blue-300 text-blue-900'
      : 'bg-slate-900/95 border-blue-500/40 text-blue-100';

  const Icon =
    toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : Info;

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
      className={`fixed bottom-11 ${
        isRtl ? 'left-4' : 'right-4'
      } z-[1000010] max-w-md w-[calc(100vw-2rem)] sm:w-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-xl text-xs font-medium animate-fadeIn ${toneCls}`}
    >
      <span className="inline-flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="leading-snug break-words">{toast.text}</span>
      </span>
      <button
        type="button"
        onClick={onDismiss}
        className="p-1 rounded-md opacity-70 hover:opacity-100 transition cursor-pointer shrink-0"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>,
    document.body
  );
};
