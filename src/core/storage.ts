import { buildDemoWorkspace } from "./demoData";
import { generateActivityId } from "./time";
import type {
  ActiveTimer,
  ActivityEditEntry,
  ActivityEvent,
  ActivityType,
  BabyProfile,
  BreastSide,
  CaregiverRole,
  CaregiverSession,
  DiaperKind,
  DiaperPayload,
  FamilyWorkspace,
  FeedingMethod,
  FeedingPayload,
  HandoverNote,
  Locale,
  SleepPayload,
  SnapshotMergePreview,
  StoolColor,
  StoolTexture,
  SyncErrorCode,
  SyncStatus,
  WakeReason,
} from "./types";

const SESSION_KEY = "nestnote:session:v1";
const LOCALE_KEY = "nestnote:locale:v1";
const NIGHT_KEY = "nestnote:night:v1";
const FEED_MODE_KEY = "nestnote:feedmode:v1";
const WORKSPACE_PREFIX = "nestnote:ws:v1:";
const BACKUP_PREFIX = "nestnote:backup:v1:";
const OUTBOX_PREFIX = "nestnote:outbox:v1:";
const SYNC_CURSOR_PREFIX = "nestnote:cursor:v1:";

export const STORAGE_KEYS = {
  session: SESSION_KEY,
  locale: LOCALE_KEY,
  night: NIGHT_KEY,
  feedMode: FEED_MODE_KEY,
  workspacePrefix: WORKSPACE_PREFIX,
  outboxPrefix: OUTBOX_PREFIX,
  syncCursorPrefix: SYNC_CURSOR_PREFIX,
} as const;

/**
 * StorageAdapter interface:
 * Phase 1 uses LocalStorageAdapter (local-first, offline-ready).
 * Phase 2 extends it with optional cloud sync methods (SupabaseAdapter)
 * while keeping synchronous 0ms loadWorkspace / saveWorkspace contracts.
 */
export interface StorageAdapter {
  readonly syncStatus: SyncStatus;
  getSyncStatus(): SyncStatus;
  getLastSyncError?(): SyncErrorCode;
  getPendingCount?(familyCode: string): number;
  subscribeSyncStatus?(listener: (status: SyncStatus) => void): () => void;
  subscribeWorkspace?(
    familyCode: string,
    listener: (ws: FamilyWorkspace) => void
  ): () => void;
  connectFamilyCloud?(
    session: CaregiverSession
  ): Promise<{ ok: boolean; error?: SyncErrorCode }>;
  changeFamilyPin?(
    session: CaregiverSession,
    newPin: string
  ): Promise<{ ok: boolean; error?: SyncErrorCode }>;
  disconnectFamilyCloud?(): void;
  syncNow?(familyCode: string): Promise<SyncStatus>;
  loadWorkspace(familyCode: string): FamilyWorkspace;
  saveWorkspace(ws: FamilyWorkspace): void;
  resetDemoWorkspace(familyCode: string): FamilyWorkspace;
}

export const DEMO_CODES: Record<
  string,
  { role: CaregiverRole; defaultNameZh: string; defaultNameEn: string }
> = {
  "MAMA-2026": { role: "mom", defaultNameZh: "妈妈", defaultNameEn: "Mom" },
  "NURSE-2026": {
    role: "nanny",
    defaultNameZh: "李阿姨",
    defaultNameEn: "Nurse Li",
  },
  "DEMO-2026": { role: "mom", defaultNameZh: "妈妈", defaultNameEn: "Mom" },
};

export function isDemoCode(code: string): boolean {
  return normalizeFamilyCode(code) in DEMO_CODES;
}

export function normalizeFamilyCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
}

const FAMILY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateFamilyCode(): string {
  let suffix = "";
  for (let i = 0; i < 8; i += 1) {
    const idx = Math.floor(Math.random() * FAMILY_CODE_ALPHABET.length);
    suffix += FAMILY_CODE_ALPHABET[idx];
  }
  return `BABY-${suffix}`;
}

