"use client";

import React, { useState } from "react";
import { Baby, ChevronDown, ChevronUp, Clock, Droplets, Moon } from "lucide-react";
import { ActiveTimerBanner } from "@/components/now/ActiveTimerBanner";
import { DiaperPanel } from "@/components/now/DiaperPanel";
import { FeedingPanel } from "@/components/now/FeedingPanel";
import { QuickVoiceBar } from "@/components/now/QuickVoiceBar";
import { ShiftSnapshotCard } from "@/components/now/ShiftSnapshotCard";
import { SleepPanel } from "@/components/now/SleepPanel";
import { t, type TranslationKey } from "@/core/i18n";
import {
  hasFeedModePreference,
  loadFeedModePreference,
} from "@/core/storage";
import {
  formatClock,
  formatDurationMinutes,
  generateActivityId,
} from "@/core/time";
import type {
  ActiveTimer,
  ActivityEvent,
  BreastSide,
  CaregiverSession,
  DailySupplementMap,
  FeedingMethod,
  HandoverNote,
  Locale,
  PredictionItem,
  SupplementKey,
  WakeReason,
} from "@/core/types";

interface NowTabProps {
  locale: Locale;
  session: CaregiverSession;
  activities: ActivityEvent[];
  handoverNote?: HandoverNote;
  nextFeed: PredictionItem | null;
  nextDiaper: PredictionItem | null;
  nextNap: PredictionItem | null;
  lastBreastSide?: BreastSide;
  feedingPreference?: FeedingMethod;
  activeTimer: ActiveTimer | null;
  todaySupplements?: DailySupplementMap;
  onAddActivity: (event: ActivityEvent) => void;
  onSetTimer: (timer: ActiveTimer | null) => void;
  onSaveHandoverNote: (text: string) => void;
  onToggleSupplement?: (key: SupplementKey) => void;
  onToast: (msg: string) => void;
}

