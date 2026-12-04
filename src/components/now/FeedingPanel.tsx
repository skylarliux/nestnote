"use client";

import React, { useEffect, useState } from "react";
import { Baby, Check, History, Pencil, Trash2 } from "lucide-react";
import { InlineTimePicker } from "@/components/InlineTimePicker";
import { BOTTLE_PRESETS } from "@/core/constants";
import { t, type TranslationKey } from "@/core/i18n";
import { saveFeedModePreference } from "@/core/storage";
import {
  diffMinutes,
  formatClock,
  formatDurationMinutes,
  generateActivityId,
  shiftMinutesIso,
} from "@/core/time";
import type {
  ActiveTimer,
  ActivityEvent,
  BreastSide,
  CaregiverSession,
  Locale,
} from "@/core/types";

interface FeedingPanelProps {
  locale: Locale;
  session: CaregiverSession;
  initialFeedMode: "breast" | "bottle";
  activeTimer: ActiveTimer | null;
  breastSide: BreastSide;
  bottleMl: number;
  note: string;
  onChangeBreastSide: (side: BreastSide) => void;
  onChangeBottleMl: (ml: number) => void;
  onChangeNote: (val: string) => void;
  onStartBreast: () => void;
  onChangeBreastStart: (iso: string) => void;
  onChangeActiveBreastSide: (side: BreastSide) => void;
  onEndBreastSave: () => void;
  onDiscardBreast: () => void;
  onAddActivity: (event: ActivityEvent) => void;
  onToast: (msg: string) => void;
}

