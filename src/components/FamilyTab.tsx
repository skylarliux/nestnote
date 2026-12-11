"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  Check,
  ChevronDown,
  ClipboardCopy,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FileUp,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { getActiveActivities, getLatestActivities } from "@/core/activity";
import { ROLES } from "@/core/constants";
import { t } from "@/core/i18n";
import {
  dismissPwaGuide,
  getLockNotifyPermission,
  getPwaInstallEnvironment,
  isLockScreenNotificationSupported,
  isPwaGuideDismissed,
  isStandaloneMode,
  loadLockNotifyPref,
  requestLockNotifyPermission,
  resetPwaGuideDismissed,
  saveLockNotifyPref,
  subscribeInstallPrompt,
  syncActiveTimerNotification,
  triggerInstallPrompt,
} from "@/core/pwa";
import {
  backupWorkspaceLocally,
  decodeSyncSnapshotAsync,
  encodeSyncSnapshotAsync,
  exportWorkspaceToJson,
  isDemoCode,
  isValidFamilyPin,
  mergeWorkspacesById,
  parseWorkspaceBackupJson,
  previewMergeWorkspace,
  upsertGrowthLogForDate,
} from "@/core/storage";
import { isSupabaseConfigured } from "@/core/supabaseSync";
import { formatClock, toLocalDateString } from "@/core/time";
import type {
  BabyProfile,
  CaregiverSession,
  FamilyWorkspace,
  FeedingMethod,
  HealthSummary,
  Locale,
  PwaInstallEnv,
  SnapshotMergePreview,
  SyncErrorCode,
  SyncStatus,
} from "@/core/types";

