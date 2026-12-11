"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  Clock,
  Cloud,
  CloudOff,
  HeartPulse,
  Languages,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import { BrandFooter } from "@/components/BrandFooter";
import { BrandHeader } from "@/components/BrandHeader";
import { FamilySwitcherModal } from "@/components/FamilySwitcherModal";
import { FamilyTab } from "@/components/FamilyTab";
import { HealthTab } from "@/components/HealthTab";
import { NowTab } from "@/components/NowTab";
import { OnboardingGate } from "@/components/OnboardingGate";
import { TimelineTab } from "@/components/TimelineTab";
import { getActiveActivities } from "@/core/activity";
import { buildActivityEditSummary } from "@/core/audit";
import { t, type TranslationKey } from "@/core/i18n";
import {
  computeHealthSummary,
  createDefaultHealthRange,
  predictNextDiaper,
  predictNextFeeding,
  predictNextNap,
} from "@/core/predictions";
import { syncActiveTimerNotification } from "@/core/pwa";
import {
  capEditHistory,
  isDemoCode,
  loadLastFamilySession,
  loadLocale,
  loadNightModePref,
  loadSavedFamilies,
  loadSession,
  normalizeFamilyCode,
  pruneSupplementsByDate,
  removeSavedFamily,
  resolveNightMode,
  saveFeedModePreference,
  saveLocale,
  saveNightModePref,
  saveSession,
  STORAGE_KEYS,
  subscribeStorageError,
  upsertSavedFamily,
} from "@/core/storage";
import { cloudStorage, isSupabaseConfigured } from "@/core/supabaseSync";
import {
  formatDurationMinutes,
  generateActivityId,
  getSyncedNowIso,
  toLocalDateString,
} from "@/core/time";
import type {
  ActivityEvent,
  ActiveTimer,
  BabyProfile,
  CaregiverSession,
  FamilyWorkspace,
  HealthDateRange,
  Locale,
  NightModePref,
  SavedFamilyEntry,
  SupplementKey,
  SyncErrorCode,
  SyncStatus,
} from "@/core/types";

type TabId = "now" | "timeline" | "health" | "family";

function isWorkspaceUnconfigured(ws: FamilyWorkspace): boolean {
  return (
    !isDemoCode(ws.familyCode) &&
    !ws.babyUpdatedAt &&
    getActiveActivities(ws.activities).length === 0
  );
}

