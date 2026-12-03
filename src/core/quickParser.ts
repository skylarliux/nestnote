import { generateActivityId } from "./time";
import type {
  ActivityEvent,
  CaregiverRole,
  StoolColor,
  StoolTexture,
  WakeReason,
} from "./types";

interface ParsedTimeInfo {
  /** Primary timestamp (startAt for feeding/diaper, or startAt/endAt depending on isRelativeEnd for sleep) */
  anchor: Date;
  /** Whether an explicit absolute clock time (e.g. 10:30) was specified */
  isExplicitClock: boolean;
  /** Text with time expression stripped so duration/number regexes don't collide */
  cleanedText: string;
}

/**
 * Extracts explicit clock times or relative time expressions from CN/EN quick text.
 * Supported examples:
 * - "10:30 瓶喂120ml" / "10点30" / "10点半" / "昨天 22:15" / "9:30pm"
 * - "半小时前大便黄软" / "20分钟前" / "1.5小时前" / "30m ago" / "2h ago"
 * - "刚刚睡了40分钟" / "just now"
 */
function parseTimeExpression(raw: string, now: Date): ParsedTimeInfo {
  let cleaned = raw;
  const isYesterday = /(昨天|昨日|yesterday)/i.test(cleaned);
  if (isYesterday) {
    cleaned = cleaned.replace(/(昨天|昨日|yesterday)/gi, " ");
  }

  // 1. Relative: "半小时前" / "half an hour ago" / "half hour ago"
  const halfHrMatch = cleaned.match(/(半个?小时前|half\s*(?:an?\s*)?hour\s*ago)/i);
  if (halfHrMatch) {
    cleaned = cleaned.replace(halfHrMatch[0], " ");
    return {
      anchor: new Date(now.getTime() - 30 * 60_000),
      isExplicitClock: false,
      cleanedText: cleaned.trim(),
    };
  }

  // 2. Relative: "X小时Y分前"
  const hrMinAgoMatch = cleaned.match(/(\d{1,2})\s*(?:个?小时|h|hr|hrs)\s*(\d{1,2})\s*(?:分钟?|m|min|mins)\s*(?:前|ago)/i);
  if (hrMinAgoMatch) {
    const mins = Number(hrMinAgoMatch[1]) * 60 + Number(hrMinAgoMatch[2]);
    cleaned = cleaned.replace(hrMinAgoMatch[0], " ");
    return {
      anchor: new Date(now.getTime() - mins * 60_000),
      isExplicitClock: false,
      cleanedText: cleaned.trim(),
    };
  }

  // 3. Relative: "X小时前" / "1.5h ago"
  const hrAgoMatch = cleaned.match(/(\d{1,2}(?:\.\d)?)\s*(?:个?小时|h|hr|hrs|hours?)\s*(?:前|ago)/i);
  if (hrAgoMatch) {
    const mins = Math.round(Number(hrAgoMatch[1]) * 60);
    cleaned = cleaned.replace(hrAgoMatch[0], " ");
    return {
      anchor: new Date(now.getTime() - mins * 60_000),
      isExplicitClock: false,
      cleanedText: cleaned.trim(),
    };
  }

  // 4. Relative: "X分钟前" / "20m ago" / "15 mins ago"
  const minAgoMatch = cleaned.match(/(\d{1,3})\s*(?:分钟?|m|min|mins|minutes?)\s*(?:前|ago)/i);
  if (minAgoMatch) {
    const mins = Number(minAgoMatch[1]);
    cleaned = cleaned.replace(minAgoMatch[0], " ");
    return {
      anchor: new Date(now.getTime() - mins * 60_000),
      isExplicitClock: false,
      cleanedText: cleaned.trim(),
    };
  }

  // 5. Explicit clock: "HH:mm" (optional am/pm) or "HH点MM(分)" or "HH点半"
  const colonMatch = cleaned.match(/\b(\d{1,2})\s*[:：]\s*(\d{2})\s*(am|pm)?\b/i);
  if (colonMatch) {
    let hour = Number(colonMatch[1]);
    const minute = Number(colonMatch[2]);
    const ampm = colonMatch[3]?.toLowerCase();
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const target = new Date(now);
      target.setHours(hour, minute, 0, 0);
      if (isYesterday || target.getTime() > now.getTime() + 5 * 60_000) {
        target.setDate(target.getDate() - 1);
      }
      cleaned = cleaned.replace(colonMatch[0], " ");
      return {
        anchor: target,
        isExplicitClock: true,
        cleanedText: cleaned.trim(),
      };
    }
  }

  const cnClockMatch = cleaned.match(/(\d{1,2})\s*点\s*(半|\d{1,2}\s*分?)?/);
  if (cnClockMatch) {
    const hour = Number(cnClockMatch[1]);
    const minPart = cnClockMatch[2];
    const minute =
      minPart === "半"
        ? 30
        : minPart
        ? Number(minPart.replace(/分/, ""))
        : 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const target = new Date(now);
      target.setHours(hour, minute, 0, 0);
      if (isYesterday || target.getTime() > now.getTime() + 5 * 60_000) {
        target.setDate(target.getDate() - 1);
      }
      cleaned = cleaned.replace(cnClockMatch[0], " ");
      return {
        anchor: target,
        isExplicitClock: true,
        cleanedText: cleaned.trim(),
      };
    }
  }

  // 6. "刚刚" / "just now"
  const justNowMatch = cleaned.match(/(刚刚|刚才|just\s*now)/i);
  if (justNowMatch) {
    cleaned = cleaned.replace(justNowMatch[0], " ");
  }

  return {
    anchor: isYesterday ? new Date(now.getTime() - 86_400_000) : now,
    isExplicitClock: false,
    cleanedText: cleaned.trim(),
  };
}