export function isValidFamilyPin(pin: string): boolean {
  const trimmed = pin.trim();
  return trimmed.length >= 6 && /[A-Za-z]/.test(trimmed) && /[0-9]/.test(trimmed);
}

export class LocalStorageAdapter implements StorageAdapter {
  get syncStatus(): SyncStatus {
    return this.getSyncStatus();
  }

  getSyncStatus(): SyncStatus {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return "offline";
    }
    return "local";
  }

  getLastSyncError(): SyncErrorCode {
    return null;
  }

  getPendingCount(): number {
    return 0;
  }

  subscribeSyncStatus(listener: (status: SyncStatus) => void): () => void {
    if (typeof window === "undefined") return () => {};
    const notify = () => listener(this.getSyncStatus());
    window.addEventListener("online", notify);
    window.addEventListener("offline", notify);
    return () => {
      window.removeEventListener("online", notify);
      window.removeEventListener("offline", notify);
    };
  }

  async syncNow(): Promise<SyncStatus> {
    return this.getSyncStatus();
  }

  loadWorkspace(familyCode: string): FamilyWorkspace {
    const code = normalizeFamilyCode(familyCode);
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(WORKSPACE_PREFIX + code);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as FamilyWorkspace;
          if (parsed.activeTimer && parsed.activeTimer.type !== "sleep") {
            parsed.activeTimer = null;
          }
          return parsed;
        } catch {
          // fallback below
        }
      }
    }

    // Demo codes start preloaded; new custom codes also start with a clean or demo starter
    const isDemo = code in DEMO_CODES;
    const ws = isDemo
      ? buildDemoWorkspace(code)
      : {
          familyCode: code,
          baby: {
            name: "宝宝",
            birthDate: new Date(Date.now() - 45 * 86_400_000)
              .toISOString()
              .slice(0, 10),
            weightKg: 4.8,
            feedingPreference: "mixed" as const,
          },
          activities: [] as ActivityEvent[],
          activeTimer: null,
          updatedAt: new Date().toISOString(),
        };

    this.saveWorkspace(ws);
    return ws;
  }

  saveWorkspace(ws: FamilyWorkspace): void {
    if (typeof window === "undefined") return;
    const code = normalizeFamilyCode(ws.familyCode);
    window.localStorage.setItem(
      WORKSPACE_PREFIX + code,
      JSON.stringify({ ...ws, updatedAt: new Date().toISOString() })
    );
  }

  resetDemoWorkspace(familyCode: string): FamilyWorkspace {
    const ws = buildDemoWorkspace(normalizeFamilyCode(familyCode));
    this.saveWorkspace(ws);
    return ws;
  }
}

export const storage = new LocalStorageAdapter();

export function loadSession(): CaregiverSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CaregiverSession;
  } catch {
    return null;
  }
}

export function saveSession(session: CaregiverSession | null): void {
  if (typeof window === "undefined") return;
  if (!session) {
    window.localStorage.removeItem(SESSION_KEY);
  } else {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
}

export function loadLocale(): Locale {
  if (typeof window === "undefined") return "zh";
  const val = window.localStorage.getItem(LOCALE_KEY);
  return val === "en" ? "en" : "zh";
}

export function saveLocale(locale: Locale): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LOCALE_KEY, locale);
}

export function loadNightMode(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(NIGHT_KEY) === "1";
}

export function saveNightMode(night: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(NIGHT_KEY, night ? "1" : "0");
}

export function hasFeedModePreference(): boolean {
  if (typeof window === "undefined") return false;
  const val = window.localStorage.getItem(FEED_MODE_KEY);
  return val === "breast" || val === "bottle";
}

export function loadFeedModePreference(): "breast" | "bottle" {
  if (typeof window === "undefined") return "breast";
  return window.localStorage.getItem(FEED_MODE_KEY) === "bottle"
    ? "bottle"
    : "breast";
}