export default function HomePage() {
  const [hydrated, setHydrated] = useState(false);
  const [locale, setLocale] = useState<Locale>("zh");
  const [nightPref, setNightPref] = useState<NightModePref>("auto");
  const [session, setSession] = useState<CaregiverSession | null>(null);
  const [lastFamilySession, setLastFamilySession] =
    useState<CaregiverSession | null>(null);
  const [workspace, setWorkspace] = useState<FamilyWorkspace | null>(null);
  const [urlCode, setUrlCode] = useState<string | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<TabId>("now");
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);
  const [healthRange, setHealthRange] = useState<HealthDateRange>(() =>
    createDefaultHealthRange()
  );
  const [toast, setToast] = useState<{
    msg: string;
    onUndo?: () => void;
  } | null>(null);
  const [tick, setTick] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("local");
  const [syncError, setSyncError] = useState<SyncErrorCode>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [savedFamilies, setSavedFamilies] = useState<SavedFamilyEntry[]>([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const sessionRef = useRef<CaregiverSession | null>(null);
  const finishActiveTimerRef = useRef<() => void>(() => {});
  const pendingUrlFinishTimerRef = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const syncSavedFamilyEntry = (
    targetSession: CaregiverSession,
    babyName?: string
  ) => {
    if (isDemoCode(targetSession.familyCode)) return;
    setSavedFamilies(
      upsertSavedFamily({
        familyCode: targetSession.familyCode,
        babyName: babyName?.trim() || t(locale, "baby.defaultName"),
        caregiverRole: targetSession.caregiverRole,
        caregiverName: targetSession.caregiverName,
        familyPin: targetSession.familyPin,
      })
    );
  };

  // Hydrate client state
  useEffect(() => {
    const savedLocale = loadLocale();
    const savedNightPref = loadNightModePref();
    setLocale(savedLocale);
    setNightPref(savedNightPref);

    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get("code");
    if (codeParam) {
      setUrlCode(normalizeFamilyCode(codeParam));
    }
    if (params.get("finishTimer") === "1") {
      pendingUrlFinishTimerRef.current = true;
      params.delete("finishTimer");
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${
        nextSearch ? `?${nextSearch}` : ""
      }${window.location.hash}`;
      window.history.replaceState({}, "", cleanUrl);
    }

    const savedSession = loadSession();
    setLastFamilySession(loadLastFamilySession());
    if (savedSession) {
      sessionRef.current = savedSession;
      setSession(savedSession);
      const ws = cloudStorage.loadWorkspace(savedSession.familyCode);
      setWorkspace(ws);
      if (!isDemoCode(savedSession.familyCode)) {
        setSavedFamilies(
          upsertSavedFamily({
            familyCode: savedSession.familyCode,
            babyName: ws.baby.name,
            caregiverRole: savedSession.caregiverRole,
            caregiverName: savedSession.caregiverName,
            familyPin: savedSession.familyPin,
          })
        );
      } else {
        setSavedFamilies(loadSavedFamilies());
      }
      if (isWorkspaceUnconfigured(ws)) {
        setNeedsProfileSetup(true);
        setActiveTab("family");
      }
      setPendingCount(cloudStorage.getPendingCount?.(savedSession.familyCode) ?? 0);
    } else {
      setSavedFamilies(loadSavedFamilies());
    }
    setSyncStatus(cloudStorage.getSyncStatus());
    setHydrated(true);
  }, []);

  // Subscribe to cloud sync status & remote workspace updates (never blocks UI)
  useEffect(() => {
    if (!hydrated) return;
    const familyCode = session?.familyCode;
    const unsubStatus = cloudStorage.subscribeSyncStatus?.((nextStatus) => {
      setSyncStatus(nextStatus);
      setSyncError(cloudStorage.getLastSyncError?.() ?? null);
      setPendingCount(
        familyCode ? cloudStorage.getPendingCount?.(familyCode) ?? 0 : 0
      );
    });
    const unsubWorkspace = familyCode
      ? cloudStorage.subscribeWorkspace?.(familyCode, (remoteWs) => {
          setWorkspace(remoteWs);
          if (!isWorkspaceUnconfigured(remoteWs)) {
            setNeedsProfileSetup(false);
          }
          const activeSess = sessionRef.current;
          if (
            activeSess &&
            !isDemoCode(remoteWs.familyCode) &&
            normalizeFamilyCode(activeSess.familyCode) ===
              normalizeFamilyCode(remoteWs.familyCode)
          ) {
            syncSavedFamilyEntry(activeSess, remoteWs.baby.name);
          }
          setPendingCount(cloudStorage.getPendingCount?.(familyCode) ?? 0);
        })
      : undefined;

    if (
      session &&
      isSupabaseConfigured() &&
      !isDemoCode(session.familyCode) &&
      session.familyPin
    ) {
      void cloudStorage.connectFamilyCloud?.(session);
    } else {
      cloudStorage.disconnectFamilyCloud?.();
      setSyncStatus(cloudStorage.getSyncStatus());
      setSyncError(null);
    }

    return () => {
      unsubStatus?.();
      unsubWorkspace?.();
    };
  }, [hydrated, session?.familyCode, session?.familyPin]);

  // Warn user via toast instead of crashing when browser localStorage is full or unavailable
  useEffect(() => {
    return subscribeStorageError((kind) => {
      showToast(
        t(
          locale,
          kind === "quota_exceeded"
            ? "storage.quotaExceeded"
            : "storage.writeError"
        )
      );
    });
  }, [locale]);

  const now = useMemo(() => new Date(), [tick, workspace]);
  const nightMode = useMemo(
    () => resolveNightMode(nightPref, now),
    [nightPref, now]
  );

  // Apply night mode class on <html>
  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.classList.toggle("night-mode", nightMode);
  }, [nightMode, hydrated]);

  // Persist night mode preference
  useEffect(() => {
    if (!hydrated) return;
    saveNightModePref(nightPref);
  }, [nightPref, hydrated]);

  // Refresh countdowns & auto night-mode check every 30s
  useEffect(() => {
    const id = setInterval(() => setTick((v) => v + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  // Reset scroll position to top when switching tabs so Timeline always opens at the most recent records
  useEffect(() => {
    if (!hydrated) return;
    window.scrollTo(0, 0);
  }, [activeTab, hydrated]);

  // Sync Android / Desktop PWA lock-screen & notification-bar card with activeTimer
  useEffect(() => {
    if (!hydrated) return;
    void syncActiveTimerNotification(
      workspace?.activeTimer ?? null,
      locale,
      workspace?.baby.name
    );
  }, [
    hydrated,
    workspace?.activeTimer?.type,
    workspace?.activeTimer?.startedAt,
    workspace?.activeTimer?.side,
    workspace?.baby.name,
    locale,
  ]);

  // Receive "End & Save" action button clicks from Service Worker lock-screen notification
  useEffect(() => {
    if (
      !hydrated ||
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "NESTNOTE_FINISH_ACTIVE_TIMER") {
        finishActiveTimerRef.current();
      }
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    };
  }, [hydrated]);

  // Handle cold-launch from SW notification action button (/?finishTimer=1)
  useEffect(() => {
    if (!hydrated || !session || !workspace) return;
    if (!pendingUrlFinishTimerRef.current) return;
    pendingUrlFinishTimerRef.current = false;
    if (workspace.activeTimer) {
      finishActiveTimerRef.current();
    }
  }, [hydrated, session, workspace]);

  // Multi-tab localStorage sync guard to prevent stale tab overwrites
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key === STORAGE_KEYS.locale) {
        setLocale(loadLocale());
      } else if (e.key === STORAGE_KEYS.night) {
        setNightPref(loadNightModePref());
      } else if (e.key === STORAGE_KEYS.session) {
        const nextSession = loadSession();
        sessionRef.current = nextSession;
        setSession(nextSession);
        setLastFamilySession(loadLastFamilySession());
        setSavedFamilies(loadSavedFamilies());
        setWorkspace(
          nextSession ? cloudStorage.loadWorkspace(nextSession.familyCode) : null
        );
      } else if (e.key === STORAGE_KEYS.lastFamilySession) {
        setLastFamilySession(loadLastFamilySession());
      } else if (e.key === STORAGE_KEYS.savedFamilies) {
        setSavedFamilies(loadSavedFamilies());
      } else if (
        session &&
        e.key ===
          STORAGE_KEYS.workspacePrefix + normalizeFamilyCode(session.familyCode)
      ) {
        setWorkspace(cloudStorage.loadWorkspace(session.familyCode));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [session]);

  const showToast = (msg: string, onUndo?: () => void) => {
    setToast({ msg, onUndo });
    const duration = onUndo ? 5000 : 2400;
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, duration);
  };

  const toggleLocale = () => {
    const next: Locale = locale === "zh" ? "en" : "zh";
    setLocale(next);
    saveLocale(next);
  };

  const cycleNightPref = () => {
    const next: NightModePref =
      nightPref === "auto" ? "on" : nightPref === "on" ? "off" : "auto";
    setNightPref(next);
    showToast(
      t(
        locale,
        next === "auto"
          ? "night.toastAuto"
          : next === "on"
          ? "night.toastOn"
          : "night.toastOff"
      )
    );
  };

  const handleEnter = (nextSession: CaregiverSession) => {
    saveSession(nextSession);
    sessionRef.current = nextSession;
    setSession(nextSession);
    setLastFamilySession(loadLastFamilySession());
    const ws = cloudStorage.loadWorkspace(nextSession.familyCode);
    setWorkspace(ws);
    syncSavedFamilyEntry(nextSession, ws.baby.name);
    const firstTime = isWorkspaceUnconfigured(ws);
    setNeedsProfileSetup(firstTime);
    setActiveTab(firstTime ? "family" : "now");
    setPendingCount(cloudStorage.getPendingCount?.(nextSession.familyCode) ?? 0);
  };

  const handleSwitchFamily = (
    nextSession: CaregiverSession,
    targetBabyName?: string
  ) => {
    cloudStorage.disconnectFamilyCloud?.();
    handleEnter(nextSession);
    setSwitcherOpen(false);
    const displayName =
      targetBabyName?.trim() || normalizeFamilyCode(nextSession.familyCode);
    showToast(t(locale, "switcher.switchedToast", { name: displayName }));
  };

  const handleRemoveSavedFamily = (familyCode: string) => {
    setSavedFamilies(removeSavedFamily(familyCode));
    showToast(t(locale, "switcher.removedToast"));
  };

  const updateWorkspace = (updater: (prev: FamilyWorkspace) => FamilyWorkspace) => {
    setWorkspace((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      cloudStorage.saveWorkspace(next);
      setPendingCount(cloudStorage.getPendingCount?.(next.familyCode) ?? 0);
      return next;
    });
  };

  const handleAddActivity = (event: ActivityEvent) => {
    const stamped: ActivityEvent = {
      ...event,
      updatedAt: event.updatedAt ?? getSyncedNowIso(),
    };
    updateWorkspace((prev) => ({
      ...prev,
      activities: [stamped, ...prev.activities].sort(
        (a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()
      ),
    }));
  };

  const handleUpdateActivity = (updated: ActivityEvent) => {
    if (!session) return;
    const nowIso = getSyncedNowIso();
    updateWorkspace((prev) => ({
      ...prev,
      activities: prev.activities
        .map((a) => {
          if (a.id !== updated.id) return a;
          const summary = buildActivityEditSummary(a, updated, locale);
          const entry = {
            editedAt: nowIso,
            editorName: session.caregiverName,
            editorRole: session.caregiverRole,
            summary,
          };
          return {
            ...updated,
            updatedAt: nowIso,
            deletedAt: undefined,
            editHistory: capEditHistory([entry, ...(a.editHistory ?? [])]),
          };
        })
        .sort(
          (a, b) =>
            new Date(b.startAt).getTime() - new Date(a.startAt).getTime()
        ),
    }));
  };

  const handleDeleteActivity = (id: string) => {
    const target = workspace?.activities.find(
      (a) => a.id === id && !a.deletedAt
    );
    if (!target) return;
    const deletedIso = getSyncedNowIso();
    updateWorkspace((prev) => ({
      ...prev,
      activities: prev.activities.map((a) =>
        a.id === id ? { ...a, deletedAt: deletedIso, updatedAt: deletedIso } : a
      ),
    }));
    showToast(t(locale, "common.deletedWithUndo"), () => {
      const restoredIso = getSyncedNowIso();
      updateWorkspace((prev) => ({
        ...prev,
        activities: prev.activities.map((a) =>
          a.id === id
            ? { ...a, deletedAt: undefined, updatedAt: restoredIso }
            : a
        ),
      }));
      setToast(null);
      showToast(t(locale, "common.restored"));
    });
  };

  const handleSetTimer = (timer: ActiveTimer | null) => {
    const nowIso = getSyncedNowIso();
    updateWorkspace((prev) => ({
      ...prev,
      activeTimer: timer,
      timerUpdatedAt: nowIso,
    }));
  };

  const handleFinishActiveTimer = () => {
    if (!session || !workspace?.activeTimer) return;
    const timer = workspace.activeTimer;
    const end = new Date();
    const startMs = new Date(timer.startedAt).getTime();
    if (Number.isNaN(startMs) || end.getTime() < startMs) {
      showToast(
        t(
          locale,
          timer.type === "breast"
            ? "log.invalidFeedTimeRange"
            : "log.invalidTimeRange"
        )
      );
      return;
    }
    const mins = Math.max(1, Math.round((end.getTime() - startMs) / 60_000));
    if (timer.type === "breast") {
      const side = timer.side ?? "both";
      handleAddActivity({
        id: generateActivityId(),
        type: "feeding",
        startAt: timer.startedAt,
        endAt: end.toISOString(),
        caregiverName: session.caregiverName,
        caregiverRole: session.caregiverRole,
        feeding: {
          method: "breast",
          side,
          durationMin: mins,
        },
      });
      handleSetTimer(null);
      showToast(
        `${t(locale, "log.savedToast")} · ${t(
          locale,
          `log.side.${side}` as TranslationKey
        )} · ${formatDurationMinutes(mins, locale)}`
      );
    } else {
      handleAddActivity({
        id: generateActivityId(),
        type: "sleep",
        startAt: timer.startedAt,
        endAt: end.toISOString(),
        caregiverName: session.caregiverName,
        caregiverRole: session.caregiverRole,
        sleep: {
          quality: "calm",
          location: "crib",
        },
      });
      handleSetTimer(null);
      showToast(
        `${t(locale, "log.savedToast")} · ${formatDurationMinutes(
          mins,
          locale
        )}`
      );
    }
  };

  finishActiveTimerRef.current = handleFinishActiveTimer;

  const handleUpdateBaby = (baby: BabyProfile) => {
    if (
      baby.feedingPreference === "formula" ||
      baby.feedingPreference === "bottle"
    ) {
      saveFeedModePreference("bottle");
    } else if (baby.feedingPreference === "breast") {
      saveFeedModePreference("breast");
    }
    const nowIso = getSyncedNowIso();
    updateWorkspace((prev) => ({ ...prev, baby, babyUpdatedAt: nowIso }));
    if (session) {
      syncSavedFamilyEntry(session, baby.name);
    }
    if (needsProfileSetup) {
      setNeedsProfileSetup(false);
      setActiveTab("now");
    }
  };

  const handleToggleSupplement = (key: SupplementKey) => {
    if (!session || !workspace) return;
    const todayKey = toLocalDateString(new Date());
    const nowIso = getSyncedNowIso();
    const currentItem = workspace.baby.supplementsByDate?.[todayKey]?.[key];
    const nextChecked = !currentItem?.checked;

    updateWorkspace((prev) => {
      const prevMap = prev.baby.supplementsByDate ?? {};
      const prevDay = prevMap[todayKey] ?? {};
      const nextMap = pruneSupplementsByDate({
        ...prevMap,
        [todayKey]: {
          ...prevDay,
          [key]: {
            checked: nextChecked,
            updatedAt: nowIso,
            caregiverName: session.caregiverName,
          },
        },
      });
      return {
        ...prev,
        baby: {
          ...prev.baby,
          ...(nextMap ? { supplementsByDate: nextMap } : {}),
        },
        babyUpdatedAt: nowIso,
      };
    });

    showToast(
      t(locale, nextChecked ? "supp.checkedToast" : "supp.uncheckedToast", {
        name: t(locale, `supp.${key}`),
      })
    );
  };

  const handleSaveHandoverNote = (text: string) => {
    if (!session) return;
    const nowIso = getSyncedNowIso();
    updateWorkspace((prev) => ({
      ...prev,
      handoverNote: text
        ? {
            text,
            updatedAt: nowIso,
            authorName: session.caregiverName,
            authorRole: session.caregiverRole,
          }
        : undefined,
      handoverUpdatedAt: nowIso,
    }));
    showToast(t(locale, "log.savedToast"));
  };

  const handleImportWorkspace = (imported: FamilyWorkspace) => {
    if (!session) return;
    const merged: FamilyWorkspace = {
      ...imported,
      familyCode: session.familyCode,
    };
    cloudStorage.saveWorkspace(merged);
    setWorkspace(merged);
    setPendingCount(cloudStorage.getPendingCount?.(merged.familyCode) ?? 0);
  };

  const handleResetDemo = () => {
    if (!session) return;
    const fresh = cloudStorage.resetDemoWorkspace(session.familyCode);
    setWorkspace(fresh);
    showToast(t(locale, "log.savedToast"));
  };

  const handleLogout = () => {
    cloudStorage.disconnectFamilyCloud?.();
    saveSession(null);
    sessionRef.current = null;
    setSession(null);
    setWorkspace(null);
    setActiveTab("now");
    setNeedsProfileSetup(false);
    setLastFamilySession(loadLastFamilySession());
    setPendingCount(0);
    setSyncError(null);
  };

  const handleConnectCloud = async (
    pin: string
  ): Promise<{ ok: boolean; error?: SyncErrorCode }> => {
    if (!session) return { ok: false, error: "unauthorized" };
    const nextSession: CaregiverSession = {
      ...session,
      familyPin: pin.trim(),
    };
    const res = (await cloudStorage.connectFamilyCloud?.(nextSession)) ?? {
      ok: true,
    };
    if (res.ok) {
      saveSession(nextSession);
      sessionRef.current = nextSession;
      setSession(nextSession);
      setLastFamilySession(loadLastFamilySession());
      syncSavedFamilyEntry(nextSession, workspace?.baby.name);
    }
    setSyncStatus(cloudStorage.getSyncStatus());
    setSyncError(cloudStorage.getLastSyncError?.() ?? null);
    setPendingCount(cloudStorage.getPendingCount?.(session.familyCode) ?? 0);
    return res;
  };

  const handleChangeCloudPin = async (
    newPin: string
  ): Promise<{ ok: boolean; error?: SyncErrorCode }> => {
    if (!session) return { ok: false, error: "unauthorized" };
    const trimmed = newPin.trim();
    const res = (await cloudStorage.changeFamilyPin?.(session, trimmed)) ?? {
      ok: false,
      error: "unauthorized" as SyncErrorCode,
    };
    if (res.ok) {
      const nextSession: CaregiverSession = {
        ...session,
        familyPin: trimmed,
      };
      saveSession(nextSession);
      sessionRef.current = nextSession;
      setSession(nextSession);
      setLastFamilySession(loadLastFamilySession());
      syncSavedFamilyEntry(nextSession, workspace?.baby.name);
    }
    setSyncStatus(cloudStorage.getSyncStatus());
    setSyncError(cloudStorage.getLastSyncError?.() ?? null);
    setPendingCount(cloudStorage.getPendingCount?.(session.familyCode) ?? 0);
    return res;
  };

  const handleDisconnectCloud = () => {
    if (!session) return;
    cloudStorage.disconnectFamilyCloud?.();
    const nextSession: CaregiverSession = {
      familyCode: session.familyCode,
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
    };
    saveSession(nextSession);
    sessionRef.current = nextSession;
    setSession(nextSession);
    setLastFamilySession(loadLastFamilySession());
    syncSavedFamilyEntry(nextSession, workspace?.baby.name);
    setSyncStatus(cloudStorage.getSyncStatus());
    setSyncError(null);
    setPendingCount(0);
    showToast(t(locale, "sync.disconnectedToast"));
  };

  const handleSyncNow = async () => {
    if (!session) return;
    const next = await cloudStorage.syncNow?.(session.familyCode);
    setPendingCount(cloudStorage.getPendingCount?.(session.familyCode) ?? 0);
    if (next === "synced") {
      showToast(t(locale, "sync.syncedToast"));
    }
  };

  const activeActivities = useMemo(
    () => (workspace ? getActiveActivities(workspace.activities) : []),
    [workspace]
  );

  const nextFeed = useMemo(
    () =>
      workspace
        ? predictNextFeeding(workspace.baby, activeActivities, now)
        : null,
    [workspace, activeActivities, now]
  );

  const nextDiaper = useMemo(
    () =>
      workspace
        ? predictNextDiaper(workspace.baby, activeActivities, now)
        : null,
    [workspace, activeActivities, now]
  );

  const nextNap = useMemo(
    () =>
      workspace
        ? predictNextNap(
            workspace.baby,
            activeActivities,
            workspace.activeTimer,
            now
          )
        : null,
    [workspace, activeActivities, now]
  );

  const healthSummary = useMemo(
    () =>
      workspace
        ? computeHealthSummary(
            workspace.baby,
            activeActivities,
            now,
            healthRange
          )
        : null,
    [workspace, activeActivities, now, healthRange]
  );

  if (!hydrated) {
    return <div className="min-h-screen bg-bg" />;
  }

  if (!session || !workspace || !healthSummary) {
    return (
      <>
        <OnboardingGate
          locale={locale}
          nightMode={nightMode}
          nightPref={nightPref}
          initialCode={urlCode}
          onToggleLocale={toggleLocale}
          onToggleNight={cycleNightPref}
          onEnter={handleEnter}
        />
        {toast && (
          <div className="no-print fixed bottom-8 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full text-xs font-semibold shadow-lg bg-ink text-bg whitespace-nowrap">
            {toast.msg}
          </div>
        )}
      </>
    );
  }

  const ageLabel =
    healthSummary.ageMonths > 0
      ? t(locale, "age.monthsDays", {
          m: healthSummary.ageMonths,
          d: healthSummary.ageDays % 30,
        })
      : t(locale, "age.days", { d: healthSummary.ageDays });

  return (
    <div className="min-h-screen max-w-md mx-auto flex flex-col relative">
      {/* Compact Brand Header (scrolls naturally above sticky bar) */}
      <BrandHeader variant="compact" locale={locale} nightMode={nightMode} />

      {/* Sticky Header */}
      <header
        className="no-print sticky top-0 z-20 px-4 py-3 border-b border-border flex items-center justify-between gap-2 backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg) 90%, transparent)",
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-bold text-base truncate">
              {workspace.baby.name}
            </span>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg tabular-nums shrink-0 bg-surface-muted text-ink-muted">
              {ageLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("family")}
            title={t(locale, "header.switchCaregiver")}
            className="text-[11px] mt-0.5 truncate text-left underline decoration-dotted underline-offset-2 text-ink-muted hover:text-feed transition-colors"
          >
            {session.caregiverName} ({t(locale, `role.${session.caregiverRole}`)}) ·{" "}
            <span className="tabular-nums">{workspace.familyCode}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isSupabaseConfigured() &&
            !isDemoCode(workspace.familyCode) &&
            (Boolean(session.familyPin) || syncStatus === "offline") && (
              <button
                type="button"
                onClick={() =>
                  activeTab === "family" && session.familyPin
                    ? void handleSyncNow()
                    : setActiveTab("family")
                }
                aria-label={`${t(locale, "a11y.syncStatus")}: ${t(
                  locale,
                  `sync.status.${syncStatus}`
                )}`}
                title={t(locale, `sync.status.${syncStatus}`)}
                className={`px-2 py-2 rounded-xl border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                  syncStatus === "error"
                    ? "border-caution bg-caution-soft text-caution"
                    : syncStatus === "synced"
                    ? "border-border bg-surface text-feed"
                    : "border-border bg-surface text-ink-muted"
                }`}
              >
                {syncStatus === "syncing" ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : syncStatus === "offline" ? (
                  <CloudOff className="w-3.5 h-3.5" />
                ) : syncStatus === "error" ? (
                  <AlertCircle className="w-3.5 h-3.5" />
                ) : (
                  <Cloud className="w-3.5 h-3.5" />
                )}
                {pendingCount > 0 && (
                  <span className="tabular-nums">{pendingCount}</span>
                )}
              </button>
            )}
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            aria-label={t(locale, "switcher.openBtn")}
            title={t(locale, "switcher.openBtn")}
            className="p-2 rounded-xl border border-border bg-surface text-ink hover:text-feed transition-colors"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={cycleNightPref}
            aria-label={
              nightPref === "auto"
                ? t(locale, "night.auto")
                : nightPref === "on"
                ? t(locale, "night.on")
                : t(locale, "night.off")
            }
            title={
              nightPref === "auto"
                ? t(locale, "night.auto")
                : nightPref === "on"
                ? t(locale, "night.on")
                : t(locale, "night.off")
            }
            className="relative p-2 rounded-xl border border-border bg-surface text-ink"
          >
            {nightMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {nightPref === "auto" && (
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-feed text-white text-[9px] font-bold flex items-center justify-center leading-none">
                A
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t(locale, "a11y.toggleLanguage")}
            title={t(locale, "a11y.toggleLanguage")}
            className="px-2.5 py-2 rounded-xl border border-border bg-surface text-ink text-xs font-medium flex items-center gap-1"
          >
            <Languages className="w-3.5 h-3.5" />
            {locale === "zh" ? "EN" : "中"}
          </button>
        </div>
      </header>

      {/* Demo Mode Quick Exit Banner (hidden in real family workspaces & print) */}
      {isDemoCode(workspace.familyCode) && (
        <div className="no-print px-4 py-2 border-b border-border bg-feed-soft flex items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 text-ink-muted truncate">
            <Sparkles className="w-3.5 h-3.5 text-feed shrink-0" />
            <span className="truncate">{t(locale, "demo.bannerText")}</span>
          </span>
          {lastFamilySession ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleEnter(lastFamilySession)}
                className="font-semibold text-feed hover:underline underline-offset-2 tabular-nums"
              >
                {t(locale, "demo.backToMyFamily", {
                  code: lastFamilySession.familyCode,
                })}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="text-[11px] font-medium text-ink-muted hover:text-ink underline decoration-dotted underline-offset-2"
              >
                {t(locale, "demo.backToHomeShort")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleLogout}
              className="font-semibold text-feed shrink-0 hover:underline underline-offset-2"
            >
              {t(locale, "demo.exitToHome")}
            </button>
          )}
        </div>
      )}

      {/* Main View */}
      <main className="flex-1 px-4 pt-4 pb-24">
        {activeTab === "now" && (
          <NowTab
            locale={locale}
            session={session}
            activities={activeActivities}
            handoverNote={workspace.handoverNote}
            nextFeed={nextFeed}
            nextDiaper={nextDiaper}
            nextNap={nextNap}
            lastBreastSide={healthSummary.lastBreastSide}
            feedingPreference={workspace.baby.feedingPreference}
            activeTimer={workspace.activeTimer}
            todaySupplements={
              workspace.baby.supplementsByDate?.[toLocalDateString(now)]
            }
            onAddActivity={handleAddActivity}
            onSetTimer={handleSetTimer}
            onSaveHandoverNote={handleSaveHandoverNote}
            onToggleSupplement={handleToggleSupplement}
            onToast={showToast}
          />
        )}

        {activeTab === "timeline" && (
          <TimelineTab
            locale={locale}
            activities={activeActivities}
            activeTimer={workspace.activeTimer}
            onUpdate={handleUpdateActivity}
            onDelete={handleDeleteActivity}
            onFinishActiveTimer={handleFinishActiveTimer}
            onGoToActiveTimer={() => setActiveTab("now")}
            onToast={showToast}
          />
        )}

        {activeTab === "health" && (
          <HealthTab
            locale={locale}
            baby={workspace.baby}
            summary={healthSummary}
            range={healthRange}
            onChangeRange={setHealthRange}
            onUpdateBaby={handleUpdateBaby}
            onToast={showToast}
          />
        )}

        {activeTab === "family" && (
          <FamilyTab
            locale={locale}
            session={session}
            workspace={workspace}
            summary={healthSummary}
            isFirstTimeSetup={needsProfileSetup}
            syncStatus={syncStatus}
            syncError={syncError}
            pendingCount={pendingCount}
            onSyncNow={() => void handleSyncNow()}
            onConnectCloud={handleConnectCloud}
            onChangeCloudPin={handleChangeCloudPin}
            onDisconnectCloud={handleDisconnectCloud}
            onUpdateSession={(s) => {
              saveSession(s);
              sessionRef.current = s;
              setSession(s);
              setLastFamilySession(loadLastFamilySession());
              syncSavedFamilyEntry(s, workspace.baby.name);
            }}
            onUpdateBaby={handleUpdateBaby}
            onImportWorkspace={handleImportWorkspace}
            onResetDemo={handleResetDemo}
            onLogout={handleLogout}
            onToast={showToast}
          />
        )}

        <BrandFooter locale={locale} className="mt-6" />
      </main>

      <FamilySwitcherModal
        open={switcherOpen}
        locale={locale}
        currentFamilyCode={workspace.familyCode}
        savedFamilies={savedFamilies}
        onClose={() => setSwitcherOpen(false)}
        onSwitchFamily={handleSwitchFamily}
        onRemoveFamily={handleRemoveSavedFamily}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="no-print fixed bottom-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full text-xs font-semibold shadow-lg flex items-center gap-3 bg-ink text-bg">
          <span>{toast.msg}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={toast.onUndo}
              className="px-2 py-0.5 rounded-full bg-feed text-white text-[11px] font-bold"
            >
              {t(locale, "common.undo")}
            </button>
          )}
        </div>
      )}

      {/* Bottom Tab Bar */}
      <nav
        className="no-print fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-30 border-t border-border px-2 py-2 grid grid-cols-4 backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--surface) 94%, transparent)",
        }}
      >
        {(
          [
            { id: "now", icon: Activity },
            { id: "timeline", icon: Clock },
            { id: "health", icon: HeartPulse },
            { id: "family", icon: Users },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center gap-1 py-1 rounded-xl transition-colors ${
                active ? "text-feed" : "text-ink-muted"
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.8} />
              <span className="text-[11px] font-medium">
                {t(locale, `nav.${tab.id}`)}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
