"use client";

import React, { useEffect, useState } from "react";
import { Check, History } from "lucide-react";
import { InlineTimePicker } from "@/components/InlineTimePicker";
import { BOTTLE_PRESETS } from "@/core/constants";
import { t, type TranslationKey } from "@/core/i18n";
import { saveFeedModePreference } from "@/core/storage";
import { generateActivityId } from "@/core/time";
import type {
  ActivityEvent,
  BreastSide,
  CaregiverSession,
  Locale,
} from "@/core/types";

interface FeedingPanelProps {
  locale: Locale;
  session: CaregiverSession;
  initialFeedMode: "breast" | "bottle";
  breastSide: BreastSide;
  bottleMl: number;
  note: string;
  onChangeBreastSide: (side: BreastSide) => void;
  onChangeBottleMl: (ml: number) => void;
  onChangeNote: (val: string) => void;
  onAddActivity: (event: ActivityEvent) => void;
  onToast: (msg: string) => void;
}

export function FeedingPanel({
  locale,
  session,
  initialFeedMode,
  breastSide,
  bottleMl,
  note,
  onChangeBreastSide,
  onChangeBottleMl,
  onChangeNote,
  onAddActivity,
  onToast,
}: FeedingPanelProps) {
  const [feedMode, setFeedMode] = useState<"breast" | "bottle">(
    initialFeedMode
  );
  const [bottleConfirmed, setBottleConfirmed] = useState<boolean>(false);
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [feedTimeIso, setFeedTimeIso] = useState<string>(() =>
    new Date().toISOString()
  );

  useEffect(() => {
    setFeedMode(initialFeedMode);
  }, [initialFeedMode]);

  const selectFeedMode = (mode: "breast" | "bottle") => {
    setFeedMode(mode);
    saveFeedModePreference(mode);
  };

  const handleSaveFeeding = (useBackfillTime: boolean) => {
    const startAt = useBackfillTime ? feedTimeIso : new Date().toISOString();

    if (feedMode === "breast") {
      const sideLabel = t(locale, `log.side.${breastSide}` as TranslationKey);
      onAddActivity({
        id: generateActivityId(),
        type: "feeding",
        startAt,
        caregiverName: session.caregiverName,
        caregiverRole: session.caregiverRole,
        feeding: {
          method: "breast",
          side: breastSide,
        },
        note: note.trim() || undefined,
      });
      onChangeNote("");
      setBackfillOpen(false);
      onToast(`${t(locale, "log.savedToast")} · ${sideLabel}`);
      return;
    }

    onAddActivity({
      id: generateActivityId(),
      type: "feeding",
      startAt,
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      feeding: {
        method: "bottle",
        amountMl: bottleMl,
      },
      note: note.trim() || undefined,
    });
    onChangeNote("");
    setBottleConfirmed(false);
    setBackfillOpen(false);
    onToast(`${t(locale, "log.savedToast")} · ${bottleMl}ml`);
  };

  const actionSummary =
    feedMode === "breast"
      ? t(locale, `log.side.${breastSide}` as TranslationKey)
      : `${bottleMl} ml`;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => selectFeedMode("breast")}
          className={`py-2 rounded-xl text-xs font-semibold border ${
            feedMode === "breast"
              ? "bg-feed-soft border-feed text-feed"
              : "bg-bg border-border text-ink-muted"
          }`}
        >
          {t(locale, "log.breast")}
        </button>
        <button
          type="button"
          onClick={() => selectFeedMode("bottle")}
          className={`py-2 rounded-xl text-xs font-semibold border ${
            feedMode === "bottle"
              ? "bg-feed-soft border-feed text-feed"
              : "bg-bg border-border text-ink-muted"
          }`}
        >
          {t(locale, "log.bottle")}
        </button>
      </div>

      {feedMode === "breast" ? (
        <div className="grid grid-cols-3 gap-2">
          {(["left", "right", "both"] as const).map((s) => {
            const active = breastSide === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => onChangeBreastSide(s)}
                className={`py-2.5 rounded-xl text-xs font-semibold border ${
                  active
                    ? "bg-feed border-feed text-white"
                    : "bg-bg border-border text-ink"
                }`}
              >
                {t(locale, `log.side.${s}` as TranslationKey)}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <span
              className={`text-[11px] font-medium ${
                bottleConfirmed ? "text-feed" : "text-ink-muted"
              }`}
            >
              {bottleConfirmed
                ? t(locale, "now.confirmedTag")
                : t(locale, "now.prefillTag")}
            </span>
            <span className="font-bold text-base tabular-nums">
              {bottleMl} ml
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {BOTTLE_PRESETS.map((ml) => {
              const selected = bottleMl === ml;
              const isPrefill = selected && !bottleConfirmed;
              return (
                <button
                  key={ml}
                  type="button"
                  onClick={() => {
                    onChangeBottleMl(ml);
                    setBottleConfirmed(true);
                  }}
                  className={`py-2.5 rounded-xl text-sm font-semibold tabular-nums transition-all border ${
                    selected && bottleConfirmed
                      ? "bg-feed border-feed text-white"
                      : isPrefill
                      ? "bg-feed-soft border-feed border-dashed text-feed"
                      : "bg-bg border-border text-ink"
                  }`}
                >
                  {ml}
                </button>
              );
            })}
          </div>

          <input
            type="range"
            min={20}
            max={260}
            step={5}
            value={bottleMl}
            onChange={(e) => {
              onChangeBottleMl(Number(e.target.value));
              setBottleConfirmed(true);
            }}
            className="w-full accent-[#2E7D6B]"
          />
        </div>
      )}

      {!backfillOpen && (
        <button
          type="button"
          onClick={() => handleSaveFeeding(false)}
          className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-feed text-white active:opacity-90"
        >
          <Check className="w-4 h-4" />
          {t(locale, "log.saveFeed")} · {actionSummary}
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          const next = !backfillOpen;
          setBackfillOpen(next);
          if (next) {
            setFeedTimeIso(new Date().toISOString());
          }
        }}
        className={`w-full py-2.5 rounded-2xl text-xs font-semibold border border-feed text-feed flex items-center justify-center gap-1.5 transition-colors ${
          backfillOpen ? "bg-feed-soft" : "bg-transparent"
        }`}
      >
        <History className="w-3.5 h-3.5" />
        {backfillOpen
          ? t(locale, "log.closeBackfillBtn")
          : t(locale, "log.manualBackfillBtn")}
      </button>

      {backfillOpen && (
        <div className="pt-3 border-t border-border space-y-3">
          <InlineTimePicker
            locale={locale}
            label={t(locale, "log.startTime")}
            value={feedTimeIso}
            onChange={setFeedTimeIso}
            accentVar="var(--feed)"
          />

          <input
            type="text"
            value={note}
            onChange={(e) => onChangeNote(e.target.value)}
            placeholder={t(locale, "log.notePlaceholder")}
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
          />

          <button
            type="button"
            onClick={() => handleSaveFeeding(true)}
            className="w-full py-3.5 rounded-2xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-feed text-white active:opacity-90"
          >
            <Check className="w-4 h-4" />
            {t(locale, "log.saveFeed")} · {actionSummary}
          </button>
        </div>
      )}
    </div>
  );
}
