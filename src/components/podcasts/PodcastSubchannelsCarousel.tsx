import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Podcast } from 'lucide-react';
import { PodcastCategoryDto } from '../../services/podcastApi';
import { PodcastCoverArt } from './PodcastCoverArt';

interface PodcastSubchannelsCarouselProps {
  categories: PodcastCategoryDto[];
  title: string;
  resetKey: string;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  countDirectChildren: (catId: string) => number;
  countBranchEpisodes: (catId: string) => number;
  onSelectCategory: (catId: string) => void;
}

const AUTO_ADVANCE_MS = 4000;

export const PodcastSubchannelsCarousel: React.FC<PodcastSubchannelsCarouselProps> = ({
  categories,
  title,
  resetKey,
  isLightMode,
  isEn,
  isRtl,
  countDirectChildren,
  countBranchEpisodes,
  onSelectCategory,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocusedWithin, setIsFocusedWithin] = useState(false);
  const [progressTick, setProgressTick] = useState(0);

  const mutedCls = isLightMode ? 'text-slate-600' : 'text-zinc-400';
  const controlBtnCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    : 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/15 hover:text-white';

  const measureOverflow = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setHasOverflow(el.scrollWidth > el.clientWidth + 6);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
    setProgressTick((t) => t + 1);
    const el = trackRef.current;
    if (el) {
      el.scrollTo({ left: 0, behavior: 'auto' });
    }
    const raf = window.requestAnimationFrame(measureOverflow);
    return () => window.cancelAnimationFrame(raf);
  }, [resetKey, categories.length, measureOverflow]);

  useEffect(() => {
    measureOverflow();
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measureOverflow);
      return () => window.removeEventListener('resize', measureOverflow);
    }
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureOverflow, categories.length]);

  const scrollToCardIndex = useCallback(
    (targetIdx: number) => {
      const el = trackRef.current;
      if (!el || categories.length === 0) return;
      const safeIdx = ((targetIdx % categories.length) + categories.length) % categories.length;
      const card = el.children.item(safeIdx) as HTMLElement | null;
      if (!card) return;
      const trackRect = el.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const delta = isRtl
        ? cardRect.right - trackRect.right
        : cardRect.left - trackRect.left;
      el.scrollTo({
        left: el.scrollLeft + delta,
        behavior: 'smooth',
      });
      setActiveIndex(safeIdx);
      setProgressTick((t) => t + 1);
    },
    [categories.length, isRtl]
  );

  const handleStep = useCallback(
    (direction: 'next' | 'prev') => {
      if (categories.length <= 1) return;
      const el = trackRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const currentAbsScroll = Math.abs(el.scrollLeft);
      if (direction === 'next') {
        if (currentAbsScroll >= maxScroll - 8 || activeIndex >= categories.length - 1) {
          scrollToCardIndex(0);
        } else {
          scrollToCardIndex(activeIndex + 1);
        }
      } else {
        if (currentAbsScroll <= 8 || activeIndex <= 0) {
          scrollToCardIndex(categories.length - 1);
        } else {
          scrollToCardIndex(activeIndex - 1);
        }
      }
    },
    [activeIndex, categories.length, scrollToCardIndex]
  );

  const autoRunning = hasOverflow && categories.length > 1 && !isPaused && !isHovered && !isFocusedWithin;

  useEffect(() => {
    if (!autoRunning) return;
    const timer = window.setInterval(() => {
      handleStep('next');
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [autoRunning, handleStep]);

  const handleManualScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el || categories.length === 0) return;
    const trackRect = el.getBoundingClientRect();
    let closestIdx = 0;
    let closestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children.item(i) as HTMLElement | null;
      if (!child) continue;
      const rect = child.getBoundingClientRect();
      const dist = Math.abs(
        isRtl ? rect.right - trackRect.right : rect.left - trackRect.left
      );
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
    }
    setActiveIndex(closestIdx);
  }, [categories.length, isRtl]);

  const dotCount = useMemo(() => Math.min(categories.length, 10), [categories.length]);
  const activeDot = categories.length > 0 ? activeIndex % dotCount : 0;

  if (categories.length === 0) return null;

  const PrevIcon = isRtl ? ChevronRight : ChevronLeft;
  const NextIcon = isRtl ? ChevronLeft : ChevronRight;

  return (
    <section
      className="space-y-3"
      aria-label={title}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocusedWithin(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocusedWithin(false);
        }
      }}
    >
      {/* Header row with compact carousel controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Podcast className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-extrabold tracking-tight truncate">{title}</h2>
          <span className={`text-[11px] tabular-nums shrink-0 ${mutedCls}`}>
            ({categories.length.toLocaleString(isEn ? 'en-US' : 'fa-IR')})
          </span>
        </div>

        {hasOverflow && categories.length > 1 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleStep('prev')}
              aria-label={isEn ? 'Previous sub-channel' : 'زیرکانال قبلی'}
              title={isEn ? 'Previous' : 'قبلی'}
              className={`w-7 h-7 rounded-full border inline-flex items-center justify-center transition cursor-pointer ${controlBtnCls}`}
            >
              <PrevIcon className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              aria-pressed={isPaused}
              aria-label={
                isPaused
                  ? isEn
                    ? 'Resume auto-scroll'
                    : 'ادامه حرکت خودکار'
                  : isEn
                  ? 'Pause auto-scroll'
                  : 'توقف حرکت خودکار'
              }
              title={
                isPaused
                  ? isEn
                    ? 'Resume auto-scroll'
                    : 'شروع حرکت خودکار'
                  : isEn
                  ? 'Pause auto-scroll'
                  : 'توقف حرکت خودکار'
              }
              className={`h-7 px-2.5 rounded-full border inline-flex items-center gap-1 text-[11px] font-medium transition cursor-pointer ${
                isPaused
                  ? isLightMode
                    ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                    : 'bg-rose-500/15 border-rose-500/30 text-rose-300 hover:bg-rose-500/25'
                  : controlBtnCls
              }`}
            >
              {isPaused ? (
                <Play className="w-3 h-3 fill-current" />
              ) : (
                <Pause className="w-3 h-3 fill-current" />
              )}
              <span className="hidden sm:inline">
                {isPaused
                  ? isEn
                    ? 'Paused'
                    : 'متوقف'
                  : isEn
                  ? 'Auto'
                  : 'خودکار'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleStep('next')}
              aria-label={isEn ? 'Next sub-channel' : 'زیرکانال بعدی'}
              title={isEn ? 'Next' : 'بعدی'}
              className={`w-7 h-7 rounded-full border inline-flex items-center justify-center transition cursor-pointer ${controlBtnCls}`}
            >
              <NextIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Single-row smooth carousel track */}
      <div className="relative">
        <div
          ref={trackRef}
          onScroll={handleManualScroll}
          className="flex flex-nowrap gap-3 overflow-x-auto scroll-smooth snap-x snap-mandatory py-1 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {categories.map((cat) => {
            const subCount = countDirectChildren(cat.id);
            const epCount = countBranchEpisodes(cat.id);
            const epLabel = `${epCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')} ${
              isEn ? (epCount === 1 ? 'ep' : 'eps') : 'اپیزود'
            }`;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={`group snap-start shrink-0 w-[236px] sm:w-[258px] flex items-center gap-3 p-2.5 rounded-2xl border text-start transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 ${
                  isLightMode
                    ? 'bg-white border-slate-200/90 hover:border-rose-300 hover:shadow-md shadow-xs'
                    : 'bg-white/[0.035] border-white/10 hover:bg-white/[0.07] hover:border-rose-500/40 shadow-sm'
                }`}
              >
                {/* Compact stacked artwork — slightly smaller than main channel banner icon (w-24 sm:w-28) */}
                <div className="w-[62px] sm:w-[70px] shrink-0 flex flex-col transition-transform duration-200 group-hover:-translate-y-0.5">
                  <div aria-hidden="true" className="w-full">
                    <div
                      className={`mx-2.5 h-[2px] rounded-t-[3px] ${
                        isLightMode ? 'bg-slate-300/95' : 'bg-white/20'
                      }`}
                    />
                    <div
                      className={`mx-1 h-[3px] mt-[1px] rounded-t-[4px] ${
                        isLightMode ? 'bg-slate-400/70' : 'bg-white/35'
                      }`}
                    />
                  </div>
                  <div
                    className={`relative aspect-square w-full mt-[1px] rounded-lg overflow-hidden ${
                      isLightMode
                        ? 'ring-1 ring-slate-900/10 shadow-xs'
                        : 'ring-1 ring-white/15 shadow-sm'
                    }`}
                  >
                    <PodcastCoverArt
                      src={cat.coverUrl}
                      title={cat.name}
                      categoryName={cat.name}
                      className="w-full h-full transition-transform duration-300 group-hover:scale-[1.04]"
                      roundedClass="rounded-lg"
                      iconClassName="w-6 h-6 sm:w-7 sm:h-7"
                    />
                  </div>
                </div>

                {/* Compact metadata */}
                <div className="flex-1 min-w-0 space-y-1">
                  <h3
                    className={`text-xs sm:text-[13px] font-bold leading-snug line-clamp-2 transition-colors ${
                      isLightMode
                        ? 'text-slate-900 group-hover:text-rose-600'
                        : 'text-zinc-100 group-hover:text-rose-400'
                    }`}
                  >
                    {cat.name}
                  </h3>
                  <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight ${mutedCls}`}>
                    <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
                      <Podcast className="w-3 h-3 text-rose-500 shrink-0" aria-hidden="true" />
                      {epLabel}
                    </span>
                    {subCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums whitespace-nowrap">
                          {subCount.toLocaleString(isEn ? 'en-US' : 'fa-IR')}{' '}
                          {isEn ? (subCount === 1 ? 'sub' : 'subs') : 'زیرکانال'}
                        </span>
                      </>
                    )}
                  </div>
                  {cat.ownerDepartment && (
                    <p className={`text-[10px] truncate opacity-80 ${mutedCls}`}>
                      {cat.ownerDepartment}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle carousel pagination dots */}
      {hasOverflow && categories.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 pt-0.5" aria-hidden="true">
          {Array.from({ length: dotCount }).map((_, idx) => {
            const active = idx === activeDot;
            return (
              <button
                key={`${idx}-${active ? progressTick : 0}`}
                type="button"
                tabIndex={-1}
                onClick={() => scrollToCardIndex(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                  active
                    ? 'w-5 bg-rose-500'
                    : isLightMode
                    ? 'w-1.5 bg-slate-300 hover:bg-slate-400'
                    : 'w-1.5 bg-white/20 hover:bg-white/40'
                }`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
};
