import React, { useMemo, useState } from 'react';
import {
  AnalyticsCategoryPoint,
  AnalyticsDailyPoint,
  AnalyticsHourlyPoint,
  AnalyticsWatchSlotPoint,
  AnalyticsWeekdayPoint,
  AnalyticsWeeklyPoint,
  formatWatchDuration,
} from '../../services/galleryApi';

export type AnalyticsMetricKey = 'watchSeconds' | 'views' | 'shares' | 'likes' | 'downloads';

const METRIC_COLORS: Record<AnalyticsMetricKey, { stroke: string; fill: string; bar: string; peak: string }> = {
  watchSeconds: { stroke: '#06b6d4', fill: '#06b6d4', bar: '#0891b2', peak: '#f59e0b' },
  views: { stroke: '#3b82f6', fill: '#3b82f6', bar: '#2563eb', peak: '#f59e0b' },
  shares: { stroke: '#10b981', fill: '#10b981', bar: '#059669', peak: '#f59e0b' },
  likes: { stroke: '#f43f5e', fill: '#f43f5e', bar: '#e11d48', peak: '#f59e0b' },
  downloads: { stroke: '#8b5cf6', fill: '#8b5cf6', bar: '#7c3aed', peak: '#f59e0b' },
};

const CAT_PALETTE: Record<string, string> = {
  emerald: '#10b981',
  cobalt: '#3b82f6',
  blue: '#3b82f6',
  indigo: '#6366f1',
  cyan: '#06b6d4',
  amber: '#f59e0b',
  rose: '#f43f5e',
  violet: '#8b5cf6',
  purple: '#a855f7',
  sky: '#0ea5e9',
  teal: '#14b8a6',
  orange: '#f97316',
  slate: '#64748b',
};

