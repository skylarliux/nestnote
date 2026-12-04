import { describe, expect, it } from "vitest";
import {
  decodeSyncSnapshotAsync,
  encodeSyncSnapshotAsync,
  generateFamilyCode,
  isValidFamilyPin,
  mergeWorkspacesById,
  normalizeFamilyCode,
  pruneExpiredTombstones,
  resolveNightMode,
} from "../storage";
import type { ActivityEvent, FamilyWorkspace } from "../types";

function makeWorkspace(overrides?: Partial<FamilyWorkspace>): FamilyWorkspace {
  return {
    familyCode: "7K9M2P4X",
    baby: {
      name: "暖暖",
      birthDate: "2026-09-01",
      weightKg: 5.0,
      feedingPreference: "mixed",
    },
    babyUpdatedAt: "2026-12-03T08:00:00.000Z",
    activities: [],
    activeTimer: null,
    updatedAt: "2026-12-03T08:00:00.000Z",
    ...overrides,
  };
}

describe("storage core helpers", () => {
  it("generates 8-character family codes and normalizes raw input", () => {
    const code = generateFamilyCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(normalizeFamilyCode("  duo duo-2026!@# ")).toBe("DUODUO-2026");
    expect(normalizeFamilyCode("7k9m2p4x")).toBe("7K9M2P4X");
  });

  it("validates family sync PINs (6+ chars with letters and numbers)", () => {
    expect(isValidFamilyPin("abc123")).toBe(true);
    expect(isValidFamilyPin("  Nest2026  ")).toBe(true);
    expect(isValidFamilyPin("123456")).toBe(false);
    expect(isValidFamilyPin("abcdef")).toBe(false);
    expect(isValidFamilyPin("a1b2c")).toBe(false);
  });

  it("resolves auto/on/off night mode windows accurately", () => {
    expect(resolveNightMode("on", new Date(2026, 11, 3, 12, 0))).toBe(true);
    expect(resolveNightMode("off", new Date(2026, 11, 3, 23, 0))).toBe(false);

    expect(resolveNightMode("auto", new Date(2026, 11, 3, 20, 59))).toBe(false);
    expect(resolveNightMode("auto", new Date(2026, 11, 3, 21, 0))).toBe(true);
    expect(resolveNightMode("auto", new Date(2026, 11, 3, 2, 15))).toBe(true);
    expect(resolveNightMode("auto", new Date(2026, 11, 3, 6, 29))).toBe(true);
    expect(resolveNightMode("auto", new Date(2026, 11, 3, 6, 30))).toBe(false);
    expect(resolveNightMode("auto", new Date(2026, 11, 3, 14, 0))).toBe(false);
  });

  it("prunes only tombstones older than 90 days while keeping active & recent deleted records", () => {
    const nowMs = Date.parse("2026-12-03T12:00:00.000Z");
    const list: ActivityEvent[] = [
      {
        id: "active-old",
        type: "feeding",
        startAt: "2025-01-01T08:00:00.000Z",
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "bottle", amountMl: 120 },
      },
      {
        id: "tombstone-89d",
        type: "diaper",
        startAt: "2026-09-01T08:00:00.000Z",
        deletedAt: new Date(nowMs - 89 * 86_400_000).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        diaper: { kind: "wet" },
      },
      {
        id: "tombstone-91d",
        type: "sleep",
        startAt: "2026-08-01T08:00:00.000Z",
        deletedAt: new Date(nowMs - 91 * 86_400_000).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
      },
    ];

    const pruned = pruneExpiredTombstones(list, nowMs, 90);
    expect(pruned.map((a) => a.id)).toEqual(["active-old", "tombstone-89d"]);
  });

  it("merges workspaces by ID with LWW edits, tombstone anti-resurrection, and timer clearing", () => {
    const current = makeWorkspace({
      activeTimer: { type: "sleep", startedAt: "2026-12-03T07:00:00.000Z" },
      timerUpdatedAt: "2026-12-03T07:00:00.000Z",
      activities: [
        {
          id: "act-1",
          type: "feeding",
          startAt: "2026-12-03T06:00:00.000Z",
          updatedAt: "2026-12-03T06:05:00.000Z",
          caregiverName: "妈妈",
          caregiverRole: "mom",
          feeding: { method: "bottle", amountMl: 100 },
        },
        {
          id: "act-2",
          type: "diaper",
          startAt: "2026-12-03T06:30:00.000Z",
          updatedAt: "2026-12-03T06:30:00.000Z",
          caregiverName: "妈妈",
          caregiverRole: "mom",
          diaper: { kind: "wet" },
        },
      ],
    });

    const incoming = makeWorkspace({
      activeTimer: null,
      timerUpdatedAt: "2026-12-03T08:15:00.000Z",
      activities: [
        {
          id: "act-1",
          type: "feeding",
          startAt: "2026-12-03T06:00:00.000Z",
          updatedAt: "2026-12-03T06:20:00.000Z",
          caregiverName: "李阿姨",
          caregiverRole: "nanny",
          feeding: { method: "bottle", amountMl: 130 },
        },
        {
          id: "act-2",
          type: "diaper",
          startAt: "2026-12-03T06:30:00.000Z",
          updatedAt: "2026-12-03T06:30:00.000Z",
          deletedAt: "2026-12-03T06:30:00.000Z",
          caregiverName: "妈妈",
          caregiverRole: "mom",
          diaper: { kind: "wet" },
        },
        {
          id: "act-3",
          type: "sleep",
          startAt: "2026-12-03T07:00:00.000Z",
          endAt: "2026-12-03T08:15:00.000Z",
          updatedAt: "2026-12-03T08:15:00.000Z",
          caregiverName: "李阿姨",
          caregiverRole: "nanny",
        },
      ],
    });

    const merged = mergeWorkspacesById(current, incoming);
    expect(merged.activeTimer).toBeNull();
    expect(merged.timerUpdatedAt).toBe("2026-12-03T08:15:00.000Z");

    const act1 = merged.activities.find((a) => a.id === "act-1");
    const act2 = merged.activities.find((a) => a.id === "act-2");
    const act3 = merged.activities.find((a) => a.id === "act-3");
    expect(act1?.feeding?.amountMl).toBe(130);
    expect(act2?.deletedAt).toBe("2026-12-03T06:30:00.000Z");
    expect(act3?.type).toBe("sleep");
  });

  it("performs fine-grained LWW merge for supplementsByDate and growthLogs", () => {
    const today = new Date().toISOString().slice(0, 10);
    const current = makeWorkspace({
      baby: {
        name: "暖暖",
        birthDate: "2026-09-01",
        weightKg: 5.0,
        feedingPreference: "mixed",
        supplementsByDate: {
          [today]: {
            d3: {
              checked: true,
              updatedAt: "2026-12-03T09:00:00.000Z",
              caregiverName: "妈妈",
            },
          },
        },
        growthLogs: [
          {
            id: "g1",
            date: "2026-11-15",
            weightKg: 4.8,
            updatedAt: "2026-11-15T10:00:00.000Z",
          },
        ],
      },
      babyUpdatedAt: "2026-12-03T09:00:00.000Z",
    });

    const incoming = makeWorkspace({
      baby: {
        name: "暖暖",
        birthDate: "2026-09-01",
        weightKg: 5.4,
        feedingPreference: "mixed",
        supplementsByDate: {
          [today]: {
            probiotics: {
              checked: true,
              updatedAt: "2026-12-03T09:30:00.000Z",
              caregiverName: "李阿姨",
            },
          },
        },
        growthLogs: [
          {
            id: "g2",
            date: "2026-12-03",
            weightKg: 5.4,
            updatedAt: "2026-12-03T09:30:00.000Z",
          },
        ],
      },
      babyUpdatedAt: "2026-12-03T09:30:00.000Z",
    });

    const merged = mergeWorkspacesById(current, incoming);
    expect(merged.baby.supplementsByDate?.[today]?.d3?.checked).toBe(true);
    expect(merged.baby.supplementsByDate?.[today]?.probiotics?.checked).toBe(true);
    expect(merged.baby.growthLogs?.map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(merged.baby.weightKg).toBe(5.4);
  });

  it("roundtrips NN3 compressed snapshots without losing baby metadata or activities", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const ws = makeWorkspace({
      baby: {
        name: "小暖",
        birthDate: "2026-09-10",
        weightKg: 5.3,
        feedingPreference: "breast",
        supplementsByDate: {
          [today]: {
            d3: {
              checked: true,
              updatedAt: "2026-12-03T09:15:00.000Z",
              caregiverName: "妈妈",
            },
          },
        },
        growthLogs: [
          {
            id: "gr-1",
            date: today,
            weightKg: 5.3,
            updatedAt: "2026-12-03T09:15:00.000Z",
          },
        ],
      },
      handoverNote: {
        text: "拍嗝顺利",
        updatedAt: "2026-12-03T09:20:00.000Z",
        authorName: "妈妈",
        authorRole: "mom",
      },
      handoverUpdatedAt: "2026-12-03T09:20:00.000Z",
      activities: [
        {
          id: "nn3-feed-1",
          type: "feeding",
          startAt: "2026-12-03T08:30:00.000Z",
          updatedAt: "2026-12-03T08:30:00.000Z",
          caregiverName: "妈妈",
          caregiverRole: "mom",
          feeding: { method: "bottle", amountMl: 120 },
        },
      ],
    });

    const encoded = await encodeSyncSnapshotAsync(ws);
    expect(encoded.startsWith("NN3:")).toBe(true);

    const decoded = await decodeSyncSnapshotAsync(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.familyCode).toBe("7K9M2P4X");
    expect(decoded?.baby.name).toBe("小暖");
    expect(decoded?.baby.supplementsByDate?.[today]?.d3?.checked).toBe(true);
    expect(decoded?.baby.growthLogs?.[0]?.weightKg).toBe(5.3);
    expect(decoded?.handoverNote?.text).toBe("拍嗝顺利");
    expect(decoded?.activities).toHaveLength(1);
    expect(decoded?.activities[0].feeding?.amountMl).toBe(120);
  });

  it("preserves active breastfeeding timer with side in NN3 snapshot roundtrip", async () => {
    const ws = makeWorkspace({
      activeTimer: {
        type: "breast",
        startedAt: "2026-12-03T10:00:00.000Z",
        side: "left",
      },
      timerUpdatedAt: "2026-12-03T10:00:00.000Z",
    });

    const encoded = await encodeSyncSnapshotAsync(ws);
    const decoded = await decodeSyncSnapshotAsync(encoded);
    expect(decoded?.activeTimer).toEqual({
      type: "breast",
      startedAt: "2026-12-03T10:00:00.000Z",
      side: "left",
    });
  });
});
