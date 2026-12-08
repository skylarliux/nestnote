import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { STORAGE_KEYS } from "../storage";
import { hashFamilyPin, SupabaseSyncAdapter } from "../supabaseSync";
import {
  getServerClockOffsetMs,
  getSyncedNowMs,
  resetServerClockOffset,
} from "../time";
import type { ActivityEvent, BabyProfile, CaregiverSession } from "../types";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function makeActivity(
  id: string,
  startAt: string,
  updatedAt: string
): ActivityEvent {
  return {
    id,
    type: "feeding",
    startAt,
    updatedAt,
    caregiverName: "妈妈",
    caregiverRole: "mom",
    feeding: { method: "bottle", amountMl: 120 },
  };
}

interface MockServerActivity extends ActivityEvent {
  serverUpdatedAt: string;
}

/**
 * In-memory simulator of the Supabase RPCs in supabase/schema.sql,
 * including server_updated_at filtering for pull_changes.
 */
function createMockSupabaseServer(initialServerTimeIso: string) {
  let serverNowIso = initialServerTimeIso;
  const families = new Map<
    string,
    {
      pinHash: string;
      baby: BabyProfile;
      babyUpdatedAt: string;
      activeTimer: unknown;
      timerUpdatedAt: string;
      handoverNote: unknown;
      handoverUpdatedAt: string;
      updatedAt: string;
    }
  >();
  const activities = new Map<string, Map<string, MockServerActivity>>();
  const pushBatches: ActivityEvent[][] = [];
  let forcedError: { rpc?: string; error?: string; networkError?: boolean } | null =
    null;

  const mockChannel = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
    send: vi.fn().mockResolvedValue("ok"),
  };

  const rpc = vi.fn(
    async (fnName: string, params: Record<string, unknown>) => {
      if (forcedError?.networkError) {
        return { data: null, error: { message: "Failed to fetch", status: 0 } };
      }
      if (forcedError?.error && (!forcedError.rpc || forcedError.rpc === fnName)) {
        return { data: { ok: false, error: forcedError.error }, error: null };
      }

      const code = String(params.p_family_code ?? "").toUpperCase();
      const pinHash = String(params.p_pin_hash ?? "");

      if (fnName === "nestnote_connect_family") {
        const existing = families.get(code);
        if (!existing) {
          families.set(code, {
            pinHash,
            baby: params.p_initial_baby as BabyProfile,
            babyUpdatedAt: String(params.p_baby_updated_at ?? serverNowIso),
            activeTimer: null,
            timerUpdatedAt: serverNowIso,
            handoverNote: null,
            handoverUpdatedAt: serverNowIso,
            updatedAt: serverNowIso,
          });
          activities.set(code, new Map());
          return {
            data: { ok: true, created: true, server_time: serverNowIso },
            error: null,
          };
        }
        if (existing.pinHash !== pinHash) {
          return { data: { ok: false, error: "invalid_pin" }, error: null };
        }
        return {
          data: { ok: true, created: false, server_time: serverNowIso },
          error: null,
        };
      }

      const fam = families.get(code);
      if (!fam || fam.pinHash !== pinHash) {
        return { data: { ok: false, error: "invalid_pin" }, error: null };
      }

      if (fnName === "nestnote_push_batch") {
        const meta = (params.p_family_meta as Record<string, unknown> | null) ?? null;
        if (meta && typeof meta.timerUpdatedAt === "string") {
          const incTimerMs = Date.parse(meta.timerUpdatedAt);
          const prevTimerMs = Date.parse(fam.timerUpdatedAt);
          if (!Number.isNaN(incTimerMs) && incTimerMs > prevTimerMs) {
            fam.activeTimer = meta.activeTimer ?? null;
            fam.timerUpdatedAt = meta.timerUpdatedAt;
          }
        }
        const batch = (params.p_activities as ActivityEvent[]) ?? [];
        if (batch.length > 100) {
          return {
            data: { ok: false, error: "payload_too_large" },
            error: null,
          };
        }
        pushBatches.push(batch);
        const famActs = activities.get(code) ?? new Map();
        for (const item of batch) {
          const prev = famActs.get(item.id);
          const incMs = Date.parse(item.updatedAt ?? item.startAt);
          const prevMs = prev ? Date.parse(prev.updatedAt ?? prev.startAt) : -1;
          if (!prev || incMs > prevMs) {
            famActs.set(item.id, {
              ...item,
              serverUpdatedAt: serverNowIso,
            });
          }
        }
        activities.set(code, famActs);
        return { data: { ok: true, server_time: serverNowIso }, error: null };
      }

      if (fnName === "nestnote_pull_changes") {
        const since = params.p_since ? Date.parse(String(params.p_since)) : null;
        const famActs = Array.from(activities.get(code)?.values() ?? []).filter(
          (a) => {
            if (since === null) return true;
            // Mirrors schema.sql: a.server_updated_at >= p_since - interval '2 seconds'
            return Date.parse(a.serverUpdatedAt) >= since - 2000;
          }
        );
        return {
          data: {
            ok: true,
            server_time: serverNowIso,
            family: {
              familyCode: code,
              baby: fam.baby,
              babyUpdatedAt: fam.babyUpdatedAt,
              activeTimer: fam.activeTimer,
              timerUpdatedAt: fam.timerUpdatedAt,
              handoverNote: fam.handoverNote,
              handoverUpdatedAt: fam.handoverUpdatedAt,
              updatedAt: fam.updatedAt,
            },
            activities: famActs,
          },
          error: null,
        };
      }

      return { data: { ok: false, error: "unauthorized" }, error: null };
    }
  );

  const client = {
    rpc,
    channel: vi.fn(() => mockChannel),
    removeChannel: vi.fn().mockResolvedValue("ok"),
  } as unknown as SupabaseClient;

  return {
    client,
    rpc,
    pushBatches,
    setServerTime(iso: string) {
      serverNowIso = iso;
    },
    setForcedError(
      err: { rpc?: string; error?: string; networkError?: boolean } | null
    ) {
      forcedError = err;
    },
  };
}

