"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Eye,
  Moon,
  Plus,
  Printer,
  Scale,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { STOOL_SWATCH } from "@/core/constants";
import { t, type TranslationKey } from "@/core/i18n";
import {
  getActiveGrowthLogs,
  getLatestActiveWeightKg,
  pruneGrowthLogs,
  upsertGrowthLogForDate,
} from "@/core/storage";
import { toLocalDateString } from "@/core/time";
import type {
  BabyProfile,
  HealthDateRange,
  HealthRangePreset,
  HealthSummary,
  Locale,
  StoolColor,
  WakeReason,
} from "@/core/types";

interface HealthTabProps {
  locale: Locale;
  baby: BabyProfile;
  summary: HealthSummary;
  range: HealthDateRange;
  onChangeRange: (next: HealthDateRange) => void;
  onUpdateBaby?: (baby: BabyProfile) => void;
  onToast?: (msg: string) => void;
}

function formatKg(val: number): string {
  return Number(val.toFixed(2)).toString();
}

const RANGE_PRESETS: HealthRangePreset[] = [
  "24h",
  "3d",
  "7d",
  "14d",
  "30d",
  "custom",
];

export function HealthTab({
  locale,
  baby,
  summary,
  range,
  onChangeRange,
  onUpdateBaby,
  onToast,
}: HealthTabProps) {
  const [growthDate, setGrowthDate] = useState(() =>
    toLocalDateString(new Date())
  );
  const [growthWeightDraft, setGrowthWeightDraft] = useState("");

  const activeGrowthLogs = useMemo(
    () => getActiveGrowthLogs(baby.growthLogs),
    [baby.growthLogs]
  );

  const latestGrowth =
    activeGrowthLogs.length > 0
      ? activeGrowthLogs[activeGrowthLogs.length - 1]
      : null;
  const prevGrowth =
    activeGrowthLogs.length > 1
      ? activeGrowthLogs[activeGrowthLogs.length - 2]
      : null;
  const weightDelta =
    latestGrowth && prevGrowth
      ? Math.round((latestGrowth.weightKg - prevGrowth.weightKg) * 100) / 100
      : null;

  const handleAddGrowth = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateBaby) return;
    const val = Number(growthWeightDraft);
    if (!growthDate || !Number.isFinite(val) || val <= 0 || val > 40) {
      onToast?.(t(locale, "health.growthInvalid"));
      return;
    }
    const nextLogs = upsertGrowthLogForDate(baby.growthLogs, growthDate, val);
    const nextLatestWeight = getLatestActiveWeightKg(nextLogs);
    onUpdateBaby({
      ...baby,
      weightKg: nextLatestWeight ?? baby.weightKg,
      growthLogs: nextLogs,
    });
    setGrowthWeightDraft("");
    onToast?.(t(locale, "health.growthSaved"));
  };

  const handleDeleteGrowth = (id: string) => {
    if (!onUpdateBaby || !baby.growthLogs) return;
    const nowIso = new Date().toISOString();
    const nextLogs = pruneGrowthLogs(
      baby.growthLogs.map((r) =>
        r.id === id ? { ...r, deletedAt: nowIso, updatedAt: nowIso } : r
      )
    );
    const nextLatestWeight = getLatestActiveWeightKg(nextLogs);
    onUpdateBaby({
      ...baby,
      weightKg: nextLatestWeight ?? baby.weightKg,
      ...(nextLogs ? { growthLogs: nextLogs } : { growthLogs: undefined }),
    });
  };

  // Precompute responsive SVG coordinates for weight trend chart (>= 2 records)
  const growthChart = useMemo(() => {
    if (activeGrowthLogs.length < 2) return null;
    const width = 320;
    const height = 132;
    const padLeft = 36;
    const padRight = 18;
    const padTop = 22;
    const padBottom = 24;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const weights = activeGrowthLogs.map((r) => r.weightKg);
    const rawMin = Math.min(...weights);
    const rawMax = Math.max(...weights);
    const span = rawMax - rawMin;
    const margin = span < 0.2 ? 0.4 : span * 0.2;
    const yMin = Math.max(0, Math.floor((rawMin - margin) * 10) / 10);
    const yMax = Math.ceil((rawMax + margin) * 10) / 10;
    const ySpan = Math.max(0.2, yMax - yMin);

    const points = activeGrowthLogs.map((r, idx) => {
      const x =
        padLeft +
        (activeGrowthLogs.length === 1
          ? plotW / 2
          : (idx / (activeGrowthLogs.length - 1)) * plotW);
      const y = padTop + plotH - ((r.weightKg - yMin) / ySpan) * plotH;
      return {
        ...r,
        x,
        y,
        shortDate: r.date.slice(5), // MM-DD
      };
    });

    const polylinePoints = points
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
    const areaPath = [
      `M ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)}`,
      ...points.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
      `L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)}`,
      "Z",
    ].join(" ");

    const yTicks = [yMin, yMin + ySpan / 2, yMax].map((val) => ({
      val,
      y: padTop + plotH - ((val - yMin) / ySpan) * plotH,
    }));

    return { width, height, padLeft, padRight, padTop, plotH, points, polylinePoints, areaPath, yTicks };
  }, [activeGrowthLogs]);
  const { rangeStats } = summary;
  const isMultiDay = summary.dayCount > 1;
  const rangeLabel =
    range.preset === "custom"
      ? `${summary.rangeStartDate} ~ ${summary.rangeEndDate}`
      : t(locale, `health.range.${range.preset}`);

  const maxMilk = Math.max(
    400,
    ...summary.dailyMetrics.map((d) => d.totalMilkMl)
  );
  const maxDiaper = Math.max(
    8,
    ...summary.dailyMetrics.map((d) => d.wetDiaperCount + d.dirtyDiaperCount)
  );

  const stoolEntries = (
    Object.entries(summary.stoolColors) as Array<[StoolColor, number]>
  ).filter(([, count]) => count > 0);

  const wakeEntries = (
    Object.entries(summary.wakeReasons) as Array<[WakeReason, number]>
  )
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const totalWakeTagged = wakeEntries.reduce((sum, [, c]) => sum + c, 0);
  const denseChart = summary.dailyMetrics.length > 8;

  return (
    <div className="space-y-4 pb-6">
      {/* Print-Only Pediatric Header (follows selected range) */}
      <div className="hidden print:block border-b pb-3 mb-4">
        <h1 className="text-xl font-bold">
          {baby.name} · {t(locale, "health.title")}
        </h1>
        <p className="text-xs text-gray-600 mt-0.5">
          {baby.birthDate} · {summary.ageMonths}m ({summary.ageDays}d)
          {baby.weightKg ? ` · ${baby.weightKg} kg` : ""}
        </p>
        <p className="text-xs text-gray-700 mt-1 font-medium">
          {t(locale, "health.printPeriod", {
            start: summary.rangeStartDate,
            end: summary.rangeEndDate,
            days: summary.dayCount,
          })}
        </p>
      </div>

      {/* Time Range Selector Bar */}
      <section className="no-print rounded-2xl p-3 border border-border bg-surface space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_PRESETS.map((preset) => {
            const active = range.preset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeRange({ ...range, preset })}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  active
                    ? "bg-feed border-feed text-white"
                    : "bg-bg border-border text-ink-muted"
                }`}
              >
                {t(locale, `health.range.${preset}`)}
              </button>
            );
          })}
        </div>

        {range.preset === "custom" && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="space-y-1">
              <label className="text-[11px] flex items-center gap-1 text-ink-muted">
                <CalendarRange className="w-3 h-3" />
                {t(locale, "health.rangeStart")}
              </label>
              <input
                type="date"
                value={range.startDate}
                onChange={(e) =>
                  onChangeRange({ ...range, startDate: e.target.value })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-border bg-bg text-ink text-xs tabular-nums outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-ink-muted">
                {t(locale, "health.rangeEnd")}
              </label>
              <input
                type="date"
                value={range.endDate}
                onChange={(e) =>
                  onChangeRange({ ...range, endDate: e.target.value })
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-border bg-bg text-ink text-xs tabular-nums outline-none"
              />
            </div>
          </div>
        )}
      </section>

      {/* Dynamic Range KPI Strip */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-sm font-semibold truncate">
            {t(locale, "health.rangeSummary", { label: rangeLabel })}
          </h2>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print px-3 py-1.5 rounded-xl border border-border bg-surface text-ink text-xs font-medium flex items-center gap-1.5 shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            {t(locale, "health.exportPediatric")}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl p-3.5 border border-border bg-surface">
            <div className="text-xs text-ink-muted">
              {t(locale, "health.milk24h")}
            </div>
            <div className="text-2xl font-bold tabular-nums mt-1 text-feed">
              {rangeStats.totalMilkMl}
              <span className="text-xs font-medium ml-1">ml</span>
            </div>
            <div className="text-[11px] mt-0.5 tabular-nums text-ink-muted">
              {isMultiDay
                ? `${t(locale, "health.dailyAvg", {
                    val: `${rangeStats.avgDailyMilkMl}ml`,
                  })} · `
                : ""}
              {rangeStats.feedingCount} {t(locale, "health.feeds24h")}
              {rangeStats.breastMinutes > 0
                ? ` · ${rangeStats.breastMinutes}m`
                : ""}
            </div>
          </div>

          <div className="rounded-2xl p-3.5 border border-border bg-surface">
            <div className="text-xs text-ink-muted">
              {t(locale, "health.wet24h")}
            </div>
            <div className="text-2xl font-bold tabular-nums mt-1 text-diaper">
              {rangeStats.wetDiapers}
              <span className="text-xs font-medium ml-1">
                {isMultiDay
                  ? `(${t(locale, "health.dailyAvg", {
                      val: rangeStats.avgDailyWetDiapers,
                    })})`
                  : "/ ≥6"}
              </span>
            </div>
            <div className="text-[11px] mt-0.5 tabular-nums text-ink-muted">
              {t(locale, "log.diaper.dirty")}: {rangeStats.dirtyDiapers}
            </div>
          </div>

          <div className="rounded-2xl p-3.5 border border-border bg-surface col-span-2 flex items-center justify-between">
            <div>
              <div className="text-xs text-ink-muted">
                {t(locale, "health.sleep24h")}
              </div>
              <div className="text-2xl font-bold tabular-nums mt-0.5 text-sleep">
                {rangeStats.sleepHours}
                <span className="text-xs font-medium ml-1">h</span>
                {isMultiDay && (
                  <span className="text-xs font-medium ml-2 text-ink-muted">
                    {t(locale, "health.dailyAvg", {
                      val: `${rangeStats.avgDailySleepHours}h`,
                    })}
                  </span>
                )}
              </div>
              <div className="text-[11px] mt-0.5 tabular-nums text-ink-muted">
                {t(locale, "health.sleepSessions", {
                  count: rangeStats.sleepCount,
                })}
              </div>
            </div>
            <div className="text-right text-xs tabular-nums text-ink-muted">
              <div className="font-semibold text-ink">
                {baby.name}
              </div>
              <div>
                {baby.weightKg ? `${baby.weightKg} kg · ` : ""}
                {summary.ageDays}d
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pediatric Health Observations */}
      {summary.insights.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold px-1">
            {t(locale, "health.insights")}
          </h2>
          <div className="space-y-2">
            {summary.insights.map((ins) => {
              const isCaution = ins.severity === "caution";
              const isWatch = ins.severity === "watch";
              const bg = isCaution
                ? "var(--caution-soft)"
                : isWatch
                ? "var(--diaper-soft)"
                : "var(--feed-soft)";
              const color = isCaution
                ? "var(--caution)"
                : isWatch
                ? "var(--diaper)"
                : "var(--feed)";
              const Icon = isCaution
                ? AlertTriangle
                : isWatch
                ? Eye
                : CheckCircle2;

              const translatedParams = ins.params
                ? {
                    ...ins.params,
                    ...(ins.params.color
                      ? {
                          color: t(
                            locale,
                            `log.color.${ins.params.color}` as TranslationKey
                          ),
                        }
                      : {}),
                  }
                : undefined;

              return (
                <div
                  key={ins.id}
                  className="rounded-2xl p-3.5 border flex items-start gap-3"
                  style={{ backgroundColor: bg, borderColor: "var(--border)" }}
                >
                  <Icon
                    className="w-4 h-4 shrink-0 mt-0.5"
                    style={{ color }}
                  />
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold" style={{ color }}>
                      {t(locale, ins.titleKey as TranslationKey, translatedParams)}
                    </div>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: "var(--ink)" }}
                    >
                      {t(locale, ins.detailKey as TranslationKey, translatedParams)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Milk Volume Trend Chart */}
      <section
        className="rounded-2xl p-4 border space-y-3"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold">
            {t(locale, "health.chartMilk")}
          </span>
          <span
            className="text-[11px] tabular-nums"
            style={{ color: "var(--ink-muted)" }}
          >
            {summary.rangeStartDate} ~ {summary.rangeEndDate}
          </span>
        </div>
        <div className={denseChart ? "overflow-x-auto pb-1" : ""}>
          <div
            className="flex items-end gap-2 h-32 pt-4"
            style={{
              minWidth: denseChart
                ? `${summary.dailyMetrics.length * 36}px`
                : undefined,
            }}
          >
            {summary.dailyMetrics.map((d) => {
              const pct = Math.max(
                4,
                Math.round((d.totalMilkMl / maxMilk) * 100)
              );
              return (
                <div
                  key={d.isoDate}
                  className="flex-1 min-w-[28px] flex flex-col items-center gap-1.5 h-full justify-end"
                >
                  <span
                    className="text-[10px] tabular-nums"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {d.totalMilkMl > 0 ? d.totalMilkMl : ""}
                  </span>
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className="w-full max-w-[26px] rounded-t-lg transition-all"
                      style={{
                        height: `${pct}%`,
                        backgroundColor:
                          d.totalMilkMl > 0
                            ? "var(--feed)"
                            : "var(--surface-muted)",
                        opacity: d.isToday ? 0.72 : d.hasAnyLog ? 1 : 0.45,
                        border: d.isToday
                          ? "1.5px dashed var(--feed)"
                          : undefined,
                      }}
                    />
                  </div>
                  <span
                    className="text-[10px] tabular-nums"
                    style={{
                      color: d.isToday ? "var(--feed)" : "var(--ink-muted)",
                      fontWeight: d.isToday ? 700 : 400,
                    }}
                  >
                    {d.isToday ? t(locale, "health.todayTag") : d.dateKey}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Diaper Trend Chart */}
      <section
        className="rounded-2xl p-4 border space-y-3"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold">
            {t(locale, "health.chartDiaper")}
          </span>
          <div
            className="flex items-center gap-3 text-[11px]"
            style={{ color: "var(--ink-muted)" }}
          >
            <span className="flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: "var(--diaper)" }}
              />
              {t(locale, "log.diaper.wet")}
            </span>
            <span className="flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: "var(--sleep)" }}
              />
              {t(locale, "log.diaper.dirty")}
            </span>
          </div>
        </div>
        <div className={denseChart ? "overflow-x-auto pb-1" : ""}>
          <div
            className="flex items-end gap-2 h-28 pt-3"
            style={{
              minWidth: denseChart
                ? `${summary.dailyMetrics.length * 36}px`
                : undefined,
            }}
          >
            {summary.dailyMetrics.map((d) => {
              const total = d.wetDiaperCount + d.dirtyDiaperCount;
              const wetH = Math.round((d.wetDiaperCount / maxDiaper) * 100);
              const dirtyH = Math.round((d.dirtyDiaperCount / maxDiaper) * 100);
              return (
                <div
                  key={d.isoDate}
                  className="flex-1 min-w-[28px] flex flex-col items-center gap-1.5 h-full justify-end"
                >
                  <span
                    className="text-[10px] tabular-nums"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {total > 0 ? total : ""}
                  </span>
                  <div
                    className="w-full flex-1 flex flex-col justify-end items-center gap-0.5"
                    style={{ opacity: d.isToday ? 0.75 : d.hasAnyLog ? 1 : 0.45 }}
                  >
                    {dirtyH > 0 && (
                      <div
                        className="w-full max-w-[26px] rounded-t-md"
                        style={{
                          height: `${Math.max(8, dirtyH)}%`,
                          backgroundColor: "var(--sleep)",
                        }}
                      />
                    )}
                    {wetH > 0 && (
                      <div
                        className="w-full max-w-[26px] rounded-t-md"
                        style={{
                          height: `${Math.max(8, wetH)}%`,
                          backgroundColor: "var(--diaper)",
                        }}
                      />
                    )}
                    {total === 0 && (
                      <div
                        className="w-full max-w-[26px] h-1.5 rounded-t-md"
                        style={{ backgroundColor: "var(--surface-muted)" }}
                      />
                    )}
                  </div>
                  <span
                    className="text-[10px] tabular-nums"
                    style={{
                      color: d.isToday ? "var(--feed)" : "var(--ink-muted)",
                      fontWeight: d.isToday ? 700 : 400,
                    }}
                  >
                    {d.isToday ? t(locale, "health.todayTag") : d.dateKey}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <p className="text-[10px]" style={{ color: "var(--ink-muted)" }}>
          {t(locale, "health.inProgressHint")}
        </p>
      </section>

      {/* Weight Growth Trend Card */}
      <section className="rounded-2xl p-4 border border-border bg-surface space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5 text-feed shrink-0" />
            {t(locale, "health.growthTitle")}
          </span>
          {latestGrowth ? (
            <span className="text-xs font-bold tabular-nums text-feed shrink-0">
              {formatKg(latestGrowth.weightKg)} kg
              {weightDelta !== null && (
                <span className="ml-1 text-[11px] font-medium text-ink-muted">
                  ({weightDelta >= 0 ? "+" : ""}
                  {formatKg(weightDelta)} kg)
                </span>
              )}
            </span>
          ) : baby.weightKg ? (
            <span className="text-xs font-semibold tabular-nums text-ink-muted shrink-0">
              {formatKg(baby.weightKg)} kg
            </span>
          ) : null}
        </div>

        {/* Inline Lightweight Add Form */}
        {onUpdateBaby && (
          <form
            onSubmit={handleAddGrowth}
            className="no-print flex items-center gap-1.5"
          >
            <input
              type="date"
              value={growthDate}
              onChange={(e) => setGrowthDate(e.target.value)}
              aria-label={t(locale, "health.growthDate")}
              className="px-2.5 py-1.5 rounded-xl border border-border bg-bg text-ink text-xs tabular-nums outline-none min-w-0"
            />
            <div className="relative flex-1 min-w-0">
              <input
                type="number"
                step="0.01"
                min="0.5"
                max="40"
                value={growthWeightDraft}
                onChange={(e) => setGrowthWeightDraft(e.target.value)}
                placeholder={t(locale, "health.growthWeightPlaceholder")}
                className="w-full px-2.5 py-1.5 pr-7 rounded-xl border border-border bg-bg text-ink text-xs tabular-nums outline-none"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ink-muted pointer-events-none">
                kg
              </span>
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-feed text-white flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(locale, "health.growthSave")}
            </button>
          </form>
        )}

        {/* Native Responsive SVG Dot-Line Chart (>= 2 valid records) */}
        {growthChart ? (
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${growthChart.width} ${growthChart.height}`}
              className="w-full h-auto block"
              role="img"
              aria-label={t(locale, "health.growthTitle")}
            >
              {/* Horizontal Grid Lines & Y-Axis Labels */}
              {growthChart.yTicks.map((tick, i) => (
                <g key={i}>
                  <line
                    x1={growthChart.padLeft}
                    y1={tick.y}
                    x2={growthChart.width - growthChart.padRight}
                    y2={tick.y}
                    stroke="var(--border)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={growthChart.padLeft - 6}
                    y={tick.y + 3}
                    textAnchor="end"
                    fontSize="9"
                    fill="var(--ink-muted)"
                  >
                    {formatKg(tick.val)}
                  </text>
                </g>
              ))}

              {/* Subtle Fill Area */}
              <path
                d={growthChart.areaPath}
                fill="var(--feed)"
                fillOpacity="0.1"
              />

              {/* Trend Polyline */}
              <polyline
                fill="none"
                stroke="var(--feed)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={growthChart.polylinePoints}
              />

              {/* Data Points + Labels */}
              {growthChart.points.map((pt, idx) => {
                const count = growthChart.points.length;
                const isEdge = idx === 0 || idx === count - 1;
                const showValueLabel =
                  count <= 7 || isEdge || idx % Math.ceil(count / 5) === 0;
                const showDateLabel =
                  count <= 6 || isEdge || idx % Math.ceil(count / 4) === 0;

                return (
                  <g key={pt.id}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="3.8"
                      fill="var(--surface)"
                      stroke="var(--feed)"
                      strokeWidth="2.2"
                    />
                    {showValueLabel && (
                      <text
                        x={pt.x}
                        y={pt.y - 8}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="600"
                        fill="var(--ink)"
                      >
                        {formatKg(pt.weightKg)}
                      </text>
                    )}
                    {showDateLabel && (
                      <text
                        x={pt.x}
                        y={growthChart.height - 6}
                        textAnchor="middle"
                        fontSize="9"
                        fill="var(--ink-muted)"
                      >
                        {pt.shortDate}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <div className="text-xs text-ink-muted py-1">
            {activeGrowthLogs.length === 1
              ? t(locale, "health.growthOneRecordHint")
              : t(locale, "health.growthEmpty")}
          </div>
        )}

        {/* Recent Weigh-in Entries with Soft Delete */}
        {activeGrowthLogs.length > 0 && (
          <div className="pt-2 border-t border-border divide-y divide-border">
            {[...activeGrowthLogs]
              .reverse()
              .slice(0, 6)
              .map((rec, idx, arr) => {
                const olderRec = arr[idx + 1];
                const diff = olderRec
                  ? Math.round((rec.weightKg - olderRec.weightKg) * 100) / 100
                  : null;
                return (
                  <div
                    key={rec.id}
                    className="py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="tabular-nums text-ink-muted">
                        {rec.date}
                      </span>
                      <span className="font-semibold tabular-nums text-ink">
                        {formatKg(rec.weightKg)} kg
                      </span>
                      {diff !== null && (
                        <span
                          className={`text-[11px] tabular-nums ${
                            diff >= 0 ? "text-feed" : "text-caution"
                          }`}
                        >
                          {diff >= 0 ? "+" : ""}
                          {formatKg(diff)} kg
                        </span>
                      )}
                    </div>
                    {onUpdateBaby && (
                      <button
                        type="button"
                        onClick={() => handleDeleteGrowth(rec.id)}
                        aria-label={t(locale, "health.growthDelete")}
                        className="no-print p-1 rounded-lg text-ink-muted hover:text-caution hover:bg-caution-soft transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* Stool Color Distribution */}
      {stoolEntries.length > 0 && (
        <section className="rounded-2xl p-4 border border-border bg-surface space-y-2.5">
          <div className="text-xs font-semibold">
            {t(locale, "health.stoolSummary")}
          </div>
          <div className="flex flex-wrap gap-2">
            {stoolEntries.map(([color, count]) => (
              <div
                key={color}
                className="px-3 py-1.5 rounded-xl border border-border bg-bg text-xs flex items-center gap-2"
              >
                <span
                  className="w-3 h-3 rounded-full border border-black/10"
                  style={{ backgroundColor: STOOL_SWATCH[color] }}
                />
                <span>{t(locale, `log.color.${color}`)}</span>
                <span className="font-bold tabular-nums">×{count}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sleep & Wake Reasons Breakdown */}
      <section className="rounded-2xl p-4 border border-border bg-surface space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold flex items-center gap-1.5">
            <Moon className="w-3.5 h-3.5 text-sleep" />
            {t(locale, "health.wakeSummary")}
          </span>
          <span className="text-[11px] tabular-nums text-ink-muted">
            {rangeStats.sleepHours}h ·{" "}
            {t(locale, "health.sleepSessions", {
              count: rangeStats.sleepCount,
            })}
          </span>
        </div>

        {wakeEntries.length === 0 ? (
          <div className="text-xs text-ink-muted">
            {t(locale, "health.wakeNoData")}
          </div>
        ) : (
          <div className="space-y-2">
            {wakeEntries.map(([reason, count]) => {
              const pct = Math.round((count / totalWakeTagged) * 100);
              return (
                <div key={reason} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span>{t(locale, `log.wake.${reason}`)}</span>
                    <span className="font-semibold tabular-nums text-ink-muted">
                      ×{count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden bg-bg">
                    <div
                      className="h-full rounded-full transition-all bg-sleep"
                      style={{
                        width: `${Math.max(6, pct)}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Medical Disclaimer */}
      <div className="rounded-2xl p-3.5 border border-border bg-surface-muted text-ink-muted flex items-start gap-2.5 text-[11px] leading-relaxed">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <p>{t(locale, "health.disclaimer")}</p>
      </div>
    </div>
  );
}
