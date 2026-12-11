"use client";

import React, { useMemo, useState } from "react";
import { Baby, Check, Droplets, Moon, Pencil, Sun, Trash2 } from "lucide-react";
import { ActivityEditModal } from "@/components/ActivityEditModal";
import { describeActivity, getLatestActivities } from "@/core/activity";
import { t, type TranslationKey } from "@/core/i18n";
import {
  diffMinutes,
  formatClock,
  formatDurationMinutes,
  toLocalDateString,
} from "@/core/time";
import type {
  ActiveTimer,
  ActivityEvent,
  ActivityType,
  Locale,
} from "@/core/types";

interface TimelineTabProps {
  locale: Locale;
  activities: ActivityEvent[];
  activeTimer?: ActiveTimer | null;
  onUpdate: (event: ActivityEvent) => void;
  onDelete: (id: string) => void;
  onFinishActiveTimer?: () => void;
  onGoToActiveTimer?: () => void;
  onToast: (msg: string) => void;
}

function formatAgo(locale: Locale, iso?: string): string {
  if (!iso) return "—";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "—";
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (mins < 60) return t(locale, "time.agoMin", { m: mins });
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return t(locale, "time.agoHour", { h });
  return t(locale, "time.agoHourMin", { h, m });
}

function getTimelineTitleAndMetric(
  act: ActivityEvent,
  locale: Locale
): { title: string; metric: string | null; metricClass: string } {
  if (act.type === "feeding" && act.feeding) {
    if (act.feeding.method === "breast") {
      const side = act.feeding.side
        ? t(locale, `log.side.${act.feeding.side}` as TranslationKey)
        : "";
      const computedMins = act.endAt
        ? Math.max(1, diffMinutes(act.startAt, act.endAt))
        : act.feeding.durationMin;
      return {
        title: `${t(locale, "log.breastShort")}${side ? ` · ${side}` : ""}`,
        metric: computedMins ? formatDurationMinutes(computedMins, locale) : null,
        metricClass: "text-feed",
      };
    }
    return {
      title: t(locale, "log.bottle"),
      metric: `${act.feeding.amountMl ?? 0} ml`,
      metricClass: "text-feed",
    };
  }
  if (act.type === "sleep") {
    if (act.endAt) {
      const mins = Math.max(1, diffMinutes(act.startAt, act.endAt));
      return {
        title: t(locale, "log.sleep"),
        metric: formatDurationMinutes(mins, locale),
        metricClass: "text-sleep",
      };
    }
    return {
      title: t(locale, "log.sleepingNow"),
      metric: null,
      metricClass: "text-sleep",
    };
  }
  return {
    title: describeActivity(act, locale),
    metric: null,
    metricClass: "text-diaper",
  };
}

