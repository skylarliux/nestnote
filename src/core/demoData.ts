import type { ActivityEvent, FamilyWorkspace } from "./types";

/**
 * Generates realistic 4-day history for a 2.5-month-old baby ("小糯米 / Mochi")
 * with mixed Mom + Confinement Nanny entries so predictions, timeline,
 * and 7-day charts are immediately alive on first open.
 */
export function buildDemoWorkspace(familyCode: string): FamilyWorkspace {
  const now = new Date();
  const birthDateObj = new Date(now.getTime() - 74 * 86_400_000); // 2m 14d
  const birthDate = `${birthDateObj.getFullYear()}-${String(
    birthDateObj.getMonth() + 1
  ).padStart(2, "0")}-${String(birthDateObj.getDate()).padStart(2, "0")}`;

  const activities: ActivityEvent[] = [];
  let seq = 1;

  const hoursAgo = (h: number) =>
    new Date(now.getTime() - h * 3_600_000).toISOString();

  // Populate past 4 days (96 hours back to ~2 hours ago)
  const feedOffsets = [
    94, 91, 88, 85, 81, 77, 73,
    70, 67, 64, 61, 57, 53, 49,
    46, 43, 40, 36.5, 33, 29, 25,
    22, 18.8, 15.6, 12.4, 9.2, 5.7, 2.3,
  ];

  feedOffsets.forEach((h, idx) => {
    const isNanny = idx % 3 !== 0;
    const isBreast = idx % 4 === 0;
    const ml = 110 + ((idx * 17) % 35);
    const breastDurationMin = 14 + ((idx * 3) % 9);
    const startAt = hoursAgo(h);
    const endAt = isBreast
      ? new Date(new Date(startAt).getTime() + breastDurationMin * 60_000).toISOString()
      : undefined;
    activities.push({
      id: `demo-feed-${seq++}`,
      type: "feeding",
      startAt,
      ...(endAt ? { endAt } : {}),
      caregiverName: isNanny ? "李阿姨" : "妈妈",
      caregiverRole: isNanny ? "nanny" : "mom",
      feeding: isBreast
        ? {
            method: "breast",
            side: idx % 8 === 0 ? "left" : "right",
            durationMin: breastDurationMin,
          }
        : {
            method: "bottle",
            amountMl: ml,
          },
      note: idx === feedOffsets.length - 1 ? "拍嗝很顺利，吃完精神不错" : undefined,
    });
  });

  // Diapers over past 4 days (~7 wet + 2 dirty per day)
  const diaperOffsets = [
    92, 87, 82, 76, 71, 68, 63, 58, 52, 47,
    44, 39, 34, 30, 26, 21.5, 18, 14.5, 11, 7.5, 4.2, 1.4,
  ];

  diaperOffsets.forEach((h, idx) => {
    const isNanny = idx % 2 === 0;
    const isDirty = idx % 3 === 1;
    activities.push({
      id: `demo-diaper-${seq++}`,
      type: "diaper",
      startAt: hoursAgo(h),
      caregiverName: isNanny ? "李阿姨" : "妈妈",
      caregiverRole: isNanny ? "nanny" : "mom",
      diaper: isDirty
        ? {
            kind: "both",
            stoolColor: idx % 9 === 1 ? "mustard" : "yellow",
            stoolTexture: idx % 6 === 1 ? "seedy" : "soft",
            urineAmount: "normal",
          }
        : {
            kind: "wet",
            urineAmount: idx % 4 === 0 ? "heavy" : "normal",
          },
    });
  });

  // Sleeps over past 4 days (naps + night blocks)
  const demoWakeReasons = [
    "natural",
    "hungry",
    "natural",
    "diaper",
    "hungry",
    "natural",
    "gas_moro",
    "put_down",
    "natural",
    "hungry",
    "noise",
    "natural",
    "hungry",
    "natural",
    "diaper",
  ] as const;

  const sleepBlocks: Array<[number, number]> = [
    [90, 88.4], [84, 82.5], [79, 73.5],
    [66, 64.5], [60, 58.6], [55, 49.5],
    [42, 40.6], [35.5, 34], [31, 25.5],
    [20.8, 19.2], [17.5, 16], [14.2, 12.6], [10.8, 6.2], [4.4, 3.1], [1.6, 0.8],
  ];

  sleepBlocks.forEach(([startH, endH], idx) => {
    const isNanny = idx % 2 === 1;
    activities.push({
      id: `demo-sleep-${seq++}`,
      type: "sleep",
      startAt: hoursAgo(startH),
      endAt: hoursAgo(endH),
      caregiverName: isNanny ? "李阿姨" : "妈妈",
      caregiverRole: isNanny ? "nanny" : "mom",
      sleep: {
        quality: "calm",
        location: "crib",
        wakeReason: demoWakeReasons[idx % demoWakeReasons.length],
      },
    });
  });

  activities.sort(
    (a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()
  );

  return {
    familyCode,
    baby: {
      name: "小糯米",
      birthDate,
      weightKg: 5.6,
      feedingPreference: "mixed",
    },
    activities,
    activeTimer: null,
    handoverNote: {
      text: "刚喂完拍嗝很顺利，下次醒来记得给宝宝补一滴维生素D3",
      updatedAt: hoursAgo(0.6),
      authorName: "李阿姨",
      authorRole: "nanny",
    },
    updatedAt: now.toISOString(),
  };
}