export function saveFeedModePreference(mode: "breast" | "bottle"): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(FEED_MODE_KEY, mode);
}

// ---------------------------------------------------------------------------
// Runtime validation for imported snapshots and JSON backup files
// ---------------------------------------------------------------------------

const VALID_ROLES = new Set<CaregiverRole>([
  "mom",
  "dad",
  "nanny",
  "grandparent",
  "other",
]);
const VALID_ACTIVITY_TYPES = new Set<ActivityType>([
  "feeding",
  "diaper",
  "sleep",
]);
const VALID_FEED_METHODS = new Set<FeedingMethod>([
  "breast",
  "bottle",
  "formula",
  "mixed",
]);
const VALID_BREAST_SIDES = new Set<BreastSide>(["left", "right", "both"]);
const VALID_DIAPER_KINDS = new Set<DiaperKind>(["wet", "dirty", "both"]);
const VALID_STOOL_COLORS = new Set<StoolColor>([
  "yellow",
  "mustard",
  "green",
  "brown",
  "pale",
  "red_streak",
]);
const VALID_STOOL_TEXTURES = new Set<StoolTexture>([
  "soft",
  "seedy",
  "watery",
  "firm",
  "mucus",
]);
const VALID_WAKE_REASONS = new Set<WakeReason>([
  "natural",
  "hungry",
  "diaper",
  "gas_moro",
  "put_down",
  "noise",
]);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function isValidIsoDate(val: unknown): val is string {
  return typeof val === "string" && val.length > 0 && !Number.isNaN(Date.parse(val));
}

export function validateBabyProfile(raw: unknown): BabyProfile | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.name !== "string" || !raw.name.trim()) return null;
  if (typeof raw.birthDate !== "string" || Number.isNaN(Date.parse(raw.birthDate))) {
    return null;
  }
  const pref = VALID_FEED_METHODS.has(raw.feedingPreference as FeedingMethod)
    ? (raw.feedingPreference as FeedingMethod)
    : "mixed";
  const weightKg =
    typeof raw.weightKg === "number" && Number.isFinite(raw.weightKg) && raw.weightKg > 0
      ? raw.weightKg
      : undefined;
  return {
    name: raw.name.trim(),
    birthDate: raw.birthDate.slice(0, 10),
    weightKg,
    feedingPreference: pref,
  };
}