export function TimelineTab({
  locale,
  activities,
  activeTimer,
  onUpdate,
  onDelete,
  onFinishActiveTimer,
  onGoToActiveTimer,
  onToast,
}: TimelineTabProps) {
  const [filter, setFilter] = useState<"all" | ActivityType>("all");
  const [visibleDays, setVisibleDays] = useState(7);
  const [editing, setEditing] = useState<ActivityEvent | null>(null);

  const sorted = useMemo(() => {
    const parseMs = (iso?: string) => {
      if (!iso) return 0;
      const ms = Date.parse(iso);
      return Number.isNaN(ms) ? 0 : ms;
    };
    return [...activities].sort((a, b) => {
      const diff = parseMs(b.startAt) - parseMs(a.startAt);
      if (diff !== 0) return diff;
      return parseMs(b.updatedAt) - parseMs(a.updatedAt);
    });
  }, [activities]);

  const { feed: lastFeed, diaper: lastDiaper, sleep: lastSleep } = useMemo(
    () => getLatestActivities(sorted),
    [sorted]
  );

  const filtered =
    filter === "all" ? sorted : sorted.filter((a) => a.type === filter);

  // Group by date (explicitly descending so newest day always renders first)
  const grouped = useMemo(() => {
    const map = new Map<string, ActivityEvent[]>();
    for (const act of filtered) {
      const key = toLocalDateString(act.startAt);
      const arr = map.get(key) ?? [];
      arr.push(act);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort(([dayA], [dayB]) =>
      dayB.localeCompare(dayA)
    );
  }, [filtered]);

  const formatTimeSpan = (act: ActivityEvent): string => {
    const start = formatClock(act.startAt);
    const hasDurationRange =
      act.type === "sleep" ||
      (act.type === "feeding" && act.feeding?.method === "breast");
    if (hasDurationRange && act.endAt && act.endAt !== act.startAt) {
      const end = formatClock(act.endAt);
      const startDay = toLocalDateString(act.startAt);
      const endDay = toLocalDateString(act.endAt);
      if (startDay !== endDay) {
        return `${start}–${end} (${endDay.slice(5)})`;
      }
      if (end !== start) {
        return `${start}–${end}`;
      }
    }
    return start;
  };

  const showActiveInTimeline = Boolean(
    activeTimer &&
      (filter === "all" ||
        (filter === "sleep" && activeTimer.type === "sleep") ||
        (filter === "feeding" && activeTimer.type === "breast"))
  );

  return (
    <div className="space-y-4 pb-6">
      {/* Elapsed Since Last Activity Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl p-3 border border-border bg-surface">
          <div className="text-[11px] text-ink-muted">
            {t(locale, "time.lastFeed")}
          </div>
          <div className="text-sm font-bold mt-1 tabular-nums text-feed">
            {activeTimer?.type === "breast"
              ? t(locale, "log.breastActive")
              : formatAgo(locale, lastFeed?.startAt)}
          </div>
        </div>
        <div className="rounded-2xl p-3 border border-border bg-surface">
          <div className="text-[11px] text-ink-muted">
            {t(locale, "time.lastDiaper")}
          </div>
          <div className="text-sm font-bold mt-1 tabular-nums text-diaper">
            {formatAgo(locale, lastDiaper?.startAt)}
          </div>
        </div>
        <div className="rounded-2xl p-3 border border-border bg-surface">
          <div className="text-[11px] text-ink-muted">
            {t(locale, "time.lastSleep")}
          </div>
          <div className="text-sm font-bold mt-1 tabular-nums text-sleep">
            {activeTimer?.type === "sleep"
              ? t(locale, "log.sleepingNow")
              : formatAgo(locale, lastSleep?.endAt ?? lastSleep?.startAt)}
          </div>
        </div>
      </div>

      {/* Filter Pills + Hint */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          {(["all", "feeding", "diaper", "sleep"] as const).map((f) => {
            const active = filter === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setFilter(f);
                  setVisibleDays(7);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  active
                    ? "bg-ink border-ink text-bg"
                    : "bg-surface border-border text-ink-muted"
                }`}
              >
                {f === "all"
                  ? t(locale, "time.filterAll")
                  : t(locale, `log.${f}`)}
              </button>
            );
          })}
        </div>
        {grouped.length > 0 && (
          <div className="text-[11px] px-1 text-ink-muted">
            {t(locale, "time.tapToEdit")}
          </div>
        )}
      </div>

      {/* Ongoing Active Timer Card (prevents unfinished sleep/breastfeed from looking "missing") */}
      {showActiveInTimeline && activeTimer && (
        <div
          className={`rounded-2xl p-3.5 border flex items-center justify-between gap-2.5 ${
            activeTimer.type === "breast"
              ? "bg-feed-soft border-feed"
              : "bg-sleep-soft border-sleep"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                activeTimer.type === "breast"
                  ? "bg-feed text-white"
                  : "bg-sleep text-white"
              }`}
            >
              {activeTimer.type === "breast" ? (
                <Baby className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`text-xs font-bold truncate ${
                    activeTimer.type === "breast" ? "text-feed" : "text-sleep"
                  }`}
                >
                  {activeTimer.type === "breast"
                    ? `${t(locale, "log.breastActive")}${
                        activeTimer.side
                          ? ` · ${t(
                              locale,
                              `log.side.${activeTimer.side}` as TranslationKey
                            )}`
                          : ""
                      }`
                    : t(locale, "pred.basisSleeping")}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-semibold shrink-0 text-white ${
                    activeTimer.type === "breast" ? "bg-feed" : "bg-sleep"
                  }`}
                >
                  {t(locale, "time.activeNowTag")}
                </span>
              </div>
              <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
                {t(
                  locale,
                  activeTimer.type === "breast"
                    ? "log.breastStartedAt"
                    : "log.startedAt",
                  { time: formatClock(activeTimer.startedAt) }
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onGoToActiveTimer && (
              <button
                type="button"
                onClick={onGoToActiveTimer}
                className="px-2.5 py-2 rounded-xl border border-border bg-surface text-xs font-medium text-ink"
              >
                {t(locale, "time.goToAdjust")}
              </button>
            )}
            {onFinishActiveTimer && (
              <button
                type="button"
                onClick={onFinishActiveTimer}
                className={`px-3 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1 active:opacity-90 ${
                  activeTimer.type === "breast" ? "bg-feed" : "bg-sleep"
                }`}
              >
                {activeTimer.type === "breast" ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Sun className="w-3.5 h-3.5" />
                )}
                {t(
                  locale,
                  activeTimer.type === "breast" ? "log.endBreast" : "log.wakeUp"
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Grouped Activity List */}
      {grouped.length === 0 ? (
        !showActiveInTimeline && (
          <div className="rounded-2xl p-8 text-center text-sm border border-border bg-surface text-ink-muted">
            {t(locale, "time.empty")}
          </div>
        )
      ) : (
        <div className="space-y-4">
          {grouped.slice(0, visibleDays).map(([day, items]) => (
            <div key={day} className="space-y-2">
              <div className="text-xs font-semibold px-1 tabular-nums text-ink-muted">
                {day}
              </div>
              <div className="rounded-2xl border border-border bg-surface divide-y divide-border overflow-hidden">
                {items.map((act) => {
                  const iconStyle =
                    act.type === "feeding"
                      ? "bg-feed-soft text-feed"
                      : act.type === "diaper"
                      ? "bg-diaper-soft text-diaper"
                      : "bg-sleep-soft text-sleep";
                  const Icon =
                    act.type === "feeding"
                      ? Baby
                      : act.type === "diaper"
                      ? Droplets
                      : Moon;

                  const { title, metric, metricClass } = getTimelineTitleAndMetric(
                    act,
                    locale
                  );

                  return (
                    <div
                      key={act.id}
                      onClick={() => setEditing(act)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setEditing(act);
                        }
                      }}
                      className="p-3.5 flex items-start gap-3 cursor-pointer transition-colors hover:opacity-95"
                    >
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconStyle}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-semibold truncate text-ink">
                            {title}
                          </div>
                          <span className="text-xs font-medium tabular-nums shrink-0 text-ink-muted">
                            {formatTimeSpan(act)}
                          </span>
                        </div>
                        {metric && (
                          <div
                            className={`mt-0.5 text-[15px] font-bold tabular-nums ${metricClass}`}
                          >
                            {metric}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-start justify-between gap-2 text-xs text-ink-muted">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>
                                {act.caregiverName} (
                                {t(locale, `role.${act.caregiverRole}`)})
                              </span>
                              {act.type === "sleep" && act.sleep?.wakeReason && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-md font-medium shrink-0 bg-sleep-soft text-sleep">
                                  {t(locale, `log.wake.${act.sleep.wakeReason}`)}
                                </span>
                              )}
                              {act.editHistory && act.editHistory.length > 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-md font-medium shrink-0 bg-surface-muted text-ink-muted">
                                  {t(locale, "audit.editedTag")}
                                </span>
                              )}
                            </div>
                            {act.note && (
                              <div className="text-xs text-ink-muted break-words">
                                {act.note}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 -mr-2 -my-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditing(act);
                              }}
                              aria-label={t(locale, "time.edit")}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-surface-muted text-ink-muted transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDelete(act.id);
                              }}
                              aria-label={t(locale, "time.delete")}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-caution-soft text-ink-muted hover:text-caution transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {grouped.length > visibleDays && (
            <button
              type="button"
              onClick={() => setVisibleDays((v) => v + 7)}
              className="w-full py-2.5 rounded-2xl border border-border bg-surface text-xs font-semibold text-feed hover:bg-feed-soft transition-colors"
            >
              {t(locale, "time.loadMore", {
                days: grouped.length - visibleDays,
                count: grouped
                  .slice(visibleDays)
                  .reduce((sum, [, items]) => sum + items.length, 0),
              })}
            </button>
          )}
        </div>
      )}

      {editing && (
        <ActivityEditModal
          locale={locale}
          activity={editing}
          onSave={(updated) => {
            onUpdate(updated);
            setEditing(null);
            onToast(t(locale, "log.updatedToast"));
          }}
          onDelete={onDelete}
          onClose={() => setEditing(null)}
          onError={onToast}
        />
      )}
    </div>
  );
}
