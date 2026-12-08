"use client";

import React from "react";
import { Baby, Check, Moon, Sun } from "lucide-react";
import { t, type TranslationKey } from "@/core/i18n";
import { formatClock } from "@/core/time";
import type { ActiveTimer, Locale } from "@/core/types";

interface ActiveTimerBannerProps {
  locale: Locale;
  activeTimer: ActiveTimer;
  hint?: string;
  onSelectPanel?: () => void;
  onFinishSave: () => void;
}

export function ActiveTimerBanner({
  locale,
  activeTimer,
  hint,
  onSelectPanel,
  onFinishSave,
}: ActiveTimerBannerProps) {
  const isBreast = activeTimer.type === "breast";
  const sideLabel = activeTimer.side
    ? t(locale, `log.side.${activeTimer.side}` as TranslationKey)
    : "";

  return (
    <div
      className={`rounded-2xl p-3.5 flex items-center justify-between gap-2 border ${
        isBreast
          ? "bg-feed-soft border-feed"
          : "bg-sleep-soft border-sleep"
      }`}
    >
      <button
        type="button"
        onClick={onSelectPanel}
        className="flex items-center gap-2.5 text-left flex-1 min-w-0"
      >
        {isBreast ? (
          <Baby className="w-4 h-4 text-feed shrink-0" />
        ) : (
          <Moon className="w-4 h-4 text-sleep shrink-0" />
        )}
        <div className="min-w-0">
          <div
            className={`text-xs font-bold truncate ${
              isBreast ? "text-feed" : "text-sleep"
            }`}
          >
            {isBreast
              ? `${t(locale, "log.breastActive")}${sideLabel ? ` · ${sideLabel}` : ""}`
              : t(locale, "pred.basisSleeping")}
          </div>
            <div className="text-[11px] text-ink-muted tabular-nums">
              {t(locale, isBreast ? "log.breastStartedAt" : "log.startedAt", {
                time: formatClock(activeTimer.startedAt),
              })}
            </div>
            {hint && (
              <div className="text-[11px] font-semibold text-caution mt-0.5">
                {hint}
              </div>
            )}
          </div>
      </button>
      <button
        type="button"
        onClick={onFinishSave}
        className={`px-3.5 py-2.5 min-h-[40px] rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 text-white active:opacity-90 ${
          isBreast ? "bg-feed" : "bg-sleep"
        }`}
      >
        {isBreast ? (
          <Check className="w-3.5 h-3.5" />
        ) : (
          <Sun className="w-3.5 h-3.5" />
        )}
        {t(locale, isBreast ? "log.endBreast" : "log.wakeUp")}
      </button>
    </div>
  );
}
