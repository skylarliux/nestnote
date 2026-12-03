"use client";

import React, { useState } from "react";
import { Check, History, Moon, Pencil, Sun, Trash2 } from "lucide-react";
import { InlineTimePicker } from "@/components/InlineTimePicker";
import { WAKE_REASONS } from "@/core/constants";
import { t, type TranslationKey } from "@/core/i18n";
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
  CaregiverSession,
  Locale,
  WakeReason,
} from "@/core/types";

interface SleepPanelProps {
  locale: Locale;
  session: CaregiverSession;
  activeTimer: ActiveTimer | null;
  sleepWakeReason: WakeReason | undefined;
  note: string;
  onChangeWakeReason: (reason: WakeReason | undefined) => void;
  onChangeNote: (val: string) => void;
  onStartSleep: () => void;
  onChangeSleepStart: (iso: string) => void;
  onWakeUpSave: () => void;
  onDiscardSleep: () => void;
  onAddActivity: (event: ActivityEvent) => void;
  onToast: (msg: string) => void;
}

export function SleepPanel({
  locale,
  session,
  activeTimer,
  sleepWakeReason,
  note,
  onChangeWakeReason,
  onChangeNote,
  onStartSleep,
  onChangeSleepStart,
  onWakeUpSave,
  onDiscardSleep,
  onAddActivity,
  onToast,
}: SleepPanelProps) {
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [editingActiveStart, setEditingActiveStart] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [manualStartIso, setManualStartIso] = useState<string>(() =>
    shiftMinutesIso(new Date(), -60)
  );
  const [manualEndIso, setManualEndIso] = useState<string>(() =>
    new Date().toISOString()
  );

  const isSleeping = activeTimer?.type === "sleep";
  const manualDuration = diffMinutes(manualStartIso, manualEndIso);

  const handleSaveManualSleep = () => {
    const startMs = new Date(manualStartIso).getTime();
    const endMs = new Date(manualEndIso).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      onToast(t(locale, "log.invalidTimeRange"));
      return;
    }
    const mins = Math.max(1, Math.round((endMs - startMs) / 60_000));
    onAddActivity({
      id: generateActivityId(),
      type: "sleep",
      startAt: manualStartIso,
      endAt: manualEndIso,
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      sleep: {
        quality: "calm",
        location: "crib",
        wakeReason: sleepWakeReason,
      },
      note: note.trim() || undefined,
    });
    onChangeWakeReason(undefined);
    onChangeNote("");
    setBackfillOpen(false);
    onToast(
      `${t(locale, "log.savedToast")} · ${formatDurationMinutes(mins, locale)}`
    );
  };

  if (isSleeping && activeTimer) {
    return (
      <div className="space-y-3">
        <div className="rounded-2xl p-3.5 border border-sleep bg-sleep-soft flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-sleep animate-pulse shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-sleep">
                {t(locale, "pred.basisSleeping")}
              </div>
              <div className="text-xs text-ink-muted tabular-nums mt-0.5">
                {t(locale, "log.startedAt", {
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
            {t(locale, "log.sleepStart")}
          </button>
        </div>

        {editingActiveStart && (
          <InlineTimePicker
            locale={locale}
            label={t(locale, "log.sleepStart")}
            value={activeTimer.startedAt}
            onChange={onChangeSleepStart}
            accentVar="var(--sleep)"
          />
        )}

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-ink-muted">
            {t(locale, "log.wakeReason")}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WAKE_REASONS.map((r) => {
              const active = sleepWakeReason === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangeWakeReason(active ? undefined : r)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
                    active
                      ? "bg-sleep border-sleep text-white"
                      : "bg-bg border-border text-ink"
                  }`}
                >
                  {t(locale, `log.wake.${r}` as TranslationKey)}
                </button>
              );
            })}
          </div>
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
            onWakeUpSave();
          }}
          className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-sleep text-white active:opacity-90"
        >
          <Sun className="w-4 h-4" />
          {t(locale, "log.wakeUp")}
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
                onDiscardSleep();
              }}
              className="py-2 rounded-xl text-xs font-semibold bg-caution text-white flex items-center justify-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t(locale, "sleep.discardConfirm")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDiscard(true)}
            className="w-full py-1.5 text-xs font-medium text-ink-muted hover:text-caution flex items-center justify-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t(locale, "sleep.discardActive")}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!backfillOpen && (
        <button
          type="button"
          onClick={onStartSleep}
          className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-sleep text-white active:opacity-90"
        >
          <Moon className="w-4 h-4" />
          {t(locale, "log.startSleep")}
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          const next = !backfillOpen;
          setBackfillOpen(next);
          if (next) {
            const now = new Date();
            setManualEndIso(now.toISOString());
            setManualStartIso(shiftMinutesIso(now, -60));
          }
        }}
        className={`w-full py-2.5 rounded-2xl text-xs font-semibold border border-sleep text-sleep flex items-center justify-center gap-1.5 transition-colors ${
          backfillOpen ? "bg-sleep-soft" : "bg-transparent"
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
            label={t(locale, "log.sleepStart")}
            value={manualStartIso}
            onChange={setManualStartIso}
            accentVar="var(--sleep)"
          />

          <InlineTimePicker
            locale={locale}
            label={t(locale, "log.sleepEnd")}
            value={manualEndIso}
            onChange={setManualEndIso}
            accentVar="var(--sleep)"
          />

          <div className="rounded-xl px-3.5 py-2 flex items-center justify-between text-xs font-medium bg-sleep-soft text-sleep">
            <span>{t(locale, "log.sleepDurationLabel")}</span>
            <span className="font-bold tabular-nums">
              {formatDurationMinutes(manualDuration, locale)}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink-muted">
              {t(locale, "log.wakeReason")}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WAKE_REASONS.map((r) => {
                const active = sleepWakeReason === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() =>
                      onChangeWakeReason(active ? undefined : r)
                    }
                    className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
                      active
                        ? "bg-sleep border-sleep text-white"
                        : "bg-bg border-border text-ink"
                    }`}
                  >
                    {t(locale, `log.wake.${r}` as TranslationKey)}
                  </button>
                );
              })}
            </div>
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
            onClick={handleSaveManualSleep}
            className="w-full py-3.5 rounded-2xl font-semibold text-sm flex items-center justify-center gap-1.5 bg-sleep text-white active:opacity-90"
          >
            <Check className="w-4 h-4" />
            {t(locale, "log.saveSleep")}
          </button>
        </div>
      )}
    </div>
  );
}
