import { useEffect } from 'react';

interface SavedStyle {
  overflow: string;
  overscrollBehavior: string;
}

interface SavedMainStyle {
  el: HTMLElement;
  overflowY: string;
  overscrollBehavior: string;
}

let lockCount = 0;
let savedHtml: SavedStyle | null = null;
let savedBody: SavedStyle | null = null;
let savedMains: SavedMainStyle[] = [];

function applyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (lockCount === 0) {
    const html = document.documentElement;
    const body = document.body;

    savedHtml = {
      overflow: html.style.overflow,
      overscrollBehavior: html.style.overscrollBehavior,
    };
    savedBody = {
      overflow: body.style.overflow,
      overscrollBehavior: body.style.overscrollBehavior,
    };

    html.setAttribute('data-scroll-locked', 'true');
    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    savedMains = [];
    document.querySelectorAll('main').forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      savedMains.push({
        el: node,
        overflowY: node.style.overflowY,
        overscrollBehavior: node.style.overscrollBehavior,
      });
      node.style.overflowY = 'hidden';
      node.style.overscrollBehavior = 'none';
    });
  }
  lockCount += 1;
}

function releaseScrollLock(): void {
  if (typeof document === 'undefined') return;
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount > 0) return;

  const html = document.documentElement;
  const body = document.body;

  html.removeAttribute('data-scroll-locked');

  if (savedHtml) {
    html.style.overflow = savedHtml.overflow;
    html.style.overscrollBehavior = savedHtml.overscrollBehavior;
    savedHtml = null;
  }
  if (savedBody) {
    body.style.overflow = savedBody.overflow;
    body.style.overscrollBehavior = savedBody.overscrollBehavior;
    savedBody = null;
  }
  for (const item of savedMains) {
    item.el.style.overflowY = item.overflowY;
    item.el.style.overscrollBehavior = item.overscrollBehavior;
  }
  savedMains = [];
}

/**
 * Reference-counted scroll lock for modals.
 * Locks <html>, <body>, and panel <main> scroll containers so scrolling inside
 * a modal never scrolls the page behind it (including on nested modals).
 */
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    applyScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [active]);
}
