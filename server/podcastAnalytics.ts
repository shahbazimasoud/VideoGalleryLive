import { parseDateRange } from './galleryAnalytics';
import {
  PodcastAnalyticsEvent,
  PodcastCategory,
  PodcastEpisode,
  createPodcastStreamToken,
  serializePodcastEpisodeDto,
} from './podcastService';

const PODCAST_CHANNEL_COLORS = ['rose', 'violet', 'indigo', 'cyan', 'emerald', 'amber', 'sky'];

function pickChannelColor(categoryId: string | null | undefined, idx: number): string {
  if (!categoryId || categoryId === 'uncategorized') return 'slate';
  let hash = 0;
  for (let i = 0; i < categoryId.length; i++) {
    hash = (hash * 31 + categoryId.charCodeAt(i)) | 0;
  }
  const colorIdx = Math.abs(hash + idx) % PODCAST_CHANNEL_COLORS.length;
  return PODCAST_CHANNEL_COLORS[colorIdx];
}

function getLocalDateParts(iso: string, shiftMs: number) {
  const utcMs = new Date(iso).getTime();
  const loc = new Date(utcMs + shiftMs);
  const year = loc.getUTCFullYear();
  const month = String(loc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(loc.getUTCDate()).padStart(2, '0');
  const dateKey = `${year}-${month}-${day}`;
  const hour = loc.getUTCHours();
  const dayOfWeek = loc.getUTCDay();
  const dayMidnightMs = Date.UTC(year, loc.getUTCMonth(), loc.getUTCDate());
  return { dateKey, hour, dayOfWeek, dayMidnightMs };
}

function formatUtcDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function getWeekStartMs(dayMidnightMs: number, weekStart: 'sat' | 'mon'): number {
  const d = new Date(dayMidnightMs);
  const dow = d.getUTCDay();
  const diff = weekStart === 'sat' ? (dow + 1) % 7 : (dow + 6) % 7;
  return dayMidnightMs - diff * 86_400_000;
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function buildPodcastAnalyticsReport(input: {
  episodes: PodcastEpisode[];
  categories: PodcastCategory[];
  accessibleCategories: PodcastCategory[];
  isSuperAdmin: boolean;
  isAllCategories: boolean;
  selectedCategoryId: string;
  events: PodcastAnalyticsEvent[];
  prevEvents: PodcastAnalyticsEvent[];
  range: ReturnType<typeof parseDateRange>;
  actorUserId: string;
}) {
  const {
    episodes,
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
  const episodeMap = new Map(episodes.map((ep) => [ep.id, ep]));

  const summarize = (list: PodcastAnalyticsEvent[]) => {
    let plays = 0;
    let likes = 0;
    let unlikes = 0;
    let shares = 0;
    let downloads = 0;
    let listenSeconds = 0;
    for (const e of list) {
      if (e.eventType === 'play') plays += 1;
      else if (e.eventType === 'like') likes += 1;
      else if (e.eventType === 'unlike') unlikes += 1;
      else if (e.eventType === 'share') shares += 1;
      else if (e.eventType === 'download') downloads += 1;
      else if (e.eventType === 'listen') listenSeconds += Math.max(0, Number(e.listenSeconds) || 0);
    }
    return {
      plays,
      likes: Math.max(0, likes - unlikes),
      shares,
      downloads,
      listenSeconds: Math.round(listenSeconds),
    };
  };

  const currTotals = summarize(events);
  const prevTotals = summarize(prevEvents);

  // Use views/watchSeconds keys on time-series buckets so shared SVG charts render directly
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

  const weekdays = Array.from({ length: 7 }, (_, dayIndex) => ({
    dayIndex,
    watchSeconds: 0,
    views: 0,
    likes: 0,
    shares: 0,
    downloads: 0,
  }));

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

  const epStatsMap = new Map<
    string,
    { plays: number; likes: number; unlikes: number; shares: number; downloads: number; listenSeconds: number }
  >();
  const catStatsMap = new Map<
    string,
    { plays: number; likes: number; unlikes: number; shares: number; downloads: number; listenSeconds: number }
  >();

  for (const e of events) {
    const ep = episodeMap.get(e.episodeId);
    const effectiveCatId = ep?.categoryId ?? e.categoryId ?? 'uncategorized';
    const { dateKey, hour, dayOfWeek, dayMidnightMs } = getLocalDateParts(e.createdAt, shiftMs);

    const dayBucket = dailyMap.get(dateKey);
    const wkKey = formatUtcDateKey(getWeekStartMs(dayMidnightMs, range.weekStart));
    const wkBucket = weeklyMap.get(wkKey);
    const hrBucket = hourly[hour];
    const wdBucket = weekdays[dayOfWeek];
    const slotBucket = watchSlots[Math.min(5, Math.floor(hour / 4))];

    let es = epStatsMap.get(e.episodeId);
    if (!es) {
      es = { plays: 0, likes: 0, unlikes: 0, shares: 0, downloads: 0, listenSeconds: 0 };
      epStatsMap.set(e.episodeId, es);
    }

    let cs = catStatsMap.get(effectiveCatId);
    if (!cs) {
      cs = { plays: 0, likes: 0, unlikes: 0, shares: 0, downloads: 0, listenSeconds: 0 };
      catStatsMap.set(effectiveCatId, cs);
    }

    const ls = e.eventType === 'listen' ? Math.max(0, Number(e.listenSeconds) || 0) : 0;

    if (e.eventType === 'play') {
      if (dayBucket) dayBucket.views += 1;
      if (wkBucket) wkBucket.views += 1;
      hrBucket.views += 1;
      wdBucket.views += 1;
      slotBucket.views += 1;
      es.plays += 1;
      cs.plays += 1;
    } else if (e.eventType === 'like') {
      if (dayBucket) dayBucket.likes += 1;
      if (wkBucket) wkBucket.likes += 1;
      hrBucket.likes += 1;
      wdBucket.likes += 1;
      slotBucket.likes += 1;
      es.likes += 1;
      cs.likes += 1;
    } else if (e.eventType === 'unlike') {
      if (dayBucket) dayBucket.likes = Math.max(0, dayBucket.likes - 1);
      if (wkBucket) wkBucket.likes = Math.max(0, wkBucket.likes - 1);
      hrBucket.likes = Math.max(0, hrBucket.likes - 1);
      wdBucket.likes = Math.max(0, wdBucket.likes - 1);
      slotBucket.likes = Math.max(0, slotBucket.likes - 1);
      es.unlikes += 1;
      cs.unlikes += 1;
    } else if (e.eventType === 'share') {
      if (dayBucket) dayBucket.shares += 1;
      if (wkBucket) wkBucket.shares += 1;
      hrBucket.shares += 1;
      wdBucket.shares += 1;
      slotBucket.shares += 1;
      es.shares += 1;
      cs.shares += 1;
    } else if (e.eventType === 'download') {
      if (dayBucket) dayBucket.downloads += 1;
      if (wkBucket) wkBucket.downloads += 1;
      hrBucket.downloads += 1;
      wdBucket.downloads += 1;
      slotBucket.downloads += 1;
      es.downloads += 1;
      cs.downloads += 1;
    } else if (e.eventType === 'listen' && ls > 0) {
      if (dayBucket) dayBucket.watchSeconds += ls;
      if (wkBucket) wkBucket.watchSeconds += ls;
      hrBucket.watchSeconds += ls;
      wdBucket.watchSeconds += ls;
      slotBucket.watchSeconds += ls;
      es.listenSeconds += ls;
      cs.listenSeconds += ls;
    }
  }

  const dailySeries = Array.from(dailyMap.values()).map((d) => ({
    ...d,
    watchSeconds: Math.round(d.watchSeconds),
  }));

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

  const useListenForPeak = rawWeeks.some((w) => w.watchSeconds > 0);
  const weekValues = rawWeeks.map((w) => (useListenForPeak ? w.watchSeconds : w.views));
  const avgWeekMetric =
    weekValues.length > 0 ? weekValues.reduce((a, b) => a + b, 0) / weekValues.length : 0;
  const maxWeekMetric = weekValues.length > 0 ? Math.max(...weekValues) : 0;

  const rankedWeekKeys = rawWeeks
    .map((w, idx) => ({ key: w.weekKey, score: weekValues[idx] }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const peakRankMap = new Map<string, number>();
  rankedWeekKeys.slice(0, 3).forEach((item, i) => {
    if (i === 0 || (maxWeekMetric > 0 && item.score >= maxWeekMetric * 0.72 && item.score >= avgWeekMetric * 1.1)) {
      peakRankMap.set(item.key, i + 1);
    }
  });

  const weeklySeries = rawWeeks.map((w) => {
    const score = useListenForPeak ? w.watchSeconds : w.views;
    const peakRank = peakRankMap.get(w.weekKey) || null;
    const vsAvgPercent =
      avgWeekMetric > 0 ? Math.round(((score - avgWeekMetric) / avgWeekMetric) * 1000) / 10 : 0;
    return {
      ...w,
      isPeak: peakRank !== null,
      peakRank,
      vsAvgPercent,
      primaryMetric: useListenForPeak ? ('watch' as const) : ('views' as const),
    };
  });

  const peakWeeks = weeklySeries
    .filter((w) => w.isPeak)
    .sort((a, b) => (a.peakRank || 99) - (b.peakRank || 99));

  const useListenForHour = hourly.some((h) => h.watchSeconds > 0);
  const totalHourScore = hourly.reduce((sum, h) => sum + (useListenForHour ? h.watchSeconds : h.views), 0);
  const maxHourScore = Math.max(0, ...hourly.map((h) => (useListenForHour ? h.watchSeconds : h.views)));
  const hourlyPattern = hourly.map((h) => {
    const score = useListenForHour ? h.watchSeconds : h.views;
    return {
      ...h,
      watchSeconds: Math.round(h.watchSeconds),
      shareOfTotalPercent: totalHourScore > 0 ? Math.round((score / totalHourScore) * 1000) / 10 : 0,
      isPeak: maxHourScore > 0 && score === maxHourScore,
    };
  });

  const peakHourEntry = maxHourScore > 0 ? hourlyPattern.find((h) => h.isPeak) || null : null;

  const useListenForSlot = watchSlots.some((s) => s.watchSeconds > 0);
  const totalSlotScore = watchSlots.reduce((sum, s) => sum + (useListenForSlot ? s.watchSeconds : s.views), 0);
  const maxSlotScore = Math.max(0, ...watchSlots.map((s) => (useListenForSlot ? s.watchSeconds : s.views)));
  const watchTimeSlots = watchSlots.map((s) => {
    const score = useListenForSlot ? s.watchSeconds : s.views;
    return {
      ...s,
      watchSeconds: Math.round(s.watchSeconds),
      sharePercent: totalSlotScore > 0 ? Math.round((score / totalSlotScore) * 1000) / 10 : 0,
      isPeak: maxSlotScore > 0 && score === maxSlotScore,
    };
  });

  const useListenForWd = weekdays.some((w) => w.watchSeconds > 0);
  const maxWdScore = Math.max(0, ...weekdays.map((w) => (useListenForWd ? w.watchSeconds : w.views)));
  const weekdayOrder = range.weekStart === 'sat' ? [6, 0, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 0];
  const weekdayPattern = weekdayOrder.map((idx) => {
    const w = weekdays[idx];
    const score = useListenForWd ? w.watchSeconds : w.views;
    return {
      ...w,
      watchSeconds: Math.round(w.watchSeconds),
      isPeak: maxWdScore > 0 && score === maxWdScore,
    };
  });

  const useListenForDay = dailySeries.some((d) => d.watchSeconds > 0);
  let peakDay: { date: string; watchSeconds: number; views: number } | null = null;
  for (const d of dailySeries) {
    const val = useListenForDay ? d.watchSeconds : d.views;
    if (val <= 0) continue;
    if (!peakDay) {
      peakDay = { date: d.date, watchSeconds: d.watchSeconds, views: d.views };
    } else {
      const prevVal = useListenForDay ? peakDay.watchSeconds : peakDay.views;
      if (val > prevVal) {
        peakDay = { date: d.date, watchSeconds: d.watchSeconds, views: d.views };
      }
    }
  }

  const episodeRows = episodes.map((ep, idx) => {
    const es = epStatsMap.get(ep.id);
    const rangePlays = es?.plays || 0;
    const rangeLikes = Math.max(0, (es?.likes || 0) - (es?.unlikes || 0));
    const rangeShares = es?.shares || 0;
    const rangeDownloads = es?.downloads || 0;
    const rangeListenSeconds = Math.round(es?.listenSeconds || 0);

    const allTimePlays = Number(ep.playsCount || 0);
    const allTimeLikes = Number(ep.likesCount || 0);
    const allTimeShares = Number(ep.sharesCount || 0);
    const allTimeDownloads = Number(ep.downloadsCount || 0);
    const allTimeListenSeconds = Math.round(Number(ep.listenSecondsTotal || 0));

    const avgListenSeconds =
      rangePlays > 0
        ? Math.round(rangeListenSeconds / rangePlays)
        : allTimePlays > 0
        ? Math.round(allTimeListenSeconds / allTimePlays)
        : 0;
    const completionRate =
      ep.durationSeconds > 0 && avgListenSeconds > 0
        ? Math.min(100, Math.round((avgListenSeconds / ep.durationSeconds) * 100))
        : 0;

    const dto = serializePodcastEpisodeDto(ep, catMap, {
      streamToken: createPodcastStreamToken(ep.id, actorUserId),
    });

    return {
      episodeId: ep.id,
      title: ep.title,
      hostName: ep.hostName || '',
      categoryId: ep.categoryId,
      categoryName: dto.categoryName || 'بدون کانال',
      categoryColor: pickChannelColor(ep.categoryId, idx),
      durationSeconds: ep.durationSeconds,
      status: ep.status,
      visibility: ep.visibility,
      coverUrl: dto.coverUrl,
      hasCover: dto.hasCover,
      createdAt: ep.createdAt,
      uploadedByName: ep.uploadedByName,
      rangePlays,
      rangeLikes,
      rangeShares,
      rangeDownloads,
      rangeListenSeconds,
      allTimePlays,
      allTimeLikes,
      allTimeShares,
      allTimeDownloads,
      allTimeListenSeconds,
      avgListenSeconds,
      completionRate,
      engagementScore: rangePlays + rangeLikes * 3 + rangeShares * 5 + rangeDownloads * 2,
      allTimeEngagementScore: allTimePlays + allTimeLikes * 3 + allTimeShares * 5 + allTimeDownloads * 2,
      episodeDto: dto,
    };
  });

  const catEpisodeCounts = new Map<string, number>();
  const catAllTimePlays = new Map<string, number>();
  const catAllTimeLikes = new Map<string, number>();
  const catAllTimeShares = new Map<string, number>();
  const catAllTimeDownloads = new Map<string, number>();
  const catAllTimeListen = new Map<string, number>();
  for (const ep of episodes) {
    const cid = ep.categoryId || 'uncategorized';
    catEpisodeCounts.set(cid, (catEpisodeCounts.get(cid) || 0) + 1);
    catAllTimePlays.set(cid, (catAllTimePlays.get(cid) || 0) + Number(ep.playsCount || 0));
    catAllTimeLikes.set(cid, (catAllTimeLikes.get(cid) || 0) + Number(ep.likesCount || 0));
    catAllTimeShares.set(cid, (catAllTimeShares.get(cid) || 0) + Number(ep.sharesCount || 0));
    catAllTimeDownloads.set(cid, (catAllTimeDownloads.get(cid) || 0) + Number(ep.downloadsCount || 0));
    catAllTimeListen.set(cid, (catAllTimeListen.get(cid) || 0) + Number(ep.listenSecondsTotal || 0));
  }

  const allCatIds = new Set<string>([
    ...Array.from(catEpisodeCounts.keys()),
    ...Array.from(catStatsMap.keys()),
  ]);

  const categoryBreakdown = Array.from(allCatIds)
    .map((cid, idx) => {
      const cat = cid === 'uncategorized' ? null : catMap.get(cid);
      const cs = catStatsMap.get(cid);
      return {
        categoryId: cid,
        categoryName: cat?.name || (cid === 'uncategorized' ? 'بدون کانال' : cid),
        categoryColor: pickChannelColor(cid, idx),
        videoCount: catEpisodeCounts.get(cid) || 0,
        rangeViews: cs?.plays || 0,
        rangeLikes: Math.max(0, (cs?.likes || 0) - (cs?.unlikes || 0)),
        rangeShares: cs?.shares || 0,
        rangeDownloads: cs?.downloads || 0,
        rangeWatchSeconds: Math.round(cs?.listenSeconds || 0),
        allTimeViews: catAllTimePlays.get(cid) || 0,
        allTimeLikes: catAllTimeLikes.get(cid) || 0,
        allTimeShares: catAllTimeShares.get(cid) || 0,
        allTimeDownloads: catAllTimeDownloads.get(cid) || 0,
        allTimeWatchSeconds: Math.round(catAllTimeListen.get(cid) || 0),
      };
    })
    .sort(
      (a, b) =>
        b.rangeWatchSeconds - a.rangeWatchSeconds ||
        b.rangeViews - a.rangeViews ||
        b.allTimeViews - a.allTimeViews
    );

  const allTimeTotals = {
    plays: episodes.reduce((acc, ep) => acc + Number(ep.playsCount || 0), 0),
    likes: episodes.reduce((acc, ep) => acc + Number(ep.likesCount || 0), 0),
    shares: episodes.reduce((acc, ep) => acc + Number(ep.sharesCount || 0), 0),
    downloads: episodes.reduce((acc, ep) => acc + Number(ep.downloadsCount || 0), 0),
    listenSeconds: Math.round(episodes.reduce((acc, ep) => acc + Number(ep.listenSecondsTotal || 0), 0)),
  };

  const engagementRate =
    currTotals.plays > 0
      ? Math.round(((currTotals.likes + currTotals.shares) / currTotals.plays) * 1000) / 10
      : 0;
  const avgListenSecondsPerPlay =
    currTotals.plays > 0 ? Math.round(currTotals.listenSeconds / currTotals.plays) : 0;

  return {
    scope: {
      isSuperAdmin,
      isAllCategories,
      selectedCategoryId,
      accessibleCategories: accessibleCategories.map((c, idx) => ({
        id: c.id,
        name: c.name,
        parentId: c.parentId || null,
        color: pickChannelColor(c.id, idx),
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
      totalPlays: currTotals.plays,
      prevPlays: prevTotals.plays,
      playsDeltaPct: calcDeltaPct(currTotals.plays, prevTotals.plays),
      totalListenSeconds: currTotals.listenSeconds,
      prevListenSeconds: prevTotals.listenSeconds,
      listenDeltaPct: calcDeltaPct(currTotals.listenSeconds, prevTotals.listenSeconds),
      totalLikes: currTotals.likes,
      prevLikes: prevTotals.likes,
      likesDeltaPct: calcDeltaPct(currTotals.likes, prevTotals.likes),
      totalShares: currTotals.shares,
      prevShares: prevTotals.shares,
      sharesDeltaPct: calcDeltaPct(currTotals.shares, prevTotals.shares),
      totalDownloads: currTotals.downloads,
      prevDownloads: prevTotals.downloads,
      downloadsDeltaPct: calcDeltaPct(currTotals.downloads, prevTotals.downloads),
      totalEpisodes: episodes.length,
      publishedEpisodes: episodes.filter((ep) => ep.status === 'published').length,
      avgListenSecondsPerPlay,
      engagementRate,
      weeklyAvgListenSeconds:
        weeklySeries.length > 0
          ? Math.round(weeklySeries.reduce((a, w) => a + w.watchSeconds, 0) / weeklySeries.length)
          : 0,
      weeklyAvgPlays:
        weeklySeries.length > 0
          ? Math.round((weeklySeries.reduce((a, w) => a + w.views, 0) / weeklySeries.length) * 10) / 10
          : 0,
      peakDay,
      peakHour: peakHourEntry
        ? {
            hour: peakHourEntry.hour,
            label: peakHourEntry.label,
            rangeLabel: peakHourEntry.rangeLabel,
            listenSeconds: peakHourEntry.watchSeconds,
            plays: peakHourEntry.views,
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
    episodes: episodeRows,
    dataMeta: {
      totalEventsInRange: events.length,
      hasEvents: events.length > 0,
      hasListenEvents: events.some((e) => e.eventType === 'listen' && e.listenSeconds > 0),
      legacyTotalsAvailable:
        allTimeTotals.plays > 0 || allTimeTotals.likes > 0 || allTimeTotals.shares > 0,
    },
  };
}
