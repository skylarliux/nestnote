import type { PwaInstallEnv } from "./types";

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const PWA_DISMISS_KEY = "nestnote:pwa-dismissed:v1";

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
