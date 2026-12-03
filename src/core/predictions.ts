import type {
  ActivityEvent,
  ActiveTimer,
  BabyProfile,
  BreastSide,
  DailyMetric,
  HealthDateRange,
  HealthInsight,
  HealthSummary,
  PredictionItem,
  StoolColor,
  WakeReason,
} from "./types";
import { pad2, toLocalDateString } from "./time";

export function createDefaultHealthRange(now = new Date()): HealthDateRange {
  const endDate = toLocalDateString(now);
  const start = new Date(now.getTime() - 6 * 86_400_000);
  return {
    preset: "7d",
    startDate: toLocalDateString(start),
    endDate,
  };
}

/**
 * Pediatric age-based baseline intervals (in minutes).
 * Sources: general AAP / WHO infant feeding & wake-window guidelines.
 */
export function getAgeInDays(birthDate: string, now = new Date()): number {
  const birth = new Date(birthDate + "T00:00:00");
  if (Number.isNaN(birth.getTime())) return 60;
  return Math.max(0, Math.floor((now.getTime() - birth.getTime()) / 86_400_000));
}

export function getPediatricBaselines(ageDays: number): {
  feedIntervalDayMin: number;
  feedIntervalNightMin: number;
  wakeWindowMin: number;
  expectedWetDiapers: number;
} {
  if (ageDays < 30) {
    return {
      feedIntervalDayMin: 150, // 2.5h
      feedIntervalNightMin: 180, // 3h
      wakeWindowMin: 55,
      expectedWetDiapers: 6,
    };
  }
  if (ageDays < 90) {
    return {
      feedIntervalDayMin: 180, // 3h
      feedIntervalNightMin: 240, // 4h
      wakeWindowMin: 80,
      expectedWetDiapers: 6,
    };
  }
  if (ageDays < 180) {
    return {
      feedIntervalDayMin: 210, // 3.5h
      feedIntervalNightMin: 300, // 5h
      wakeWindowMin: 115,
      expectedWetDiapers: 6,
    };
  }
  return {
    feedIntervalDayMin: 240, // 4h
    feedIntervalNightMin: 360, // 6h
    wakeWindowMin: 165,
    expectedWetDiapers: 5,
  };
}

function isNightHour(date: Date): boolean {
  const h = date.getHours();
  return h >= 21 || h < 6;
}

export function predictNextFeeding(
  baby: BabyProfile,
  activities: ActivityEvent[],
  now = new Date()
): PredictionItem | null {
  const feeds = activities
    .filter((a) => !a.deletedAt && a.type === "feeding")
    .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());

  if (feeds.length === 0) return null;

  const ageDays = getAgeInDays(baby.birthDate, now);
  const ageMonths = Math.max(0, Math.floor(ageDays / 30));
  const baseline = getPediatricBaselines(ageDays);
  const lastFeed = feeds[0];
  const lastFeedTime = new Date(lastFeed.startAt);
  const night = isNightHour(now);
  const baseMin = night ? baseline.feedIntervalNightMin : baseline.feedIntervalDayMin;

  // Gather recent 5 days intervals matching day/night period
  const fiveDaysAgo = now.getTime() - 5 * 86_400_000;
  const recentFeeds = feeds
    .filter((f) => new Date(f.startAt).getTime() >= fiveDaysAgo)
    .reverse();

  const intervals: number[] = [];
  const bottleAmounts: number[] = [];

  for (let i = 0; i < recentFeeds.length; i++) {
    const ml = recentFeeds[i].feeding?.amountMl;
    if (ml && ml > 0) bottleAmounts.push(ml);
    if (i > 0) {
      const prev = new Date(recentFeeds[i - 1].startAt).getTime();
      const curr = new Date(recentFeeds[i].startAt).getTime();
      const diffMin = (curr - prev) / 60_000;
      const samePeriod = isNightHour(new Date(curr)) === night;
      if (diffMin >= 75 && diffMin <= 420 && samePeriod) {
        intervals.push(diffMin);
      }
    }
  }

  let predictedInterval = baseMin;
  let confidence: "high" | "medium" | "low" = "low";
  let basisKey = "pred.basisFeedBaseline";

  if (intervals.length >= 2) {
    const personalAvg =
      intervals.reduce((sum, v) => sum + v, 0) / intervals.length;
    predictedInterval = Math.round(0.3 * baseMin + 0.7 * personalAvg);
    confidence = intervals.length >= 4 ? "high" : "medium";
    basisKey = "pred.basisFeed";
  }

  // Adjust slightly earlier if last bottle volume was notably smaller (<70% of usual)
  if (
    lastFeed.feeding?.amountMl &&
    bottleAmounts.length >= 3
  ) {
    const avgMl =
      bottleAmounts.reduce((sum, v) => sum + v, 0) / bottleAmounts.length;
    if (lastFeed.feeding.amountMl < avgMl * 0.7) {
      predictedInterval = Math.max(90, Math.round(predictedInterval * 0.82));
      basisKey = "pred.basisFeedSmall";
    }
  }

  const predictedAt = new Date(lastFeedTime.getTime() + predictedInterval * 60_000);
  const minutesFromNow = Math.round((predictedAt.getTime() - now.getTime()) / 60_000);

  return {
    predictedAt: predictedAt.toISOString(),
    minutesFromNow,
    confidence,
    basisKey,
    basisParams: {
      avg: (predictedInterval / 60).toFixed(1),
      m: ageMonths,
    },
    avgIntervalMin: predictedInterval,
  };
}