function parseWakeReason(lower: string): WakeReason | undefined {
  if (/(自然醒|natural)/.test(lower)) return "natural";
  if (/(饿醒|饿了|hungry)/.test(lower)) return "hungry";
  if (/(尿湿|排便|拉了|湿了|diaper|wet|poop)/.test(lower)) return "diaper";
  if (/(胀气|惊跳|肠绞痛|gas|startle|moro)/.test(lower)) return "gas_moro";
  if (/(放下醒|落地醒|put.?down)/.test(lower)) return "put_down";
  if (/(吵醒|噪音|环境|noise|loud)/.test(lower)) return "noise";
  return undefined;
}

/**
 * Upgraded natural-language quick-log parser (CN + EN) with time & wake-reason extraction.
 */
export function parseQuickText(
  text: string,
  caregiverName: string,
  caregiverRole: CaregiverRole,
  now = new Date()
): ActivityEvent | null {
  const raw = text.trim();
  if (!raw) return null;

  const timeInfo = parseTimeExpression(raw, now);
  const lower = timeInfo.cleanedText.toLowerCase();

  // 1. Bottle / milk volume
  const mlMatch = lower.match(/(\d{2,3})\s*(ml|毫升)/);
  if (mlMatch) {
    const ml = Math.min(400, Math.max(10, Number(mlMatch[1])));
    const startIso = timeInfo.anchor.toISOString();
    return {
      id: generateActivityId(),
      type: "feeding",
      startAt: startIso,
      caregiverName,
      caregiverRole,
      feeding: { method: "bottle", amountMl: ml },
      note: raw,
    };
  }

  // 2. Breastfeeding
  if (/(亲喂|母乳|左侧?|右侧?|breast|nurs)/.test(lower)) {
    const minMatch = lower.match(/(\d{1,2})\s*(分钟?|min|mins|m\b)/);
    const durationMin = minMatch ? Math.max(1, Number(minMatch[1])) : undefined;
    const side = /(左|left)/.test(lower)
      ? "left"
      : /(右|right)/.test(lower)
      ? "right"
      : "both";
    const start =
      !timeInfo.isExplicitClock && durationMin
        ? new Date(timeInfo.anchor.getTime() - durationMin * 60_000)
        : timeInfo.anchor;

    return {
      id: generateActivityId(),
      type: "feeding",
      startAt: start.toISOString(),
      caregiverName,
      caregiverRole,
      feeding: {
        method: "breast",
        durationMin,
        side,
      },
      note: raw,
    };
  }

  // 3. Sleep
  if (/(睡|小睡|sleep|nap|slept)/.test(lower)) {
    const hrMinMatch = lower.match(
      /(\d{1,2})\s*(?:个?小时|h|hr)\s*(\d{1,2})\s*(?:分钟?|min|m)/
    );
    const hrMatch = lower.match(/(\d(?:\.\d)?)\s*(?:个?小时|h|hr|hours?)/);
    const halfHrDur = /半个?小时/.test(lower);
    const minMatch = lower.match(/(\d{1,3})\s*(?:分钟?|min|mins|m\b)/);

    const mins = hrMinMatch
      ? Number(hrMinMatch[1]) * 60 + Number(hrMinMatch[2])
      : hrMatch
      ? Math.round(Number(hrMatch[1]) * 60)
      : halfHrDur
      ? 30
      : minMatch
      ? Number(minMatch[1])
      : 45;

    const safeMins = Math.max(5, Math.min(960, mins));
    const start = timeInfo.isExplicitClock
      ? timeInfo.anchor
      : new Date(timeInfo.anchor.getTime() - safeMins * 60_000);
    const end = timeInfo.isExplicitClock
      ? new Date(timeInfo.anchor.getTime() + safeMins * 60_000)
      : timeInfo.anchor;

    const wakeReason = parseWakeReason(lower);

    return {
      id: generateActivityId(),
      type: "sleep",
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      caregiverName,
      caregiverRole,
      sleep: {
        quality: "calm",
        location: "crib",
        wakeReason,
      },
      note: raw,
    };
  }

  // 4. Diaper
  if (/(尿|便|拉|臭臭|wet|dirty|poop|diaper|pee)/.test(lower)) {
    const hasWet = /(尿|小便|wet|pee)/.test(lower);
    const hasDirty = /(大便|拉|臭臭|便|dirty|poop)/.test(lower);
    const kind = hasWet && hasDirty ? "both" : hasDirty ? "dirty" : "wet";
    const stoolColor: StoolColor | undefined = /(绿|green)/.test(lower)
      ? "green"
      : /(白|陶土|pale)/.test(lower)
      ? "pale"
      : /(血|red)/.test(lower)
      ? "red_streak"
      : /(褐|brown)/.test(lower)
      ? "brown"
      : /(芥末|mustard)/.test(lower)
      ? "mustard"
      : hasDirty
      ? "yellow"
      : undefined;
    const stoolTexture: StoolTexture | undefined = /(水|稀|watery)/.test(lower)
      ? "watery"
      : /(奶瓣|颗粒|seedy)/.test(lower)
      ? "seedy"
      : /(干|硬|firm)/.test(lower)
      ? "firm"
      : /(黏液|粘液|mucus)/.test(lower)
      ? "mucus"
      : hasDirty
      ? "soft"
      : undefined;

    return {
      id: generateActivityId(),
      type: "diaper",
      startAt: timeInfo.anchor.toISOString(),
      caregiverName,
      caregiverRole,
      diaper: {
        kind,
        stoolColor,
        stoolTexture,
        urineAmount: "normal",
      },
      note: raw,
    };
  }

  return null;
}

/**
 * Multi-entry natural-language batch parser.
 * Splits by newlines, semicolons (; / ；), or Chinese periods (。), and falls back to comma-splitting
 * if the whole line doesn't parse cleanly or if each comma-separated clause parses as its own activity.
 */
export function parseQuickTextBatch(
  text: string,
  caregiverName: string,
  caregiverRole: CaregiverRole,
  now = new Date()
): ActivityEvent[] {
  const raw = text.trim();
  if (!raw) return [];

  const primarySegments = raw
    .split(/[\n;；。]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const results: ActivityEvent[] = [];

  for (const seg of primarySegments) {
    // Check if comma-separated parts each parse as independent activities
    const commaParts = seg
      .split(/[,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (commaParts.length >= 2) {
      const parsedParts = commaParts
        .map((p) => parseQuickText(p, caregiverName, caregiverRole, now))
        .filter((ev): ev is ActivityEvent => ev !== null);

      if (parsedParts.length >= 2) {
        for (const ev of parsedParts) {
          results.push({ ...ev, id: generateActivityId() });
        }
        continue;
      }
    }

    const single = parseQuickText(seg, caregiverName, caregiverRole, now);
    if (single) {
      results.push({ ...single, id: generateActivityId() });
    }
  }

  return results;
}
