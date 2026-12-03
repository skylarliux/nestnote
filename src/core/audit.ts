import { t } from "./i18n";
import { formatClock } from "./time";
import type { ActivityEvent, Locale } from "./types";

/**
 * Pure TypeScript helper that generates a concise human-readable diff summary
 * when an existing ActivityEvent is edited.
 */
export function buildActivityEditSummary(
  before: ActivityEvent,
  after: ActivityEvent,
  locale: Locale
): string {
  const changes: string[] = [];

  if (before.startAt !== after.startAt) {
    changes.push(
      `${t(locale, "log.startTime")} ${formatClock(before.startAt)}→${formatClock(
        after.startAt
      )}`
    );
  }
  if ((before.endAt ?? "") !== (after.endAt ?? "")) {
    changes.push(
      `${t(locale, "log.endTime")} ${
        before.endAt ? formatClock(before.endAt) : "—"
      }→${after.endAt ? formatClock(after.endAt) : "—"}`
    );
  }

  if (before.type === "feeding" && after.feeding) {
    if (before.feeding?.method !== after.feeding.method) {
      const prevM = before.feeding?.method === "breast" ? "log.breast" : "log.bottle";
      const nextM = after.feeding.method === "breast" ? "log.breast" : "log.bottle";
      changes.push(`${t(locale, prevM)}→${t(locale, nextM)}`);
    }
    if (before.feeding?.amountMl !== after.feeding.amountMl) {
      changes.push(
        `${before.feeding?.amountMl ?? 0}ml→${after.feeding.amountMl ?? 0}ml`
      );
    }
    if (before.feeding?.durationMin !== after.feeding.durationMin) {
      changes.push(
        `${before.feeding?.durationMin ?? 0}m→${after.feeding.durationMin ?? 0}m`
      );
    }
    if (before.feeding?.side !== after.feeding.side && after.feeding.side) {
      changes.push(
        `${
          before.feeding?.side ? t(locale, `log.side.${before.feeding.side}`) : "—"
        }→${t(locale, `log.side.${after.feeding.side}`)}`
      );
    }
  }

  if (before.type === "diaper" && after.diaper) {
    if (before.diaper?.kind !== after.diaper.kind) {
      changes.push(
        `${
          before.diaper?.kind ? t(locale, `log.diaper.${before.diaper.kind}`) : "—"
        }→${t(locale, `log.diaper.${after.diaper.kind}`)}`
      );
    }
    if (before.diaper?.stoolColor !== after.diaper.stoolColor) {
      changes.push(
        `${
          before.diaper?.stoolColor
            ? t(locale, `log.color.${before.diaper.stoolColor}`)
            : "—"
        }→${
          after.diaper.stoolColor
            ? t(locale, `log.color.${after.diaper.stoolColor}`)
            : "—"
        }`
      );
    }
    if (before.diaper?.stoolTexture !== after.diaper.stoolTexture) {
      changes.push(
        `${
          before.diaper?.stoolTexture
            ? t(locale, `log.texture.${before.diaper.stoolTexture}`)
            : "—"
        }→${
          after.diaper.stoolTexture
            ? t(locale, `log.texture.${after.diaper.stoolTexture}`)
            : "—"
        }`
      );
    }
  }

  if (before.type === "sleep") {
    if (before.sleep?.wakeReason !== after.sleep?.wakeReason) {
      changes.push(
        `${
          before.sleep?.wakeReason
            ? t(locale, `log.wake.${before.sleep.wakeReason}`)
            : "—"
        }→${
          after.sleep?.wakeReason
            ? t(locale, `log.wake.${after.sleep.wakeReason}`)
            : "—"
        }`
      );
    }
  }

  if ((before.note ?? "") !== (after.note ?? "")) {
    changes.push(t(locale, "audit.noteUpdated"));
  }

  if (changes.length === 0) {
    return t(locale, "audit.minorUpdate");
  }
  return changes.join(" · ");
}