export function validateActivityEvent(raw: unknown): ActivityEvent | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  if (!VALID_ACTIVITY_TYPES.has(raw.type as ActivityType)) return null;
  if (!isValidIsoDate(raw.startAt)) return null;

  const type = raw.type as ActivityType;
  const endAt = isValidIsoDate(raw.endAt) ? raw.endAt : undefined;
  const updatedAt = isValidIsoDate(raw.updatedAt) ? raw.updatedAt : undefined;
  const deletedAt = isValidIsoDate(raw.deletedAt) ? raw.deletedAt : undefined;

  const caregiverName =
    typeof raw.caregiverName === "string" && raw.caregiverName.trim()
      ? raw.caregiverName.trim()
      : "照护者";
  const caregiverRole: CaregiverRole = VALID_ROLES.has(
    raw.caregiverRole as CaregiverRole
  )
    ? (raw.caregiverRole as CaregiverRole)
    : "other";
  const note =
    typeof raw.note === "string" && raw.note.trim() ? raw.note.trim() : undefined;

  let feeding: FeedingPayload | undefined;
  if (type === "feeding") {
    if (!isPlainRecord(raw.feeding)) return null;
    const method: FeedingMethod = VALID_FEED_METHODS.has(
      raw.feeding.method as FeedingMethod
    )
      ? (raw.feeding.method as FeedingMethod)
      : "bottle";
    feeding = {
      method,
      amountMl:
        typeof raw.feeding.amountMl === "number" &&
        Number.isFinite(raw.feeding.amountMl) &&
        raw.feeding.amountMl >= 0
          ? raw.feeding.amountMl
          : undefined,
      durationMin:
        typeof raw.feeding.durationMin === "number" &&
        Number.isFinite(raw.feeding.durationMin) &&
        raw.feeding.durationMin >= 0
          ? raw.feeding.durationMin
          : undefined,
      side: VALID_BREAST_SIDES.has(raw.feeding.side as BreastSide)
        ? (raw.feeding.side as BreastSide)
        : undefined,
    };
  }

  let diaper: DiaperPayload | undefined;
  if (type === "diaper") {
    if (!isPlainRecord(raw.diaper)) return null;
    const kind: DiaperKind = VALID_DIAPER_KINDS.has(raw.diaper.kind as DiaperKind)
      ? (raw.diaper.kind as DiaperKind)
      : "wet";
    const urine =
      raw.diaper.urineAmount === "light" ||
      raw.diaper.urineAmount === "normal" ||
      raw.diaper.urineAmount === "heavy"
        ? raw.diaper.urineAmount
        : undefined;
    diaper = {
      kind,
      stoolColor: VALID_STOOL_COLORS.has(raw.diaper.stoolColor as StoolColor)
        ? (raw.diaper.stoolColor as StoolColor)
        : undefined,
      stoolTexture: VALID_STOOL_TEXTURES.has(
        raw.diaper.stoolTexture as StoolTexture
      )
        ? (raw.diaper.stoolTexture as StoolTexture)
        : undefined,
      urineAmount: urine,
    };
  }

  let sleep: SleepPayload | undefined;
  if (type === "sleep" && isPlainRecord(raw.sleep)) {
    sleep = {
      quality:
        raw.sleep.quality === "calm" || raw.sleep.quality === "restless"
          ? raw.sleep.quality
          : undefined,
      location:
        raw.sleep.location === "crib" ||
        raw.sleep.location === "arms" ||
        raw.sleep.location === "stroller"
          ? raw.sleep.location
          : undefined,
      wakeReason: VALID_WAKE_REASONS.has(raw.sleep.wakeReason as WakeReason)
        ? (raw.sleep.wakeReason as WakeReason)
        : undefined,
    };
  }

  let editHistory: ActivityEditEntry[] | undefined;
  if (Array.isArray(raw.editHistory)) {
    const validEntries: ActivityEditEntry[] = [];
    for (const item of raw.editHistory) {
      if (
        isPlainRecord(item) &&
        isValidIsoDate(item.editedAt) &&
        typeof item.editorName === "string" &&
        typeof item.summary === "string"
      ) {
        validEntries.push({
          editedAt: item.editedAt,
          editorName: item.editorName,
          editorRole: VALID_ROLES.has(item.editorRole as CaregiverRole)
            ? (item.editorRole as CaregiverRole)
            : "other",
          summary: item.summary,
        });
      }
    }
    if (validEntries.length > 0) editHistory = validEntries;
  }

  return {
    id: raw.id.trim(),
    type,
    startAt: raw.startAt,
    endAt,
    updatedAt,
    deletedAt,
    caregiverName,
    caregiverRole,
    note,
    feeding,
    diaper,
    sleep,
    editHistory,
  };
}

export function validateActiveTimer(raw: unknown): ActiveTimer | null {
  if (!isPlainRecord(raw)) return null;
  if (raw.type !== "sleep" || !isValidIsoDate(raw.startedAt)) return null;
  return {
    type: "sleep",
    startedAt: raw.startedAt,
  };
}

export function validateHandoverNote(raw: unknown): HandoverNote | undefined {
  if (!isPlainRecord(raw)) return undefined;
  if (typeof raw.text !== "string" || !raw.text.trim()) return undefined;
  if (!isValidIsoDate(raw.updatedAt)) return undefined;
  return {
    text: raw.text,
    updatedAt: raw.updatedAt,
    authorName:
      typeof raw.authorName === "string" && raw.authorName.trim()
        ? raw.authorName.trim()
        : "照护者",
    authorRole: VALID_ROLES.has(raw.authorRole as CaregiverRole)
      ? (raw.authorRole as CaregiverRole)
      : "other",
  };
}