interface FamilyTabProps {
  locale: Locale;
  session: CaregiverSession;
  workspace: FamilyWorkspace;
  summary: HealthSummary;
  isFirstTimeSetup?: boolean;
  syncStatus?: SyncStatus;
  syncError?: SyncErrorCode;
  pendingCount?: number;
  onSyncNow?: () => void;
  onConnectCloud?: (pin: string) => Promise<{ ok: boolean; error?: SyncErrorCode }>;
  onChangeCloudPin?: (
    newPin: string
  ) => Promise<{ ok: boolean; error?: SyncErrorCode }>;
  onDisconnectCloud?: () => void;
  onUpdateSession: (s: CaregiverSession) => void;
  onUpdateBaby: (b: BabyProfile) => void;
  onImportWorkspace: (ws: FamilyWorkspace) => void;
  onResetDemo: () => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

export function FamilyTab({
  locale,
  session,
  workspace,
  summary,
  isFirstTimeSetup = false,
  syncStatus = "local",
  syncError = null,
  pendingCount = 0,
  onSyncNow,
  onConnectCloud,
  onChangeCloudPin,
  onDisconnectCloud,
  onUpdateSession,
  onUpdateBaby,
  onImportWorkspace,
  onResetDemo,
  onLogout,
  onToast,
}: FamilyTabProps) {
  const [caregiverNameDraft, setCaregiverNameDraft] = useState(
    session.caregiverName
  );
  const [babyName, setBabyName] = useState(workspace.baby.name);
  const [birthDate, setBirthDate] = useState(workspace.baby.birthDate);
  const [weightKg, setWeightKg] = useState(
    workspace.baby.weightKg ? String(workspace.baby.weightKg) : ""
  );
  const [feedingPreference, setFeedingPreference] = useState<FeedingMethod>(
    workspace.baby.feedingPreference
  );
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);
  const [importText, setImportText] = useState("");
  const [mergePreview, setMergePreview] = useState<SnapshotMergePreview | null>(
    null
  );
  const [adoptProfile, setAdoptProfile] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pinDraft, setPinDraft] = useState("");
  const [showPinInput, setShowPinInput] = useState(false);
  const [showSavedPin, setShowSavedPin] = useState(false);
  const [pinValidationError, setPinValidationError] = useState<string | null>(null);
  const [editingPin, setEditingPin] = useState(false);
  const [connectingCloud, setConnectingCloud] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cloudConfigured = isSupabaseConfigured();

  // PWA install guide state (always re-openable via lightweight bottom entry)
  const [pwaEnv, setPwaEnv] = useState<PwaInstallEnv>("desktop-other");
  const [pwaDismissed, setPwaDismissed] = useState(true);
  const [lockNotifySupported, setLockNotifySupported] = useState(false);
  const [lockNotifyEnabled, setLockNotifyEnabled] = useState(false);
  const [lockNotifyPerm, setLockNotifyPerm] = useState<
    NotificationPermission | "unsupported"
  >("unsupported");

  useEffect(() => {
    const supported = isLockScreenNotificationSupported();
    setLockNotifySupported(supported);
    if (supported) {
      const perm = getLockNotifyPermission();
      setLockNotifyPerm(perm);
      setLockNotifyEnabled(loadLockNotifyPref() && perm === "granted");
    }
  }, []);

  const handleToggleLockNotify = async () => {
    if (!lockNotifySupported) return;
    if (lockNotifyEnabled) {
      saveLockNotifyPref(false);
      setLockNotifyEnabled(false);
      await syncActiveTimerNotification(null, locale, workspace.baby.name);
      onToast(t(locale, "notify.lockDisabledToast"));
      return;
    }
    const perm =
      getLockNotifyPermission() === "granted"
        ? "granted"
        : await requestLockNotifyPermission();
    setLockNotifyPerm(perm);
    if (perm === "granted") {
      saveLockNotifyPref(true);
      setLockNotifyEnabled(true);
      await syncActiveTimerNotification(
        workspace.activeTimer,
        locale,
        workspace.baby.name
      );
      onToast(t(locale, "notify.lockEnabledToast"));
    } else {
      saveLockNotifyPref(false);
      setLockNotifyEnabled(false);
      onToast(t(locale, "notify.lockDeniedToast"));
    }
  };
  const [pwaExpandedManually, setPwaExpandedManually] = useState(false);
  const [highlightReinstallSteps, setHighlightReinstallSteps] = useState(false);

  useEffect(() => {
    const env = getPwaInstallEnvironment();
    setPwaEnv(env);
    if (isStandaloneMode() || isPwaGuideDismissed()) {
      setPwaDismissed(true);
      return;
    }
    setPwaDismissed(false);
    return subscribeInstallPrompt(() => {
      const nextEnv = getPwaInstallEnvironment();
      setPwaEnv(nextEnv);
      if (nextEnv === "standalone") {
        setPwaDismissed(true);
      }
    });
  }, []);

  useEffect(() => {
    setCaregiverNameDraft(session.caregiverName);
  }, [session.caregiverName]);

  useEffect(() => {
    setBabyName(workspace.baby.name);
    setBirthDate(workspace.baby.birthDate);
    setWeightKg(workspace.baby.weightKg ? String(workspace.baby.weightKg) : "");
    setFeedingPreference(workspace.baby.feedingPreference);
  }, [workspace.baby]);

  const isDemo = isDemoCode(workspace.familyCode);

  const activeActivities = useMemo(
    () => getActiveActivities(workspace.activities),
    [workspace.activities]
  );

  const latest = useMemo(
    () => getLatestActivities(activeActivities),
    [activeActivities]
  );

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onToast(t(locale, "family.copied"));
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onToast(text.slice(0, 40));
    }
  };

  const buildHandoverReport = () => {
    const lastFeedText = latest.feed
      ? latest.feed.feeding?.method === "breast"
        ? `${formatClock(latest.feed.startAt)} ${t(locale, "log.breast")}·${t(
            locale,
            `log.side.${latest.feed.feeding.side ?? "both"}`
          )}${
            latest.feed.feeding.durationMin
              ? ` ${latest.feed.feeding.durationMin}m`
              : ""
          }`
        : `${formatClock(latest.feed.startAt)} ${
            latest.feed.feeding?.amountMl ?? 0
          }ml`
      : t(locale, "now.noneYet");

    const lastDiaperText = latest.diaper?.diaper
      ? `${formatClock(latest.diaper.startAt)} ${t(
          locale,
          `log.diaper.${latest.diaper.diaper.kind}`
        )}`
      : t(locale, "now.noneYet");

    const sleepText =
      workspace.activeTimer?.type === "sleep"
        ? t(locale, "now.sleepingSince", {
            time: formatClock(workspace.activeTimer.startedAt),
          })
        : latest.sleep?.endAt
        ? t(locale, "now.awakeSince", { time: formatClock(latest.sleep.endAt) })
        : t(locale, "now.noneYet");

    const todaySupp =
      workspace.baby.supplementsByDate?.[toLocalDateString(new Date())];
    const checkedSupplements = (["d3", "ad", "probiotics"] as const)
      .map((key) => ({ key, item: todaySupp?.[key] }))
      .filter((entry): entry is { key: "d3" | "ad" | "probiotics"; item: NonNullable<typeof entry.item> } =>
        Boolean(entry.item?.checked)
      );

    if (locale === "zh") {
      const lines = [
        `【${workspace.baby.name} 交接摘要 · ${workspace.familyCode}】`,
        `交接人：${session.caregiverName}（${t(
          locale,
          `role.${session.caregiverRole}`
        )}）`,
        `• 最近喂奶：${lastFeedText}`,
        `• 最近排便：${lastDiaperText}`,
        `• 睡眠状态：${sleepText}`,
      ];
      if (checkedSupplements.length > 0) {
        const suppSummary = checkedSupplements
          .map(
            ({ key, item }) =>
              `${t("zh", `supp.${key}`)}（${formatClock(item.updatedAt)} ${item.caregiverName}）`
          )
          .join("、");
        lines.push(`• 今日补剂：已喂 ${suppSummary}`);
      }
      if (workspace.handoverNote?.text) {
        lines.push(
          `• 交接留言：${workspace.handoverNote.text}（${workspace.handoverNote.authorName}）`
        );
      }
      lines.push(
        `近24小时汇总：喂养 ${summary.last24h.feedingCount} 次（瓶喂 ${
          summary.last24h.totalMilkMl
        }ml${
          summary.last24h.breastMinutes > 0
            ? `，亲喂 ${summary.last24h.breastMinutes}m`
            : ""
        }）｜湿尿布 ${summary.last24h.wetDiapers} 片、大便 ${
          summary.last24h.dirtyDiapers
        } 次｜累计睡眠 ${summary.last24h.sleepHours}h`
      );
      return lines.join("\n");
    }

    const lines = [
      `[${workspace.baby.name} Shift Handover · ${workspace.familyCode}]`,
      `By: ${session.caregiverName} (${t(
        locale,
        `role.${session.caregiverRole}`
      )})`,
      `• Last feed: ${lastFeedText}`,
      `• Last diaper: ${lastDiaperText}`,
      `• Sleep: ${sleepText}`,
    ];
    if (checkedSupplements.length > 0) {
      const suppSummary = checkedSupplements
        .map(
          ({ key, item }) =>
            `${t("en", `supp.${key}`)} (${formatClock(item.updatedAt)} ${item.caregiverName})`
        )
        .join(", ");
      lines.push(`• Supplements today: ${suppSummary}`);
    }
    if (workspace.handoverNote?.text) {
      lines.push(
        `• Note: ${workspace.handoverNote.text} (${workspace.handoverNote.authorName})`
      );
    }
    lines.push(
      `Last 24h: ${summary.last24h.feedingCount} feeds (${
        summary.last24h.totalMilkMl
      }ml${
        summary.last24h.breastMinutes > 0
          ? `, ${summary.last24h.breastMinutes}m breast`
          : ""
      }) | ${summary.last24h.wetDiapers} wet, ${
        summary.last24h.dirtyDiapers
      } dirty | ${summary.last24h.sleepHours}h sleep`
    );
    return lines.join("\n");
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedWeight = weightKg ? Number(weightKg) : undefined;
    const validWeight =
      parsedWeight !== undefined &&
      Number.isFinite(parsedWeight) &&
      parsedWeight > 0
        ? Math.round(parsedWeight * 100) / 100
        : undefined;

    let nextGrowthLogs = workspace.baby.growthLogs;
    if (
      validWeight !== undefined &&
      validWeight !== workspace.baby.weightKg
    ) {
      nextGrowthLogs = upsertGrowthLogForDate(
        workspace.baby.growthLogs,
        toLocalDateString(new Date()),
        validWeight
      );
    }

    onUpdateBaby({
      ...workspace.baby,
      name: babyName.trim() || workspace.baby.name,
      birthDate,
      weightKg: validWeight,
      feedingPreference,
      ...(nextGrowthLogs ? { growthLogs: nextGrowthLogs } : {}),
    });
    onToast(t(locale, "log.savedToast"));
  };

  const isProfileDirty =
    babyName.trim() !== workspace.baby.name ||
    birthDate !== workspace.baby.birthDate ||
    (weightKg ? Number(weightKg) : undefined) !== workspace.baby.weightKg ||
    feedingPreference !== workspace.baby.feedingPreference;

  const handleCopySnapshot = async () => {
    const snapshot = await encodeSyncSnapshotAsync(workspace);
    await copyText("sync", snapshot);
  };

  const handleExportBackupFile = async () => {
    const json = exportWorkspaceToJson(workspace);
    const dateStr = toLocalDateString(new Date());
    const filename = `nestnote-${workspace.familyCode}-${dateStr}.json`;

    try {
      const file = new File([json], filename, { type: "application/json" });
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        navigator.canShare?.({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        onToast(t(locale, "family.exportFileShared"));
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      // Fall through to browser download
    }

    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast(t(locale, "family.exportFileDownloaded"));
  };

  const handleImportBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed =
        parseWorkspaceBackupJson(text) ??
        (await decodeSyncSnapshotAsync(text));
      if (!parsed) {
        onToast(t(locale, "family.fileImportFail"));
        return;
      }
      const preview = previewMergeWorkspace(workspace, parsed);
      setMergePreview(preview);
      setAdoptProfile(activeActivities.length === 0);
    } catch {
      onToast(t(locale, "family.fileImportFail"));
    }
  };

  const handlePreviewImport = async () => {
    const decoded = await decodeSyncSnapshotAsync(importText);
    if (!decoded) {
      onToast(t(locale, "family.importFail"));
      return;
    }
    const preview = previewMergeWorkspace(workspace, decoded);
    setMergePreview(preview);
    setAdoptProfile(activeActivities.length === 0);
  };

  const handleConfirmMerge = () => {
    if (!mergePreview) return;
    backupWorkspaceLocally(workspace);
    const merged = mergeWorkspacesById(
      workspace,
      mergePreview.incomingWorkspace,
      {
        adoptBabyProfile: adoptProfile,
        adoptActiveTimer: !workspace.activeTimer,
      }
    );
    onImportWorkspace(merged);
    const added = mergePreview.newActivityCount;
    const updated = mergePreview.updatedCount;
    setMergePreview(null);
    setImportText("");
    onToast(
      updated > 0
        ? t(locale, "family.importSuccessWithUpdates", { added, updated })
        : t(locale, "family.importSuccess", { added })
    );
  };

  const handleInstallPwa = async () => {
    const outcome = await triggerInstallPrompt();
    if (outcome === "accepted") {
      setPwaEnv("standalone");
      setPwaDismissed(true);
      setPwaExpandedManually(false);
      setHighlightReinstallSteps(false);
      onToast(t(locale, "pwa.installedToast"));
    } else if (outcome === "unavailable") {
      setHighlightReinstallSteps(true);
      onToast(t(locale, "pwa.reinstallManualToast"));
    }
  };

  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?code=${encodeURIComponent(
          workspace.familyCode
        )}`
      : `/?code=${workspace.familyCode}`;

  const isChangingConnectedPin =
    Boolean(session.familyPin) && syncError !== "invalid_pin" && editingPin;

  const handleConnectPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinDraft.trim();
    if (!trimmed) return;
    if (!isValidFamilyPin(trimmed)) {
      setPinValidationError(t(locale, "sync.error.weak_pin"));
      return;
    }
    setPinValidationError(null);
    setConnectingCloud(true);
    if (isChangingConnectedPin) {
      if (!onChangeCloudPin) {
        setConnectingCloud(false);
        return;
      }
      const res = await onChangeCloudPin(trimmed);
      setConnectingCloud(false);
      if (res.ok) {
        setPinDraft("");
        setShowPinInput(false);
        setEditingPin(false);
        onToast(t(locale, "sync.pinUpdatedToast"));
      }
      return;
    }
    if (!onConnectCloud) {
      setConnectingCloud(false);
      return;
    }
    const res = await onConnectCloud(trimmed);
    setConnectingCloud(false);
    if (res.ok) {
      setPinDraft("");
      setShowPinInput(false);
      setEditingPin(false);
      onToast(t(locale, "sync.connectedToast"));
    }
  };

  const showPinForm =
    !session.familyPin || syncError === "invalid_pin" || editingPin;
  const isCloudActive =
    cloudConfigured &&
    !isDemo &&
    Boolean(session.familyPin) &&
    syncError !== "invalid_pin";

  const showFullPwaCard =
    pwaExpandedManually ||
    (!pwaDismissed && pwaEnv !== "standalone" && pwaEnv !== "desktop-other");

  return (
    <div className="space-y-4 pb-6">
      {/* First-Time Baby Profile Setup Welcome Banner */}
      {isFirstTimeSetup && (
        <div className="rounded-2xl p-3.5 border border-feed bg-feed-soft flex items-start gap-2.5">
          <Sparkles className="w-4 h-4 text-feed shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-bold text-feed">
              {t(locale, "family.setupBannerTitle")}
            </div>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              {t(locale, "family.setupBannerDesc")}
            </p>
          </div>
        </div>
      )}

      {/* Section Header: Family, Baby & Caregiver */}
      <div className="text-[11px] font-semibold tracking-wide text-ink-muted px-1">
        {t(locale, "family.sectionProfile")}
      </div>

      {/* 1. Baby Profile Editor (Top of Family Profile tab for easy setup & editing) */}
      <form
        onSubmit={handleSaveProfile}
        className={`rounded-3xl p-4 border bg-surface space-y-3 ${
          isFirstTimeSetup ? "border-feed" : "border-border"
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="text-sm font-bold">
            {t(locale, "family.babyProfile")}
          </div>
          {isProfileDirty && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-diaper-soft text-diaper">
              {t(locale, "family.unsavedHint")}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] text-ink-muted">
              {t(locale, "family.babyName")}
            </label>
            <input
              type="text"
              value={babyName}
              onChange={(e) => setBabyName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-xs outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-ink-muted">
              {t(locale, "family.weight")}
            </label>
            <input
              type="number"
              step="0.1"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-xs tabular-nums outline-none"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-[11px] text-ink-muted">
            {t(locale, "family.birthDate")}
          </label>
          <input
            type="date"
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-xs tabular-nums outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[11px] text-ink-muted">
            {t(locale, "family.feedingPreference")}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["breast", "formula", "mixed"] as const).map((pref) => {
              const active = feedingPreference === pref;
              const showFullPwaCard =
    pwaExpandedManually ||
    (!pwaDismissed && pwaEnv !== "standalone" && pwaEnv !== "desktop-other");

  return (
                <button
                  key={pref}
                  type="button"
                  onClick={() => setFeedingPreference(pref)}
                  className={`py-2 rounded-xl text-xs font-medium border ${
                    active
                      ? "bg-feed border-feed text-white"
                      : "bg-bg border-border text-ink"
                  }`}
                >
                  {t(locale, `log.${pref}`)}
                </button>
              );
            })}
          </div>
        </div>
        {isDemo && confirmResetDemo && (
          <div className="rounded-xl p-2.5 border border-caution bg-caution-soft text-[11px] text-caution leading-relaxed">
            {t(locale, "family.resetDemoConfirm")}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          {isDemo ? (
            confirmResetDemo ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onResetDemo();
                    setConfirmResetDemo(false);
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-caution text-white"
                >
                  {t(locale, "family.confirmResetBtn")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetDemo(false)}
                  className="px-2 py-1.5 rounded-xl text-xs font-medium text-ink-muted"
                >
                  {t(locale, "log.cancel")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetDemo(true)}
                className="text-xs font-medium flex items-center gap-1 text-ink-muted"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t(locale, "family.resetDemo")}
              </button>
            )
          ) : (
            <span />
          )}
          <button
            type="submit"
            className={`px-4 py-2 rounded-xl text-xs font-semibold bg-feed text-white ${
              isFirstTimeSetup ? "w-full py-3 text-sm" : ""
            }`}
          >
            {t(
              locale,
              isFirstTimeSetup ? "family.saveAndStart" : "family.saveProfile"
            )}
          </button>
        </div>
      </form>

      {/* 2. Switch Caregiver Role & Display Name */}
      <section className="rounded-2xl p-4 border border-border bg-surface space-y-3">
        <div className="text-xs font-semibold">
          {t(locale, "family.switchRole")}
        </div>
        <div className="flex flex-wrap gap-2">
          {ROLES.map((r) => {
            const active = session.caregiverRole === r;
            const showFullPwaCard =
    pwaExpandedManually ||
    (!pwaDismissed && pwaEnv !== "standalone" && pwaEnv !== "desktop-other");

  return (
              <button
                key={r}
                type="button"
                onClick={() => {
                  const defaultNames = new Set<string>([
                    "妈妈",
                    "李阿姨",
                    "Nurse Li",
                    ...ROLES.flatMap((role) => [
                      t("zh", `role.${role}`),
                      t("en", `role.${role}`),
                    ]),
                  ]);
                  const trimmed = caregiverNameDraft.trim();
                  const nextName =
                    !trimmed || defaultNames.has(trimmed)
                      ? r === "nanny" && locale === "zh"
                        ? "李阿姨"
                        : t(locale, `role.${r}`)
                      : trimmed;
                  setCaregiverNameDraft(nextName);
                  onUpdateSession({
                    ...session,
                    caregiverRole: r,
                    caregiverName: nextName,
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                  active
                    ? "bg-feed border-feed text-white"
                    : "bg-bg border-border text-ink"
                }`}
              >
                {t(locale, `role.${r}`)}
              </button>
            );
          })}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const nextName =
              caregiverNameDraft.trim() ||
              t(locale, `role.${session.caregiverRole}`);
            setCaregiverNameDraft(nextName);
            onUpdateSession({ ...session, caregiverName: nextName });
            onToast(t(locale, "family.caregiverSaved"));
          }}
          className="flex items-center gap-2 pt-1"
        >
          <input
            type="text"
            value={caregiverNameDraft}
            onChange={(e) => setCaregiverNameDraft(e.target.value)}
            placeholder={t(locale, "family.caregiverNamePlaceholder")}
            aria-label={t(locale, "family.caregiverName")}
            className="flex-1 px-3 py-2 rounded-xl border border-border bg-bg text-ink text-xs outline-none min-w-0"
          />
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 bg-feed text-white"
          >
            {t(locale, "family.saveCaregiver")}
          </button>
        </form>
      </section>

      {/* 3. Local Family Profile Code Card */}
      <section className="rounded-2xl p-4 border border-border bg-surface space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium flex items-center gap-1.5 text-feed">
            <KeyRound className="w-3.5 h-3.5" />
            {t(locale, "family.codeCard")}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="text-xs font-medium flex items-center gap-1 text-ink-muted"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t(locale, "family.logout")}
          </button>
        </div>

        <div className="text-2xl font-bold tracking-widest tabular-nums">
          {workspace.familyCode}
        </div>
        <p className="text-[11px] leading-relaxed text-ink-muted">
          {t(locale, isCloudActive ? "family.codeHintCloud" : "family.codeHint")}
        </p>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => copyText("code", workspace.familyCode)}
            className="py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border border-border bg-bg text-ink"
          >
            {copiedId === "code" ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <ClipboardCopy className="w-3.5 h-3.5" />
            )}
            {t(locale, "family.copyCode")}
          </button>
          <button
            type="button"
            onClick={() => copyText("link", inviteUrl)}
            className="py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border border-border bg-bg text-ink"
          >
            {copiedId === "link" ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            {t(locale, "family.copyLink")}
          </button>
        </div>
      </section>

      {/* Section Header: Handover Sharing & Sync */}
      <div className="text-[11px] font-semibold tracking-wide text-ink-muted px-1 pt-2">
        {t(locale, "family.sectionShareSync")}
      </div>

      {/* 4. Shift Handover Summary */}
      <section className="rounded-3xl p-4 border border-border bg-surface space-y-3">
        <div>
          <div className="text-sm font-bold">
            {t(locale, "family.handoverTitle")}
          </div>
          <p className="text-xs mt-1 leading-relaxed text-ink-muted">
            {t(locale, "family.handoverDesc")}
          </p>
        </div>
        <pre className="text-xs p-3 rounded-2xl whitespace-pre-wrap leading-relaxed font-sans border border-border bg-bg text-ink">
          {buildHandoverReport()}
        </pre>
        <button
          type="button"
          onClick={() => copyText("handover", buildHandoverReport())}
          className="w-full py-3.5 rounded-2xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-feed text-white"
        >
          {copiedId === "handover" ? (
            <Check className="w-4 h-4" />
          ) : (
            <Share2 className="w-4 h-4" />
          )}
          {t(locale, "family.copyHandover")}
        </button>
      </section>

      {/* 5. Phase 2 Realtime Cloud Sync Card (only when Supabase configured & non-demo) */}
      {cloudConfigured && !isDemo && (
        <section className="rounded-2xl p-4 border border-border bg-surface space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              {syncStatus === "offline" ? (
                <CloudOff className="w-3.5 h-3.5 text-ink-muted" />
              ) : syncStatus === "error" ? (
                <AlertCircle className="w-3.5 h-3.5 text-caution" />
              ) : (
                <Cloud className="w-3.5 h-3.5 text-feed" />
              )}
              <span>{t(locale, "sync.cardTitle")}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {pendingCount > 0 && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-diaper-soft text-diaper tabular-nums">
                  {t(locale, "sync.pending", { count: pendingCount })}
                </span>
              )}
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                  syncStatus === "synced"
                    ? "bg-feed-soft text-feed"
                    : syncStatus === "error"
                    ? "bg-caution-soft text-caution"
                    : "bg-surface-muted text-ink-muted"
                }`}
              >
                {t(locale, `sync.status.${syncStatus}`)}
              </span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {session.familyPin
              ? t(locale, "sync.cardDesc")
              : t(locale, "sync.cardDescLocal")}
          </p>

          {(pinValidationError || syncError) && (
            <div className="rounded-xl p-2.5 border border-caution bg-caution-soft text-[11px] text-caution leading-relaxed">
              {pinValidationError ??
                (syncError ? t(locale, `sync.error.${syncError}`) : null)}
            </div>
          )}

          {showPinForm ? (
            <form onSubmit={handleConnectPinSubmit} className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type={showPinInput ? "text" : "password"}
                  autoComplete="off"
                  maxLength={24}
                  value={pinDraft}
                  onChange={(e) => {
                    setPinDraft(e.target.value);
                    if (pinValidationError) setPinValidationError(null);
                  }}
                  placeholder={t(
                    locale,
                    isChangingConnectedPin
                      ? "sync.newPinPlaceholder"
                      : "sync.pinPlaceholder"
                  )}
                  className="w-full pl-8 pr-9 py-2 rounded-xl border border-border bg-bg text-ink text-xs tracking-widest tabular-nums outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPinInput((v) => !v)}
                  aria-label={t(
                    locale,
                    showPinInput ? "sync.hidePin" : "sync.showPin"
                  )}
                  title={t(
                    locale,
                    showPinInput ? "sync.hidePin" : "sync.showPin"
                  )}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ink-muted hover:text-ink transition-colors"
                >
                  {showPinInput ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                disabled={connectingCloud || !pinDraft.trim()}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 bg-feed text-white disabled:opacity-50"
              >
                {isChangingConnectedPin
                  ? t(locale, "sync.saveNewPinBtn")
                  : syncError === "invalid_pin"
                  ? t(locale, "sync.reconnectBtn")
                  : t(locale, "sync.connectBtn")}
              </button>
              {editingPin && session.familyPin && syncError !== "invalid_pin" && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPin(false);
                    setPinDraft("");
                    setShowPinInput(false);
                    setPinValidationError(null);
                  }}
                  className="p-2 rounded-xl text-ink-muted"
                  aria-label={t(locale, "log.cancel")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
          ) : (
            <div className="space-y-2.5">
              {session.familyPin && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-border bg-bg text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                    <span className="text-ink-muted shrink-0">
                      {t(locale, "sync.currentPinLabel")}
                    </span>
                    <span className="font-semibold tracking-widest tabular-nums text-ink truncate">
                      {showSavedPin ? session.familyPin : "••••••"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSavedPin((v) => !v)}
                    aria-label={t(
                      locale,
                      showSavedPin ? "sync.hidePin" : "sync.showPin"
                    )}
                    title={t(
                      locale,
                      showSavedPin ? "sync.hidePin" : "sync.showPin"
                    )}
                    className="p-1 rounded-lg text-ink-muted hover:text-ink transition-colors shrink-0"
                  >
                    {showSavedPin ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPin(true);
                      setShowSavedPin(false);
                    }}
                    className="text-xs font-medium text-ink-muted underline decoration-dotted underline-offset-2"
                  >
                    {t(locale, "sync.changePinBtn")}
                  </button>
                  {onDisconnectCloud && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowSavedPin(false);
                        onDisconnectCloud();
                      }}
                      className="text-xs font-medium text-ink-muted underline decoration-dotted underline-offset-2"
                    >
                      {t(locale, "sync.disconnectBtn")}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSyncNow?.()}
                  disabled={syncStatus === "syncing"}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-border bg-bg text-ink flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-feed ${
                      syncStatus === "syncing" ? "animate-spin" : ""
                    }`}
                  />
                  {t(locale, "sync.nowBtn")}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 6. Lossless Cross-Device Snapshot Sync (Backup + Preview + Merge by ID) */}
      <section className="rounded-2xl p-4 border border-border bg-surface space-y-3">
        <div>
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-feed" />
            {t(locale, "family.syncTitle")}
          </div>
          <p className="text-xs mt-1 leading-relaxed text-ink-muted">
            {t(locale, "family.syncDesc")}
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopySnapshot}
          className="w-full py-2.5 rounded-xl text-xs font-semibold border border-border bg-bg text-ink flex items-center justify-center gap-1.5"
        >
          {copiedId === "sync" ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <ClipboardCopy className="w-3.5 h-3.5" />
          )}
          {t(locale, "family.exportSync")} ({activeActivities.length})
        </button>

        {/* File-level JSON backup & system share for long histories */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportBackupFile}
            className="py-2 px-3 rounded-xl text-xs font-semibold border border-border bg-bg text-ink flex items-center justify-center gap-1.5"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0 text-feed" />
            <span className="truncate">{t(locale, "family.exportFile")}</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="py-2 px-3 rounded-xl text-xs font-semibold border border-border bg-bg text-ink flex items-center justify-center gap-1.5"
          >
            <FileUp className="w-3.5 h-3.5 shrink-0 text-feed" />
            <span className="truncate">{t(locale, "family.importFile")}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportBackupFile}
            className="hidden"
          />
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={t(locale, "family.importPlaceholder")}
            className="flex-1 px-3 py-2 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
          />
          <button
            type="button"
            onClick={handlePreviewImport}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 bg-surface-muted text-ink"
          >
            <Download className="w-3.5 h-3.5" />
            {t(locale, "family.previewImport")}
          </button>
        </div>

        {/* Merge Preview Card before writing */}
        {mergePreview && (
          <div className="rounded-2xl p-3.5 border border-feed bg-feed-soft space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-feed">
                {t(locale, "family.previewTitle")}
              </span>
              <button
                type="button"
                onClick={() => setMergePreview(null)}
                className="p-1 rounded-lg text-ink-muted"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed">
              {mergePreview.updatedCount > 0
                ? t(locale, "family.previewStatsWithUpdates", {
                    baby: mergePreview.incomingBabyName,
                    total: mergePreview.incomingActivityCount,
                    added: mergePreview.newActivityCount,
                    updated: mergePreview.updatedCount,
                    dup: mergePreview.duplicateCount,
                  })
                : t(locale, "family.previewStats", {
                    baby: mergePreview.incomingBabyName,
                    total: mergePreview.incomingActivityCount,
                    added: mergePreview.newActivityCount,
                    dup: mergePreview.duplicateCount,
                  })}
            </p>
            <div className="flex flex-wrap gap-2 text-[11px]">
              {mergePreview.hasIncomingTimer && (
                <span className="px-2 py-0.5 rounded-md font-medium bg-surface text-ink">
                  {t(locale, "family.previewTimer")}
                </span>
              )}
              {mergePreview.hasIncomingHandoverNote && (
                <span className="px-2 py-0.5 rounded-md font-medium bg-surface text-ink">
                  {t(locale, "family.previewNote")}
                </span>
              )}
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={adoptProfile}
                onChange={(e) => setAdoptProfile(e.target.checked)}
                className="accent-[#2E7D6B]"
              />
              <span>{t(locale, "family.adoptProfile")}</span>
            </label>
            <button
              type="button"
              onClick={handleConfirmMerge}
              className="w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-feed text-white"
            >
              <Check className="w-3.5 h-3.5" />
              {t(locale, "family.confirmMerge")}
            </button>
          </div>
        )}
      </section>

      {/* 6.5 Android / Desktop PWA Lock-Screen & Notification Bar Active Timer Card */}
      {lockNotifySupported && (
        <section className="no-print rounded-2xl p-4 border border-border bg-surface space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Bell className="w-3.5 h-3.5 text-sleep shrink-0" />
              <span>{t(locale, "notify.lockTitle")}</span>
            </div>
            {lockNotifyEnabled && (
              <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-sleep-soft text-sleep shrink-0">
                {t(locale, "notify.lockEnabledTag")}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">
            {t(locale, "notify.lockDesc")}
          </p>
          {lockNotifyPerm === "denied" && (
            <p className="text-[11px] leading-relaxed text-caution">
              {t(locale, "notify.lockDeniedHint")}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleToggleLockNotify()}
            className={`w-full py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors ${
              lockNotifyEnabled
                ? "border-border bg-bg text-ink-muted"
                : "border-sleep bg-sleep-soft text-sleep"
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            {t(
              locale,
              lockNotifyEnabled ? "notify.lockDisable" : "notify.lockEnable"
            )}
          </button>
        </section>
      )}

      {/* 7. Restrained Offline PWA Install & Reinstall Guide */}
      <div className="no-print">
        {showFullPwaCard ? (
          <section className="rounded-2xl p-4 border border-border bg-surface space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Smartphone className="w-3.5 h-3.5 text-feed shrink-0" />
                <span>{t(locale, "pwa.installTitle")}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  dismissPwaGuide();
                  setPwaDismissed(true);
                  setPwaExpandedManually(false);
                  setHighlightReinstallSteps(false);
                }}
                aria-label={t(locale, "pwa.dismiss")}
                className="p-1 rounded-lg text-ink-muted hover:text-ink"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-ink-muted">
              {t(locale, "pwa.installDesc")}
            </p>
            <button
              type="button"
              onClick={handleInstallPwa}
              className="w-full py-2.5 rounded-xl text-xs font-semibold border border-feed bg-feed-soft text-feed flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {t(locale, pwaEnv === "native-prompt" ? "pwa.installBtn" : "pwa.reinstallBtn")}
            </button>
            {pwaEnv !== "native-prompt" && (
              <div className="text-[11px] leading-relaxed px-3 py-2 rounded-xl bg-bg border border-border text-ink-muted">
                {pwaEnv === "ios-safari"
                  ? t(locale, "pwa.iosGuide")
                  : pwaEnv === "ios-other"
                  ? t(locale, "pwa.iosOtherGuide")
                  : pwaEnv === "wechat-inapp"
                  ? t(locale, "pwa.wechatGuide")
                  : pwaEnv === "android-oem"
                  ? t(locale, "pwa.androidOemGuide")
                  : pwaEnv === "standalone"
                  ? t(locale, "pwa.standaloneGuide")
                  : t(locale, "pwa.desktopGuide")}
              </div>
            )}
            <div
              className={`rounded-xl px-3 py-2.5 border space-y-1 transition-colors ${
                highlightReinstallSteps
                  ? "border-feed bg-feed-soft"
                  : "border-border bg-bg"
              }`}
            >
              <div className="text-[11px] font-semibold text-ink">
                {t(locale, "pwa.reinstallTitle")}
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {t(locale, "pwa.reinstallSteps")}
              </p>
            </div>
          </section>
        ) : (
          <button
            type="button"
            onClick={() => {
              resetPwaGuideDismissed();
              setPwaDismissed(false);
              setPwaExpandedManually(true);
            }}
            className="w-full rounded-2xl px-3.5 py-2.5 border border-border bg-surface text-xs font-medium text-ink-muted hover:text-ink flex items-center justify-between gap-2 transition-colors"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <Smartphone className="w-3.5 h-3.5 text-feed shrink-0" />
              <span className="truncate">{t(locale, "pwa.reopenEntry")}</span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
      </div>
    </div>
  );
}