const FALLBACK_COLORS = ['#06b6d4', '#3b82f6', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#14b8a6', '#f97316'];

export function getCategoryHex(colorName: string, idx = 0): string {
  return CAT_PALETTE[(colorName || '').toLowerCase()] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

export function formatShortDate(dateKey: string, isEn: boolean): string {
  if (!dateKey) return '';
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(isEn ? 'en-US' : 'fa-IR', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  } catch {
    return dateKey;
  }
}

export function formatMetricValue(val: number, metric: AnalyticsMetricKey, isEn: boolean): string {
  if (metric === 'watchSeconds') return formatWatchDuration(val, isEn);
  return Math.round(val || 0).toLocaleString(isEn ? 'en-US' : 'fa-IR');
}

function buildCompactAxisVal(val: number, metric: AnalyticsMetricKey, isEn: boolean): string {
  const loc = isEn ? 'en-US' : 'fa-IR';
  if (metric === 'watchSeconds') {
    if (val >= 3600) return `${(val / 3600).toFixed(1).replace(/\.0$/, '')}${isEn ? 'h' : 'س'}`;
    if (val >= 60) return `${Math.round(val / 60)}${isEn ? 'm' : 'د'}`;
    return `${Math.round(val)}${isEn ? 's' : 'ث'}`;
  }
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return Math.round(val).toLocaleString(loc);
}

// ============================================================
// 1. Daily Trend Area / Line Chart
// ============================================================

export const TrendAreaChart: React.FC<{
  data: AnalyticsDailyPoint[];
  metric: AnalyticsMetricKey;
  metricLabel: string;
  watchLabel?: string;
  viewsLabel?: string;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}> = ({ data, metric, metricLabel, watchLabel, viewsLabel, isLightMode, isEn, isRtl }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const colors = METRIC_COLORS[metric];
  const loc = isEn ? 'en-US' : 'fa-IR';

  const W = 760;
  const H = 240;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { maxVal, avgVal, points, linePath, areaPath, ticks } = useMemo(() => {
    const vals = data.map((d) => Number(d[metric] || 0));
    const rawMax = Math.max(0, ...vals);
    const max = rawMax <= 0 ? 4 : Math.ceil(rawMax * 1.15);
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    const stepX = data.length > 1 ? plotW / (data.length - 1) : 0;
    const pts = data.map((d, idx) => {
      const v = Number(d[metric] || 0);
      const x = data.length > 1 ? padL + idx * stepX : padL + plotW / 2;
      const y = padT + plotH - (v / max) * plotH;
      return { x, y, v, d };
    });

    let line = '';
    if (pts.length === 1) {
      line = `M ${pts[0].x} ${pts[0].y}`;
    } else if (pts.length > 1) {
      // Smooth monotone-style quadratic curve segments clamped to plot bounds
      line = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const cx = (prev.x + curr.x) / 2;
        line += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
      }
    }

    const baseLineY = padT + plotH;
    const area =
      pts.length > 1
        ? `${line} L ${pts[pts.length - 1].x} ${baseLineY} L ${pts[0].x} ${baseLineY} Z`
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      y: padT + plotH - t * plotH,
      val: max * t,
    }));

    return { maxVal: max, avgVal: avg, points: pts, linePath: line, areaPath: area, ticks: yTicks };
  }, [data, metric, plotH, plotW]);

  const xLabelIndices = useMemo(() => {
    if (data.length <= 7) return data.map((_, i) => i);
    const maxLabels = 7;
    const step = Math.ceil((data.length - 1) / (maxLabels - 1));
    const set = new Set<number>();
    for (let i = 0; i < data.length; i += step) set.add(i);
    set.add(data.length - 1);
    return Array.from(set).sort((a, b) => a - b);
  }, [data.length]);

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;
  const avgY = maxVal > 0 ? padT + plotH - (avgVal / maxVal) * plotH : padT + plotH;
  const gradId = `vg-trend-grad-${metric}`;

  const gridColor = isLightMode ? '#e2e8f0' : 'rgba(255,255,255,0.08)';
  const labelColor = isLightMode ? '#64748b' : '#94a3b8';

  return (
    <div className="relative w-full select-none" dir="ltr">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-56 sm:h-64 overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colors.fill} stopOpacity={isLightMode ? 0.28 : 0.34} />
            <stop offset="100%" stopColor={colors.fill} stopOpacity={0.02} />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={padL}
              y1={t.y}
              x2={W - padR}
              y2={t.y}
              stroke={gridColor}
              strokeWidth={1}
              strokeDasharray={i === 0 ? undefined : '3 4'}
            />
            <text
              x={padL - 8}
              y={t.y + 4}
              textAnchor="end"
              fill={labelColor}
              fontSize="10"
              className="tabular-nums font-mono"
            >
              {buildCompactAxisVal(t.val, metric, isEn)}
            </text>
          </g>
        ))}

        {/* Average dashed line */}
        {avgVal > 0 && (
          <g>
            <line
              x1={padL}
              y1={avgY}
              x2={W - padR}
              y2={avgY}
              stroke={isLightMode ? '#94a3b8' : 'rgba(248,250,252,0.32)'}
              strokeWidth={1}
              strokeDasharray="5 5"
            />
          </g>
        )}

        {/* Area & Line */}
        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={colors.stroke}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Data dots when sparse */}
        {points.length <= 32 &&
          points.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={hoverIdx === i ? 5 : 2.5}
              fill={hoverIdx === i ? colors.stroke : isLightMode ? '#ffffff' : '#0f172a'}
              stroke={colors.stroke}
              strokeWidth={hoverIdx === i ? 2.5 : 1.75}
              className="transition-all duration-150"
            />
          ))}

        {/* X axis labels */}
        {xLabelIndices.map((idx) => {
          const p = points[idx];
          if (!p) return null;
          return (
            <text
              key={idx}
              x={p.x}
              y={H - 10}
              textAnchor="middle"
              fill={labelColor}
              fontSize="10"
              className="tabular-nums"
            >
              {formatShortDate(p.d.date, isEn)}
            </text>
          );
        })}

        {/* Active Hover Crosshair */}
        {hovered && (
          <g pointerEvents="none">
            <line
              x1={hovered.x}
              y1={padT}
              x2={hovered.x}
              y2={padT + plotH}
              stroke={colors.stroke}
              strokeOpacity={0.5}
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />
            <circle cx={hovered.x} cy={hovered.y} r={8} fill={colors.stroke} fillOpacity={0.22} />
            <circle cx={hovered.x} cy={hovered.y} r={4.5} fill={colors.stroke} stroke="#ffffff" strokeWidth={2} />
          </g>
        )}

        {/* Invisible Hover Hit Zones */}
        {points.map((p, i) => {
          const colW = data.length > 1 ? plotW / (data.length - 1) : plotW;
          return (
            <rect
              key={i}
              x={p.x - colW / 2}
              y={padT}
              width={Math.max(colW, 12)}
              height={plotH}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => setHoverIdx(i)}
            />
          );
        })}
      </svg>

      {/* Floating Tooltip */}
      {hovered && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          style={{
            left: `${Math.min(78, Math.max(22, (hovered.x / W) * 100))}%`,
            top: '8px',
            transform: 'translateX(-50%)',
          }}
          className={`pointer-events-none absolute z-30 min-w-[180px] rounded-xl border px-3 py-2.5 text-xs shadow-xl backdrop-blur-md transition-opacity duration-100 ${
            isLightMode
              ? 'bg-white/95 border-slate-200 text-slate-900'
              : 'bg-slate-900/95 border-white/15 text-slate-100'
          }`}
        >
          <div className={`font-bold pb-1 mb-1 border-b ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
            {formatShortDate(hovered.d.date, isEn)}
          </div>
          <div className="space-y-1 tabular-nums text-[11px]">
            <div className="flex items-center justify-between gap-4 font-semibold" style={{ color: colors.stroke }}>
              <span>{metricLabel}</span>
              <span>{formatMetricValue(hovered.d[metric], metric, isEn)}</span>
            </div>
            <div className={`flex items-center justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{watchLabel || (isEn ? 'Watch time' : 'زمان تماشا')}</span>
              <span>{formatWatchDuration(hovered.d.watchSeconds, isEn)}</span>
            </div>
            <div className={`flex items-center justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{viewsLabel || (isEn ? 'Views' : 'بازدید')}</span>
              <span>{hovered.d.views.toLocaleString(loc)}</span>
            </div>
            <div className={`flex items-center justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{isEn ? 'Shares / Likes' : 'اشتراک / لایک'}</span>
              <span>
                {hovered.d.shares.toLocaleString(loc)} / {hovered.d.likes.toLocaleString(loc)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 2. Weekly Watch Time Bar Chart with Peak Week Identification
// ============================================================

export const WeeklyPeakBarChart: React.FC<{
  data: AnalyticsWeeklyPoint[];
  avgWatchSeconds: number;
  avgViews: number;
  showViewsOverlay: boolean;
  watchLabel?: string;
  viewsLabel?: string;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}> = ({ data, avgWatchSeconds, avgViews, showViewsOverlay, watchLabel, viewsLabel, isLightMode, isEn, isRtl }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const loc = isEn ? 'en-US' : 'fa-IR';

  const useWatch = data.some((w) => w.watchSeconds > 0);
  const W = 760;
  const H = 260;
  const padL = 48;
  const padR = 20;
  const padT = 28;
  const padB = 40;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { maxVal, maxViews, avgVal, bars, ticks, viewsLinePath } = useMemo(() => {
    const vals = data.map((w) => (useWatch ? w.watchSeconds : w.views));
    const vVals = data.map((w) => w.views);
    const rawMax = Math.max(0, ...vals);
    const max = rawMax <= 0 ? 4 : Math.ceil(rawMax * 1.2);
    const mViews = Math.max(1, ...vVals);
    const avg = useWatch ? avgWatchSeconds : avgViews;

    const slotW = data.length > 0 ? plotW / data.length : plotW;
    const barW = Math.min(48, Math.max(8, slotW * 0.62));

    const bList = data.map((w, idx) => {
      const val = useWatch ? w.watchSeconds : w.views;
      const cx = padL + idx * slotW + slotW / 2;
      const h = (val / max) * plotH;
      const y = padT + plotH - h;
      const vy = padT + plotH - (w.views / mViews) * plotH;
      return { x: cx - barW / 2, cx, y, h, barW, val, vy, w };
    });

    const vLine =
      showViewsOverlay && useWatch && bList.length > 1
        ? bList.map((b, i) => `${i === 0 ? 'M' : 'L'} ${b.cx} ${b.vy}`).join(' ')
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      y: padT + plotH - t * plotH,
      val: max * t,
    }));

    return { maxVal: max, maxViews: mViews, avgVal: avg, bars: bList, ticks: yTicks, viewsLinePath: vLine };
  }, [data, useWatch, avgWatchSeconds, avgViews, showViewsOverlay, plotH, plotW]);

  const xLabelStep = data.length > 10 ? Math.ceil(data.length / 8) : 1;
  const avgY = maxVal > 0 ? padT + plotH - (avgVal / maxVal) * plotH : padT + plotH;
  const hovered = hoverIdx !== null ? bars[hoverIdx] : null;
  const gridColor = isLightMode ? '#e2e8f0' : 'rgba(255,255,255,0.08)';
  const labelColor = isLightMode ? '#64748b' : '#94a3b8';

  return (
    <div className="relative w-full select-none" dir="ltr">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-60 sm:h-72 overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Grid */}
        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={padL}
              y1={t.y}
              x2={W - padR}
              y2={t.y}
              stroke={gridColor}
              strokeWidth={1}
              strokeDasharray={i === 0 ? undefined : '3 4'}
            />
            <text
              x={padL - 8}
              y={t.y + 4}
              textAnchor="end"
              fill={labelColor}
              fontSize="10"
              className="tabular-nums font-mono"
            >
              {buildCompactAxisVal(t.val, useWatch ? 'watchSeconds' : 'views', isEn)}
            </text>
          </g>
        ))}

        {/* Bars */}
        {bars.map((b, i) => {
          const isHovered = hoverIdx === i;
          const isPeak = b.w.isPeak;
          const fill = isPeak
            ? isHovered
              ? '#f59e0b'
              : '#d97706'
            : isHovered
            ? '#22d3ee'
            : isLightMode
            ? '#0284c7'
            : '#0891b2';
          const opacity = hoverIdx === null || isHovered ? 1 : 0.45;
          return (
            <g
              key={b.w.weekKey}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
            >
              {/* Full-column invisible hover strip */}
              <rect
                x={b.cx - plotW / Math.max(1, data.length) / 2}
                y={padT}
                width={plotW / Math.max(1, data.length)}
                height={plotH}
                fill={isHovered ? (isLightMode ? 'rgba(14,165,233,0.06)' : 'rgba(255,255,255,0.04)') : 'transparent'}
              />
              {/* Bar */}
              <rect
                x={b.x}
                y={b.val > 0 ? Math.min(b.y, padT + plotH - 3) : padT + plotH}
                width={b.barW}
                height={b.val > 0 ? Math.max(3, b.h) : 0}
                rx={Math.min(6, b.barW / 3)}
                fill={fill}
                fillOpacity={opacity}
                className="transition-all duration-150"
              />
              {/* Peak Week Marker Text above bar */}
              {isPeak && b.val > 0 && (
                <text
                  x={b.cx}
                  y={Math.max(12, b.y - 7)}
                  textAnchor="middle"
                  fill={isLightMode ? '#b45309' : '#fbbf24'}
                  fontSize="10"
                  fontWeight="700"
                >
                  {isEn ? `Peak #${b.w.peakRank}` : `اوج ${b.w.peakRank?.toLocaleString('fa-IR')}`}
                </text>
              )}
              {/* X label */}
              {(i % xLabelStep === 0 || i === data.length - 1 || isPeak) && (
                <text
                  x={b.cx}
                  y={H - 12}
                  textAnchor="middle"
                  fill={isPeak ? (isLightMode ? '#b45309' : '#fbbf24') : labelColor}
                  fontSize="9.5"
                  fontWeight={isPeak ? '700' : '400'}
                  className="tabular-nums"
                >
                  {formatShortDate(b.w.weekStart, isEn)}
                </text>
              )}
            </g>
          );
        })}

        {/* Weekly Average Dashed Line */}
        {avgVal > 0 && (
          <g pointerEvents="none">
            <line
              x1={padL}
              y1={avgY}
              x2={W - padR}
              y2={avgY}
              stroke={isLightMode ? '#475569' : '#e2e8f0'}
              strokeOpacity={0.65}
              strokeWidth={1.25}
              strokeDasharray="6 4"
            />
            <text
              x={W - padR}
              y={avgY - 5}
              textAnchor="end"
              fill={isLightMode ? '#475569' : '#cbd5e1'}
              fontSize="9.5"
              fontWeight="600"
            >
              {isEn ? 'Avg' : 'میانگین'}: {buildCompactAxisVal(avgVal, useWatch ? 'watchSeconds' : 'views', isEn)}
            </text>
          </g>
        )}

        {/* Optional Views Overlay Line */}
        {viewsLinePath && (
          <g pointerEvents="none">
            <path
              d={viewsLinePath}
              fill="none"
              stroke={isLightMode ? '#4f46e5' : '#818cf8'}
              strokeWidth={2}
              strokeDasharray="4 2"
            />
            {bars.map((b) => (
              <circle
                key={`v-${b.w.weekKey}`}
                cx={b.cx}
                cy={b.vy}
                r={maxViews > 0 && b.w.views > 0 ? 3 : 0}
                fill={isLightMode ? '#4f46e5' : '#818cf8'}
              />
            ))}
          </g>
        )}
      </svg>

      {/* Hover Tooltip */}
      {hovered && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          style={{
            left: `${Math.min(78, Math.max(22, (hovered.cx / W) * 100))}%`,
            top: '6px',
            transform: 'translateX(-50%)',
          }}
          className={`pointer-events-none absolute z-30 min-w-[205px] rounded-xl border px-3 py-2.5 text-xs shadow-xl backdrop-blur-md ${
            isLightMode
              ? 'bg-white/95 border-slate-200 text-slate-900'
              : 'bg-slate-900/95 border-white/15 text-slate-100'
          }`}
        >
          <div className={`flex items-center justify-between gap-2 pb-1 mb-1 border-b ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
            <span className="font-bold tabular-nums">
              {formatShortDate(hovered.w.weekStart, isEn)} – {formatShortDate(hovered.w.weekEnd, isEn)}
            </span>
            {hovered.w.isPeak && (
              <span className="text-[10px] font-bold text-amber-500">
                {isEn ? `Peak #${hovered.w.peakRank}` : `اوج ${hovered.w.peakRank?.toLocaleString('fa-IR')}`}
              </span>
            )}
          </div>
          <div className="space-y-1 tabular-nums text-[11px]">
            <div className="flex items-center justify-between gap-4 font-semibold text-cyan-500">
              <span>{watchLabel || (isEn ? 'Watch time' : 'زمان تماشا')}</span>
              <span>{formatWatchDuration(hovered.w.watchSeconds, isEn)}</span>
            </div>
            <div className={`flex items-center justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{viewsLabel || (isEn ? 'Views' : 'بازدید')}</span>
              <span>{hovered.w.views.toLocaleString(loc)}</span>
            </div>
            <div className={`flex items-center justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{isEn ? 'Shares / Likes' : 'اشتراک / لایک'}</span>
              <span>
                {hovered.w.shares.toLocaleString(loc)} / {hovered.w.likes.toLocaleString(loc)}
              </span>
            </div>
            <div className={`flex items-center justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{isEn ? 'vs. weekly avg' : 'نسبت به میانگین هفته'}</span>
              <span className={hovered.w.vsAvgPercent >= 0 ? 'text-emerald-500 font-semibold' : 'text-rose-500'}>
                {hovered.w.vsAvgPercent >= 0 ? '+' : ''}
                {hovered.w.vsAvgPercent.toLocaleString(loc)}%
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 3. 24-Hour Hourly Pattern Bar Chart (with rich hover tooltip)
// ============================================================

export const HourlyPatternBarChart: React.FC<{
  data: AnalyticsHourlyPoint[];
  metric: AnalyticsMetricKey;
  metricLabel: string;
  watchLabel?: string;
  viewsLabel?: string;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}> = ({ data, metric, metricLabel, watchLabel, viewsLabel, isLightMode, isEn, isRtl }) => {
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const colors = METRIC_COLORS[metric];
  const loc = isEn ? 'en-US' : 'fa-IR';

  const maxVal = useMemo(() => Math.max(0, ...data.map((d) => Number(d[metric] || 0))), [data, metric]);
  const totalVal = useMemo(() => data.reduce((sum, d) => sum + Number(d[metric] || 0), 0), [data, metric]);
  const hovered = hoverHour !== null ? data[hoverHour] : null;

  return (
    <div className="relative pt-14 pb-2 select-none" dir="ltr" onMouseLeave={() => setHoverHour(null)}>
      {/* Hover Tooltip anchored cleanly above the bars */}
      {hovered && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          style={{
            left: `${Math.min(82, Math.max(18, ((hovered.hour + 0.5) / 24) * 100))}%`,
            top: '0px',
            transform: 'translateX(-50%)',
          }}
          className={`pointer-events-none absolute z-30 min-w-[195px] rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-md ${
            isLightMode
              ? 'bg-white/95 border-slate-200 text-slate-900'
              : 'bg-slate-900/95 border-white/15 text-slate-100'
          }`}
        >
          <div className={`flex items-center justify-between gap-3 font-bold pb-1 mb-1 border-b tabular-nums ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
            <span>{isEn ? `Hour ${hovered.rangeLabel}` : `ساعت ${hovered.rangeLabel}`}</span>
            <span className="text-[10px] font-semibold" style={{ color: colors.stroke }}>
              {totalVal > 0 ? `${Math.round((Number(hovered[metric] || 0) / totalVal) * 1000) / 10}%` : '0%'}
            </span>
          </div>
          <div className="space-y-0.5 tabular-nums text-[11px]">
            <div className="flex items-center justify-between gap-3 font-semibold" style={{ color: colors.stroke }}>
              <span>{metricLabel}</span>
              <span>{formatMetricValue(hovered[metric], metric, isEn)}</span>
            </div>
            <div className={`flex items-center justify-between gap-3 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>{watchLabel || (isEn ? 'Watch time' : 'زمان تماشا')}</span>
              <span>{formatWatchDuration(hovered.watchSeconds, isEn)}</span>
            </div>
            <div className={`flex items-center justify-between gap-3 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
              <span>
                {viewsLabel
                  ? `${viewsLabel} / ${isEn ? 'Shares / Likes' : 'اشتراک / لایک'}`
                  : isEn
                  ? 'Views / Shares / Likes'
                  : 'بازدید / اشتراک / لایک'}
              </span>
              <span>
                {hovered.views.toLocaleString(loc)} / {hovered.shares.toLocaleString(loc)} / {hovered.likes.toLocaleString(loc)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 24 Vertical Bars */}
      <div className={`h-44 flex items-end gap-1 sm:gap-1.5 border-b px-1 ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
        {data.map((item) => {
          const val = Number(item[metric] || 0);
          const pct = maxVal > 0 ? (val / maxVal) * 100 : 0;
          const isHovered = hoverHour === item.hour;
          const isLocalPeak = maxVal > 0 && val === maxVal;
          return (
            <button
              key={item.hour}
              type="button"
              onMouseEnter={() => setHoverHour(item.hour)}
              onFocus={() => setHoverHour(item.hour)}
              onBlur={() => setHoverHour(null)}
              aria-label={`${item.rangeLabel}: ${formatMetricValue(val, metric, isEn)}`}
              className="flex-1 h-full flex flex-col justify-end items-center group cursor-pointer focus:outline-none"
            >
              <div
                style={{
                  height: val > 0 ? `${Math.max(5, pct)}%` : '3px',
                  backgroundColor:
                    val <= 0
                      ? isLightMode
                        ? '#e2e8f0'
                        : 'rgba(255,255,255,0.08)'
                      : isLocalPeak
                      ? '#f59e0b'
                      : colors.bar,
                  opacity: hoverHour === null || isHovered ? 1 : 0.42,
                }}
                className={`w-full rounded-t-md transition-all duration-150 ${
                  isHovered
                    ? isLightMode
                      ? 'ring-2 ring-slate-400/70 scale-x-105'
                      : 'ring-2 ring-cyan-300/60 scale-x-105'
                    : ''
                }`}
              />
            </button>
          );
        })}
      </div>

      {/* Hour Axis Labels */}
      <div className={`flex items-center justify-between px-1 mt-1.5 text-[10px] font-mono tabular-nums ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
        <span>00</span>
        <span>03</span>
        <span>06</span>
        <span>09</span>
        <span>12</span>
        <span>15</span>
        <span>18</span>
        <span>21</span>
        <span>23</span>
      </div>
    </div>
  );
};

// ============================================================
// 4. Watch-Time Slots & Weekday Pattern Bar Chart
// ============================================================

const WEEKDAY_NAMES_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
const WEEKDAY_NAMES_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const SLOT_NAMES_FA: Record<string, string> = {
  '00-04': 'بامداد',
  '04-08': 'اول صبح',
  '08-12': 'صبح کاری',
  '12-16': 'ظهر / عصر',
  '16-20': 'عصر / شب',
  '20-24': 'شبانه',
};

const SLOT_NAMES_EN: Record<string, string> = {
  '00-04': 'Late Night',
  '04-08': 'Early Morning',
  '08-12': 'Morning',
  '12-16': 'Midday',
  '16-20': 'Evening',
  '20-24': 'Night',
};

export const SlotDistributionBarChart: React.FC<{
  mode: 'slots' | 'weekdays';
  slots: AnalyticsWatchSlotPoint[];
  weekdays: AnalyticsWeekdayPoint[];
  metric: AnalyticsMetricKey;
  metricLabel: string;
  watchLabel?: string;
  viewsLabel?: string;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}> = ({ mode, slots, weekdays, metric, metricLabel, watchLabel, viewsLabel, isLightMode, isEn, isRtl }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const colors = METRIC_COLORS[metric];
  const loc = isEn ? 'en-US' : 'fa-IR';

  const items = useMemo(() => {
    if (mode === 'slots') {
      return slots.map((s) => ({
        key: s.id,
        label: isEn ? SLOT_NAMES_EN[s.id] || s.label : SLOT_NAMES_FA[s.id] || s.label,
        subLabel: s.label,
        val: Number(s[metric] || 0),
        watchSeconds: s.watchSeconds,
        views: s.views,
        likes: s.likes,
        shares: s.shares,
        downloads: s.downloads,
      }));
    }
    return weekdays.map((w) => ({
      key: String(w.dayIndex),
      label: isEn ? WEEKDAY_NAMES_EN[w.dayIndex] : WEEKDAY_NAMES_FA[w.dayIndex],
      subLabel: '',
      val: Number(w[metric] || 0),
      watchSeconds: w.watchSeconds,
      views: w.views,
      likes: w.likes,
      shares: w.shares,
      downloads: w.downloads,
    }));
  }, [mode, slots, weekdays, metric, isEn]);

  const maxVal = Math.max(0, ...items.map((i) => i.val));
  const totalVal = items.reduce((a, b) => a + b.val, 0);

  return (
    <div className="space-y-3 pt-1" dir={isRtl ? 'rtl' : 'ltr'} onMouseLeave={() => setHoverIdx(null)}>
      {items.map((item, idx) => {
        const pct = maxVal > 0 ? (item.val / maxVal) * 100 : 0;
        const sharePct = totalVal > 0 ? Math.round((item.val / totalVal) * 1000) / 10 : 0;
        const isPeak = maxVal > 0 && item.val === maxVal;
        const isHovered = hoverIdx === idx;
        return (
          <div
            key={item.key}
            onMouseEnter={() => setHoverIdx(idx)}
            className="relative group cursor-default"
          >
            <div className="flex items-center justify-between gap-2 text-xs mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`font-semibold truncate ${isPeak ? 'text-amber-500' : isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>
                  {item.label}
                </span>
                {item.subLabel && (
                  <span className={`font-mono text-[10px] tabular-nums ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {item.subLabel}
                  </span>
                )}
                {isPeak && (
                  <span className="text-[10px] font-bold text-amber-500">
                    {isEn ? 'Peak' : 'اوج'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 tabular-nums shrink-0 text-[11px]">
                <span className={`font-bold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                  {formatMetricValue(item.val, metric, isEn)}
                </span>
                <span className={`text-[10px] w-10 text-end ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  {sharePct.toLocaleString(loc)}%
                </span>
              </div>
            </div>
            <div className={`w-full h-3 rounded-full overflow-hidden ${isLightMode ? 'bg-slate-100' : 'bg-white/5'}`}>
              <div
                style={{
                  width: item.val > 0 ? `${Math.max(3, pct)}%` : '0%',
                  backgroundColor: isPeak ? '#f59e0b' : colors.bar,
                }}
                className="h-full rounded-full transition-all duration-300"
              />
            </div>

            {/* Detailed Hover Tooltip */}
            {isHovered && (
              <div
                className={`pointer-events-none absolute -top-2 ${isRtl ? 'left-0' : 'right-0'} -translate-y-full z-30 min-w-[200px] rounded-xl border px-3 py-2 text-[11px] shadow-xl backdrop-blur-md ${
                  isLightMode
                    ? 'bg-white/95 border-slate-200 text-slate-900'
                    : 'bg-slate-900/95 border-white/15 text-slate-100'
                }`}
              >
                <div className={`font-bold pb-1 mb-1 border-b ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
                  {item.label} {item.subLabel ? `(${item.subLabel})` : ''}
                </div>
                <div className="space-y-0.5 tabular-nums">
                  <div className="flex justify-between gap-4 font-semibold" style={{ color: colors.stroke }}>
                    <span>{metricLabel}</span>
                    <span>{formatMetricValue(item.val, metric, isEn)}</span>
                  </div>
                  <div className={`flex justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    <span>{watchLabel || (isEn ? 'Watch time' : 'زمان تماشا')}</span>
                    <span>{formatWatchDuration(item.watchSeconds, isEn)}</span>
                  </div>
                  <div className={`flex justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    <span>{viewsLabel || (isEn ? 'Views' : 'بازدید')}</span>
                    <span>{item.views.toLocaleString(loc)}</span>
                  </div>
                  <div className={`flex justify-between gap-4 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    <span>{isEn ? 'Shares / Likes' : 'اشتراک / لایک'}</span>
                    <span>
                      {item.shares.toLocaleString(loc)} / {item.likes.toLocaleString(loc)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

// ============================================================
// 5. Category Breakdown Donut Chart (interactive click filter)
// ============================================================

export const CategoryDonutChart: React.FC<{
  categories: AnalyticsCategoryPoint[];
  metric: 'views' | 'watchSeconds' | 'likes' | 'shares';
  useAllTime: boolean;
  onSelectCategory?: (categoryId: string) => void;
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
}> = ({ categories, metric, useAllTime, onSelectCategory, isLightMode, isEn, isRtl }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const loc = isEn ? 'en-US' : 'fa-IR';

  const getValue = (c: AnalyticsCategoryPoint): number => {
    if (useAllTime) {
      if (metric === 'views') return c.allTimeViews;
      if (metric === 'watchSeconds') return c.allTimeWatchSeconds;
      if (metric === 'likes') return c.allTimeLikes;
      return c.allTimeShares;
    }
    if (metric === 'views') return c.rangeViews;
    if (metric === 'watchSeconds') return c.rangeWatchSeconds;
    if (metric === 'likes') return c.rangeLikes;
    return c.rangeShares;
  };

  const slices = useMemo(() => {
    const raw = categories
      .map((c, idx) => ({
        categoryId: c.categoryId,
        name: c.categoryName,
        videoCount: c.videoCount,
        color: getCategoryHex(c.categoryColor, idx),
        value: getValue(c),
      }))
      .filter((s) => s.value > 0)
      .sort((a, b) => b.value - a.value);

    const top = raw.slice(0, 6);
    const restSum = raw.slice(6).reduce((a, b) => a + b.value, 0);
    if (restSum > 0) {
      top.push({
        categoryId: '__other__',
        name: isEn ? 'Others' : 'سایر دسته‌ها',
        videoCount: raw.slice(6).reduce((a, b) => a + b.videoCount, 0),
        color: '#64748b',
        value: restSum,
      });
    }
    const total = top.reduce((a, b) => a + b.value, 0);
    let offset = 0;
    const radius = 56;
    const circumference = 2 * Math.PI * radius;

    return {
      total,
      radius,
      circumference,
      items: top.map((s) => {
        const frac = total > 0 ? s.value / total : 0;
        const dash = frac * circumference;
        const entry = { ...s, frac, pct: Math.round(frac * 1000) / 10, dash, offset };
        offset += dash;
        return entry;
      }),
    };
  }, [categories, metric, useAllTime, isEn]);

  const active = hoverIdx !== null ? slices.items[hoverIdx] : null;
  const centerValue = active ? active.value : slices.total;

  return (
    <div className="flex flex-col items-center gap-4" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="relative w-40 h-40 shrink-0">
        <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90">
          <circle
            cx="72"
            cy="72"
            r={slices.radius}
            fill="none"
            stroke={isLightMode ? '#e2e8f0' : 'rgba(255,255,255,0.08)'}
            strokeWidth="18"
          />
          {slices.items.map((s, idx) => {
            const isHovered = hoverIdx === idx;
            return (
              <circle
                key={s.categoryId}
                cx="72"
                cy="72"
                r={slices.radius}
                fill="none"
                stroke={s.color}
                strokeWidth={isHovered ? 22 : 18}
                strokeDasharray={`${Math.max(0, s.dash - 1.5)} ${slices.circumference}`}
                strokeDashoffset={-s.offset}
                opacity={hoverIdx === null || isHovered ? 1 : 0.4}
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => {
                  if (s.categoryId !== '__other__' && s.categoryId !== 'uncategorized') {
                    onSelectCategory?.(s.categoryId);
                  }
                }}
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <span className={`text-[10px] font-medium truncate max-w-[96px] ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            {active ? active.name : isEn ? 'Total' : 'مجموع'}
          </span>
          <span className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
            {metric === 'watchSeconds'
              ? buildCompactAxisVal(centerValue, 'watchSeconds', isEn)
              : Math.round(centerValue).toLocaleString(loc)}
          </span>
          {active && (
            <span className="text-[10px] font-semibold tabular-nums text-cyan-500">
              {active.pct.toLocaleString(loc)}%
            </span>
          )}
        </div>
      </div>

      {/* Interactive Legend */}
      <div className="w-full space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar">
        {slices.items.length === 0 ? (
          <div className={`text-center text-xs py-2 ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>
            {isEn ? 'No category activity for this metric.' : 'دیتایی برای این شاخص ثبت نشده است.'}
          </div>
        ) : (
          slices.items.map((s, idx) => (
            <button
              key={s.categoryId}
              type="button"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => {
                if (s.categoryId !== '__other__' && s.categoryId !== 'uncategorized') {
                  onSelectCategory?.(s.categoryId);
                }
              }}
              className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-xs transition cursor-pointer ${
                hoverIdx === idx
                  ? isLightMode
                    ? 'bg-slate-100'
                    : 'bg-white/10'
                  : isLightMode
                  ? 'hover:bg-slate-100/70'
                  : 'hover:bg-white/5'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                <span className={`truncate font-medium ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}>
                  {s.name}
                </span>
              </span>
              <span className="flex items-center gap-2 tabular-nums shrink-0 text-[11px]">
                <span className={`font-bold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                  {metric === 'watchSeconds'
                    ? buildCompactAxisVal(s.value, 'watchSeconds', isEn)
                    : s.value.toLocaleString(loc)}
                </span>
                <span className={`w-9 text-end ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {s.pct.toLocaleString(loc)}%
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
