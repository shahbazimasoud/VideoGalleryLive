import {
  VideoAnalyticsEvent,
  VideoCategory,
  VideoItem,
  createShortLivedStreamToken,
  serializeVideoDto,
} from './galleryService';

export interface AnalyticsRangeParams {
  from: string;
  to: string;
  tzOffsetMinutes: number;
  weekStart: 'sat' | 'mon';
}

export function parseDateRange(
  rawFrom: string | undefined,
  rawTo: string | undefined,
  rawTzOffset: string | undefined,
  rawWeekStart: string | undefined
): {
  fromDateKey: string;
  toDateKey: string;
  fromUtcIso: string;
  toUtcIso: string;
  prevFromUtcIso: string;
  prevToUtcIso: string;
  daysCount: number;
  tzOffsetMinutes: number;
  weekStart: 'sat' | 'mon';
} {
  // JS getTimezoneOffset(): UTC - local in minutes (e.g. Tehran +3:30 => -210)
  let tzOffsetMinutes = Number(rawTzOffset);
  if (!Number.isFinite(tzOffsetMinutes) || tzOffsetMinutes < -840 || tzOffsetMinutes > 840) {
    tzOffsetMinutes = 0;
  }
  const shiftMs = -tzOffsetMinutes * 60_000; // local = utc + shiftMs

  const nowLocal = new Date(Date.now() + shiftMs);
  const formatKey = (d: Date): string => {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const parseKey = (s: string | undefined): Date | null => {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    if (!m) {
      const parsed = new Date(s);
      if (Number.isNaN(parsed.getTime())) return null;
      const loc = new Date(parsed.getTime() + shiftMs);
      return new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate()));
    }
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const da = Number(m[3]);
    const d = new Date(Date.UTC(y, mo, da));
    if (Number.isNaN(d.getTime())) return null;
    return d;
  };

  let toLocalMidnight = parseKey(rawTo) || new Date(Date.UTC(nowLocal.getUTCFullYear(), nowLocal.getUTCMonth(), nowLocal.getUTCDate()));
  let fromLocalMidnight = parseKey(rawFrom);
  if (!fromLocalMidnight) {
    fromLocalMidnight = new Date(toLocalMidnight.getTime() - 29 * 86_400_000);
  }
  if (fromLocalMidnight.getTime() > toLocalMidnight.getTime()) {
    const tmp = fromLocalMidnight;
    fromLocalMidnight = toLocalMidnight;
    toLocalMidnight = tmp;
  }

  // Cap range to 366 days to protect performance
  const maxSpanMs = 365 * 86_400_000;
  if (toLocalMidnight.getTime() - fromLocalMidnight.getTime() > maxSpanMs) {
    fromLocalMidnight = new Date(toLocalMidnight.getTime() - maxSpanMs);
  }

  const daysCount = Math.max(1, Math.round((toLocalMidnight.getTime() - fromLocalMidnight.getTime()) / 86_400_000) + 1);

  const fromUtcMs = fromLocalMidnight.getTime() - shiftMs;
  const toUtcMs = toLocalMidnight.getTime() + 86_400_000 - 1 - shiftMs;

  const prevToUtcMs = fromUtcMs - 1;
  const prevFromUtcMs = prevToUtcMs - daysCount * 86_400_000 + 1;

  const weekStart: 'sat' | 'mon' = rawWeekStart === 'mon' ? 'mon' : 'sat';

  return {
    fromDateKey: formatKey(fromLocalMidnight),
    toDateKey: formatKey(toLocalMidnight),
    fromUtcIso: new Date(fromUtcMs).toISOString(),
    toUtcIso: new Date(toUtcMs).toISOString(),
    prevFromUtcIso: new Date(prevFromUtcMs).toISOString(),
    prevToUtcIso: new Date(prevToUtcMs).toISOString(),
    daysCount,
    tzOffsetMinutes,
    weekStart,
  };
}