export function FeedingPanel({
  locale,
  session,
  initialFeedMode,
  activeTimer,
  breastSide,
  bottleMl,
  note,
  onChangeBreastSide,
  onChangeBottleMl,
  onChangeNote,
  onStartBreast,
  onChangeBreastStart,
  onChangeActiveBreastSide,
  onEndBreastSave,
  onDiscardBreast,
  onAddActivity,
  onToast,
}: FeedingPanelProps) {
  const [feedMode, setFeedMode] = useState<"breast" | "bottle">(
    activeTimer?.type === "breast" ? "breast" : initialFeedMode
  );
  const [bottleConfirmed, setBottleConfirmed] = useState<boolean>(false);
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [editingActiveStart, setEditingActiveStart] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Bottle backfill time
  const [feedTimeIso, setFeedTimeIso] = useState<string>(() =>
    new Date().toISOString()
  );

  // Breast backfill start & end times
  const [breastStartIso, setBreastStartIso] = useState<string>(() =>
    shiftMinutesIso(new Date(), -15)
  );
  const [breastEndIso, setBreastEndIso] = useState<string>(() =>
    new Date().toISOString()
  );

  useEffect(() => {
    if (activeTimer?.type === "breast") {
      setFeedMode("breast");
      setBackfillOpen(false);
    }
  }, [activeTimer?.type]);

  useEffect(() => {
    if (activeTimer?.type !== "breast") {
      setFeedMode(initialFeedMode);
    }
  }, [initialFeedMode, activeTimer?.type]);

  const selectFeedMode = (mode: "breast" | "bottle") => {
    setFeedMode(mode);
    saveFeedModePreference(mode);
  };

  const isBreastfeeding = activeTimer?.type === "breast";
  const activeBreastSide: BreastSide = activeTimer?.side ?? breastSide;
  const breastManualDuration = diffMinutes(breastStartIso, breastEndIso);

  const handleSaveBreastBackfill = () => {
    const startMs = new Date(breastStartIso).getTime();
    const endMs = new Date(breastEndIso).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      onToast(t(locale, "log.invalidFeedTimeRange"));
      return;
    }
    const mins = Math.max(1, Math.round((endMs - startMs) / 60_000));
    const sideLabel = t(locale, `log.side.${breastSide}` as TranslationKey);
    onAddActivity({
      id: generateActivityId(),
      type: "feeding",
      startAt: breastStartIso,
      endAt: breastEndIso,
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      feeding: {
        method: "breast",
        side: breastSide,
        durationMin: mins,
      },
      note: note.trim() || undefined,
    });
    onChangeNote("");
    setBackfillOpen(false);
    onToast(
      `${t(locale, "log.savedToast")} · ${sideLabel} · ${formatDurationMinutes(
        mins,
        locale
      )}`
    );
  };

  const handleSaveBottle = (useBackfillTime: boolean) => {
    const startAt = useBackfillTime ? feedTimeIso : new Date().toISOString();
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

  const sideLabel = t(locale, `log.side.${breastSide}` as TranslationKey);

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
        isBreastfeeding && activeTimer ? (
          <div className="space-y-3">
            <div className="rounded-2xl p-3.5 border border-feed bg-feed-soft flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-feed animate-pulse shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-feed">
                    {t(locale, "log.breastActive")} ·{" "}
                    {t(locale, `log.side.${activeBreastSide}` as TranslationKey)}
                  </div>
                  <div className="text-xs text-ink-muted tabular-nums mt-0.5">
                    {t(locale, "log.breastStartedAt", {
                      time: formatClock(activeTimer.startedAt),
                    })}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingActiveStart((v) => !v)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-surface text-xs font-medium text-ink flex items-center gap-1 shrink-0"
              >
                <Pencil className="w-3 h-3" />
                {t(locale, "log.breastStart")}
              </button>
            </div>

            {editingActiveStart && (
              <InlineTimePicker
                locale={locale}
                label={t(locale, "log.breastStart")}
                value={activeTimer.startedAt}
                onChange={onChangeBreastStart}
                accentVar="var(--feed)"
              />
            )}

            <div className="grid grid-cols-3 gap-2">
              {(["left", "right", "both"] as const).map((s) => {
                const active = activeBreastSide === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      onChangeBreastSide(s);
                      onChangeActiveBreastSide(s);
                    }}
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

            <input
              type="text"
              value={note}
              onChange={(e) => onChangeNote(e.target.value)}
              placeholder={t(locale, "log.notePlaceholder")}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
            />

            <button
              type="button"
              onClick={() => {
                setEditingActiveStart(false);
                setConfirmDiscard(false);
                onEndBreastSave();
              }}
              className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-feed text-white active:opacity-90"
            >
              <Check className="w-4 h-4" />
              {t(locale, "log.endBreast")}
            </button>

            {confirmDiscard ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(false)}
                  className="py-2 rounded-xl text-xs font-medium border border-border bg-bg text-ink-muted"
                >
                  {t(locale, "log.cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscard(false);
                    setEditingActiveStart(false);
                    onDiscardBreast();
                  }}
                  className="py-2 rounded-xl text-xs font-semibold bg-caution text-white flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t(locale, "breast.discardConfirm")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDiscard(true)}
                className="w-full py-1.5 text-xs font-medium text-ink-muted hover:text-caution flex items-center justify-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t(locale, "breast.discardActive")}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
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

            {!backfillOpen && (
              <button
                type="button"
                onClick={onStartBreast}
                className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-feed text-white active:opacity-90"
              >
                <Baby className="w-4 h-4" />
                {t(locale, "log.startBreast")} · {sideLabel}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !backfillOpen;
                setBackfillOpen(next);
                if (next) {
                  const now = new Date();
                  setBreastEndIso(now.toISOString());
                  setBreastStartIso(shiftMinutesIso(now, -15));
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
                  label={t(locale, "log.breastStart")}
                  value={breastStartIso}
                  onChange={setBreastStartIso}
                  accentVar="var(--feed)"
                />

                <InlineTimePicker
                  locale={locale}
                  label={t(locale, "log.breastEnd")}
                  value={breastEndIso}
                  onChange={setBreastEndIso}
                  accentVar="var(--feed)"
                />

                <div className="rounded-xl px-3.5 py-2 flex items-center justify-between text-xs font-medium bg-feed-soft text-feed">
                  <span>{t(locale, "log.breastDurationLabel")}</span>
                  <span className="font-bold tabular-nums">
                    {formatDurationMinutes(breastManualDuration, locale)}
                  </span>
                </div>

                <input
                  type="text"
                  value={note}
                  onChange={(e) => onChangeNote(e.target.value)}
                  placeholder={t(locale, "log.notePlaceholder")}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
                />

                <button
                  type="button"
                  onClick={handleSaveBreastBackfill}
                  className="w-full py-3.5 rounded-2xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-feed text-white active:opacity-90"
                >
                  <Check className="w-4 h-4" />
                  {t(locale, "log.saveFeed")} · {sideLabel}
                </button>
              </div>
            )}
          </div>
        )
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

          {!backfillOpen && (
            <button
              type="button"
              onClick={() => handleSaveBottle(false)}
              className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-feed text-white active:opacity-90"
            >
              <Check className="w-4 h-4" />
              {t(locale, "log.saveFeed")} · {bottleMl} ml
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
                onClick={() => handleSaveBottle(true)}
                className="w-full py-3.5 rounded-2xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-feed text-white active:opacity-90"
              >
                <Check className="w-4 h-4" />
                {t(locale, "log.saveFeed")} · {bottleMl} ml
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
