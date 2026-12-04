import { describe, expect, it } from "vitest";
import { parseQuickText, parseQuickTextBatch } from "../quickParser";

describe("quickParser (CN & EN single and batch)", () => {
  const now = new Date(2026, 11, 3, 14, 0, 0, 0);

  it("parses Chinese bottle feeding with explicit clock time", () => {
    const ev = parseQuickText("10:30 瓶喂120ml", "妈妈", "mom", now);
    expect(ev).not.toBeNull();
    expect(ev?.type).toBe("feeding");
    expect(ev?.feeding?.method).toBe("bottle");
    expect(ev?.feeding?.amountMl).toBe(120);
    const parsedTime = new Date(ev!.startAt);
    expect(parsedTime.getHours()).toBe(10);
    expect(parsedTime.getMinutes()).toBe(30);
  });

  it("parses Chinese breastfeeding with side and duration", () => {
    const ev = parseQuickText("左侧亲喂15分钟", "妈妈", "mom", now);
    expect(ev).not.toBeNull();
    expect(ev?.type).toBe("feeding");
    expect(ev?.feeding?.method).toBe("breast");
    expect(ev?.feeding?.side).toBe("left");
    expect(ev?.feeding?.durationMin).toBe(15);
  });

  it("parses Chinese diaper with relative time, stool color, and texture", () => {
    const ev = parseQuickText("半小时前大便偏绿奶瓣", "李阿姨", "nanny", now);
    expect(ev).not.toBeNull();
    expect(ev?.type).toBe("diaper");
    expect(ev?.diaper?.kind).toBe("dirty");
    expect(ev?.diaper?.stoolColor).toBe("green");
    expect(ev?.diaper?.stoolTexture).toBe("seedy");
    expect(new Date(ev!.startAt).getTime()).toBe(now.getTime() - 30 * 60_000);
  });

  it("parses Chinese sleep with duration and wake reason", () => {
    const ev = parseQuickText("刚刚睡了40分钟 饿醒", "妈妈", "mom", now);
    expect(ev).not.toBeNull();
    expect(ev?.type).toBe("sleep");
    expect(ev?.sleep?.wakeReason).toBe("hungry");
    const durationMin = Math.round(
      (new Date(ev!.endAt!).getTime() - new Date(ev!.startAt).getTime()) / 60_000
    );
    expect(durationMin).toBe(40);
  });

  it("parses English quick log entries", () => {
    const bottle = parseQuickText("11:15 bottle 110ml", "Mom", "mom", now);
    expect(bottle?.type).toBe("feeding");
    expect(bottle?.feeding?.amountMl).toBe(110);

    const diaper = parseQuickText("20m ago wet and poop soft", "Mom", "mom", now);
    expect(diaper?.type).toBe("diaper");
    expect(diaper?.diaper?.kind).toBe("both");
    expect(diaper?.diaper?.stoolTexture).toBe("soft");

    const sleep = parseQuickText("slept 1.5h natural", "Mom", "mom", now);
    expect(sleep?.type).toBe("sleep");
    expect(sleep?.sleep?.wakeReason).toBe("natural");
    const dur = Math.round(
      (new Date(sleep!.endAt!).getTime() - new Date(sleep!.startAt).getTime()) / 60_000
    );
    expect(dur).toBe(90);
  });

  it("parses semicolon-separated batch entries in CN and EN", () => {
    const cnBatch = parseQuickTextBatch(
      "10:30 瓶喂120ml；半小时前大便黄软；刚刚睡了45分钟 饿醒",
      "妈妈",
      "mom",
      now
    );
    expect(cnBatch).toHaveLength(3);
    expect(cnBatch.map((e) => e.type)).toEqual(["feeding", "diaper", "sleep"]);

    const enBatch = parseQuickTextBatch(
      "10:00 bottle 100ml; 30m ago dirty soft; slept 40m hungry",
      "Mom",
      "mom",
      now
    );
    expect(enBatch).toHaveLength(3);
    expect(enBatch.map((e) => e.type)).toEqual(["feeding", "diaper", "sleep"]);
  });

  it("returns null for unrecognizable text", () => {
    expect(parseQuickText("今天天气不错", "妈妈", "mom", now)).toBeNull();
  });
});
