import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Trash2, X, Loader2 } from 'lucide-react';
import { useScrollLock } from '../../utils/useScrollLock';

export interface DeleteConfirmChip {
  label: string;
  mono?: boolean;
}

export interface DeleteConfirmModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  itemName: string;
  message?: string;
  warningText?: string;
  chips?: DeleteConfirmChip[];
  confirmLabel?: string;
  cancelLabel?: string;
  isDeleting?: boolean;
  isLightMode?: boolean;
  isRtl?: boolean;
  isEn?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * Standard universal deletion confirmation modal (Rule 18 / MODAL_GUIDELINES §6).
 * - Replaces all native window.confirm() / confirm() prompts
 * - Portal-rendered to document.body at z-[999995] with bottom-8 footer clearance
 * - Uses modal-backdrop-blur + data-modal-backdrop="true"
 */
export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  title,
  subtitle,
  itemName,
  message,
  warningText,
  chips = [],
  confirmLabel,
  cancelLabel,
  isDeleting = false,
  isLightMode = false,
  isRtl = true,
  isEn = false,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isDeleting, onCancel]);

  useScrollLock(isOpen);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      data-modal-backdrop="true"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      className="fixed top-0 left-0 right-0 bottom-8 z-[999995] flex items-center justify-center p-3 sm:p-6 bg-black/75 modal-backdrop-blur overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDeleting) {
          onCancel();
        }
      }}
    >
      <div
        className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden flex flex-col ${
          isLightMode
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-slate-950 border-rose-500/30 text-slate-100'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-3 px-5 py-4 border-b ${
            isLightMode
              ? 'bg-rose-50/70 border-rose-100'
              : 'bg-rose-950/25 border-rose-500/20'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`p-2 rounded-xl border shrink-0 ${
                isLightMode
                  ? 'bg-rose-100 border-rose-200 text-rose-600'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-400'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">{title}</h3>
              {subtitle && (
                <p className={`text-[11px] truncate mt-0.5 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className={`p-1.5 rounded-lg transition cursor-pointer disabled:opacity-40 ${
              isLightMode
                ? 'hover:bg-rose-100 text-slate-500 hover:text-slate-800'
                : 'hover:bg-white/10 text-slate-400 hover:text-white'
            }`}
            aria-label={isEn ? 'Close' : 'بستن'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          <div
            className={`rounded-xl border p-4 space-y-2.5 ${
              isLightMode
                ? 'bg-rose-50 border-rose-200 text-rose-950'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-100'
            }`}
          >
            <p className="leading-relaxed">
              {message ||
                (isEn
                  ? `Are you sure you want to delete "${itemName}"?`
                  : `آیا از حذف «${itemName}» مطمئن هستید؟`)}
            </p>
            <div className={`font-bold text-sm break-words ${isLightMode ? 'text-slate-950' : 'text-white'}`}>
              {itemName}
            </div>
            {chips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {chips.map((chip, idx) => (
                  <span
                    key={`${chip.label}-${idx}`}
                    className={`px-2 py-0.5 rounded-md border text-[11px] ${
                      chip.mono ? 'font-mono tabular-nums' : ''
                    } ${
                      isLightMode
                        ? 'bg-white border-rose-200 text-slate-700'
                        : 'bg-slate-900/80 border-rose-500/25 text-slate-200'
                    }`}
                  >
                    {chip.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          <p className={`text-[11px] leading-relaxed font-medium ${isLightMode ? 'text-rose-700' : 'text-rose-300'}`}>
            {warningText ||
              (isEn
                ? 'This action is permanent and cannot be undone.'
                : 'این عملیات دائمی و غیرقابل بازگشت است.')}
          </p>
        </div>

        {/* Footer */}
        <div
          className={`flex items-center justify-end gap-2 px-5 py-3.5 border-t ${
            isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-white/10'
          }`}
        >
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className={`px-4 py-2 rounded-lg text-xs font-medium border transition cursor-pointer disabled:opacity-40 ${
              isLightMode
                ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
            }`}
          >
            {cancelLabel || (isEn ? 'Cancel' : 'انصراف')}
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => void onConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer disabled:opacity-50"
          >
            {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>{confirmLabel || (isEn ? 'Delete Permanently' : 'حذف دائمی')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