export function predictNextNap(
  baby: BabyProfile,
  activities: ActivityEvent[],
  activeTimer: ActiveTimer | null,
  now = new Date()
): PredictionItem | null {
  if (activeTimer?.type === "sleep") {
    return {
      predictedAt: now.toISOString(),
      minutesFromNow: 0,
      confidence: "high",
      basisKey: "pred.basisSleeping",
      basisParams: {},
      avgIntervalMin: 0,
    };
  }

  const sleeps = activities
    .filter((a) => !a.deletedAt && a.type === "sleep" && a.endAt)
    .sort(
      (a, b) =>
        new Date(b.endAt ?? b.startAt).getTime() -
        new Date(a.endAt ?? a.startAt).getTime()
    );

  if (sleeps.length === 0) return null;

  const ageDays = getAgeInDays(baby.birthDate, now);
  const ageMonths = Math.max(0, Math.floor(ageDays / 30));
  const baseline = getPediatricBaselines(ageDays);
  const lastWake = new Date(sleeps[0].endAt!);

  // Compute recent wake windows between consecutive sleeps
  const threeDaysAgo = now.getTime() - 3 * 86_400_000;
  const recentSleeps = sleeps
    .filter((s) => new Date(s.startAt).getTime() >= threeDaysAgo)
    .reverse();

  const wakeWindows: number[] = [];
  for (let i = 1; i < recentSleeps.length; i++) {
    const prevEnd = new Date(recentSleeps[i - 1].endAt!).getTime();
    const currStart = new Date(recentSleeps[i].startAt).getTime();
    const diffMin = (currStart - prevEnd) / 60_000;
    if (diffMin >= 35 && diffMin <= 240) {
      wakeWindows.push(diffMin);
    }
  }

  let wakeMin = baseline.wakeWindowMin;
  let confidence: "high" | "medium" | "low" = "low";
  if (wakeWindows.length >= 2) {
    const avgWake =
      wakeWindows.reduce((sum, v) => sum + v, 0) / wakeWindows.length;
    wakeMin = Math.round(0.4 * baseline.wakeWindowMin + 0.6 * avgWake);
    confidence = wakeWindows.length >= 4 ? "high" : "medium";
  }

  const predictedAt = new Date(lastWake.getTime() + wakeMin * 60_000);
  const minutesFromNow = Math.round((predictedAt.getTime() - now.getTime()) / 60_000);

  return {
    predictedAt: predictedAt.toISOString(),
    minutesFromNow,
    confidence,
    basisKey: "pred.basisNap",
    basisParams: {
      avg: (wakeMin / 60).toFixed(1),
      m: ageMonths,
    },
    avgIntervalMin: wakeMin,
  };
}