export function NowTab({
  locale,
  session,
  activities,
  handoverNote,
  nextFeed,
  nextDiaper,
  nextNap,
  lastBreastSide,
  feedingPreference,
  activeTimer,
  todaySupplements,
  onAddActivity,
  onSetTimer,
  onSaveHandoverNote,
  onToggleSupplement,
  onToast,
}: NowTabProps) {
  const [panel, setPanel] = useState<"feeding" | "diaper" | "sleep">("feeding");
  const [breastSide, setBreastSide] = useState<BreastSide>(
    lastBreastSide === "left" ? "right" : "left"
  );
  const [bottleMl, setBottleMl] = useState<number>(120);
  const [sleepWakeReason, setSleepWakeReason] = useState<
    WakeReason | undefined
  >(undefined);
  const [note, setNote] = useState("");
  const [showRhythmRef, setShowRhythmRef] = useState(false);

  const initialFeedMode: "breast" | "bottle" = React.useMemo(() => {
    if (feedingPreference === "formula" || feedingPreference === "bottle") {
      return "bottle";
    }
    if (feedingPreference === "breast") {
      return "breast";
    }
    if (hasFeedModePreference()) {
      return loadFeedModePreference();
    }
    return "breast";
  }, [feedingPreference]);

  const handleStartBreast = () => {
    const nowIso = new Date().toISOString();
    onSetTimer({
      type: "breast",
      startedAt: nowIso,
      side: breastSide,
    });
    onToast(
      `${t(locale, "log.breastActive")} · ${t(
        locale,
        `log.side.${breastSide}` as TranslationKey
      )} · ${formatClock(nowIso)}`
    );
  };

  const handleEndBreastSave = () => {
    if (!activeTimer || activeTimer.type !== "breast") return;
    const end = new Date();
    const startMs = new Date(activeTimer.startedAt).getTime();
    if (Number.isNaN(startMs) || end.getTime() < startMs) {
      onToast(t(locale, "log.invalidFeedTimeRange"));
      return;
    }
    const mins = Math.max(1, Math.round((end.getTime() - startMs) / 60_000));
    const side = activeTimer.side ?? breastSide;
    const sideLabel = t(locale, `log.side.${side}` as TranslationKey);
    onAddActivity({
      id: generateActivityId(),
      type: "feeding",
      startAt: activeTimer.startedAt,
      endAt: end.toISOString(),
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      feeding: {
        method: "breast",
        side,
        durationMin: mins,
      },
      note: note.trim() || undefined,
    });
    onSetTimer(null);
    setNote("");
    onToast(
      `${t(locale, "log.savedToast")} · ${sideLabel} · ${formatDurationMinutes(
        mins,
        locale
      )}`
    );
  };

  const handleDiscardBreast = () => {
    onSetTimer(null);
    setNote("");
  };

  const handleStartSleep = () => {
    const nowIso = new Date().toISOString();
    onSetTimer({
      type: "sleep",
      startedAt: nowIso,
    });
    onToast(
      `${t(locale, "pred.basisSleeping")} · ${formatClock(nowIso)}`
    );
  };

  const handleWakeUpSave = () => {
    if (!activeTimer) return;
    const end = new Date();
    const startMs = new Date(activeTimer.startedAt).getTime();
    if (Number.isNaN(startMs) || end.getTime() < startMs) {
      onToast(t(locale, "log.invalidTimeRange"));
      return;
    }
    const mins = Math.max(1, Math.round((end.getTime() - startMs) / 60_000));
    onAddActivity({
      id: generateActivityId(),
      type: "sleep",
      startAt: activeTimer.startedAt,
      endAt: end.toISOString(),
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      sleep: {
        quality: "calm",
        location: "crib",
        wakeReason: sleepWakeReason,
      },
      note: note.trim() || undefined,
    });
    onSetTimer(null);
    setSleepWakeReason(undefined);
    setNote("");
    onToast(
      `${t(locale, "log.savedToast")} · ${formatDurationMinutes(mins, locale)}`
    );
  };

  const handleDiscardSleep = () => {
    onSetTimer(null);
    setSleepWakeReason(undefined);
    setNote("");
  };

  return (
    <div className="space-y-3.5 pb-6">
      {((activeTimer?.type === "sleep" && panel !== "sleep") ||
        (activeTimer?.type === "breast" && panel !== "feeding")) && (
        <ActiveTimerBanner
          locale={locale}
          activeTimer={activeTimer}
          onSelectPanel={() =>
            setPanel(activeTimer.type === "breast" ? "feeding" : "sleep")
          }
          onFinishSave={
            activeTimer.type === "breast"
              ? handleEndBreastSave
              : handleWakeUpSave
          }
        />
      )}

      <ShiftSnapshotCard
        locale={locale}
        activities={activities}
        handoverNote={handoverNote}
        nextFeed={nextFeed}
        nextDiaper={nextDiaper}
        nextNap={nextNap}
        lastBreastSide={lastBreastSide}
        activeTimer={activeTimer}
        todaySupplements={todaySupplements}
        onSaveHandoverNote={onSaveHandoverNote}
        onToggleSupplement={onToggleSupplement}
      />

      <section className="rounded-3xl p-4 border border-border bg-surface space-y-3.5">
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-bg">
          {(
            [
              { id: "feeding", icon: Baby, activeClass: "bg-feed text-white" },
              { id: "diaper", icon: Droplets, activeClass: "bg-diaper text-white" },
              { id: "sleep", icon: Moon, activeClass: "bg-sleep text-white" },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = panel === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPanel(item.id)}
                className={`py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  active ? item.activeClass : "bg-transparent text-ink-muted"
                }`}
              >
                <Icon className="w-4 h-4" />
                {t(locale, `log.${item.id}` as TranslationKey)}
              </button>
            );
          })}
        </div>

        {panel === "feeding" && (
          <FeedingPanel
            locale={locale}
            session={session}
            initialFeedMode={initialFeedMode}
            activeTimer={activeTimer}
            breastSide={breastSide}
            bottleMl={bottleMl}
            note={note}
            onChangeBreastSide={setBreastSide}
            onChangeBottleMl={setBottleMl}
            onChangeNote={setNote}
            onStartBreast={handleStartBreast}
            onChangeBreastStart={(iso) =>
              activeTimer?.type === "breast" &&
              onSetTimer({ ...activeTimer, startedAt: iso })
            }
            onChangeActiveBreastSide={(side) =>
              activeTimer?.type === "breast" &&
              onSetTimer({ ...activeTimer, side })
            }
            onEndBreastSave={handleEndBreastSave}
            onDiscardBreast={handleDiscardBreast}
            onAddActivity={onAddActivity}
            onToast={onToast}
          />
        )}

        {panel === "diaper" && (
          <DiaperPanel
            locale={locale}
            session={session}
            note={note}
            onChangeNote={setNote}
            onAddActivity={onAddActivity}
            onToast={onToast}
          />
        )}

        {panel === "sleep" && (
          <SleepPanel
            locale={locale}
            session={session}
            activeTimer={activeTimer}
            sleepWakeReason={sleepWakeReason}
            note={note}
            onChangeWakeReason={setSleepWakeReason}
            onChangeNote={setNote}
            onStartSleep={handleStartSleep}
            onChangeSleepStart={(iso) =>
              activeTimer && onSetTimer({ ...activeTimer, startedAt: iso })
            }
            onWakeUpSave={handleWakeUpSave}
            onDiscardSleep={handleDiscardSleep}
            onAddActivity={onAddActivity}
            onToast={onToast}
          />
        )}
      </section>

      <QuickVoiceBar
        locale={locale}
        session={session}
        onAddActivity={onAddActivity}
        onToast={onToast}
      />

      <section className="rounded-2xl border border-border bg-surface overflow-hidden">
        <button
          type="button"
          onClick={() => setShowRhythmRef((v) => !v)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-ink-muted"
        >
          <span className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            {t(locale, "now.rhythmRefTitle")}
          </span>
          {showRhythmRef ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>

        {showRhythmRef && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-border space-y-2 text-xs">
            {!nextFeed && !nextNap ? (
              <div className="text-ink-muted">
                {t(locale, "now.rhythmRefEmpty")}
              </div>
            ) : (
              <>
                {nextFeed && nextFeed.avgIntervalMin > 0 && (
                  <div className="text-feed">
                    {t(locale, "now.avgFeedGap", {
                      avg: (nextFeed.avgIntervalMin / 60).toFixed(1),
                    })}
                  </div>
                )}
                {nextNap && nextNap.avgIntervalMin > 0 && (
                  <div className="text-sleep">
                    {t(locale, "now.avgWakeGap", {
                      avg: (nextNap.avgIntervalMin / 60).toFixed(1),
                    })}
                  </div>
                )}
              </>
            )}
            <p className="text-[11px] leading-relaxed pt-1 text-ink-muted">
              {t(locale, "now.rhythmRefNote")}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
