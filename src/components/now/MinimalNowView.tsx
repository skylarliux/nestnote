"use client";

import React, { useRef } from "react";
import { Baby, Droplets, Moon } from "lucide-react";
import { t, type TranslationKey } from "@/core/i18n";
import { formatClock, generateActivityId } from "@/core/time";
import type {
  ActiveTimer,
  ActivityEvent,
  BreastSide,
  CaregiverSession,
  DiaperKind,
  Locale,
} from "@/core/types";

interface MinimalNowViewProps {
  locale: Locale;
  session: CaregiverSession;
  activeTimer: ActiveTimer | null;
  breastSide: BreastSide;
  bottleMl: number;
  onChangeBreastSide: (side: BreastSide) => void;
  onChangeBottleMl: (ml: number) => void;
  onStartBreast: () => void;
  onEndBreastSave: () => void;
  onStartSleep: () => void;
  onWakeUpSave: () => void;
  onAddActivity: (event: ActivityEvent) => void;
  onToast: (msg: string) => void;
}

const TAP_COOLDOWN_MS = 600;
const BREAST_SIDES: BreastSide[] = ["left", "right", "both"];
const DIAPER_KINDS: { kind: DiaperKind; key: TranslationKey }[] = [
  { kind: "wet", key: "minimal.diaperWet" },
  { kind: "dirty", key: "minimal.diaperDirty" },
  { kind: "both", key: "minimal.diaperBoth" },
];

