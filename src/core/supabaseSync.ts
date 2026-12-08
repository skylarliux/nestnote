import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import {
  getActivityVersionMs,
  isDemoCode,
  LocalStorageAdapter,
  mergeBabyProfiles,
  mergeWorkspacesById,
  normalizeFamilyCode,
  safeSetItem,
  STORAGE_KEYS,
  type StorageAdapter,
  validateActiveTimer,
  validateActivityEvent,
  validateBabyProfile,
  validateHandoverNote,
} from "./storage";
import {
  getSyncedNowIso,
  getSyncedNowMs,
  updateServerClockOffset,
} from "./time";
import type {
  ActivityEvent,
  CaregiverSession,
  FamilyWorkspace,
  SyncErrorCode,
  SyncStatus,
} from "./types";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

interface OutboxState {
  activityIds: string[];
  babyDirty: boolean;
  timerDirty: boolean;
  handoverDirty: boolean;
}

const EMPTY_OUTBOX: OutboxState = {
  activityIds: [],
  babyDirty: false,
  timerDirty: false,
  handoverDirty: false,
};

function readOutbox(code: string): OutboxState {
  if (typeof window === "undefined") return { ...EMPTY_OUTBOX, activityIds: [] };
  const raw = window.localStorage.getItem(STORAGE_KEYS.outboxPrefix + code);
  if (!raw) return { ...EMPTY_OUTBOX, activityIds: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<OutboxState>;
    return {
      activityIds: Array.isArray(parsed.activityIds)
        ? parsed.activityIds.filter((id): id is string => typeof id === "string")
        : [],
      babyDirty: Boolean(parsed.babyDirty),
      timerDirty: Boolean(parsed.timerDirty),
      handoverDirty: Boolean(parsed.handoverDirty),
    };
  } catch {
    return { ...EMPTY_OUTBOX, activityIds: [] };
  }
}

function writeOutbox(code: string, outbox: OutboxState): void {
  if (typeof window === "undefined") return;
  const dedupedIds = Array.from(new Set(outbox.activityIds));
  if (
    dedupedIds.length === 0 &&
    !outbox.babyDirty &&
    !outbox.timerDirty &&
    !outbox.handoverDirty
  ) {
    window.localStorage.removeItem(STORAGE_KEYS.outboxPrefix + code);
    return;
  }
  safeSetItem(
    STORAGE_KEYS.outboxPrefix + code,
    JSON.stringify({
      activityIds: dedupedIds,
      babyDirty: outbox.babyDirty,
      timerDirty: outbox.timerDirty,
      handoverDirty: outbox.handoverDirty,
    })
  );
}

function countOutboxItems(outbox: OutboxState): number {
  return (
    outbox.activityIds.length +
    (outbox.babyDirty ? 1 : 0) +
    (outbox.timerDirty ? 1 : 0) +
    (outbox.handoverDirty ? 1 : 0)
  );
}

function readCursor(code: string): string | null {
  if (typeof window === "undefined") return null;
  const val = window.localStorage.getItem(STORAGE_KEYS.syncCursorPrefix + code);
  return val && !Number.isNaN(Date.parse(val)) ? val : null;
}

function writeCursor(code: string, iso: string): void {
  if (typeof window === "undefined") return;
  safeSetItem(STORAGE_KEYS.syncCursorPrefix + code, iso);
}

/**
 * Pure-JS SHA-256 fallback for insecure contexts (e.g. local LAN HTTP testing)
 * where crypto.subtle may be unavailable.
 */
function sha256Fallback(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ];

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}

