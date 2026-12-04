"use client";

import React, { useEffect, useState } from "react";
import { Check, MessageSquareText, X } from "lucide-react";
import { getLatestActivities } from "@/core/activity";
import { t, type TranslationKey } from "@/core/i18n";
import { diffMinutes, formatClock, formatDurationMinutes } from "@/core/time";
import type {
  ActiveTimer,
  ActivityEvent,
  BreastSide,
  DailySupplementMap,
  HandoverNote,
  Locale,
  PredictionItem,
  SupplementKey,
} from "@/core/types";

const SUPPLEMENT_KEYS: readonly SupplementKey[] = ["d3", "ad", "probiotics"];

interface ShiftSnapshotCardProps {
  locale: Locale;
  activities: ActivityEvent[];
  handoverNote?: HandoverNote;
  nextFeed: PredictionItem | null;
  nextDiaper: PredictionItem | null;
  nextNap: PredictionItem | null;
  lastBreastSide?: BreastSide;
  activeTimer: ActiveTimer | null;
  todaySupplements?: DailySupplementMap;
  onSaveHandoverNote: (text: string) => void;
  onToggleSupplement?: (key: SupplementKey) => void;
}

export function ShiftSnapshotCard({
  locale,
  activities,
  handoverNote,
  nextFeed,
  nextDiaper,
  nextNap,
  lastBreastSide,
  activeTimer,
  todaySupplements,
  onSaveHandoverNote,
  onToggleSupplement,
}: ShiftSnapshotCardProps) {
  const [editingHandover, setEditingHandover] = useState(false);
  const [handoverDraft, setHandoverDraft] = useState(handoverNote?.text ?? "");

  useEffect(() => {
    setHandoverDraft(handoverNote?.text ?? "");
  }, [handoverNote?.text]);

  const latest = React.useMemo(
    () => getLatestActivities(activities),
    [activities]
  );

  const lastFeedBreastMins =
    latest.feed?.feeding?.method === "breast"
      ? latest.feed.endAt
        ? Math.max(1, diffMinutes(latest.feed.startAt, latest.feed.endAt))
        : latest.feed.feeding.durationMin
      : undefined;

  const lastFeedText =
    activeTimer?.type === "breast"
      ? t(locale, "now.breastfeedingSince", {
          time: formatClock(activeTimer.startedAt),
        })
      : latest.feed
      ? latest.feed.feeding?.method === "breast"
        ? `${formatClock(latest.feed.startAt)} · ${t(
            locale,
            `log.sideShort.${latest.feed.feeding.side ?? "both"}` as TranslationKey
          )}${
            lastFeedBreastMins
              ? ` ${formatDurationMinutes(lastFeedBreastMins, locale)}`
              : ""
          }`
        : `${formatClock(latest.feed.startAt)} · ${
            latest.feed.feeding?.amountMl ?? 0
          }ml`
      : t(locale, "now.noneYet");

  const lastDiaperValue = latest.diaper?.diaper
    ? t(locale, `log.diaper.${latest.diaper.diaper.kind}` as TranslationKey)
    : t(locale, "now.noneYet");
  const lastDiaperTime = latest.diaper ? formatClock(latest.diaper.startAt) : "";

  const lastSleepMins = latest.sleep?.endAt
    ? Math.max(1, diffMinutes(latest.sleep.startAt, latest.sleep.endAt))
    : undefined;

  const sleepStatusValue =
    activeTimer?.type === "sleep"
      ? t(locale, "now.sleepingSince", {
          time: formatClock(activeTimer.startedAt),
        })
      : latest.sleep?.endAt
      ? `${t(locale, "now.awakeSince", {
          time: formatClock(latest.sleep.endAt),
        })}${
          lastSleepMins
            ? ` · ${formatDurationMinutes(lastSleepMins, locale)}`
            : ""
        }`
      : t(locale, "now.noneYet");

  const nextSideSuggestion = lastBreastSide === "left" ? "right" : "left";

  return (
    <section className="rounded-2xl p-3 border border-border bg-surface space-y-2.5">
      <div className="grid grid-cols-3 gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-ink-muted">
            {t(locale, "now.lastFeedShort")}
          </div>
          <div className="text-xs font-bold leading-snug tabular-nums mt-0.5 text-feed">
            {lastFeedText}
          </div>
          <div
            className={`text-[11px] font-medium tabular-nums mt-0.5 truncate ${
              nextFeed ? "text-feed" : "text-ink-muted"
            }`}
          >
            {nextFeed
              ? t(locale, "now.nextEst", {
                  time: formatClock(nextFeed.predictedAt),
                })
              : t(locale, "now.nextEstEmpty")}
          </div>
        </div>

        <div className="min-w-0 border-l border-border pl-2">
          <div className="text-[11px] font-medium text-ink-muted">
            {t(locale, "now.lastDiaperShort")}
          </div>
          <div className="text-xs font-bold truncate tabular-nums mt-0.5 text-diaper">
            {lastDiaperValue}
            {lastDiaperTime ? ` · ${lastDiaperTime}` : ""}
          </div>
          <div
            className={`text-[11px] font-medium tabular-nums mt-0.5 truncate ${
              nextDiaper ? "text-diaper" : "text-ink-muted"
            }`}
          >
            {nextDiaper
              ? t(locale, "now.nextEst", {
                  time: formatClock(nextDiaper.predictedAt),
                })
              : t(locale, "now.nextEstEmpty")}
          </div>
        </div>

        <div className="min-w-0 border-l border-border pl-2">
          <div className="text-[11px] font-medium text-ink-muted">
            {t(locale, "now.sleepStatusShort")}
          </div>
          <div className="text-xs font-bold leading-snug tabular-nums mt-0.5 text-sleep">
            {sleepStatusValue}
          </div>
          <div
            className={`text-[11px] font-medium tabular-nums mt-0.5 truncate ${
              activeTimer?.type === "sleep" || nextNap
                ? "text-sleep"
                : "text-ink-muted"
            }`}
          >
            {activeTimer?.type === "sleep"
              ? t(locale, "pred.basisSleeping")
              : nextNap
              ? t(locale, "now.nextEst", {
                  time: formatClock(nextNap.predictedAt),
                })
              : lastBreastSide
              ? `${t(
                  locale,
                  `log.side.${nextSideSuggestion}` as TranslationKey
                )}→`
              : t(locale, "now.nextEstEmpty")}
          </div>
        </div>
      </div>

      {/* Inline Shift Handover Note */}
      <div className="pt-2 border-t border-border">
        {editingHandover ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSaveHandoverNote(handoverDraft.trim());
              setEditingHandover(false);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={handoverDraft}
              onChange={(e) => setHandoverDraft(e.target.value)}
              placeholder={t(locale, "now.handoverNotePlaceholder")}
              autoFocus
              className="flex-1 px-2.5 py-1.5 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 bg-feed text-white"
            >
              {t(locale, "now.saveNote")}
            </button>
            <button
              type="button"
              onClick={() => {
                setHandoverDraft(handoverNote?.text ?? "");
                setEditingHandover(false);
              }}
              className="p-1.5 rounded-xl text-ink-muted"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setEditingHandover(true)}
            className={`w-full text-left flex items-center gap-2 text-xs ${
              handoverNote?.text ? "text-ink" : "text-ink-muted"
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5 shrink-0 text-feed" />
            <span className="truncate flex-1">
              {handoverNote?.text
                ? `${handoverNote.authorName}: ${handoverNote.text}`
                : t(locale, "now.handoverNoteEmpty")}
            </span>
          </button>
        )}
      </div>

      {/* Compact Daily Supplements Check-in Strip */}
      {onToggleSupplement && (
        <div className="pt-2 border-t border-border flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-medium text-ink-muted shrink-0 mr-0.5">
            {t(locale, "now.supplementsLabel")}
          </span>
          {SUPPLEMENT_KEYS.map((key) => {
            const item = todaySupplements?.[key];
            const checked = Boolean(item?.checked);
            const label = t(locale, `supp.${key}` as TranslationKey);
            return (
              <button
                key={key}
                type="button"
                onClick={() => onToggleSupplement(key)}
                aria-pressed={checked}
                className={`px-2 py-0.5 rounded-full text-[11px] border flex items-center gap-1 transition-colors ${
                  checked
                    ? "border-feed bg-feed-soft text-feed font-semibold"
                    : "border-border bg-bg text-ink-muted hover:border-feed/50"
                }`}
              >
                {checked && <Check className="w-3 h-3 shrink-0" />}
                <span>{label}</span>
                {checked && item && (
                  <span className="tabular-nums font-normal opacity-90">
                    · {formatClock(item.updatedAt)} {item.caregiverName}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
