"use client";

import React, { useEffect, useRef, useState } from "react";
import { Baby, ChevronDown, ChevronUp, Clock, Droplets, Moon, Sun } from "lucide-react";
import { ActiveTimerBanner } from "@/components/now/ActiveTimerBanner";
import { DiaperPanel } from "@/components/now/DiaperPanel";
import { FeedingPanel } from "@/components/now/FeedingPanel";
import { MinimalNowView } from "@/components/now/MinimalNowView";
import { QuickVoiceBar } from "@/components/now/QuickVoiceBar";
import { ShiftSnapshotCard } from "@/components/now/ShiftSnapshotCard";
import { SleepPanel } from "@/components/now/SleepPanel";
import { t, type TranslationKey } from "@/core/i18n";
import {
  hasFeedModePreference,
  loadFeedModePreference,
  loadMinimalModePref,
  saveMinimalModePref,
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

function deriveDefaultBottleMl(activities: ActivityEvent[]): number {
  let latestTime = -Infinity;
  let latestMl: number | null = null;
  for (const act of activities) {
    if (act.deletedAt) continue;
    if (act.type !== "feeding" || !act.feeding) continue;
    const { method, amountMl } = act.feeding;
    if (method !== "bottle" && method !== "formula" && method !== "mixed") {
      continue;
    }
    if (
      typeof amountMl !== "number" ||
      !Number.isFinite(amountMl) ||
      amountMl <= 0
    ) {
      continue;
    }
    const ms = new Date(act.startAt).getTime();
    const sortMs = Number.isNaN(ms) ? 0 : ms;
    if (sortMs >= latestTime) {
      latestTime = sortMs;
      latestMl = amountMl;
    }
  }
  if (latestMl === null) return 120;
  return Math.min(400, Math.max(10, Math.round(latestMl)));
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
  const [minimalMode, setMinimalMode] = useState<boolean>(() =>
    loadMinimalModePref()
  );
  const [panel, setPanel] = useState<"feeding" | "diaper" | "sleep">("feeding");
  const [breastSide, setBreastSide] = useState<BreastSide>(
    lastBreastSide === "left" ? "right" : "left"
  );
  const [bottleMl, setBottleMl] = useState<number>(() =>
    deriveDefaultBottleMl(activities)
  );
  const [sleepWakeReason, setSleepWakeReason] = useState<
    WakeReason | undefined
  >(undefined);
  const [note, setNote] = useState("");
  const [showRhythmRef, setShowRhythmRef] = useState(false);
  const [activeTimerHint, setActiveTimerHint] = useState<
    "diaper" | "feeding" | null
  >(null);
  const [timerPromptKind, setTimerPromptKind] = useState<
    | "sleep_diaper"
    | "sleep_feed"
    | "sleep_start_breast"
    | "breast_diaper"
    | "breast_feed"
    | "breast_start_sleep"
    | null
  >(null);
  const [pendingActivities, setPendingActivities] = useState<ActivityEvent[]>([]);
  const suppressNextToastRef = useRef(false);

  useEffect(() => {
    if (!activeTimer) {
      setActiveTimerHint(null);
      setTimerPromptKind(null);
      setPendingActivities([]);
    }
  }, [activeTimer?.type, activeTimer]);

  const handleGuardedToast = (msg: string) => {
    if (suppressNextToastRef.current) {
      suppressNextToastRef.current = false;
      return;
    }
    onToast(msg);
  };

  const handleAddActivityWithHint = (event: ActivityEvent) => {
    if (
      activeTimer &&
      (event.type === "diaper" || event.type === "feeding")
    ) {
      const eventMs = Date.parse(event.startAt);
      const timerStartMs = Date.parse(activeTimer.startedAt);
      const duringActiveTimer =
        Number.isNaN(eventMs) ||
        Number.isNaN(timerStartMs) ||
        eventMs >= timerStartMs;
      if (duringActiveTimer) {
        // Hold the activity until the user explicitly confirms in the modal
        suppressNextToastRef.current = true;
        setPendingActivities((prev) => [...prev, event]);
        if (activeTimer.type === "sleep") {
          setTimerPromptKind(
            event.type === "diaper" ? "sleep_diaper" : "sleep_feed"
          );
        } else {
          setTimerPromptKind(
            event.type === "diaper" ? "breast_diaper" : "breast_feed"
          );
        }
        return;
      }
    }
    onAddActivity(event);
  };

  const prevFamilyCodeRef = useRef(session.familyCode);
  useEffect(() => {
    if (prevFamilyCodeRef.current !== session.familyCode) {
      prevFamilyCodeRef.current = session.familyCode;
      setBottleMl(deriveDefaultBottleMl(activities));
    }
  }, [session.familyCode, activities]);

  const handleToggleMinimalMode = (enabled: boolean) => {
    setMinimalMode(enabled);
    saveMinimalModePref(enabled);
  };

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
    if (activeTimer?.type === "sleep") {
      setTimerPromptKind("sleep_start_breast");
      return;
    }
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

  const handleEndBreastSave = (nextTimer: ActiveTimer | null = null) => {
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
    onSetTimer(nextTimer);
    setNote("");
    if (nextTimer?.type === "sleep") {
      onToast(
        `${t(locale, "log.savedToast")} · ${t(locale, "pred.basisSleeping")}`
      );
    } else {
      onToast(
        `${t(locale, "log.savedToast")} · ${sideLabel} · ${formatDurationMinutes(
          mins,
          locale
        )}`
      );
    }
  };

  const handleDiscardBreast = () => {
    onSetTimer(null);
    setNote("");
  };

  const handleStartSleep = () => {
    if (activeTimer?.type === "breast") {
      setTimerPromptKind("breast_start_sleep");
      return;
    }
    const nowIso = new Date().toISOString();
    onSetTimer({
      type: "sleep",
      startedAt: nowIso,
    });
    onToast(
      `${t(locale, "pred.basisSleeping")} · ${formatClock(nowIso)}`
    );
  };

  const handleWakeUpSave = (nextTimer: ActiveTimer | null = null) => {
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
    onSetTimer(nextTimer);
    setSleepWakeReason(undefined);
    setNote("");
    if (nextTimer?.type === "breast") {
      onToast(
        `${t(locale, "log.savedToast")} · ${t(locale, "log.breastActive")}`
      );
    } else {
      onToast(
        `${t(locale, "log.savedToast")} · ${formatDurationMinutes(mins, locale)}`
      );
    }
  };

  const handleDiscardSleep = () => {
    onSetTimer(null);
    setSleepWakeReason(undefined);
    setNote("");
  };

  const activeTimerHintText =
    activeTimer && activeTimerHint
      ? t(
          locale,
          activeTimer.type === "sleep"
            ? activeTimerHint === "diaper"
              ? "sleep.loggedDiaperHint"
              : "sleep.loggedFeedHint"
            : activeTimerHint === "diaper"
            ? "breast.loggedDiaperHint"
            : "breast.loggedFeedHint"
        )
      : undefined;

  return (
    <div className="space-y-3.5 pb-6">
      {activeTimer &&
        (minimalMode ||
          (activeTimer.type === "sleep" && panel !== "sleep") ||
          (activeTimer.type === "breast" && panel !== "feeding")) && (
          <ActiveTimerBanner
            locale={locale}
            activeTimer={activeTimer}
            hint={activeTimerHintText}
            onSelectPanel={
              minimalMode
                ? undefined
                : () =>
                    setPanel(
                      activeTimer.type === "breast" ? "feeding" : "sleep"
                    )
            }
            onFinishSave={
              activeTimer.type === "breast"
                ? () => handleEndBreastSave()
                : () => handleWakeUpSave()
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

      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-medium text-ink-muted">
          {t(locale, "minimal.modeLabel")}
        </span>
        <div
          role="group"
          aria-label={t(locale, "minimal.modeLabel")}
          className="inline-flex p-0.5 rounded-xl border border-border bg-surface"
        >
          <button
            type="button"
            aria-pressed={!minimalMode}
            onClick={() => handleToggleMinimalMode(false)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
              !minimalMode ? "bg-ink text-surface" : "text-ink-muted"
            }`}
          >
            {t(locale, "minimal.modeStandard")}
          </button>
          <button
            type="button"
            aria-pressed={minimalMode}
            onClick={() => handleToggleMinimalMode(true)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
              minimalMode ? "bg-ink text-surface" : "text-ink-muted"
            }`}
          >
            {t(locale, "minimal.modeMinimal")}
          </button>
        </div>
      </div>

      {minimalMode ? (
        <MinimalNowView
          locale={locale}
          session={session}
          activeTimer={activeTimer}
          breastSide={breastSide}
          bottleMl={bottleMl}
          onChangeBreastSide={setBreastSide}
          onChangeBottleMl={setBottleMl}
          onStartBreast={handleStartBreast}
          onEndBreastSave={() => handleEndBreastSave()}
          onStartSleep={handleStartSleep}
          onWakeUpSave={() => handleWakeUpSave()}
          onAddActivity={handleAddActivityWithHint}
          onToast={handleGuardedToast}
        />
      ) : (
        <>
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
            onEndBreastSave={() => handleEndBreastSave()}
            onDiscardBreast={handleDiscardBreast}
            onAddActivity={handleAddActivityWithHint}
            onToast={handleGuardedToast}
          />
        )}

        {panel === "diaper" && (
          <DiaperPanel
            locale={locale}
            session={session}
            note={note}
            onChangeNote={setNote}
            onAddActivity={handleAddActivityWithHint}
            onToast={handleGuardedToast}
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
            onWakeUpSave={() => handleWakeUpSave()}
            onDiscardSleep={handleDiscardSleep}
            onAddActivity={onAddActivity}
            onToast={onToast}
          />
        )}
      </section>

      <QuickVoiceBar
        locale={locale}
        session={session}
        onAddActivity={handleAddActivityWithHint}
        onToast={handleGuardedToast}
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
        </>
      )}

      {timerPromptKind && activeTimer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="timer-conflict-prompt-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          onClick={() => {
            setTimerPromptKind(null);
            setPendingActivities([]);
          }}
        >
          <div
            className="w-full max-w-sm rounded-3xl p-5 border border-border bg-surface shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const isBreastTimer =
                timerPromptKind === "breast_start_sleep" ||
                timerPromptKind === "breast_diaper" ||
                timerPromptKind === "breast_feed";
              const isPendingLog =
                timerPromptKind === "sleep_diaper" ||
                timerPromptKind === "sleep_feed" ||
                timerPromptKind === "breast_diaper" ||
                timerPromptKind === "breast_feed";
              const titleKey: TranslationKey = isBreastTimer
                ? "breast.startSleepModalTitle"
                : "sleep.diaperModalTitle";
              const descKey: TranslationKey =
                timerPromptKind === "sleep_diaper"
                  ? "sleep.diaperModalDesc"
                  : timerPromptKind === "sleep_feed"
                  ? "sleep.feedModalDesc"
                  : timerPromptKind === "sleep_start_breast"
                  ? "sleep.startBreastModalDesc"
                  : timerPromptKind === "breast_diaper"
                  ? "breast.diaperModalDesc"
                  : timerPromptKind === "breast_feed"
                  ? "breast.feedModalDesc"
                  : "breast.startSleepModalDesc";
              const confirmKey: TranslationKey =
                timerPromptKind === "sleep_diaper"
                  ? "sleep.diaperModalEndAndSave"
                  : timerPromptKind === "sleep_feed"
                  ? "sleep.feedModalEndAndSave"
                  : timerPromptKind === "sleep_start_breast"
                  ? "sleep.startBreastModalConfirm"
                  : timerPromptKind === "breast_diaper"
                  ? "breast.diaperModalEndAndSave"
                  : timerPromptKind === "breast_feed"
                  ? "breast.feedModalEndAndSave"
                  : "breast.startSleepModalConfirm";
              const secondaryKey: TranslationKey =
                timerPromptKind === "sleep_diaper"
                  ? "sleep.diaperModalKeepAndSave"
                  : timerPromptKind === "sleep_feed"
                  ? "sleep.feedModalKeepAndSave"
                  : timerPromptKind === "breast_diaper"
                  ? "breast.diaperModalKeepAndSave"
                  : timerPromptKind === "breast_feed"
                  ? "breast.feedModalKeepAndSave"
                  : isBreastTimer
                  ? "breast.startSleepModalKeep"
                  : "sleep.diaperModalKeep";

              const handleConfirm = () => {
                const kind = timerPromptKind;
                const toSave = pendingActivities;
                setTimerPromptKind(null);
                setPendingActivities([]);
                const nowIso = new Date().toISOString();
                if (kind === "sleep_start_breast") {
                  handleWakeUpSave({
                    type: "breast",
                    startedAt: nowIso,
                    side: breastSide,
                  });
                } else if (kind === "breast_start_sleep") {
                  handleEndBreastSave({
                    type: "sleep",
                    startedAt: nowIso,
                  });
                } else if (kind === "breast_diaper" || kind === "breast_feed") {
                  handleEndBreastSave();
                  toSave.forEach((ev) => onAddActivity(ev));
                } else {
                  handleWakeUpSave();
                  toSave.forEach((ev) => onAddActivity(ev));
                }
              };

              const handleSecondary = () => {
                const kind = timerPromptKind;
                const toSave = pendingActivities;
                setTimerPromptKind(null);
                setPendingActivities([]);
                if (
                  kind === "sleep_diaper" ||
                  kind === "sleep_feed" ||
                  kind === "breast_diaper" ||
                  kind === "breast_feed"
                ) {
                  toSave.forEach((ev) => onAddActivity(ev));
                  setActiveTimerHint(
                    kind === "sleep_diaper" || kind === "breast_diaper"
                      ? "diaper"
                      : "feeding"
                  );
                  onToast(t(locale, "log.savedToast"));
                }
              };

              const handleCancelDiscard = () => {
                setTimerPromptKind(null);
                setPendingActivities([]);
              };

              return (
                <>
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        isBreastTimer
                          ? "bg-feed-soft text-feed"
                          : "bg-sleep-soft text-sleep"
                      }`}
                    >
                      {isBreastTimer ? (
                        <Baby className="w-5 h-5" />
                      ) : (
                        <Moon className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <h3
                        id="timer-conflict-prompt-title"
                        className="text-base font-bold text-ink"
                      >
                        {t(locale, titleKey)}
                      </h3>
                      <p className="text-xs leading-relaxed text-ink-muted">
                        {t(locale, descKey, {
                          time: formatClock(activeTimer.startedAt),
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleConfirm}
                      className={`w-full py-3.5 rounded-2xl text-white text-sm font-bold flex items-center justify-center gap-1.5 active:opacity-90 ${
                        isBreastTimer ? "bg-feed" : "bg-sleep"
                      }`}
                    >
                      {timerPromptKind === "breast_start_sleep" ? (
                        <Moon className="w-4 h-4" />
                      ) : isBreastTimer ? (
                        <Baby className="w-4 h-4" />
                      ) : (
                        <Sun className="w-4 h-4" />
                      )}
                      {t(locale, confirmKey)}
                    </button>
                    <button
                      type="button"
                      onClick={handleSecondary}
                      className="w-full py-3 rounded-2xl border border-border bg-bg text-ink text-xs font-semibold active:opacity-90"
                    >
                      {t(locale, secondaryKey)}
                    </button>
                    {isPendingLog && (
                      <button
                        type="button"
                        onClick={handleCancelDiscard}
                        className="w-full py-2 text-xs font-medium text-ink-muted hover:text-ink"
                      >
                        {t(locale, "sleep.modalCancelDiscard")}
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