export async function hashFamilyPin(
  familyCode: string,
  pin: string
): Promise<string> {
  const input = `nestnote:v1:${normalizeFamilyCode(familyCode)}:${pin.trim()}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    try {
      const data = new TextEncoder().encode(input);
      const hashBuffer = await crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      // fall back to pure-JS implementation
    }
  }
  return sha256Fallback(input);
}

interface RpcConnectResult {
  ok: boolean;
  error?: string;
  created?: boolean;
  server_time?: string;
}

interface RpcPullResult {
  ok: boolean;
  error?: string;
  server_time?: string;
  family?: {
    familyCode?: unknown;
    baby?: unknown;
    babyUpdatedAt?: unknown;
    activeTimer?: unknown;
    timerUpdatedAt?: unknown;
    handoverNote?: unknown;
    handoverUpdatedAt?: unknown;
    updatedAt?: unknown;
  };
  activities?: unknown[];
}

interface RpcPushResult {
  ok: boolean;
  error?: string;
  server_time?: string;
}

const BACKOFF_DELAYS_MS = [2000, 5000, 15000, 30000];
const PUSH_BATCH_SIZE = 100;

export interface SupabaseSyncAdapterOptions {
  client?: SupabaseClient;
  configured?: boolean;
}

export class SupabaseSyncAdapter implements StorageAdapter {
  private readonly local = new LocalStorageAdapter();
  private client: SupabaseClient | null = null;
  private readonly configuredOverride?: boolean;
  private channel: RealtimeChannel | null = null;
  private readonly clientId = `nn_${Math.random().toString(36).slice(2, 10)}`;

  private activeSession: CaregiverSession | null = null;
  private activeCode: string | null = null;
  private pinHash: string | null = null;
  private connected = false;

  private status: SyncStatus = "local";
  private lastError: SyncErrorCode = null;
  private statusListeners = new Set<(status: SyncStatus) => void>();
  private workspaceListeners = new Map<
    string,
    Set<(ws: FamilyWorkspace) => void>
  >();

  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private syncInFlight: Promise<SyncStatus> | null = null;
  private windowBound = false;

  constructor(options?: SupabaseSyncAdapterOptions) {
    if (options?.client) {
      this.client = options.client;
    }
    this.configuredOverride = options?.configured;
    this.status = this.computeDefaultStatus();
  }

  private isCloudConfigured(): boolean {
    if (typeof this.configuredOverride === "boolean") {
      return this.configuredOverride;
    }
    return isSupabaseConfigured();
  }

  private classifyRpcError(error?: string): SyncErrorCode {
    if (error === "invalid_pin") return "invalid_pin";
    if (error === "rate_limited") return "rate_limited";
    if (error === "payload_too_large") return "payload_too_large";
    return "unauthorized";
  }

  private isNonRetryableError(err: SyncErrorCode): boolean {
    return (
      err === "invalid_pin" ||
      err === "rate_limited" ||
      err === "payload_too_large" ||
      err === "unauthorized"
    );
  }

  private computeDefaultStatus(): SyncStatus {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return "offline";
    }
    return "local";
  }

  private getClient(): SupabaseClient | null {
    if (!this.isCloudConfigured()) return null;
    if (!this.client) {
      this.client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        realtime: {
          params: {
            eventsPerSecond: 4,
          },
        },
      });
    }
    return this.client;
  }

  private bindWindowEvents(): void {
    if (this.windowBound || typeof window === "undefined") return;
    this.windowBound = true;

    window.addEventListener("online", () => {
      if (this.activeSession && this.activeCode && !isDemoCode(this.activeCode)) {
        if (this.connected) {
          void this.syncNow(this.activeCode);
        } else if (!this.isNonRetryableError(this.lastError)) {
          void this.connectFamilyCloud(this.activeSession);
        }
      } else {
        this.setStatus("local");
      }
    });

    window.addEventListener("offline", () => {
      this.clearRetryTimer();
      this.setStatus("offline");
    });

    document.addEventListener("visibilitychange", () => {
      if (
        document.visibilityState === "visible" &&
        this.connected &&
        this.activeCode &&
        !isDemoCode(this.activeCode)
      ) {
        void this.syncNow(this.activeCode);
      }
    });
  }

  private setStatus(next: SyncStatus, error?: SyncErrorCode): void {
    if (error !== undefined) {
      this.lastError = error;
    }
    const changed = this.status !== next || error !== undefined;
    this.status = next;
    if (changed) {
      for (const listener of this.statusListeners) {
        listener(this.status);
      }
    }
  }

  private notifyWorkspace(code: string, ws: FamilyWorkspace): void {
    const listeners = this.workspaceListeners.get(code);
    if (!listeners) return;
    for (const listener of listeners) {
      listener(ws);
    }
  }

  private clearFlushTimer(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleRetry(): void {
    if (!this.activeCode || !this.activeSession) return;
    if (this.isNonRetryableError(this.lastError)) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setStatus("offline");
      return;
    }
    this.clearRetryTimer();
    const delay =
      BACKOFF_DELAYS_MS[
        Math.min(this.retryAttempt, BACKOFF_DELAYS_MS.length - 1)
      ];
    this.retryAttempt += 1;
    const targetSession = this.activeSession;
    const targetCode = this.activeCode;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.activeCode !== targetCode) return;
      if (!this.connected) {
        void this.connectFamilyCloud(targetSession);
      } else {
        void this.syncNow(targetCode);
      }
    }, delay);
  }

  private scheduleFlush(): void {
    if (!this.connected || !this.activeCode) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setStatus("offline");
      return;
    }
    this.clearFlushTimer();
    const code = this.activeCode;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.activeCode === code && this.connected) {
        void this.syncNow(code);
      }
    }, 250);
  }

  get syncStatus(): SyncStatus {
    return this.getSyncStatus();
  }

  getSyncStatus(): SyncStatus {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return "offline";
    }
    return this.status;
  }

  getLastSyncError(): SyncErrorCode {
    return this.lastError;
  }

  getPendingCount(familyCode: string): number {
    const code = normalizeFamilyCode(familyCode);
    if (!this.isCloudConfigured() || isDemoCode(code)) return 0;
    return countOutboxItems(readOutbox(code));
  }

  subscribeSyncStatus(listener: (status: SyncStatus) => void): () => void {
    this.bindWindowEvents();
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribeWorkspace(
    familyCode: string,
    listener: (ws: FamilyWorkspace) => void
  ): () => void {
    const code = normalizeFamilyCode(familyCode);
    let set = this.workspaceListeners.get(code);
    if (!set) {
      set = new Set();
      this.workspaceListeners.set(code, set);
    }
    set.add(listener);
    return () => {
      const target = this.workspaceListeners.get(code);
      if (target) {
        target.delete(listener);
        if (target.size === 0) {
          this.workspaceListeners.delete(code);
        }
      }
    };
  }

  loadWorkspace(familyCode: string): FamilyWorkspace {
    return this.local.loadWorkspace(familyCode);
  }

  saveWorkspace(ws: FamilyWorkspace): void {
    const code = normalizeFamilyCode(ws.familyCode);

    // Capture previous local copy before 0ms synchronous write to compute delta outbox
    let prev: FamilyWorkspace | null = null;
    if (
      typeof window !== "undefined" &&
      this.isCloudConfigured() &&
      !isDemoCode(code)
    ) {
      const rawPrev = window.localStorage.getItem(
        STORAGE_KEYS.workspacePrefix + code
      );
      if (rawPrev) {
        try {
          prev = JSON.parse(rawPrev) as FamilyWorkspace;
        } catch {
          prev = null;
        }
      }
    }

    // 0ms optimistic local write (never awaited, never blocked by network)
    this.local.saveWorkspace(ws);

    if (!this.isCloudConfigured() || isDemoCode(code)) {
      return;
    }

    // Enqueue dirty changes into persistent outbox
    const outbox = readOutbox(code);
    const prevById = new Map<string, ActivityEvent>();
    if (prev) {
      for (const act of prev.activities) {
        prevById.set(act.id, act);
      }
    }

    for (const act of ws.activities) {
      const existing = prevById.get(act.id);
      if (
        !existing ||
        getActivityVersionMs(act) !== getActivityVersionMs(existing) ||
        act.deletedAt !== existing.deletedAt ||
        act.note !== existing.note ||
        act.startAt !== existing.startAt ||
        act.endAt !== existing.endAt
      ) {
        outbox.activityIds.push(act.id);
      }
    }

    // Only mark metadata dirty when explicit LWW timestamps change (prevents overwriting cloud with untouched local defaults)
    if (ws.babyUpdatedAt && ws.babyUpdatedAt !== prev?.babyUpdatedAt) {
      outbox.babyDirty = true;
    }

    if (ws.timerUpdatedAt && ws.timerUpdatedAt !== prev?.timerUpdatedAt) {
      outbox.timerDirty = true;
    }

    if (ws.handoverUpdatedAt && ws.handoverUpdatedAt !== prev?.handoverUpdatedAt) {
      outbox.handoverDirty = true;
    }

    writeOutbox(code, outbox);

    if (this.connected && this.activeCode === code) {
      this.scheduleFlush();
    }
  }

  resetDemoWorkspace(familyCode: string): FamilyWorkspace {
    return this.local.resetDemoWorkspace(familyCode);
  }

  private teardownChannel(): void {
    if (this.channel && this.client) {
      void this.client.removeChannel(this.channel);
    }
    this.channel = null;
  }

  disconnectFamilyCloud(): void {
    this.clearFlushTimer();
    this.clearRetryTimer();
    this.teardownChannel();
    this.activeSession = null;
    this.activeCode = null;
    this.pinHash = null;
    this.connected = false;
    this.retryAttempt = 0;
    this.setStatus(this.computeDefaultStatus(), null);
  }

  async connectFamilyCloud(
    session: CaregiverSession
  ): Promise<{ ok: boolean; error?: SyncErrorCode }> {
    this.bindWindowEvents();
    const code = normalizeFamilyCode(session.familyCode);

    // Strictly isolate demo spaces & gracefully degrade when env vars are missing
    if (!this.isCloudConfigured() || isDemoCode(code)) {
      this.disconnectFamilyCloud();
      return { ok: true };
    }

    const pin = session.familyPin?.trim() ?? "";
    if (!pin) {
      this.disconnectFamilyCloud();
      return { ok: true };
    }

    const client = this.getClient();
    if (!client) {
      this.disconnectFamilyCloud();
      return { ok: true };
    }

    this.clearFlushTimer();
    this.clearRetryTimer();
    this.teardownChannel();

    this.activeSession = { ...session, familyCode: code, familyPin: pin };
    this.activeCode = code;
    this.pinHash = await hashFamilyPin(code, pin);
    this.connected = false;

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setStatus("offline", null);
      return { ok: false, error: "network" };
    }

    this.setStatus("syncing", null);

    try {
      const localWs = this.local.loadWorkspace(code);
      const reqStart = Date.now();
      const { data, error } = await client.rpc("nestnote_connect_family", {
        p_family_code: code,
        p_pin_hash: this.pinHash,
        p_initial_baby: localWs.baby,
        p_baby_updated_at: localWs.babyUpdatedAt ?? localWs.updatedAt,
      });

      if (error) {
        const errCode = this.classifySupabaseError(error);
        this.setStatus("error", errCode);
        if (!this.isNonRetryableError(errCode)) this.scheduleRetry();
        return { ok: false, error: errCode };
      }

      const result = data as RpcConnectResult | null;
      if (!result || !result.ok) {
        const errCode = this.classifyRpcError(result?.error);
        this.setStatus("error", errCode);
        return { ok: false, error: errCode };
      }

      updateServerClockOffset(result.server_time, reqStart);
      this.connected = true;
      this.retryAttempt = 0;

      // On first cloud connection for this family, enqueue existing local data without clobbering cloud with default fields
      const hasCursor = Boolean(readCursor(code));
      if (!hasCursor) {
        const latestLocalWs = this.local.loadWorkspace(code);
        const serverMs = result.server_time ? Date.parse(result.server_time) : Number.NaN;
        let bumpedLocal = false;
        const patchedLocal: FamilyWorkspace = { ...latestLocalWs };

        // If server just created the family row (active_timer=null, timer_updated_at=now()),
        // bump local timer/handover timestamps past server_time so an active local sleep/feed is never wiped.
        if (result.created && !Number.isNaN(serverMs)) {
          if (patchedLocal.activeTimer) {
            const localTimerIso =
              patchedLocal.timerUpdatedAt ?? patchedLocal.activeTimer.startedAt;
            const localTimerMs = Date.parse(localTimerIso);
            if (Number.isNaN(localTimerMs) || localTimerMs <= serverMs) {
              patchedLocal.timerUpdatedAt = new Date(
                Math.max(getSyncedNowMs(), serverMs + 1)
              ).toISOString();
              bumpedLocal = true;
            }
          }
          if (patchedLocal.handoverNote) {
            const localHandoverIso =
              patchedLocal.handoverUpdatedAt ?? patchedLocal.handoverNote.updatedAt;
            const localHandoverMs = Date.parse(localHandoverIso);
            if (Number.isNaN(localHandoverMs) || localHandoverMs <= serverMs) {
              patchedLocal.handoverUpdatedAt = new Date(
                Math.max(getSyncedNowMs(), serverMs + 1)
              ).toISOString();
              bumpedLocal = true;
            }
          }
          if (bumpedLocal) {
            this.local.saveWorkspace(patchedLocal);
            this.notifyWorkspace(code, patchedLocal);
          }
        }

        const outbox = readOutbox(code);
        for (const act of patchedLocal.activities) {
          outbox.activityIds.push(act.id);
        }
        if (Boolean(patchedLocal.babyUpdatedAt) || Boolean(result.created)) {
          outbox.babyDirty = true;
        }
        if (Boolean(patchedLocal.timerUpdatedAt) || Boolean(patchedLocal.activeTimer)) {
          outbox.timerDirty = true;
        }
        if (
          Boolean(patchedLocal.handoverUpdatedAt) ||
          Boolean(patchedLocal.handoverNote)
        ) {
          outbox.handoverDirty = true;
        }
        writeOutbox(code, outbox);
      }

      this.openRealtimeChannel(client, code, this.pinHash);
      await this.syncNow(code);
      return { ok: true };
    } catch {
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      this.setStatus(isOffline ? "offline" : "error", "network");
      if (!isOffline) this.scheduleRetry();
      return { ok: false, error: "network" };
    }
  }

  async changeFamilyPin(
    session: CaregiverSession,
    newPin: string
  ): Promise<{ ok: boolean; error?: SyncErrorCode }> {
    const code = normalizeFamilyCode(session.familyCode);
    const oldPin = session.familyPin?.trim() ?? "";
    const trimmedNewPin = newPin.trim();

    if (!this.isCloudConfigured() || isDemoCode(code)) {
      return { ok: false, error: "unauthorized" };
    }
    if (!oldPin || !trimmedNewPin) {
      return { ok: false, error: "invalid_pin" };
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setStatus("offline", "network");
      return { ok: false, error: "network" };
    }

    const client = this.getClient();
    if (!client) {
      return { ok: false, error: "unauthorized" };
    }

    this.setStatus("syncing", null);

    try {
      const oldPinHash = await hashFamilyPin(code, oldPin);
      const newPinHash = await hashFamilyPin(code, trimmedNewPin);

      const reqStart = Date.now();
      const { data, error } = await client.rpc("nestnote_change_pin", {
        p_family_code: code,
        p_old_pin_hash: oldPinHash,
        p_new_pin_hash: newPinHash,
      });

      if (error) {
        const errCode = this.classifySupabaseError(error);
        this.setStatus("error", errCode);
        return { ok: false, error: errCode };
      }

      const result = data as RpcPushResult | null;
      if (!result || !result.ok) {
        const errCode = this.classifyRpcError(result?.error);
        this.setStatus("error", errCode);
        return { ok: false, error: errCode };
      }

      updateServerClockOffset(result.server_time, reqStart);

      this.activeSession = {
        ...session,
        familyCode: code,
        familyPin: trimmedNewPin,
      };
      this.activeCode = code;
      this.pinHash = newPinHash;
      this.connected = true;
      this.retryAttempt = 0;

      this.openRealtimeChannel(client, code, newPinHash);
      this.setStatus("synced", null);
      return { ok: true };
    } catch {
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      this.setStatus(isOffline ? "offline" : "error", "network");
      return { ok: false, error: "network" };
    }
  }

  private openRealtimeChannel(
    client: SupabaseClient,
    code: string,
    pinHash: string
  ): void {
    this.teardownChannel();
    const channelName = `nestnote:sync:${code}:${pinHash.slice(0, 12)}`;
    const channel = client.channel(channelName, {
      config: {
        broadcast: { self: false },
      },
    });

    channel
      .on("broadcast", { event: "sync_poke" }, (msg) => {
        const senderId =
          msg?.payload && typeof msg.payload === "object"
            ? (msg.payload as { senderId?: string }).senderId
            : undefined;
        if (senderId === this.clientId) return;
        if (this.activeCode === code && this.connected) {
          void this.syncNow(code);
        }
      })
      .subscribe();

    this.channel = channel;
  }

  private classifySupabaseError(error: {
    message?: string;
    code?: string;
    status?: number;
  }): SyncErrorCode {
    if (error.status === 401 || error.status === 403 || error.code === "42501") {
      return "unauthorized";
    }
    return "network";
  }

  async syncNow(familyCode: string): Promise<SyncStatus> {
    const code = normalizeFamilyCode(familyCode);
    if (!this.isCloudConfigured() || isDemoCode(code)) {
      return this.computeDefaultStatus();
    }
    if (!this.connected || this.activeCode !== code || !this.pinHash) {
      if (
        this.activeSession &&
        this.activeCode === code &&
        !this.isNonRetryableError(this.lastError)
      ) {
        await this.connectFamilyCloud(this.activeSession);
      }
      return this.getSyncStatus();
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setStatus("offline");
      return "offline";
    }

    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    const run = this.executeSync(code, this.pinHash).finally(() => {
      this.syncInFlight = null;
    });
    this.syncInFlight = run;
    return run;
  }

  private async executeSync(code: string, pinHash: string): Promise<SyncStatus> {
    const client = this.getClient();
    if (!client) return this.computeDefaultStatus();

    this.setStatus("syncing", null);

    try {
      let pushedAnything = false;

      // 1. Push pending outbox items (chunked by PUSH_BATCH_SIZE, never falling back to localWs.updatedAt)
      const outbox = readOutbox(code);
      if (countOutboxItems(outbox) > 0) {
        const localWs = this.local.loadWorkspace(code);
        const idSet = new Set(outbox.activityIds);
        const activitiesToPush = localWs.activities.filter((a) =>
          idSet.has(a.id)
        );

        const familyMeta: Record<string, unknown> = {};
        let pushedBabyUpdatedAt: string | undefined;
        let pushedTimerUpdatedAt: string | undefined;
        let pushedHandoverUpdatedAt: string | undefined;
        if (outbox.babyDirty) {
          const babyTs = localWs.babyUpdatedAt;
          if (babyTs) {
            let babyToPush = localWs.baby;
            let babyUpdatedAtToPush = babyTs;

            // Pre-pull latest remote baby metadata so concurrent supplement toggles or profile edits merge losslessly
            const prePullStart = Date.now();
            const { data: prePullData, error: prePullErr } = await client.rpc(
              "nestnote_pull_changes",
              {
                p_family_code: code,
                p_pin_hash: pinHash,
                p_since: new Date(getSyncedNowMs() + 60_000).toISOString(),
              }
            );

            if (prePullErr) {
              const errCode = this.classifySupabaseError(prePullErr);
              this.setStatus("error", errCode);
              if (!this.isNonRetryableError(errCode)) this.scheduleRetry();
              return "error";
            }

            const prePullRes = prePullData as RpcPullResult | null;
            if (!prePullRes || !prePullRes.ok) {
              const errCode = this.classifyRpcError(prePullRes?.error);
              this.connected = false;
              this.teardownChannel();
              this.setStatus("error", errCode);
              return "error";
            }

            updateServerClockOffset(prePullRes.server_time, prePullStart);

            const remoteBaby = validateBabyProfile(prePullRes.family?.baby);
            const remoteBabyUpdatedAt =
              typeof prePullRes.family?.babyUpdatedAt === "string"
                ? prePullRes.family.babyUpdatedAt
                : undefined;

            if (remoteBaby) {
              const mergedBabyResult = mergeBabyProfiles(
                localWs.baby,
                babyTs,
                remoteBaby,
                remoteBabyUpdatedAt
              );
              babyToPush = mergedBabyResult.baby;

              const localMs = Date.parse(babyTs);
              const remoteMs = remoteBabyUpdatedAt
                ? Date.parse(remoteBabyUpdatedAt)
                : Number.NaN;
              const pushMs = Math.max(
                getSyncedNowMs(),
                Number.isNaN(localMs) ? 0 : localMs,
                Number.isNaN(remoteMs) ? 0 : remoteMs + 1
              );
              babyUpdatedAtToPush = new Date(pushMs).toISOString();

              if (
                JSON.stringify(babyToPush) !== JSON.stringify(localWs.baby) ||
                babyUpdatedAtToPush !== localWs.babyUpdatedAt
              ) {
                const updatedLocal: FamilyWorkspace = {
                  ...localWs,
                  baby: babyToPush,
                  babyUpdatedAt: babyUpdatedAtToPush,
                };
                this.local.saveWorkspace(updatedLocal);
                this.notifyWorkspace(code, updatedLocal);
              }
            }

            familyMeta.baby = babyToPush;
            familyMeta.babyUpdatedAt = babyUpdatedAtToPush;
            pushedBabyUpdatedAt = babyUpdatedAtToPush;
          }
        }
        if (outbox.timerDirty) {
          const timerTs = localWs.timerUpdatedAt ?? localWs.activeTimer?.startedAt;
          if (timerTs) {
            familyMeta.activeTimer = localWs.activeTimer ?? null;
            familyMeta.timerUpdatedAt = timerTs;
            pushedTimerUpdatedAt = timerTs;
          }
        }
        if (outbox.handoverDirty) {
          const handoverTs =
            localWs.handoverUpdatedAt ?? localWs.handoverNote?.updatedAt;
          if (handoverTs) {
            familyMeta.handoverNote = localWs.handoverNote ?? null;
            familyMeta.handoverUpdatedAt = handoverTs;
            pushedHandoverUpdatedAt = handoverTs;
          }
        }

        const hasMetaToPush = Object.keys(familyMeta).length > 0;
        const chunks: ActivityEvent[][] = [];
        for (let i = 0; i < activitiesToPush.length; i += PUSH_BATCH_SIZE) {
          chunks.push(activitiesToPush.slice(i, i + PUSH_BATCH_SIZE));
        }

        if (chunks.length === 0 && !hasMetaToPush) {
          // Clear stale dirty flags / orphaned activity IDs with no valid timestamps to push
          const latestOutbox = readOutbox(code);
          writeOutbox(code, {
            activityIds: latestOutbox.activityIds.filter((id) => !idSet.has(id)),
            babyDirty: latestOutbox.babyDirty && !outbox.babyDirty,
            timerDirty: latestOutbox.timerDirty && !outbox.timerDirty,
            handoverDirty: latestOutbox.handoverDirty && !outbox.handoverDirty,
          });
        } else {
          const batches = chunks.length > 0 ? chunks : [[]];
          for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
            const batchActivities = batches[batchIdx];
            const isFirstBatch = batchIdx === 0;
            const pushStart = Date.now();
            const { data: pushData, error: pushErr } = await client.rpc(
              "nestnote_push_batch",
              {
                p_family_code: code,
                p_pin_hash: pinHash,
                p_family_meta:
                  isFirstBatch && hasMetaToPush ? familyMeta : null,
                p_activities: batchActivities,
              }
            );

            if (pushErr) {
              const errCode = this.classifySupabaseError(pushErr);
              this.setStatus("error", errCode);
              if (!this.isNonRetryableError(errCode)) this.scheduleRetry();
              return "error";
            }

            const pushRes = pushData as RpcPushResult | null;
            if (!pushRes || !pushRes.ok) {
              const errCode = this.classifyRpcError(pushRes?.error);
              if (errCode !== "payload_too_large") {
                this.connected = false;
                this.teardownChannel();
              }
              this.setStatus("error", errCode);
              return "error";
            }

            updateServerClockOffset(pushRes.server_time, pushStart);

            // Persist incremental outbox cleanup per batch (preserve any new writes that happened mid-flight)
            const pushedBatchIds = new Set(batchActivities.map((a) => a.id));
            const latestOutbox = readOutbox(code);
            const localAfterPush = isFirstBatch
              ? this.local.loadWorkspace(code)
              : null;
            const currentTimerTs =
              localAfterPush?.timerUpdatedAt ??
              localAfterPush?.activeTimer?.startedAt;
            const currentHandoverTs =
              localAfterPush?.handoverUpdatedAt ??
              localAfterPush?.handoverNote?.updatedAt;
            const babyChangedMidFlight =
              Boolean(outbox.babyDirty) &&
              localAfterPush?.babyUpdatedAt !== pushedBabyUpdatedAt;
            const timerChangedMidFlight =
              Boolean(outbox.timerDirty) &&
              currentTimerTs !== pushedTimerUpdatedAt;
            const handoverChangedMidFlight =
              Boolean(outbox.handoverDirty) &&
              currentHandoverTs !== pushedHandoverUpdatedAt;

            writeOutbox(code, {
              activityIds: latestOutbox.activityIds.filter(
                (id) => !pushedBatchIds.has(id)
              ),
              babyDirty: isFirstBatch
                ? latestOutbox.babyDirty &&
                  (!outbox.babyDirty || babyChangedMidFlight)
                : latestOutbox.babyDirty,
              timerDirty: isFirstBatch
                ? latestOutbox.timerDirty &&
                  (!outbox.timerDirty || timerChangedMidFlight)
                : latestOutbox.timerDirty,
              handoverDirty: isFirstBatch
                ? latestOutbox.handoverDirty &&
                  (!outbox.handoverDirty || handoverChangedMidFlight)
                : latestOutbox.handoverDirty,
            });
            pushedAnything = true;
          }

          // Also clear any orphaned IDs that were in outbox.activityIds but no longer in localWs.activities
          const remainingCheck = readOutbox(code);
          const presentLocalIds = new Set(localWs.activities.map((a) => a.id));
          const cleanedIds = remainingCheck.activityIds.filter(
            (id) => !idSet.has(id) || presentLocalIds.has(id)
          );
          if (cleanedIds.length !== remainingCheck.activityIds.length) {
            writeOutbox(code, { ...remainingCheck, activityIds: cleanedIds });
          }
        }
      }

      // 2. Pull incremental remote changes since cursor (filtered by server_updated_at on server)
      const cursor = readCursor(code);
      const pullStart = Date.now();
      const { data: pullData, error: pullErr } = await client.rpc(
        "nestnote_pull_changes",
        {
          p_family_code: code,
          p_pin_hash: pinHash,
          p_since: cursor,
        }
      );

      if (pullErr) {
        const errCode = this.classifySupabaseError(pullErr);
        this.setStatus("error", errCode);
        if (!this.isNonRetryableError(errCode)) this.scheduleRetry();
        return "error";
      }

      const pullRes = pullData as RpcPullResult | null;
      if (!pullRes || !pullRes.ok) {
        const errCode = this.classifyRpcError(pullRes?.error);
        this.connected = false;
        this.teardownChannel();
        this.setStatus("error", errCode);
        return "error";
      }

      updateServerClockOffset(pullRes.server_time, pullStart);

      // 3. Validate & LWW merge remote data into local workspace
      const currentLocal = this.local.loadWorkspace(code);
      const remoteFamily = pullRes.family;
      const validatedBaby =
        validateBabyProfile(remoteFamily?.baby) ?? currentLocal.baby;
      const validatedTimer = validateActiveTimer(remoteFamily?.activeTimer);
      const validatedNote = validateHandoverNote(remoteFamily?.handoverNote);

      const remoteActivities: ActivityEvent[] = [];
      if (Array.isArray(pullRes.activities)) {
        for (const rawAct of pullRes.activities) {
          const valid = validateActivityEvent(rawAct);
          if (valid) remoteActivities.push(valid);
        }
      }

      const incomingWs: FamilyWorkspace = {
        familyCode: code,
        baby: validatedBaby,
        babyUpdatedAt:
          typeof remoteFamily?.babyUpdatedAt === "string"
            ? remoteFamily.babyUpdatedAt
            : undefined,
        activities: remoteActivities,
        activeTimer: validatedTimer,
        timerUpdatedAt:
          typeof remoteFamily?.timerUpdatedAt === "string"
            ? remoteFamily.timerUpdatedAt
            : undefined,
        handoverNote: validatedNote,
        handoverUpdatedAt:
          typeof remoteFamily?.handoverUpdatedAt === "string"
            ? remoteFamily.handoverUpdatedAt
            : undefined,
        updatedAt:
          typeof remoteFamily?.updatedAt === "string"
            ? remoteFamily.updatedAt
            : new Date().toISOString(),
      };

      const merged = mergeWorkspacesById(currentLocal, incomingWs);

      // Persist merged workspace locally without re-enqueueing into outbox
      const beforeSnapshot = JSON.stringify({
        b: currentLocal.baby,
        bu: currentLocal.babyUpdatedAt,
        t: currentLocal.activeTimer,
        tu: currentLocal.timerUpdatedAt,
        h: currentLocal.handoverNote,
        hu: currentLocal.handoverUpdatedAt,
        a: currentLocal.activities,
      });
      const afterSnapshot = JSON.stringify({
        b: merged.baby,
        bu: merged.babyUpdatedAt,
        t: merged.activeTimer,
        tu: merged.timerUpdatedAt,
        h: merged.handoverNote,
        hu: merged.handoverUpdatedAt,
        a: merged.activities,
      });

      if (beforeSnapshot !== afterSnapshot) {
        this.local.saveWorkspace(merged);
        this.notifyWorkspace(code, merged);
      }

      if (pullRes.server_time) {
        writeCursor(code, pullRes.server_time);
      }

      // 4. Notify peer devices on Realtime Broadcast channel
      if (pushedAnything && this.channel) {
        void this.channel.send({
          type: "broadcast",
          event: "sync_poke",
          payload: {
            senderId: this.clientId,
            updatedAt: getSyncedNowIso(),
          },
        });
      }

      this.retryAttempt = 0;
      this.setStatus("synced", null);

      // If new writes arrived during sync, schedule another flush
      if (countOutboxItems(readOutbox(code)) > 0) {
        this.scheduleFlush();
      }

      return "synced";
    } catch {
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      this.setStatus(isOffline ? "offline" : "error", "network");
      if (!isOffline) this.scheduleRetry();
      return isOffline ? "offline" : "error";
    }
  }
}

export const cloudStorage = new SupabaseSyncAdapter();