/**
 * Validates and normalizes either a compact snapshot payload ({ c, b, a, t, h })
 * or a full FamilyWorkspace backup JSON ({ familyCode, baby, activities, ... }).
 * Returns null if required fields are missing or corrupted.
 */
export function validateAndNormalizeWorkspace(
  raw: unknown
): FamilyWorkspace | null {
  if (!isPlainRecord(raw)) return null;

  const isCompact = "b" in raw && "a" in raw;
  const rawBaby = isCompact ? raw.b : raw.baby;
  const rawActivities = isCompact ? raw.a : raw.activities;
  const rawCode = isCompact ? raw.c : raw.familyCode;
  const rawTimer = isCompact ? raw.t : raw.activeTimer;
  const rawNote = isCompact ? raw.h : raw.handoverNote;
  const rawBabyUpdatedAt = isCompact ? raw.bu : raw.babyUpdatedAt;
  const rawTimerUpdatedAt = isCompact ? raw.tu : raw.timerUpdatedAt;
  const rawHandoverUpdatedAt = isCompact ? raw.hu : raw.handoverUpdatedAt;
  const rawUpdatedAt = raw.updatedAt;

  const baby = validateBabyProfile(rawBaby);
  if (!baby) return null;
  if (!Array.isArray(rawActivities)) return null;

  const activities: ActivityEvent[] = [];
  for (const item of rawActivities) {
    const valid = validateActivityEvent(item);
    if (!valid) return null;
    activities.push(valid);
  }

  const familyCode =
    typeof rawCode === "string" && normalizeFamilyCode(rawCode)
      ? normalizeFamilyCode(rawCode)
      : "BABY-SYNC";

  const babyUpdatedAt = isValidIsoDate(rawBabyUpdatedAt)
    ? rawBabyUpdatedAt
    : undefined;
  const timerUpdatedAt = isValidIsoDate(rawTimerUpdatedAt)
    ? rawTimerUpdatedAt
    : undefined;
  const handoverUpdatedAt = isValidIsoDate(rawHandoverUpdatedAt)
    ? rawHandoverUpdatedAt
    : undefined;

  return {
    familyCode,
    baby,
    ...(babyUpdatedAt ? { babyUpdatedAt } : {}),
    activities,
    activeTimer: validateActiveTimer(rawTimer),
    ...(timerUpdatedAt ? { timerUpdatedAt } : {}),
    handoverNote: validateHandoverNote(rawNote),
    ...(handoverUpdatedAt ? { handoverUpdatedAt } : {}),
    updatedAt: isValidIsoDate(rawUpdatedAt)
      ? rawUpdatedAt
      : new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Base64 helpers (chunked to avoid stack overflow on large payloads)
// ---------------------------------------------------------------------------

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let bin = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...slice);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Synchronous NN2 snapshot encoder (UTF-8 safe Base64).
 * Kept for backward compatibility and fallback when CompressionStream is unavailable.
 */
export function encodeSyncSnapshot(ws: FamilyWorkspace): string {
  const payload = {
    v: 2,
    c: ws.familyCode,
    b: ws.baby,
    bu: ws.babyUpdatedAt,
    a: ws.activities,
    t: ws.activeTimer ?? null,
    tu: ws.timerUpdatedAt,
    h: ws.handoverNote ?? null,
    hu: ws.handoverUpdatedAt,
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return "NN2:" + bytesToBase64(bytes);
}

/**
 * Compressed NN3 snapshot encoder (deflate-raw + Base64).
 * Dramatically shrinks long history snapshots for WeChat sharing.
 * Smoothly falls back to NN2 if CompressionStream is not supported.
 */
export async function encodeSyncSnapshotAsync(
  ws: FamilyWorkspace
): Promise<string> {
  if (typeof CompressionStream === "undefined") {
    return encodeSyncSnapshot(ws);
  }
  try {
    const payload = {
      v: 3,
      c: ws.familyCode,
      b: ws.baby,
      bu: ws.babyUpdatedAt,
      a: ws.activities,
      t: ws.activeTimer ?? null,
      tu: ws.timerUpdatedAt,
      h: ws.handoverNote ?? null,
      hu: ws.handoverUpdatedAt,
    };
    const json = JSON.stringify(payload);
    const inputBytes = new TextEncoder().encode(json);
    const stream = new Blob([inputBytes])
      .stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    const compressedBuffer = await new Response(stream).arrayBuffer();
    return "NN3:" + bytesToBase64(new Uint8Array(compressedBuffer));
  } catch {
    return encodeSyncSnapshot(ws);
  }
}

/**
 * Synchronous decoder for NN1 / NN2 snapshots with runtime validation.
 */
export function decodeSyncSnapshot(code: string): FamilyWorkspace | null {
  try {
    const trimmed = code.trim();
    const isV2 = trimmed.startsWith("NN2:");
    const isV1 = trimmed.startsWith("NN1:");
    if (!isV2 && !isV1) return null;
    const bytes = base64ToBytes(trimmed.slice(4));
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    const validated = validateAndNormalizeWorkspace(parsed);
    if (!validated) return null;
    if (isV1) {
      return {
        ...validated,
        activeTimer: null,
        handoverNote: undefined,
      };
    }
    return validated;
  } catch {
    return null;
  }
}

/**
 * Asynchronous decoder supporting NN3 (deflate-raw), NN2, and NN1 snapshots.
 */
export async function decodeSyncSnapshotAsync(
  code: string
): Promise<FamilyWorkspace | null> {
  const trimmed = code.trim();
  if (trimmed.startsWith("NN3:")) {
    if (typeof DecompressionStream === "undefined") return null;
    try {
      const compressedBytes = base64ToBytes(trimmed.slice(4));
      const stream = new Blob([compressedBytes])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      const decompressedBuffer = await new Response(stream).arrayBuffer();
      const json = new TextDecoder().decode(decompressedBuffer);
      const parsed: unknown = JSON.parse(json);
      return validateAndNormalizeWorkspace(parsed);
    } catch {
      return null;
    }
  }
  return decodeSyncSnapshot(trimmed);
}

/**
 * Export full workspace to formatted JSON string for file-level backup & sharing.
 */
export function exportWorkspaceToJson(ws: FamilyWorkspace): string {
  return JSON.stringify(
    {
      format: "nestnote-backup",
      version: 3,
      exportedAt: new Date().toISOString(),
      familyCode: ws.familyCode,
      baby: ws.baby,
      babyUpdatedAt: ws.babyUpdatedAt,
      activities: ws.activities,
      activeTimer: ws.activeTimer ?? null,
      timerUpdatedAt: ws.timerUpdatedAt,
      handoverNote: ws.handoverNote ?? null,
      handoverUpdatedAt: ws.handoverUpdatedAt,
      updatedAt: ws.updatedAt,
    },
    null,
    2
  );
}

/**
 * Parse and validate a JSON backup file into a normalized FamilyWorkspace.
 */
export function parseWorkspaceBackupJson(
  rawJson: string
): FamilyWorkspace | null {
  try {
    const parsed: unknown = JSON.parse(rawJson.trim());
    return validateAndNormalizeWorkspace(parsed);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Last-Write-Wins (LWW) Merge & Preview
// ---------------------------------------------------------------------------

export function getActivityVersionMs(act: ActivityEvent): number {
  const candidates = [act.updatedAt, act.deletedAt, act.endAt, act.startAt];
  for (const iso of candidates) {
    if (iso) {
      const ms = Date.parse(iso);
      if (!Number.isNaN(ms)) return ms;
    }
  }
  return 0;
}

export function shouldIncomingWin(
  existing: ActivityEvent,
  incoming: ActivityEvent
): boolean {
  const existingMs = getActivityVersionMs(existing);
  const incomingMs = getActivityVersionMs(incoming);
  if (incomingMs > existingMs) return true;
  if (incomingMs < existingMs) return false;
  // Tie-breaker: if timestamps are identical and incoming is soft-deleted while existing is not,
  // prefer the tombstone so deleted records do not resurrect.
  if (incoming.deletedAt && !existing.deletedAt) return true;
  return false;
}

export function previewMergeWorkspace(
  current: FamilyWorkspace,
  incoming: FamilyWorkspace
): SnapshotMergePreview {
  const currentById = new Map<string, ActivityEvent>();
  for (const act of current.activities) {
    currentById.set(act.id, act);
  }

  let newActivityCount = 0;
  let updatedCount = 0;
  let duplicateCount = 0;
  let incomingActiveCount = 0;

  for (const act of incoming.activities) {
    if (!act.deletedAt) incomingActiveCount++;
    const existing = currentById.get(act.id);
    if (!existing) {
      if (!act.deletedAt) {
        newActivityCount++;
      }
    } else if (shouldIncomingWin(existing, act)) {
      updatedCount++;
    } else {
      duplicateCount++;
    }
  }

  return {
    incomingCode: incoming.familyCode,
    incomingBabyName: incoming.baby.name,
    incomingActivityCount: incomingActiveCount,
    newActivityCount,
    updatedCount,
    duplicateCount,
    hasIncomingTimer: Boolean(incoming.activeTimer),
    hasIncomingHandoverNote: Boolean(incoming.handoverNote?.text),
    incomingWorkspace: incoming,
  };
}

export { generateActivityId };

export function backupWorkspaceLocally(ws: FamilyWorkspace): string | null {
  if (typeof window === "undefined") return null;
  const code = normalizeFamilyCode(ws.familyCode);
  const familyBackupPrefix = `${BACKUP_PREFIX}${code}:`;
  const key = `${familyBackupPrefix}${Date.now()}`;
  try {
    window.localStorage.setItem(key, JSON.stringify(ws));
    // Ring buffer: keep at most 3 latest backups for this family
    const matchingKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(familyBackupPrefix)) {
        matchingKeys.push(k);
      }
    }
    matchingKeys.sort(); // timestamp suffix sorts chronologically ascending
    while (matchingKeys.length > 3) {
      const oldest = matchingKeys.shift();
      if (oldest) window.localStorage.removeItem(oldest);
    }
    return key;
  } catch {
    return null;
  }
}

export function mergeWorkspacesById(
  current: FamilyWorkspace,
  incoming: FamilyWorkspace,
  options?: { adoptBabyProfile?: boolean; adoptActiveTimer?: boolean }
): FamilyWorkspace {
  const byId = new Map<string, ActivityEvent>();
  for (const act of current.activities) {
    byId.set(act.id, act);
  }
  for (const act of incoming.activities) {
    const existing = byId.get(act.id);
    if (!existing || shouldIncomingWin(existing, act)) {
      byId.set(act.id, act);
    }
  }

  const mergedActivities = Array.from(byId.values()).sort(
    (a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()
  );

  // 1. Handover note LWW (supports clearing note across devices, including Phase 1 upgrades without handoverUpdatedAt)
  let mergedNote = current.handoverNote;
  let mergedHandoverUpdatedAt = current.handoverUpdatedAt;
  const incHandoverMs = incoming.handoverUpdatedAt
    ? Date.parse(incoming.handoverUpdatedAt)
    : Number.NaN;
  if (!Number.isNaN(incHandoverMs)) {
    const currHandoverIso =
      current.handoverUpdatedAt ?? current.handoverNote?.updatedAt;
    const currHandoverMs = currHandoverIso
      ? Date.parse(currHandoverIso)
      : Number.NaN;
    if (Number.isNaN(currHandoverMs) || incHandoverMs > currHandoverMs) {
      mergedNote = incoming.handoverNote;
      mergedHandoverUpdatedAt = incoming.handoverUpdatedAt;
    }
  } else {
    // Legacy fallback (NN1 / NN2 snapshots without handoverUpdatedAt): pick newer non-empty handover note
    if (incoming.handoverNote) {
      if (
        !mergedNote ||
        new Date(incoming.handoverNote.updatedAt).getTime() >
          new Date(mergedNote.updatedAt).getTime()
      ) {
        mergedNote = incoming.handoverNote;
        mergedHandoverUpdatedAt = incoming.handoverNote.updatedAt;
      }
    }
  }

  // 2. Active timer LWW (supports clearing activeTimer to null across devices, including Phase 1 upgrades without timerUpdatedAt)
  let mergedTimer = current.activeTimer;
  let mergedTimerUpdatedAt = current.timerUpdatedAt;
  const incTimerMs = incoming.timerUpdatedAt
    ? Date.parse(incoming.timerUpdatedAt)
    : Number.NaN;
  if (!Number.isNaN(incTimerMs)) {
    const currTimerIso =
      current.timerUpdatedAt ?? current.activeTimer?.startedAt;
    const currTimerMs = currTimerIso ? Date.parse(currTimerIso) : Number.NaN;
    if (Number.isNaN(currTimerMs) || incTimerMs > currTimerMs) {
      mergedTimer = incoming.activeTimer;
      mergedTimerUpdatedAt = incoming.timerUpdatedAt;
    }
  } else {
    // Legacy fallback (NN1 / NN2 snapshots without timerUpdatedAt): Phase 1 behavior
    const adoptTimer = options?.adoptActiveTimer ?? !current.activeTimer;
    if (adoptTimer && incoming.activeTimer) {
      mergedTimer = incoming.activeTimer;
      mergedTimerUpdatedAt = incoming.activeTimer.startedAt;
    }
  }

  // 3. Baby profile LWW (explicit adoptBabyProfile option overrides when provided)
  let mergedBaby = current.baby;
  let mergedBabyUpdatedAt = current.babyUpdatedAt;
  if (options?.adoptBabyProfile === true) {
    mergedBaby = incoming.baby;
    mergedBabyUpdatedAt =
      incoming.babyUpdatedAt ?? current.babyUpdatedAt ?? new Date().toISOString();
  } else if (options?.adoptBabyProfile === false) {
    mergedBaby = current.baby;
    mergedBabyUpdatedAt = current.babyUpdatedAt;
  } else if (current.babyUpdatedAt && incoming.babyUpdatedAt) {
    const currMs = Date.parse(current.babyUpdatedAt);
    const incMs = Date.parse(incoming.babyUpdatedAt);
    if (!Number.isNaN(incMs) && (Number.isNaN(currMs) || incMs > currMs)) {
      mergedBaby = incoming.baby;
      mergedBabyUpdatedAt = incoming.babyUpdatedAt;
    }
  } else if (!current.babyUpdatedAt && incoming.babyUpdatedAt) {
    mergedBaby = incoming.baby;
    mergedBabyUpdatedAt = incoming.babyUpdatedAt;
  }

  return {
    familyCode: current.familyCode,
    baby: mergedBaby,
    ...(mergedBabyUpdatedAt ? { babyUpdatedAt: mergedBabyUpdatedAt } : {}),
    activities: mergedActivities,
    activeTimer: mergedTimer,
    ...(mergedTimerUpdatedAt ? { timerUpdatedAt: mergedTimerUpdatedAt } : {}),
    handoverNote: mergedNote,
    ...(mergedHandoverUpdatedAt
      ? { handoverUpdatedAt: mergedHandoverUpdatedAt }
      : {}),
    updatedAt: new Date().toISOString(),
  };
}

export { parseQuickText } from "./quickParser";