export function predictNextDiaper(
  baby: BabyProfile,
  activities: ActivityEvent[],
  now = new Date()
): PredictionItem | null {
  const diapers = activities
    .filter((a) => !a.deletedAt && a.type === "diaper")
    .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());

  if (diapers.length === 0) return null;

  const ageDays = getAgeInDays(baby.birthDate, now);
  const ageMonths = Math.max(0, Math.floor(ageDays / 30));
  const baseMin = ageDays < 30 ? 150 : ageDays < 90 ? 180 : 210;
  const lastDiaperTime = new Date(diapers[0].startAt);

  const threeDaysAgo = now.getTime() - 3 * 86_400_000;
  const recentDiapers = diapers
    .filter((d) => new Date(d.startAt).getTime() >= threeDaysAgo)
    .reverse();

  const intervals: number[] = [];
  for (let i = 1; i < recentDiapers.length; i++) {
    const prev = new Date(recentDiapers[i - 1].startAt).getTime();
    const curr = new Date(recentDiapers[i].startAt).getTime();
    const diffMin = (curr - prev) / 60_000;
    if (diffMin >= 60 && diffMin <= 360) {
      intervals.push(diffMin);
    }
  }

  let intervalMin = baseMin;
  let confidence: "high" | "medium" | "low" = "low";
  if (intervals.length >= 2) {
    const avg = intervals.reduce((s, v) => s + v, 0) / intervals.length;
    intervalMin = Math.round(0.35 * baseMin + 0.65 * avg);
    confidence = intervals.length >= 4 ? "high" : "medium";
  }

  const predictedAt = new Date(lastDiaperTime.getTime() + intervalMin * 60_000);
  const minutesFromNow = Math.round(
    (predictedAt.getTime() - now.getTime()) / 60_000
  );

  return {
    predictedAt: predictedAt.toISOString(),
    minutesFromNow,
    confidence,
    basisKey: "pred.basisDiaper",
    basisParams: {
      avg: (intervalMin / 60).toFixed(1),
      m: ageMonths,
    },
    avgIntervalMin: intervalMin,
  };
}

