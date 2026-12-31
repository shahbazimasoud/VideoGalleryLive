import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

export interface ActionMenuPortalProps {
  items: ActionMenuItem[];
  isLightMode?: boolean;
  isRtl?: boolean;
  ariaLabel?: string;
}

/**
 * Standard 3-Dots Action Menu (Rule 17 / MODAL_GUIDELINES §5).
 * - Replaces multiple inline row buttons in tables and lists
 * - Renders via createPortal(..., document.body) with auto-positioning and outside-click dismissal
 */
export const ActionMenuPortal: React.FC<ActionMenuPortalProps> = ({
  items,
  isLightMode = false,
  isRtl = true,
  ariaLabel = 'Actions',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = items.filter((item) => !item.hidden);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 200;
    const estHeight = Math.max(80, visibleItems.length * 36 + 16);
    const spaceBelow = window.innerHeight - 36 - rect.bottom;
    const openUp = spaceBelow < estHeight && rect.top > estHeight;
    const top = openUp
      ? Math.max(12, rect.top - estHeight - 6)
      : Math.min(window.innerHeight - 44 - estHeight, rect.bottom + 6);

    let left = isRtl ? rect.left : rect.right - menuWidth;
    left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, left));
    setCoords({ top, left, openUp });
  }, [isRtl, visibleItems.length]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => setOpen(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, updatePosition]);

  if (visibleItems.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`p-1.5 rounded-lg border transition cursor-pointer ${
          isLightMode
            ? 'border-transparent text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
            : 'border-transparent text-slate-400 hover:bg-white/10 hover:text-white'
        }`}
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[999980]"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
              }}
              aria-hidden="true"
            />
            <div
              ref={menuRef}
              dir={isRtl ? 'rtl' : 'ltr'}
              role="menu"
              style={{ top: coords.top, left: coords.left, width: 200 }}
              className={`fixed z-[999985] rounded-xl border p-1.5 shadow-2xl backdrop-blur-xl ${
                isLightMode
                  ? 'bg-white/98 border-slate-200 text-slate-800'
                  : 'bg-slate-900/98 border-white/15 text-slate-200'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <React.Fragment key={item.id}>
                    {item.dividerBefore && (
                      <div className={`my-1 border-t ${isLightMode ? 'border-slate-200' : 'border-white/10'}`} />
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setOpen(false);
                        item.onClick();
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-start transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        item.danger
                          ? isLightMode
                            ? 'text-rose-600 hover:bg-rose-50'
                            : 'text-rose-400 hover:bg-rose-500/15'
                          : isLightMode
                          ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">{item.label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          </>,
          document.body
        )}
    </>
  );
};
