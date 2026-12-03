"use client";

import React from "react";
import { Moon, Sun } from "lucide-react";
import { t } from "@/core/i18n";
import { formatClock } from "@/core/time";
import type { ActiveTimer, Locale } from "@/core/types";

interface ActiveTimerBannerProps {
  locale: Locale;
  activeTimer: ActiveTimer;
  onSelectSleepPanel: () => void;
  onWakeUpSave: () => void;
}

export function ActiveTimerBanner({
  locale,
  activeTimer,
  onSelectSleepPanel,
  onWakeUpSave,
}: ActiveTimerBannerProps) {
  return (
    <div className="rounded-2xl p-3.5 flex items-center justify-between gap-2 border bg-sleep-soft border-sleep">
      <button
        type="button"
        onClick={onSelectSleepPanel}
        className="flex items-center gap-2.5 text-left flex-1 min-w-0"
      >
        <Moon className="w-4 h-4 text-sleep shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-bold text-sleep truncate">
            {t(locale, "pred.basisSleeping")}
          </div>
          <div className="text-[11px] text-ink-muted tabular-nums">
            {t(locale, "log.startedAt", {
              time: formatClock(activeTimer.startedAt),
            })}
          </div>
        </div>
      </button>
      <button
        type="button"
        onClick={onWakeUpSave}
        className="px-3.5 py-2.5 min-h-[40px] rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 bg-sleep text-white active:opacity-90"
      >
        <Sun className="w-3.5 h-3.5" />
        {t(locale, "log.wakeUp")}
      </button>
    </div>
  );
}