function resolveHealthWindow(
  range: HealthDateRange | undefined,
  now: Date
): {
  preset: HealthDateRange["preset"];
  startMs: number;
  endMs: number;
  startDate: string;
  endDate: string;
  dayDates: string[];
  dayCount: number;
} {
  const preset = range?.preset ?? "7d";
  const todayLocal = toLocalDateString(now);

  if (preset === "24h") {
    const startMs = now.getTime() - 24 * 3_600_000;
    const endMs = now.getTime();
    const startDate = toLocalDateString(new Date(startMs));
    const dayDates = startDate === todayLocal ? [todayLocal] : [startDate, todayLocal];
    return {
      preset,
      startMs,
      endMs,
      startDate,
      endDate: todayLocal,
      dayDates,
      dayCount: 1,
    };
  }

  let startDay: Date;
  let endDay: Date;

  if (preset === "custom" && range?.startDate && range?.endDate) {
    const s = new Date(range.startDate + "T00:00:00");
    const e = new Date(range.endDate + "T23:59:59.999");
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
      startDay = s <= e ? s : new Date(range.endDate + "T00:00:00");
      endDay = s <= e ? e : new Date(range.startDate + "T23:59:59.999");
    } else {
      endDay = new Date(todayLocal + "T23:59:59.999");
      startDay = new Date(endDay.getTime() - 6 * 86_400_000);
      startDay.setHours(0, 0, 0, 0);
    }
  } else {
    const presetDays: Record<Exclude<HealthDateRange["preset"], "24h" | "custom">, number> = {
      "3d": 3,
      "7d": 7,
      "14d": 14,
      "30d": 30,
    };
    const n = presetDays[preset === "custom" ? "7d" : preset];
    endDay = new Date(todayLocal + "T23:59:59.999");
    startDay = new Date(endDay.getTime() - (n - 1) * 86_400_000);
    startDay.setHours(0, 0, 0, 0);
  }

  // Build local day list (capped at 90 days for safety)
  const dayDates: string[] = [];
  const cursor = new Date(startDay);
  cursor.setHours(0, 0, 0, 0);
  const endMidnight = new Date(endDay);
  endMidnight.setHours(0, 0, 0, 0);

  while (cursor.getTime() <= endMidnight.getTime() && dayDates.length < 90) {
    dayDates.push(toLocalDateString(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  if (dayDates.length === 0) {
    dayDates.push(todayLocal);
  }

  return {
    preset,
    startMs: startDay.getTime(),
    endMs: endDay.getTime(),
    startDate: dayDates[0],
    endDate: dayDates[dayDates.length - 1],
    dayDates,
    dayCount: Math.max(1, dayDates.length),
  };
}

function overlapMinutes(
  startMs: number,
  endMs: number,
  winStartMs: number,
  winEndMs: number
): number {
  if (endMs <= startMs || winEndMs <= winStartMs) return 0;
  const s = Math.max(startMs, winStartMs);
  const e = Math.min(endMs, winEndMs);
  return e > s ? (e - s) / 60_000 : 0;
}

export function computeHealthSummary(
  baby: BabyProfile,
  activities: ActivityEvent[],
  now = new Date(),
  range?: HealthDateRange
): HealthSummary {
  const ageDays = getAgeInDays(baby.birthDate, now);
  const ageMonths = Math.max(0, Math.floor(ageDays / 30));

  const windowInfo = resolveHealthWindow(range, now);
  const nowMs = now.getTime();
  const cutoff24h = nowMs - 24 * 3_600_000;
  const todayLocal = toLocalDateString(now);

  // Always compute last24h for handover report & quick reference
  let feedingCount24h = 0;
  let totalMilkMl24h = 0;
  let breastMinutes24h = 0;
  let wetDiapers24h = 0;
  let dirtyDiapers24h = 0;
  let sleepMinutes24h = 0;

  // Range-scoped totals
  let rangeFeedingCount = 0;
  let rangeTotalMilkMl = 0;
  let rangeBreastMinutes = 0;
  let rangeWetDiapers = 0;
  let rangeDirtyDiapers = 0;
  let rangeSleepMinutes = 0;
  let rangeSleepCount = 0;

  const stoolColors: Record<StoolColor, number> = {
    yellow: 0,
    mustard: 0,
    green: 0,
    brown: 0,
    pale: 0,
    red_streak: 0,
  };

  const wakeReasons: Record<WakeReason, number> = {
    natural: 0,
    hungry: 0,
    diaper: 0,
    gas_moro: 0,
    put_down: 0,
    noise: 0,
  };

  let wateryCountInRange = 0;
  let alertStoolColor: StoolColor | null = null;
  let lastBreastSide: BreastSide | undefined;

  const sorted = activities
    .filter((a) => !a.deletedAt)
    .sort(
      (a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()
    );

  // Build daily buckets & exact day window bounds
  const dailyMap = new Map<string, DailyMetric>();
  const dayBounds: Array<{
    isoDate: string;
    startMs: number;
    endMs: number;
  }> = [];

  for (const isoDate of windowInfo.dayDates) {
    const [, mm, dd] = isoDate.split("-");
    const isToday = isoDate === todayLocal;
    const dayStart = new Date(isoDate + "T00:00:00").getTime();
    const dayEnd = isToday
      ? Math.min(dayStart + 86_400_000, nowMs)
      : dayStart + 86_400_000;

    dayBounds.push({
      isoDate,
      startMs: Math.max(dayStart, windowInfo.startMs),
      endMs: Math.min(dayEnd, windowInfo.endMs),
    });

    dailyMap.set(isoDate, {
      dateKey: `${mm}/${dd}`,
      isoDate,
      totalMilkMl: 0,
      feedingCount: 0,
      wetDiaperCount: 0,
      dirtyDiaperCount: 0,
      sleepHours: 0,
      isToday,
      hasAnyLog: false,
    });
  }

  // Track exact sleep minutes per day bucket to avoid rounding drift
  const dailySleepMinMap = new Map<string, number>();

  for (const act of sorted) {
    const ts = new Date(act.startAt).getTime();
    if (Number.isNaN(ts)) continue;

    if (
      !lastBreastSide &&
      act.type === "feeding" &&
      act.feeding?.side &&
      act.feeding.side !== "both"
    ) {
      lastBreastSide = act.feeding.side;
    }

    if (act.type === "sleep") {
      const endMs = act.endAt ? new Date(act.endAt).getTime() : nowMs;
      if (Number.isNaN(endMs) || endMs <= ts) continue;

      // Exact overlap with last 24h rolling window
      sleepMinutes24h += overlapMinutes(ts, endMs, cutoff24h, nowMs);

      // Exact overlap with selected range window
      const rangeOverlap = overlapMinutes(
        ts,
        endMs,
        windowInfo.startMs,
        windowInfo.endMs
      );
      if (rangeOverlap > 0) {
        rangeSleepMinutes += rangeOverlap;
        rangeSleepCount++;
        if (act.sleep?.wakeReason) {
          wakeReasons[act.sleep.wakeReason]++;
        }

        // Distribute sleep overlap accurately across each day bucket it touches
        for (const bound of dayBounds) {
          const dayOverlap = overlapMinutes(ts, endMs, bound.startMs, bound.endMs);
          if (dayOverlap > 0) {
            dailySleepMinMap.set(
              bound.isoDate,
              (dailySleepMinMap.get(bound.isoDate) ?? 0) + dayOverlap
            );
            const bucket = dailyMap.get(bound.isoDate);
            if (bucket) bucket.hasAnyLog = true;
          }
        }
      }
      continue;
    }

    // Non-sleep events (feeding & diaper)
    if (ts >= cutoff24h && ts <= nowMs + 60_000) {
      if (act.type === "feeding") {
        feedingCount24h++;
        totalMilkMl24h += act.feeding?.amountMl ?? 0;
        breastMinutes24h += act.feeding?.durationMin ?? 0;
      } else if (act.type === "diaper") {
        const k = act.diaper?.kind;
        if (k === "wet" || k === "both") wetDiapers24h++;
        if (k === "dirty" || k === "both") dirtyDiapers24h++;
      }
    }

    if (ts >= windowInfo.startMs && ts <= windowInfo.endMs) {
      const d = new Date(ts);
      const isoDate = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(
        d.getDate()
      )}`;
      const bucket = dailyMap.get(isoDate);

      if (act.type === "feeding") {
        rangeFeedingCount++;
        rangeTotalMilkMl += act.feeding?.amountMl ?? 0;
        rangeBreastMinutes += act.feeding?.durationMin ?? 0;
        if (bucket) {
          bucket.feedingCount++;
          bucket.totalMilkMl += act.feeding?.amountMl ?? 0;
          bucket.hasAnyLog = true;
        }
      } else if (act.type === "diaper") {
        const k = act.diaper?.kind;
        if (k === "wet" || k === "both") {
          rangeWetDiapers++;
          if (bucket) {
            bucket.wetDiaperCount++;
            bucket.hasAnyLog = true;
          }
        }
        if (k === "dirty" || k === "both") {
          rangeDirtyDiapers++;
          if (bucket) {
            bucket.dirtyDiaperCount++;
            bucket.hasAnyLog = true;
          }
        }
        if (act.diaper?.stoolTexture === "watery") {
          wateryCountInRange++;
        }
        if (act.diaper?.stoolColor) {
          stoolColors[act.diaper.stoolColor]++;
          if (
            !alertStoolColor &&
            (act.diaper.stoolColor === "pale" ||
              act.diaper.stoolColor === "red_streak")
          ) {
            alertStoolColor = act.diaper.stoolColor;
          }
        }
      }
    }
  }

  for (const [isoDate, mins] of dailySleepMinMap.entries()) {
    const bucket = dailyMap.get(isoDate);
    if (bucket) {
      bucket.sleepHours = Number((mins / 60).toFixed(1));
    }
  }

  const dailyMetrics = Array.from(dailyMap.values());
  const divisor = windowInfo.dayCount;
  const rangeSleepHours = Number((rangeSleepMinutes / 60).toFixed(1));
  const avgDailyMilkMl = Math.round(rangeTotalMilkMl / divisor);
  const avgDailySleepHours = Number((rangeSleepHours / divisor).toFixed(1));
  const avgDailyWetDiapers = Number((rangeWetDiapers / divisor).toFixed(1));

  // Beta mode: only surface clear pediatric red-flag stool alerts (no diagnostic judgments or partial-day false alarms)
  const insights: HealthInsight[] = [];

  if (alertStoolColor) {
    insights.push({
      id: "stool-color-caution",
      severity: "caution",
      titleKey: "insight.stoolAlert.title",
      detailKey: "insight.stoolAlert.detail",
      params: { color: alertStoolColor },
    });
  }

  if (wateryCountInRange >= 2) {
    insights.push({
      id: "stool-watery",
      severity: "watch",
      titleKey: "insight.stoolWatery.title",
      detailKey: "insight.stoolWatery.detail",
      params: { count: wateryCountInRange },
    });
  }

  return {
    ageDays,
    ageMonths,
    rangePreset: windowInfo.preset,
    rangeStartDate: windowInfo.startDate,
    rangeEndDate: windowInfo.endDate,
    dayCount: windowInfo.dayCount,
    last24h: {
      feedingCount: feedingCount24h,
      totalMilkMl: totalMilkMl24h,
      breastMinutes: breastMinutes24h,
      wetDiapers: wetDiapers24h,
      dirtyDiapers: dirtyDiapers24h,
      sleepHours: Number((sleepMinutes24h / 60).toFixed(1)),
    },
    rangeStats: {
      feedingCount: rangeFeedingCount,
      totalMilkMl: rangeTotalMilkMl,
      breastMinutes: rangeBreastMinutes,
      wetDiapers: rangeWetDiapers,
      dirtyDiapers: rangeDirtyDiapers,
      sleepHours: rangeSleepHours,
      sleepCount: rangeSleepCount,
      avgDailyMilkMl,
      avgDailySleepHours,
      avgDailyWetDiapers,
    },
    dailyMetrics,
    stoolColors,
    wakeReasons,
    insights,
    lastBreastSide,
  };
}
