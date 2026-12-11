import { t, type TranslationKey } from "./i18n";
import { formatClock } from "./time";
import type { ActiveTimer, Locale, PwaInstallEnv } from "./types";

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const PWA_DISMISS_KEY = "nestnote:pwa-dismissed:v1";
const LOCK_NOTIFY_KEY = "nestnote:lock_notify:v1";
const ACTIVE_TIMER_NOTIFY_TAG = "nestnote-active-timer";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
let initialized = false;

function notifyPromptListeners() {
  for (const fn of promptListeners) {
    fn();
  }
}

export function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const mqStandalone = window.matchMedia?.("(display-mode: standalone)")?.matches;
  const navStandalone =
    typeof navigator !== "undefined" &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(mqStandalone || navStandalone);
}

export function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

export function getPwaInstallEnvironment(): PwaInstallEnv {
  if (isStandaloneMode()) return "standalone";
  const ua = typeof navigator !== "undefined" ? (navigator.userAgent ?? "") : "";
  if (/MicroMessenger|QQ\/|Weibo|DingTalk/i.test(ua)) return "wechat-inapp";
  if (Boolean(deferredPrompt)) return "native-prompt";
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);
  if (isIos) {
    return isIosSafari() ? "ios-safari" : "ios-other";
  }
  if (/Android/i.test(ua)) return "android-oem";
  return "desktop-other";
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredPrompt;
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}

export async function triggerInstallPrompt(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  if (!deferredPrompt) return "unavailable";
  const evt = deferredPrompt;
  deferredPrompt = null;
  notifyPromptListeners();
  try {
    await evt.prompt();
    const { outcome } = await evt.userChoice;
    return outcome;
  } catch {
    return "dismissed";
  }
}

export function isPwaGuideDismissed(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(PWA_DISMISS_KEY) === "1";
}

export function dismissPwaGuide(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PWA_DISMISS_KEY, "1");
}

export function resetPwaGuideDismissed(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(PWA_DISMISS_KEY);
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/**
 * Whether local Service Worker notifications with action buttons (Android / Desktop PWA)
 * are supported on this browser. Hidden on iOS & WeChat/QQ in-app webviews where
 * local SW notification actions are not supported by the OS.
 */
export function isLockScreenNotificationSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (isIosDevice()) return false;
  const ua = navigator.userAgent ?? "";
  if (/MicroMessenger|QQ\/|Weibo|DingTalk/i.test(ua)) return false;
  return "Notification" in window && "serviceWorker" in navigator;
}

export function loadLockNotifyPref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LOCK_NOTIFY_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveLockNotifyPref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCK_NOTIFY_KEY, enabled ? "1" : "0");
  } catch {
    // ignore quota errors
  }
}

export function getLockNotifyPermission(): NotificationPermission | "unsupported" {
  if (!isLockScreenNotificationSupported()) return "unsupported";
  return Notification.permission;
}

export async function requestLockNotifyPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (!isLockScreenNotificationSupported()) return "unsupported";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

type ExtendedNotificationOptions = NotificationOptions & {
  actions?: Array<{ action: string; title: string }>;
  renotify?: boolean;
};

async function getSwRegistrationForNotify(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

/**
 * Show, update, or clear the ongoing sleep / breastfeeding notification on Android & Desktop PWAs.
 * Silent (never chimes to wake the baby) and includes a one-tap "End & Save" action button.
 */
export async function syncActiveTimerNotification(
  timer: ActiveTimer | null,
  locale: Locale,
  babyName?: string
): Promise<void> {
  if (!isLockScreenNotificationSupported()) return;

  const reg = await getSwRegistrationForNotify();
  if (!reg) return;

  const enabled = loadLockNotifyPref() && Notification.permission === "granted";
  if (!timer || !enabled) {
    try {
      const existing = await reg.getNotifications({ tag: ACTIVE_TIMER_NOTIFY_TAG });
      existing.forEach((n) => n.close());
    } catch {
      // ignore
    }
    return;
  }

  const name = babyName?.trim() || t(locale, "baby.defaultName");
  const startClock = formatClock(timer.startedAt);
  const isBreast = timer.type === "breast";
  const sideLabel = timer.side
    ? t(locale, `log.side.${timer.side}` as TranslationKey)
    : "";

  const title = isBreast
    ? t(locale, "notify.breastTitle", {
        baby: name,
        side: sideLabel ? ` · ${sideLabel}` : "",
      })
    : t(locale, "notify.sleepTitle", { baby: name });

  const body = t(locale, isBreast ? "notify.breastBody" : "notify.sleepBody", {
    time: startClock,
  });

  const actionTitle = t(locale, isBreast ? "log.endBreast" : "log.wakeUp");

  const options: ExtendedNotificationOptions = {
    body,
    tag: ACTIVE_TIMER_NOTIFY_TAG,
    icon: "/ibabylog-icon-192.png",
    badge: "/ibabylog-icon-192.png",
    silent: true,
    renotify: false,
    requireInteraction: true,
    data: {
      timerType: timer.type,
      startedAt: timer.startedAt,
    },
    actions: [{ action: "finish_timer", title: actionTitle }],
  };

  try {
    await reg.showNotification(title, options);
  } catch {
    // Fallback without actions if browser rejects action buttons
    try {
      const { actions: _unused, ...fallbackOpts } = options;
      void _unused;
      await reg.showNotification(title, fallbackOpts);
    } catch {
      // ignore
    }
  }
}

/**
 * Initialize PWA capabilities once on client startup:
 * 1. Capture `beforeinstallprompt` & `appinstalled` so FamilyTab can surface install button later.
 * 2. Silently request persistent storage (`navigator.storage.persist()`) to protect local records.
 * 3. Register `/sw.js` in production only (never interfering with Next.js dev HMR).
 */
export function initPwaRuntime(): void {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyPromptListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notifyPromptListeners();
  });

  // Silently request persistent storage to reduce browser cache eviction risk
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }

  // Register Service Worker only in production so dev HMR is never affected
  if (
    process.env.NODE_ENV === "production" &&
    "serviceWorker" in navigator
  ) {
    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {});
    };
    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }
  }
}