describe("SupabaseSyncAdapter", () => {
  let storageA: Storage;

  beforeEach(() => {
    storageA = createMemoryStorage();
    resetServerClockOffset();
    vi.stubGlobal("window", {
      localStorage: storageA,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", {
      visibilityState: "visible",
      addEventListener: vi.fn(),
    });
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetServerClockOffset();
  });

  it("P0-1 regression: syncs offline-backfilled activity with older client updatedAt via server_updated_at", async () => {
    const server = createMockSupabaseServer("2026-12-05T01:00:00.000Z");
    const session: CaregiverSession = {
      familyCode: "SYNC2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "abc123",
    };

    // Device A connects at 01:00
    const deviceA = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });
    const connA = await deviceA.connectFamilyCloud(session);
    expect(connA.ok).toBe(true);

    // Device B uses its own isolated localStorage and syncs at 03:00 (advancing B's cursor to 03:00)
    const storageB = createMemoryStorage();
    vi.stubGlobal("window", {
      localStorage: storageB,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    server.setServerTime("2026-12-05T03:00:00.000Z");
    const deviceB = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });
    const connB = await deviceB.connectFamilyCloud({
      ...session,
      caregiverName: "李阿姨",
      caregiverRole: "nanny",
    });
    expect(connB.ok).toBe(true);
    expect(storageB.getItem(STORAGE_KEYS.syncCursorPrefix + "SYNC2026")).toBe(
      "2026-12-05T03:00:00.000Z"
    );

    // Device A was offline at 02:00 and logged a night feeding with updatedAt = 02:00
    vi.stubGlobal("window", {
      localStorage: storageA,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const wsA = deviceA.loadWorkspace("SYNC2026");
    const nightFeed = makeActivity(
      "act-night-02",
      "2026-12-05T02:00:00.000Z",
      "2026-12-05T02:00:00.000Z"
    );
    deviceA.saveWorkspace({
      ...wsA,
      activities: [nightFeed, ...wsA.activities],
    });

    // Device A reconnects at 08:00 and pushes
    server.setServerTime("2026-12-05T08:00:00.000Z");
    const statusA = await deviceA.syncNow("SYNC2026");
    expect(statusA).toBe("synced");

    // Device B syncs at 08:01 with cursor still at 03:00 -> MUST receive act-night-02!
    vi.stubGlobal("window", {
      localStorage: storageB,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    server.setServerTime("2026-12-05T08:01:00.000Z");
    const statusB = await deviceB.syncNow("SYNC2026");
    expect(statusB).toBe("synced");

    const wsB = deviceB.loadWorkspace("SYNC2026");
    expect(wsB.activities.some((a) => a.id === "act-night-02")).toBe(true);
  });

  it("splits outbox pushes larger than 100 activities into chunks of 100", async () => {
    const server = createMockSupabaseServer("2026-12-05T10:00:00.000Z");
    const adapter = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });
    const session: CaregiverSession = {
      familyCode: "BATCH2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "pin1234",
    };

    await adapter.connectFamilyCloud(session);
    server.pushBatches.length = 0;

    const ws = adapter.loadWorkspace("BATCH2026");
    const bulk: ActivityEvent[] = Array.from({ length: 150 }, (_, i) =>
      makeActivity(
        `act-bulk-${i}`,
        new Date(Date.parse("2026-12-05T00:00:00.000Z") + i * 60_000).toISOString(),
        new Date(Date.parse("2026-12-05T00:00:00.000Z") + i * 60_000).toISOString()
      )
    );
    adapter.saveWorkspace({ ...ws, activities: bulk });
    expect(adapter.getPendingCount("BATCH2026")).toBe(150);

    const status = await adapter.syncNow("BATCH2026");
    expect(status).toBe("synced");
    expect(server.pushBatches.map((b) => b.length)).toEqual([100, 50]);
    expect(adapter.getPendingCount("BATCH2026")).toBe(0);
  });

  it("handles invalid_pin and rate_limited without retrying", async () => {
    const server = createMockSupabaseServer("2026-12-05T10:00:00.000Z");
    const adapter = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });

    // Create family with pin1234
    await adapter.connectFamilyCloud({
      familyCode: "SEC2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "pin1234",
    });

    // Wrong PIN
    const badRes = await adapter.connectFamilyCloud({
      familyCode: "SEC2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "wrong99",
    });
    expect(badRes).toEqual({ ok: false, error: "invalid_pin" });
    expect(adapter.getLastSyncError()).toBe("invalid_pin");

    // Rate limited
    server.setForcedError({ error: "rate_limited" });
    const rlRes = await adapter.connectFamilyCloud({
      familyCode: "SEC2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "pin1234",
    });
    expect(rlRes).toEqual({ ok: false, error: "rate_limited" });
    expect(adapter.getLastSyncError()).toBe("rate_limited");
  });

  it("preserves outbox on network failure and flushes on recovery", async () => {
    const server = createMockSupabaseServer("2026-12-05T10:00:00.000Z");
    const adapter = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });
    await adapter.connectFamilyCloud({
      familyCode: "NET2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "pin1234",
    });

    const ws = adapter.loadWorkspace("NET2026");
    adapter.saveWorkspace({
      ...ws,
      activities: [
        makeActivity(
          "act-offline-1",
          "2026-12-05T10:05:00.000Z",
          "2026-12-05T10:05:00.000Z"
        ),
      ],
    });

    server.setForcedError({ networkError: true });
    const failed = await adapter.syncNow("NET2026");
    expect(failed).toBe("error");
    expect(adapter.getLastSyncError()).toBe("network");
    expect(adapter.getPendingCount("NET2026")).toBe(1);

    // Recover network
    server.setForcedError(null);
    const recovered = await adapter.syncNow("NET2026");
    expect(recovered).toBe("synced");
    expect(adapter.getPendingCount("NET2026")).toBe(0);
    adapter.disconnectFamilyCloud();
  });

  it("computes server clock offset from server_time to protect LWW from client skew", async () => {
    const aheadMs = Date.now() + 10 * 60_000; // server is +10 minutes ahead of client
    const server = createMockSupabaseServer(new Date(aheadMs).toISOString());
    const adapter = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });

    await adapter.connectFamilyCloud({
      familyCode: "CLK2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "pin1234",
    });

    const offset = getServerClockOffsetMs();
    expect(offset).toBeGreaterThan(9.5 * 60_000);
    expect(offset).toBeLessThan(10.5 * 60_000);
    expect(Math.abs(getSyncedNowMs() - aheadMs)).toBeLessThan(5000);

    const hash = await hashFamilyPin("CLK2026", "pin1234");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("preserves locally started activeTimer on first cloud creation instead of wiping to null", async () => {
    const server = createMockSupabaseServer("2026-12-05T14:30:00.000Z");
    const adapter = new SupabaseSyncAdapter({
      client: server.client,
      configured: true,
    });

    // User started sleep locally at 14:00 BEFORE connecting cloud at 14:30
    const initialWs = adapter.loadWorkspace("SLP2026");
    adapter.saveWorkspace({
      ...initialWs,
      activeTimer: { type: "sleep", startedAt: "2026-12-05T14:00:00.000Z" },
      timerUpdatedAt: "2026-12-05T14:00:00.000Z",
    });

    const conn = await adapter.connectFamilyCloud({
      familyCode: "SLP2026",
      caregiverName: "妈妈",
      caregiverRole: "mom",
      familyPin: "pin1234",
    });
    expect(conn.ok).toBe(true);

    // Active sleep must survive first cloud sync and not be wiped by server's default timer_updated_at=now()
    const afterConnect = adapter.loadWorkspace("SLP2026");
    expect(afterConnect.activeTimer).toEqual({
      type: "sleep",
      startedAt: "2026-12-05T14:00:00.000Z",
    });

    // Logging a diaper while still sleeping must keep the active sleep intact after sync
    adapter.saveWorkspace({
      ...afterConnect,
      activities: [
        {
          id: "act-diaper-1",
          type: "diaper",
          startAt: "2026-12-05T15:00:00.000Z",
          updatedAt: "2026-12-05T15:00:00.000Z",
          caregiverName: "妈妈",
          caregiverRole: "mom",
          diaper: { kind: "dirty" },
        },
        ...afterConnect.activities,
      ],
    });
    server.setServerTime("2026-12-05T15:00:05.000Z");
    const syncRes = await adapter.syncNow("SLP2026");
    expect(syncRes).toBe("synced");

    const afterDiaper = adapter.loadWorkspace("SLP2026");
    expect(afterDiaper.activeTimer).toEqual({
      type: "sleep",
      startedAt: "2026-12-05T14:00:00.000Z",
    });
    expect(afterDiaper.activities.some((a) => a.id === "act-diaper-1")).toBe(true);
    adapter.disconnectFamilyCloud();
  });
});
