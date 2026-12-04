import { describe, expect, it } from "vitest";
import {
  computeHealthSummary,
  predictNextFeeding,
  predictNextNap,
} from "../predictions";
import type { ActivityEvent, BabyProfile } from "../types";

const baby: BabyProfile = {
  name: "暖暖",
  birthDate: "2026-09-15", // ~79 days old on 2026-12-03
  weightKg: 5.4,
  feedingPreference: "mixed",
};

describe("predictions & health summary", () => {
  const now = new Date(2026, 11, 3, 15, 0, 0, 0);

  it("predicts next feeding based on recent same-period feeding intervals", () => {
    const activities: ActivityEvent[] = [
      {
        id: "f1",
        type: "feeding",
        startAt: new Date(2026, 11, 3, 8, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "bottle", amountMl: 120 },
      },
      {
        id: "f2",
        type: "feeding",
        startAt: new Date(2026, 11, 3, 11, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "bottle", amountMl: 120 },
      },
      {
        id: "f3",
        type: "feeding",
        startAt: new Date(2026, 11, 3, 14, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "bottle", amountMl: 120 },
      },
    ];

    const pred = predictNextFeeding(baby, activities, now);
    expect(pred).not.toBeNull();
    expect(pred?.avgIntervalMin).toBe(180);
    expect(pred?.minutesFromNow).toBe(120);
    expect(pred?.confidence).toBe("medium");
  });

  it("predicts next nap from wake windows and handles active sleep timer", () => {
    const activities: ActivityEvent[] = [
      {
        id: "s1",
        type: "sleep",
        startAt: new Date(2026, 11, 3, 9, 0).toISOString(),
        endAt: new Date(2026, 11, 3, 10, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
      },
      {
        id: "s2",
        type: "sleep",
        startAt: new Date(2026, 11, 3, 11, 30).toISOString(),
        endAt: new Date(2026, 11, 3, 12, 30).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
      },
      {
        id: "s3",
        type: "sleep",
        startAt: new Date(2026, 11, 3, 14, 0).toISOString(),
        endAt: new Date(2026, 11, 3, 14, 30).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
      },
    ];

    const napPred = predictNextNap(baby, activities, null, now);
    expect(napPred).not.toBeNull();
    // Baseline 80m + recent 90m wake windows -> 0.4*80 + 0.6*90 = 86m
    expect(napPred?.avgIntervalMin).toBe(86);
    expect(napPred?.minutesFromNow).toBe(56);

    const sleepingPred = predictNextNap(
      baby,
      activities,
      { type: "sleep", startedAt: new Date(2026, 11, 3, 14, 50).toISOString() },
      now
    );
    expect(sleepingPred?.basisKey).toBe("pred.basisSleeping");
    expect(sleepingPred?.minutesFromNow).toBe(0);
  });

  it("computes health summary metrics, stool alerts, and ignores soft-deleted records", () => {
    const activities: ActivityEvent[] = [
      {
        id: "hf1",
        type: "feeding",
        startAt: new Date(2026, 11, 3, 9, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "bottle", amountMl: 120 },
      },
      {
        id: "hf2",
        type: "feeding",
        startAt: new Date(2026, 11, 3, 12, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "breast", durationMin: 15, side: "left" },
      },
      {
        id: "hf-deleted",
        type: "feeding",
        startAt: new Date(2026, 11, 3, 13, 0).toISOString(),
        deletedAt: new Date(2026, 11, 3, 13, 5).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        feeding: { method: "bottle", amountMl: 200 },
      },
      {
        id: "hd1",
        type: "diaper",
        startAt: new Date(2026, 11, 3, 10, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        diaper: { kind: "both", stoolColor: "yellow", stoolTexture: "watery" },
      },
      {
        id: "hd2",
        type: "diaper",
        startAt: new Date(2026, 11, 3, 13, 30).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        diaper: { kind: "dirty", stoolColor: "pale", stoolTexture: "watery" },
      },
      {
        id: "hs1",
        type: "sleep",
        startAt: new Date(2026, 11, 3, 10, 30).toISOString(),
        endAt: new Date(2026, 11, 3, 12, 0).toISOString(),
        caregiverName: "妈妈",
        caregiverRole: "mom",
        sleep: { wakeReason: "natural" },
      },
    ];

    const summary = computeHealthSummary(baby, activities, now, {
      preset: "24h",
      startDate: "2026-12-03",
      endDate: "2026-12-03",
    });

    expect(summary.last24h.feedingCount).toBe(2);
    expect(summary.last24h.totalMilkMl).toBe(120);
    expect(summary.last24h.breastMinutes).toBe(15);
    expect(summary.last24h.wetDiapers).toBe(1);
    expect(summary.last24h.dirtyDiapers).toBe(2);
    expect(summary.last24h.sleepHours).toBe(1.5);
    expect(summary.lastBreastSide).toBe("left");
    expect(summary.wakeReasons.natural).toBe(1);
    expect(summary.insights.map((i) => i.id)).toContain("stool-color-caution");
    expect(summary.insights.map((i) => i.id)).toContain("stool-watery");
  });
});