export function MinimalNowView({
  locale,
  session,
  activeTimer,
  breastSide,
  bottleMl,
  onChangeBreastSide,
  onChangeBottleMl,
  onStartBreast,
  onEndBreastSave,
  onStartSleep,
  onWakeUpSave,
  onAddActivity,
  onToast,
}: MinimalNowViewProps) {
  const lastBottleTapRef = useRef(0);
  const lastDiaperTapRef = useRef(0);

  const isBreastActive = activeTimer?.type === "breast";
  const isSleepActive = activeTimer?.type === "sleep";
  const activeBreastSide = activeTimer?.side ?? breastSide;

  const handleStartBreastClick = () => {
    if (activeTimer?.type === "sleep") {
      onToast(t(locale, "minimal.conflictSleep"));
      return;
    }
    onStartBreast();
  };

  const handleStartSleepClick = () => {
    if (activeTimer?.type === "breast") {
      onToast(t(locale, "minimal.conflictBreast"));
      return;
    }
    onStartSleep();
  };

  const handleBottleSave = () => {
    const now = Date.now();
    if (now - lastBottleTapRef.current < TAP_COOLDOWN_MS) return;
    lastBottleTapRef.current = now;

    onAddActivity({
      id: generateActivityId(),
      type: "feeding",
      startAt: new Date().toISOString(),
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      feeding: {
        method: "bottle",
        amountMl: bottleMl,
      },
    });
    onToast(`${t(locale, "log.savedToast")} · ${bottleMl}ml`);
  };

  const handleDiaperTap = (kind: DiaperKind, label: string) => {
    const now = Date.now();
    if (now - lastDiaperTapRef.current < TAP_COOLDOWN_MS) return;
    lastDiaperTapRef.current = now;

    onAddActivity({
      id: generateActivityId(),
      type: "diaper",
      startAt: new Date().toISOString(),
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      diaper: { kind },
    });
    onToast(`${t(locale, "log.savedToast")} · ${label}`);
  };

  return (
    <div className="space-y-3">
      {/* 1. Breastfeeding */}
      <section
        className={`rounded-3xl p-4 border space-y-3 ${
          isBreastActive
            ? "border-2 border-feed bg-feed-soft"
            : "border-border bg-surface"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Baby className="w-4 h-4 text-feed" />
            <h3 className="text-sm font-bold text-ink">
              {t(locale, "minimal.breastTitle")}
            </h3>
          </div>
          {isBreastActive && activeTimer && (
            <span className="text-xs font-semibold text-feed">
              {t(locale, "log.breastActive")} ·{" "}
              {t(locale, `log.side.${activeBreastSide}` as TranslationKey)}
            </span>
          )}
        </div>

        {isBreastActive && activeTimer ? (
          <>
            <div className="text-sm font-medium text-ink">
              {t(locale, "log.breastStartedAt", {
                time: formatClock(activeTimer.startedAt),
              })}
            </div>
            <button
              type="button"
              onClick={onEndBreastSave}
              className="w-full py-4 px-4 rounded-2xl bg-feed text-white text-base font-bold active:scale-[0.98] transition-transform"
            >
              {t(locale, "log.endBreast")}
            </button>
          </>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {BREAST_SIDES.map((side) => {
                const selected = breastSide === side;
                return (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onChangeBreastSide(side)}
                    className={`py-3 rounded-2xl text-sm font-semibold transition-all active:scale-[0.98] ${
                      selected
                        ? "bg-feed text-white"
                        : "bg-bg text-ink-muted border border-border"
                    }`}
                  >
                    {t(locale, `log.side.${side}` as TranslationKey)}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleStartBreastClick}
              className="w-full py-4 px-4 rounded-2xl bg-feed text-white text-base font-bold active:scale-[0.98] transition-transform"
            >
              {t(locale, "log.startBreast")}
            </button>
          </>
        )}
      </section>

      {/* 2. Bottle / Milk */}
      <section className="rounded-3xl p-4 border border-border bg-surface space-y-3">
        <div className="flex items-center gap-2">
          <Baby className="w-4 h-4 text-feed" />
          <h3 className="text-sm font-bold text-ink">
            {t(locale, "minimal.bottleTitle")}
          </h3>
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onChangeBottleMl(Math.max(10, bottleMl - 10))}
            disabled={bottleMl <= 10}
            className="min-w-[84px] py-3.5 px-3 rounded-2xl border border-border bg-bg text-ink text-base font-bold disabled:opacity-40 active:scale-[0.98] transition-transform"
          >
            -10ml
          </button>

          <div className="text-center tabular-nums select-none">
            <span className="text-3xl font-bold text-ink">{bottleMl}</span>
            <span className="ml-1 text-sm font-medium text-ink-muted">ml</span>
          </div>

          <button
            type="button"
            onClick={() => onChangeBottleMl(Math.min(400, bottleMl + 10))}
            disabled={bottleMl >= 400}
            className="min-w-[84px] py-3.5 px-3 rounded-2xl border border-border bg-bg text-ink text-base font-bold disabled:opacity-40 active:scale-[0.98] transition-transform"
          >
            +10ml
          </button>
        </div>

        <button
          type="button"
          onClick={handleBottleSave}
          className="w-full py-4 px-4 rounded-2xl bg-feed text-white text-base font-bold active:scale-[0.98] transition-transform"
        >
          {t(locale, "minimal.bottleSave", { ml: bottleMl })}
        </button>
      </section>

      {/* 3. Diaper */}
      <section className="rounded-3xl p-4 border border-border bg-surface space-y-3">
        <div className="flex items-center gap-2">
          <Droplets className="w-4 h-4 text-diaper" />
          <h3 className="text-sm font-bold text-ink">
            {t(locale, "minimal.diaperTitle")}
          </h3>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {DIAPER_KINDS.map(({ kind, key }) => {
            const label = t(locale, key);
            return (
              <button
                key={kind}
                type="button"
                onClick={() => handleDiaperTap(kind, label)}
                className="py-4 px-2 rounded-2xl bg-diaper text-white text-base font-bold active:scale-[0.98] transition-transform"
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Sleep */}
      <section
        className={`rounded-3xl p-4 border space-y-3 ${
          isSleepActive
            ? "border-2 border-sleep bg-sleep-soft"
            : "border-border bg-surface"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-sleep" />
            <h3 className="text-sm font-bold text-ink">
              {t(locale, "minimal.sleepTitle")}
            </h3>
          </div>
          {isSleepActive && (
            <span className="text-xs font-semibold text-sleep">
              {t(locale, "log.sleepingNow")}
            </span>
          )}
        </div>

        {isSleepActive && activeTimer ? (
          <>
            <div className="text-sm font-medium text-ink">
              {t(locale, "log.startedAt", {
                time: formatClock(activeTimer.startedAt),
              })}
            </div>
            <button
              type="button"
              onClick={onWakeUpSave}
              className="w-full py-4 px-4 rounded-2xl bg-sleep text-white text-base font-bold active:scale-[0.98] transition-transform"
            >
              {t(locale, "log.wakeUp")}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={handleStartSleepClick}
            className="w-full py-4 px-4 rounded-2xl bg-sleep text-white text-base font-bold active:scale-[0.98] transition-transform"
          >
            {t(locale, "log.startSleep")}
          </button>
        )}
      </section>
    </div>
  );
}
