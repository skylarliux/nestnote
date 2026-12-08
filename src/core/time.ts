/**
 * Pure TypeScript date/time helpers for cross-platform reuse (Web PWA / Mini-Program / App).
 */

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Format a Date or ISO string as local YYYY-MM-DD */
export function toLocalDateString(input: Date | string): string {
  const d = typeof input === "string" ? new Date(input) : input;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Format a Date or ISO string as local YYYY-MM-DDTHH:mm (for <input type="datetime-local">) */
export function toDateTimeLocalValue(input: Date | string): string {
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return toDateTimeLocalValue(new Date());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
}

/** Parse a local YYYY-MM-DDTHH:mm string into an ISO string */
export function fromDateTimeLocalValue(val: string): string {
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

/** Format a Date or ISO string as HH:mm */
export function formatClock(input: Date | string): string {
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Format duration in minutes into readable string */
export function formatDurationMinutes(mins: number, locale: "zh" | "en"): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (locale === "zh") {
    if (h === 0) return `${m} 分钟`;
    if (m === 0) return `${h} 小时`;
    return `${h}小时${m}分`;
  }
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Compute non-negative minutes between two ISO timestamps */
export function diffMinutes(startIso: string, endIso: string): number {
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.max(0, Math.round((e - s) / 60_000));
}

/** Shift a Date or ISO string by deltaMinutes and return ISO string */
export function shiftMinutesIso(input: Date | string, deltaMinutes: number): string {
  const base = typeof input === "string" ? new Date(input) : input;
  return new Date(base.getTime() + deltaMinutes * 60_000).toISOString();
}

/** Generate a collision-resistant ActivityEvent ID */
export function generateActivityId(): string {
  const uuid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `act-${uuid}`;
}

// ---------------------------------------------------------------------------
// Server clock offset correction (prevents client clock skew from breaking LWW)
// ---------------------------------------------------------------------------

const MAX_CLOCK_OFFSET_MS = 365 * 86_400_000;
const CLOCK_OFFSET_DEADBAND_MS = 1500;

let serverClockOffsetMs = 0;

/**
 * Update the estimated offset (serverTime - clientTime) from a trusted server timestamp.
 * Uses request midpoint when requestStartedAtMs is provided to discount network RTT.
 */
export function updateServerClockOffset(
  serverTimeIso: string | undefined,
  requestStartedAtMs?: number
): void {
  if (!serverTimeIso) return;
  const serverMs = Date.parse(serverTimeIso);
  if (Number.isNaN(serverMs)) return;

  const nowMs = Date.now();
  const clientRefMs =
    typeof requestStartedAtMs === "number" &&
    Number.isFinite(requestStartedAtMs) &&
    requestStartedAtMs <= nowMs
      ? Math.round((requestStartedAtMs + nowMs) / 2)
      : nowMs;

  const delta = serverMs - clientRefMs;
  if (!Number.isFinite(delta) || Math.abs(delta) > MAX_CLOCK_OFFSET_MS) return;

  serverClockOffsetMs = Math.abs(delta) < CLOCK_OFFSET_DEADBAND_MS ? 0 : delta;
}

export function getServerClockOffsetMs(): number {
  return serverClockOffsetMs;
}

export function resetServerClockOffset(): void {
  serverClockOffsetMs = 0;
}

/** Current epoch ms adjusted by the latest server clock offset */
export function getSyncedNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

/** Current ISO timestamp adjusted by the latest server clock offset (use for LWW metadata) */
export function getSyncedNowIso(): string {
  return new Date(getSyncedNowMs()).toISOString();
}
