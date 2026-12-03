"use client";

import React from "react";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Eye,
  Moon,
  Printer,
  ShieldAlert,
} from "lucide-react";
import { STOOL_SWATCH } from "@/core/constants";
import { t, type TranslationKey } from "@/core/i18n";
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
}: HealthTabProps) {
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