function getLocalDateParts(iso: string, shiftMs: number) {
  const utcMs = new Date(iso).getTime();
  const loc = new Date(utcMs + shiftMs);
  const year = loc.getUTCFullYear();
  const month = String(loc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(loc.getUTCDate()).padStart(2, '0');
  const dateKey = `${year}-${month}-${day}`;
  const hour = loc.getUTCHours();
  const dayOfWeek = loc.getUTCDay(); // 0=Sun..6=Sat
  const dayMidnightMs = Date.UTC(year, loc.getUTCMonth(), loc.getUTCDate());
  return { dateKey, hour, dayOfWeek, dayMidnightMs };
}

function formatUtcDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function getWeekStartMs(dayMidnightMs: number, weekStart: 'sat' | 'mon'): number {
  const d = new Date(dayMidnightMs);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = weekStart === 'sat' ? (dow + 1) % 7 : (dow + 6) % 7;
  return dayMidnightMs - diff * 86_400_000;
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function buildVideoAnalyticsReport(input: {
  videos: VideoItem[];
  categories: VideoCategory[];
  accessibleCategories: VideoCategory[];
  isSuperAdmin: boolean;
  isAllCategories: boolean;
  selectedCategoryId: string;
  events: VideoAnalyticsEvent[];
  prevEvents: VideoAnalyticsEvent[];
  range: ReturnType<typeof parseDateRange>;
  actorUserId: string;
}) {
  const {
    videos,
    categories,
    accessibleCategories,
    isSuperAdmin,
    isAllCategories,
    selectedCategoryId,
    events,
    prevEvents,
    range,
    actorUserId,
  } = input;

  const shiftMs = -range.tzOffsetMinutes * 60_000;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const videoMap = new Map(videos.map((v) => [v.id, v]));

  // Aggregate totals helper
  const summarize = (list: VideoAnalyticsEvent[]) => {
    let views = 0;
    let likes = 0;
    let unlikes = 0;
    let shares = 0;
    let downloads = 0;
    let watchSeconds = 0;
    for (const e of list) {
      if (e.eventType === 'view') views += 1;
      else if (e.eventType === 'like') likes += 1;
      else if (e.eventType === 'unlike') unlikes += 1;
      else if (e.eventType === 'share') shares += 1;
      else if (e.eventType === 'download') downloads += 1;
      else if (e.eventType === 'watch') watchSeconds += Math.max(0, Number(e.watchSeconds) || 0);
    }
    return {
      views,
      likes: Math.max(0, likes - unlikes),
      rawLikes: likes,
      shares,
      downloads,
      watchSeconds: Math.round(watchSeconds),
    };
  };

  const currTotals = summarize(events);
  const prevTotals = summarize(prevEvents);

  // Build daily series covering every single date in [fromDateKey, toDateKey]
  const dailyMap = new Map<
    string,
    { date: string; views: number; watchSeconds: number; likes: number; shares: number; downloads: number }
  >();
  const [fy, fm, fd] = range.fromDateKey.split('-').map(Number);
  const startDayMs = Date.UTC(fy, fm - 1, fd);
  for (let i = 0; i < range.daysCount; i++) {
    const key = formatUtcDateKey(startDayMs + i * 86_400_000);
    dailyMap.set(key, { date: key, views: 0, watchSeconds: 0, likes: 0, shares: 0, downloads: 0 });
  }

  // Build weekly map
  const weeklyMap = new Map<
    string,
    {
      weekKey: string;
      weekStart: string;
      weekEnd: string;
      weekStartMs: number;
      watchSeconds: number;
      views: number;
      likes: number;
      shares: number;
      downloads: number;
    }
  >();

  // Ensure every week spanning the selected range appears in the chart (even with 0)
  for (let i = 0; i < range.daysCount; i++) {
    const dayMs = startDayMs + i * 86_400_000;
    const wkStartMs = getWeekStartMs(dayMs, range.weekStart);
    const weekKey = formatUtcDateKey(wkStartMs);
    if (!weeklyMap.has(weekKey)) {
      const clampedStart = Math.max(wkStartMs, startDayMs);
      const endRangeMs = startDayMs + (range.daysCount - 1) * 86_400_000;
      const clampedEnd = Math.min(wkStartMs + 6 * 86_400_000, endRangeMs);
      weeklyMap.set(weekKey, {
        weekKey,
        weekStart: formatUtcDateKey(clampedStart),
        weekEnd: formatUtcDateKey(clampedEnd),
        weekStartMs: wkStartMs,
        watchSeconds: 0,
        views: 0,
        likes: 0,
        shares: 0,
        downloads: 0,
      });
    }
  }

  // Hourly pattern (24 buckets: 0..23)
  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    rangeLabel: `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`,
    watchSeconds: 0,
    views: 0,
    likes: 0,
    shares: 0,
    downloads: 0,
  }));

  // Weekday pattern (0=Sun..6=Sat)
  const weekdays = Array.from({ length: 7 }, (_, dayIndex) => ({
    dayIndex,
    watchSeconds: 0,
    views: 0,
    likes: 0,
    shares: 0,
    downloads: 0,
  }));

  // 4-hour watch-time slots (6 buckets)
  const slotDefs = [
    { id: '00-04', startHour: 0, endHour: 4, label: '00:00–04:00' },
    { id: '04-08', startHour: 4, endHour: 8, label: '04:00–08:00' },
    { id: '08-12', startHour: 8, endHour: 12, label: '08:00–12:00' },
    { id: '12-16', startHour: 12, endHour: 16, label: '12:00–16:00' },
    { id: '16-20', startHour: 16, endHour: 20, label: '16:00–20:00' },
    { id: '20-24', startHour: 20, endHour: 24, label: '20:00–24:00' },
  ];
  const watchSlots = slotDefs.map((s) => ({
    ...s,
    watchSeconds: 0,
    views: 0,
    likes: 0,
    shares: 0,
    downloads: 0,
  }));

  // Per-video range counters
  const videoStatsMap = new Map<
    string,
    { views: number; likes: number; unlikes: number; shares: number; downloads: number; watchSeconds: number }
  >();

  // Per-category range counters
  const catStatsMap = new Map<
    string,
    { views: number; likes: number; unlikes: number; shares: number; downloads: number; watchSeconds: number }
  >();

  for (const e of events) {
    const video = videoMap.get(e.videoId);
    const effectiveCatId = video?.categoryId ?? e.categoryId ?? 'uncategorized';
    const { dateKey, hour, dayOfWeek, dayMidnightMs } = getLocalDateParts(e.createdAt, shiftMs);

    const dayBucket = dailyMap.get(dateKey);
    const wkKey = formatUtcDateKey(getWeekStartMs(dayMidnightMs, range.weekStart));
    const wkBucket = weeklyMap.get(wkKey);
    const hrBucket = hourly[hour];
    const wdBucket = weekdays[dayOfWeek];
    const slotBucket = watchSlots[Math.min(5, Math.floor(hour / 4))];

    let vs = videoStatsMap.get(e.videoId);
    if (!vs) {
      vs = { views: 0, likes: 0, unlikes: 0, shares: 0, downloads: 0, watchSeconds: 0 };
      videoStatsMap.set(e.videoId, vs);
    }

    let cs = catStatsMap.get(effectiveCatId);
    if (!cs) {
      cs = { views: 0, likes: 0, unlikes: 0, shares: 0, downloads: 0, watchSeconds: 0 };
      catStatsMap.set(effectiveCatId, cs);
    }

    const ws = e.eventType === 'watch' ? Math.max(0, Number(e.watchSeconds) || 0) : 0;

    if (e.eventType === 'view') {
      if (dayBucket) dayBucket.views += 1;
      if (wkBucket) wkBucket.views += 1;
      hrBucket.views += 1;
      wdBucket.views += 1;
      slotBucket.views += 1;
      vs.views += 1;
      cs.views += 1;
    } else if (e.eventType === 'like') {
      if (dayBucket) dayBucket.likes += 1;
      if (wkBucket) wkBucket.likes += 1;
      hrBucket.likes += 1;
      wdBucket.likes += 1;
      slotBucket.likes += 1;
      vs.likes += 1;
      cs.likes += 1;
    } else if (e.eventType === 'unlike') {
      if (dayBucket) dayBucket.likes = Math.max(0, dayBucket.likes - 1);
      if (wkBucket) wkBucket.likes = Math.max(0, wkBucket.likes - 1);
      hrBucket.likes = Math.max(0, hrBucket.likes - 1);
      wdBucket.likes = Math.max(0, wdBucket.likes - 1);
      slotBucket.likes = Math.max(0, slotBucket.likes - 1);
      vs.unlikes += 1;
      cs.unlikes += 1;
    } else if (e.eventType === 'share') {
      if (dayBucket) dayBucket.shares += 1;
      if (wkBucket) wkBucket.shares += 1;
      hrBucket.shares += 1;
      wdBucket.shares += 1;
      slotBucket.shares += 1;
      vs.shares += 1;
      cs.shares += 1;
    } else if (e.eventType === 'download') {
      if (dayBucket) dayBucket.downloads += 1;
      if (wkBucket) wkBucket.downloads += 1;
      hrBucket.downloads += 1;
      wdBucket.downloads += 1;
      slotBucket.downloads += 1;
      vs.downloads += 1;
      cs.downloads += 1;
    } else if (e.eventType === 'watch' && ws > 0) {
      if (dayBucket) dayBucket.watchSeconds += ws;
      if (wkBucket) wkBucket.watchSeconds += ws;
      hrBucket.watchSeconds += ws;
      wdBucket.watchSeconds += ws;
      slotBucket.watchSeconds += ws;
      vs.watchSeconds += ws;
      cs.watchSeconds += ws;
    }
  }

  // Finalize daily series
  const dailySeries = Array.from(dailyMap.values()).map((d) => ({
    ...d,
    watchSeconds: Math.round(d.watchSeconds),
  }));

  // Finalize weekly series & identify peak weeks
  const rawWeeks = Array.from(weeklyMap.values())
    .sort((a, b) => a.weekStartMs - b.weekStartMs)
    .map((w) => ({
      weekKey: w.weekKey,
      weekStart: w.weekStart,
      weekEnd: w.weekEnd,
      watchSeconds: Math.round(w.watchSeconds),
      views: w.views,
      likes: w.likes,
      shares: w.shares,
      downloads: w.downloads,
    }));

  // Rank weeks primarily by watchSeconds, falling back to views if no watch time recorded yet
  const useWatchForPeak = rawWeeks.some((w) => w.watchSeconds > 0);
  const weekValues = rawWeeks.map((w) => (useWatchForPeak ? w.watchSeconds : w.views));
  const avgWeekMetric =
    weekValues.length > 0 ? weekValues.reduce((a, b) => a + b, 0) / weekValues.length : 0;
  const maxWeekMetric = weekValues.length > 0 ? Math.max(...weekValues) : 0;

  const rankedWeekKeys = rawWeeks
    .map((w, idx) => ({ key: w.weekKey, score: weekValues[idx] }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const peakRankMap = new Map<string, number>();
  // Flag top weeks (rank 1 always if > 0; rank 2/3 if >= 75% of max or above mean)
  rankedWeekKeys.slice(0, 3).forEach((item, i) => {
    if (i === 0 || (maxWeekMetric > 0 && item.score >= maxWeekMetric * 0.72 && item.score >= avgWeekMetric * 1.1)) {
      peakRankMap.set(item.key, i + 1);
    }
  });

  const weeklySeries = rawWeeks.map((w) => {
    const score = useWatchForPeak ? w.watchSeconds : w.views;
    const peakRank = peakRankMap.get(w.weekKey) || null;
    const vsAvgPercent =
      avgWeekMetric > 0 ? Math.round(((score - avgWeekMetric) / avgWeekMetric) * 1000) / 10 : 0;
    return {
      ...w,
      isPeak: peakRank !== null,
      peakRank,
      vsAvgPercent,
      primaryMetric: useWatchForPeak ? ('watch' as const) : ('views' as const),
    };
  });

  const peakWeeks = weeklySeries
    .filter((w) => w.isPeak)
    .sort((a, b) => (a.peakRank || 99) - (b.peakRank || 99));

  // Peak hour & hourly shares
  const useWatchForHour = hourly.some((h) => h.watchSeconds > 0);
  const totalHourScore = hourly.reduce((sum, h) => sum + (useWatchForHour ? h.watchSeconds : h.views), 0);
  const maxHourScore = Math.max(0, ...hourly.map((h) => (useWatchForHour ? h.watchSeconds : h.views)));
  const hourlyPattern = hourly.map((h) => {
    const score = useWatchForHour ? h.watchSeconds : h.views;
    return {
      ...h,
      watchSeconds: Math.round(h.watchSeconds),
      shareOfTotalPercent: totalHourScore > 0 ? Math.round((score / totalHourScore) * 1000) / 10 : 0,
      isPeak: maxHourScore > 0 && score === maxHourScore,
    };
  });

  const peakHourEntry =
    maxHourScore > 0 ? hourlyPattern.find((h) => h.isPeak) || null : null;

  // Watch time slots
  const useWatchForSlot = watchSlots.some((s) => s.watchSeconds > 0);
  const totalSlotScore = watchSlots.reduce((sum, s) => sum + (useWatchForSlot ? s.watchSeconds : s.views), 0);
  const maxSlotScore = Math.max(0, ...watchSlots.map((s) => (useWatchForSlot ? s.watchSeconds : s.views)));
  const watchTimeSlots = watchSlots.map((s) => {
    const score = useWatchForSlot ? s.watchSeconds : s.views;
    return {
      ...s,
      watchSeconds: Math.round(s.watchSeconds),
      sharePercent: totalSlotScore > 0 ? Math.round((score / totalSlotScore) * 1000) / 10 : 0,
      isPeak: maxSlotScore > 0 && score === maxSlotScore,
    };
  });

  // Weekday pattern
  const useWatchForWd = weekdays.some((w) => w.watchSeconds > 0);
  const maxWdScore = Math.max(0, ...weekdays.map((w) => (useWatchForWd ? w.watchSeconds : w.views)));
  const weekdayOrder = range.weekStart === 'sat' ? [6, 0, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 0];
  const weekdayPattern = weekdayOrder.map((idx) => {
    const w = weekdays[idx];
    const score = useWatchForWd ? w.watchSeconds : w.views;
    return {
      ...w,
      watchSeconds: Math.round(w.watchSeconds),
      isPeak: maxWdScore > 0 && score === maxWdScore,
    };
  });

  // Peak day
  const useWatchForDay = dailySeries.some((d) => d.watchSeconds > 0);
  let peakDay: { date: string; watchSeconds: number; views: number } | null = null;
  for (const d of dailySeries) {
    const val = useWatchForDay ? d.watchSeconds : d.views;
    if (val <= 0) continue;
    if (!peakDay) {
      peakDay = { date: d.date, watchSeconds: d.watchSeconds, views: d.views };
    } else {
      const prevVal = useWatchForDay ? peakDay.watchSeconds : peakDay.views;
      if (val > prevVal) {
        peakDay = { date: d.date, watchSeconds: d.watchSeconds, views: d.views };
      }
    }
  }

  // Videos table + leaders (includes both range metrics and all-time totals)
  const videoRows = videos.map((v) => {
    const vs = videoStatsMap.get(v.id);
    const rangeViews = vs?.views || 0;
    const rangeLikes = Math.max(0, (vs?.likes || 0) - (vs?.unlikes || 0));
    const rangeShares = vs?.shares || 0;
    const rangeDownloads = vs?.downloads || 0;
    const rangeWatchSeconds = Math.round(vs?.watchSeconds || 0);

    const allTimeViews = Number(v.viewsCount || 0);
    const allTimeLikes = Number(v.likesCount || 0);
    const allTimeShares = Number(v.sharesCount || 0);
    const allTimeDownloads = Number(v.downloadsCount || 0);
    const allTimeWatchSeconds = Math.round(Number(v.watchSecondsTotal || 0));

    const avgWatchSeconds =
      rangeViews > 0
        ? Math.round(rangeWatchSeconds / rangeViews)
        : allTimeViews > 0
        ? Math.round(allTimeWatchSeconds / allTimeViews)
        : 0;
    const completionRate =
      v.durationSeconds > 0 && avgWatchSeconds > 0
        ? Math.min(100, Math.round((avgWatchSeconds / v.durationSeconds) * 100))
        : 0;

    const dto = serializeVideoDto(v, catMap, {
      streamToken: createShortLivedStreamToken(v.id, actorUserId),
      includeInternal: true,
    });

    return {
      videoId: v.id,
      title: v.title,
      categoryId: v.categoryId,
      categoryName: dto.categoryName,
      categoryColor: dto.categoryColor,
      durationSeconds: v.durationSeconds,
      status: v.status,
      visibility: v.visibility,
      thumbnailUrl: dto.thumbnailUrl,
      hasThumbnail: dto.hasThumbnail,
      createdAt: v.createdAt,
      uploadedByName: v.uploadedByName,
      rangeViews,
      rangeLikes,
      rangeShares,
      rangeDownloads,
      rangeWatchSeconds,
      allTimeViews,
      allTimeLikes,
      allTimeShares,
      allTimeDownloads,
      allTimeWatchSeconds,
      avgWatchSeconds,
      completionRate,
      engagementScore: rangeViews + rangeLikes * 3 + rangeShares * 5 + rangeDownloads * 2,
      allTimeEngagementScore: allTimeViews + allTimeLikes * 3 + allTimeShares * 5 + allTimeDownloads * 2,
      videoDto: dto,
    };
  });

  // Category breakdown (combining range events and all-time totals)
  const catVideoCounts = new Map<string, number>();
  const catAllTimeViews = new Map<string, number>();
  const catAllTimeLikes = new Map<string, number>();
  const catAllTimeShares = new Map<string, number>();
  const catAllTimeDownloads = new Map<string, number>();
  const catAllTimeWatch = new Map<string, number>();
  for (const v of videos) {
    const cid = v.categoryId || 'uncategorized';
    catVideoCounts.set(cid, (catVideoCounts.get(cid) || 0) + 1);
    catAllTimeViews.set(cid, (catAllTimeViews.get(cid) || 0) + Number(v.viewsCount || 0));
    catAllTimeLikes.set(cid, (catAllTimeLikes.get(cid) || 0) + Number(v.likesCount || 0));
    catAllTimeShares.set(cid, (catAllTimeShares.get(cid) || 0) + Number(v.sharesCount || 0));
    catAllTimeDownloads.set(cid, (catAllTimeDownloads.get(cid) || 0) + Number(v.downloadsCount || 0));
    catAllTimeWatch.set(cid, (catAllTimeWatch.get(cid) || 0) + Number(v.watchSecondsTotal || 0));
  }

  const allCatIds = new Set<string>([
    ...Array.from(catVideoCounts.keys()),
    ...Array.from(catStatsMap.keys()),
  ]);

  const categoryBreakdown = Array.from(allCatIds)
    .map((cid) => {
      const cat = cid === 'uncategorized' ? null : catMap.get(cid);
      const cs = catStatsMap.get(cid);
      return {
        categoryId: cid,
        categoryName: cat?.name || (cid === 'uncategorized' ? 'بدون دسته‌بندی' : cid),
        categoryColor: cat?.color || 'slate',
        videoCount: catVideoCounts.get(cid) || 0,
        rangeViews: cs?.views || 0,
        rangeLikes: Math.max(0, (cs?.likes || 0) - (cs?.unlikes || 0)),
        rangeShares: cs?.shares || 0,
        rangeDownloads: cs?.downloads || 0,
        rangeWatchSeconds: Math.round(cs?.watchSeconds || 0),
        allTimeViews: catAllTimeViews.get(cid) || 0,
        allTimeLikes: catAllTimeLikes.get(cid) || 0,
        allTimeShares: catAllTimeShares.get(cid) || 0,
        allTimeDownloads: catAllTimeDownloads.get(cid) || 0,
        allTimeWatchSeconds: Math.round(catAllTimeWatch.get(cid) || 0),
      };
    })
    .sort(
      (a, b) =>
        b.rangeWatchSeconds - a.rangeWatchSeconds ||
        b.rangeViews - a.rangeViews ||
        b.allTimeViews - a.allTimeViews
    );

  // All-time aggregate KPIs across accessible videos
  const allTimeTotals = {
    views: videos.reduce((acc, v) => acc + Number(v.viewsCount || 0), 0),
    likes: videos.reduce((acc, v) => acc + Number(v.likesCount || 0), 0),
    shares: videos.reduce((acc, v) => acc + Number(v.sharesCount || 0), 0),
    downloads: videos.reduce((acc, v) => acc + Number(v.downloadsCount || 0), 0),
    watchSeconds: Math.round(videos.reduce((acc, v) => acc + Number(v.watchSecondsTotal || 0), 0)),
  };

  const engagementRate =
    currTotals.views > 0
      ? Math.round(((currTotals.likes + currTotals.shares) / currTotals.views) * 1000) / 10
      : 0;
  const avgWatchSecondsPerView =
    currTotals.views > 0 ? Math.round(currTotals.watchSeconds / currTotals.views) : 0;

  return {
    scope: {
      isSuperAdmin,
      isAllCategories,
      selectedCategoryId,
      accessibleCategories: accessibleCategories.map((c) => ({
        id: c.id,
        name: c.name,
        parentId: c.parentId,
        color: c.color,
      })),
    },
    range: {
      from: range.fromDateKey,
      to: range.toDateKey,
      daysCount: range.daysCount,
      tzOffsetMinutes: range.tzOffsetMinutes,
      weekStart: range.weekStart,
    },
    kpis: {
      totalViews: currTotals.views,
      prevViews: prevTotals.views,
      viewsDeltaPct: calcDeltaPct(currTotals.views, prevTotals.views),
      totalWatchSeconds: currTotals.watchSeconds,
      prevWatchSeconds: prevTotals.watchSeconds,
      watchDeltaPct: calcDeltaPct(currTotals.watchSeconds, prevTotals.watchSeconds),
      totalLikes: currTotals.likes,
      prevLikes: prevTotals.likes,
      likesDeltaPct: calcDeltaPct(currTotals.likes, prevTotals.likes),
      totalShares: currTotals.shares,
      prevShares: prevTotals.shares,
      sharesDeltaPct: calcDeltaPct(currTotals.shares, prevTotals.shares),
      totalDownloads: currTotals.downloads,
      prevDownloads: prevTotals.downloads,
      downloadsDeltaPct: calcDeltaPct(currTotals.downloads, prevTotals.downloads),
      totalVideos: videos.length,
      publishedVideos: videos.filter((v) => v.status === 'published').length,
      avgWatchSecondsPerView,
      engagementRate,
      weeklyAvgWatchSeconds:
        weeklySeries.length > 0
          ? Math.round(weeklySeries.reduce((a, w) => a + w.watchSeconds, 0) / weeklySeries.length)
          : 0,
      weeklyAvgViews:
        weeklySeries.length > 0
          ? Math.round((weeklySeries.reduce((a, w) => a + w.views, 0) / weeklySeries.length) * 10) / 10
          : 0,
      peakDay,
      peakHour: peakHourEntry
        ? {
            hour: peakHourEntry.hour,
            label: peakHourEntry.label,
            rangeLabel: peakHourEntry.rangeLabel,
            watchSeconds: peakHourEntry.watchSeconds,
            views: peakHourEntry.views,
          }
        : null,
      peakWeek: peakWeeks[0] || null,
      allTimeTotals,
    },
    dailySeries,
    weeklySeries,
    peakWeeks,
    hourlyPattern,
    watchTimeSlots,
    weekdayPattern,
    categoryBreakdown,
    videos: videoRows,
    dataMeta: {
      totalEventsInRange: events.length,
      hasEvents: events.length > 0,
      hasWatchEvents: events.some((e) => e.eventType === 'watch' && e.watchSeconds > 0),
      legacyTotalsAvailable:
        allTimeTotals.views > 0 || allTimeTotals.likes > 0 || allTimeTotals.shares > 0,
    },
  };
}
