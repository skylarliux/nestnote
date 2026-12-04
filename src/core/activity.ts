import { t, type TranslationKey } from "./i18n";
import { diffMinutes, formatDurationMinutes } from "./time";
import type { ActivityEvent, Locale } from "./types";

/** Return a human-readable summary string for an ActivityEvent */
export function describeActivity(
  act: ActivityEvent,
  locale: Locale,
  options?: { includeWakeReason?: boolean }
): string {
  if (act.type === "feeding" && act.feeding) {
    if (act.feeding.method === "breast") {
      const side = act.feeding.side
        ? t(locale, `log.side.${act.feeding.side}` as TranslationKey)
        : "";
      const computedMins = act.endAt
        ? Math.max(1, diffMinutes(act.startAt, act.endAt))
        : act.feeding.durationMin;
      const dur = computedMins
        ? ` · ${formatDurationMinutes(computedMins, locale)}`
        : "";
      return `${t(locale, "log.breast")}${side ? ` · ${side}` : ""}${dur}`;
    }
    return `${t(locale, "log.bottle")} · ${act.feeding.amountMl ?? 0} ml`;
  }
  if (act.type === "diaper" && act.diaper) {
    const parts = [
      t(locale, `log.diaper.${act.diaper.kind}` as TranslationKey),
    ];
    if (act.diaper.stoolColor) {
      parts.push(
        t(locale, `log.color.${act.diaper.stoolColor}` as TranslationKey)
      );
    }
    if (act.diaper.stoolTexture) {
      parts.push(
        t(locale, `log.texture.${act.diaper.stoolTexture}` as TranslationKey)
      );
    }
    return parts.join(" · ");
  }
  if (act.type === "sleep") {
    if (act.endAt) {
      const mins = Math.max(1, diffMinutes(act.startAt, act.endAt));
      const parts = [
        `${t(locale, "log.sleep")} · ${formatDurationMinutes(mins, locale)}`,
      ];
      if (options?.includeWakeReason && act.sleep?.wakeReason) {
        parts.push(t(locale, `log.wake.${act.sleep.wakeReason}` as TranslationKey));
      }
      return parts.join(" · ");
    }
    return t(locale, "log.sleepingNow");
  }
  return "";
}

/** Filter out soft-deleted tombstone records */
export function getActiveActivities(
  activities: ActivityEvent[]
): ActivityEvent[] {
  return activities.filter((a) => !a.deletedAt);
}

/** Find the most recent active feeding, diaper, and sleep events */
export function getLatestActivities(activities: ActivityEvent[]) {
  const sorted = getActiveActivities(activities).sort(
    (a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()
  );
  return {
    feed: sorted.find((a) => a.type === "feeding"),
    diaper: sorted.find((a) => a.type === "diaper"),
    sleep: sorted.find((a) => a.type === "sleep"),
  };
}
