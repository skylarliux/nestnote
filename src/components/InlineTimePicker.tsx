"use client";

import React, { useEffect, useRef, useState } from "react";
import { Calendar, Clock } from "lucide-react";
import { t } from "@/core/i18n";
import { pad2, toLocalDateString } from "@/core/time";
import type { Locale } from "@/core/types";

interface InlineTimePickerProps {
  locale: Locale;
  label: string;
  value: string; // ISO string
  onChange: (nextIso: string) => void;
  accentVar?: string;
}

const ITEM_HEIGHT = 36;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS; // 180px
const SPACER_HEIGHT = ITEM_HEIGHT * 2; // 72px top & bottom so first/last items center cleanly

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

interface WheelColumnProps {
  items: number[];
  selected: number;
  accentVar: string;
  onSelect: (val: number) => void;
}

function WheelColumn({
  items,
  selected,
  accentVar,
  onSelect,
}: WheelColumnProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const dragStartYRef = useRef(0);
  const dragStartScrollRef = useRef(0);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInternalScrollRef = useRef(false);

  // Sync scroll position when selected changes externally
  useEffect(() => {
    const el = listRef.current;
    if (!el || draggingRef.current) return;
    const targetTop = selected * ITEM_HEIGHT;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      isInternalScrollRef.current = true;
      el.scrollTop = targetTop;
      requestAnimationFrame(() => {
        isInternalScrollRef.current = false;
      });
    }
  }, [selected]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el || isInternalScrollRef.current) return;

    const rawIdx = Math.round(el.scrollTop / ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(items.length - 1, rawIdx));
    if (clamped !== selected) {
      onSelect(clamped);
    }

    // Gentle snap settle after scroll stops
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      const node = listRef.current;
      if (!node || draggingRef.current) return;
      const finalIdx = Math.max(
        0,
        Math.min(items.length - 1, Math.round(node.scrollTop / ITEM_HEIGHT))
      );
      const exactTop = finalIdx * ITEM_HEIGHT;
      if (Math.abs(node.scrollTop - exactTop) > 1) {
        node.scrollTo({ top: exactTop, behavior: "smooth" });
      }
    }, 90);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const el = listRef.current;
    if (!el) return;
    draggingRef.current = true;
    dragStartYRef.current = e.clientY;
    dragStartScrollRef.current = el.scrollTop;

    const onMove = (moveEvent: MouseEvent) => {
      if (!draggingRef.current || !listRef.current) return;
      const dy = moveEvent.clientY - dragStartYRef.current;
      listRef.current.scrollTop = dragStartScrollRef.current - dy;
    };

    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (listRef.current) {
        const idx = Math.max(
          0,
          Math.min(
            items.length - 1,
            Math.round(listRef.current.scrollTop / ITEM_HEIGHT)
          )
        );
        listRef.current.scrollTo({
          top: idx * ITEM_HEIGHT,
          behavior: "smooth",
        });
        if (idx !== selected) onSelect(idx);
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleClickItem = (val: number) => {
    const el = listRef.current;
    if (el) {
      el.scrollTo({ top: val * ITEM_HEIGHT, behavior: "smooth" });
    }
    if (val !== selected) onSelect(val);
  };

  return (
    <div
      ref={listRef}
      onScroll={handleScroll}
      onMouseDown={handleMouseDown}
      className="no-scrollbar overflow-y-auto snap-y snap-mandatory select-none cursor-grab active:cursor-grabbing w-20"
      style={{
        height: `${WHEEL_HEIGHT}px`,
        WebkitOverflowScrolling: "touch",
      }}
    >
      <div style={{ height: `${SPACER_HEIGHT}px` }} />
      {items.map((val) => {
        const dist = Math.abs(val - selected);
        const isSelected = dist === 0;
        const opacity = isSelected ? 1 : dist === 1 ? 0.52 : 0.22;
        const fontSize = isSelected
          ? "1.375rem"
          : dist === 1
          ? "1.05rem"
          : "0.875rem";

        return (
          <button
            key={val}
            type="button"
            onClick={() => handleClickItem(val)}
            className="w-full snap-center flex items-center justify-center tabular-nums transition-all duration-150"
            style={{
              height: `${ITEM_HEIGHT}px`,
              color: isSelected ? accentVar : "var(--ink)",
              opacity,
              fontSize,
              fontWeight: isSelected ? 700 : 500,
            }}
          >
            {pad2(val)}
          </button>
        );
      })}
      <div style={{ height: `${SPACER_HEIGHT}px` }} />
    </div>
  );
}

/**
 * Clean, direct scroll-wheel time picker:
 * - No quick-offset pill clutter; users directly dial hours (00-23) & minutes (00-59).
 * - Tappable date badge on the header row for changing date when needed.
 */
export function InlineTimePicker({
  locale,
  label,
  value,
  onChange,
  accentVar = "var(--feed)",
}: InlineTimePickerProps) {
  const [editingDate, setEditingDate] = useState(false);
  const [manualDateSet, setManualDateSet] = useState(false);
  const [autoYesterdayDate, setAutoYesterdayDate] = useState<string | null>(
    null
  );

  const dateObj = new Date(value);
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const dateStr = toLocalDateString(safeDate);
  const hour = safeDate.getHours();
  const minute = safeDate.getMinutes();

  const applyParts = (
    nextDateStr: string,
    nextHour: number,
    nextMinute: number,
    isManualDate = false
  ) => {
    const [y, m, d] = nextDateStr.split("-").map(Number);
    if (!y || !m || !d) return;
    const now = new Date();
    const todayStr = toLocalDateString(now);

    if (!isManualDate && !manualDateSet && (nextDateStr === todayStr || autoYesterdayDate !== null)) {
      const [ty, tm, td] = todayStr.split("-").map(Number);
      const candidateToday = new Date(ty, tm - 1, td, nextHour, nextMinute, 0, 0);
      if (candidateToday.getTime() > now.getTime() + 10 * 60_000) {
        candidateToday.setDate(candidateToday.getDate() - 1);
        setAutoYesterdayDate(toLocalDateString(candidateToday));
      } else {
        setAutoYesterdayDate(null);
      }
      onChange(candidateToday.toISOString());
      return;
    }

    const updated = new Date(y, m - 1, d, nextHour, nextMinute, 0, 0);
    setAutoYesterdayDate(null);
    onChange(updated.toISOString());
  };

  return (
    <div className="rounded-2xl p-3 border border-border bg-surface space-y-2">
      {/* Header: Label + Tappable Date */}
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-xs font-semibold flex items-center gap-1.5"
          style={{ color: accentVar }}
        >
          <Clock className="w-3.5 h-3.5" />
          {label}
        </span>

        <button
          type="button"
          onClick={() => setEditingDate((v) => !v)}
          className="px-2.5 py-1 rounded-lg border text-xs font-medium tabular-nums flex items-center gap-1.5 transition-colors"
          style={{
            backgroundColor: editingDate ? accentVar : "var(--bg)",
            borderColor: editingDate ? accentVar : "var(--border)",
            color: editingDate ? "#fff" : "var(--ink)",
          }}
        >
          <Calendar className="w-3 h-3" />
          {dateStr}
        </button>
      </div>

      {autoYesterdayDate && (
        <div
          className="text-[11px] font-medium px-1"
          style={{ color: accentVar }}
        >
          {t(locale, "time.yesterdayHint", { date: autoYesterdayDate })}
        </div>
      )}

      {/* Inline Date Input (Date ONLY) */}
      {editingDate && (
        <input
          type="date"
          value={dateStr}
          onChange={(e) => {
            if (e.target.value) {
              setManualDateSet(true);
              applyParts(e.target.value, hour, minute, true);
              setEditingDate(false);
            }
          }}
          className="w-full px-3 py-2 rounded-xl border border-border bg-bg text-ink text-xs tabular-nums outline-none"
        />
      )}

      {/* Drum Wheel Area */}
      <div className="relative flex items-center justify-center gap-2">
        {/* Subtle Center Selection Band */}
        <div
          className="pointer-events-none absolute left-3 right-3 rounded-xl"
          style={{
            top: `${SPACER_HEIGHT}px`,
            height: `${ITEM_HEIGHT}px`,
            backgroundColor: `color-mix(in srgb, ${accentVar} 10%, transparent)`,
          }}
        />

        {/* Top & Bottom Soft Fade Masks */}
        <div
          className="pointer-events-none absolute top-0 left-0 right-0 h-12 z-10"
          style={{
            background:
              "linear-gradient(to bottom, var(--surface) 10%, transparent 100%)",
          }}
        />
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 h-12 z-10"
          style={{
            background:
              "linear-gradient(to top, var(--surface) 10%, transparent 100%)",
          }}
        />

        <WheelColumn
          items={HOURS}
          selected={hour}
          accentVar={accentVar}
          onSelect={(h) => applyParts(dateStr, h, minute)}
        />

        <span
          className="text-xl font-bold pb-0.5 select-none z-20"
          style={{ color: accentVar }}
        >
          :
        </span>

        <WheelColumn
          items={MINUTES}
          selected={minute}
          accentVar={accentVar}
          onSelect={(m) => applyParts(dateStr, hour, m)}
        />
      </div>
    </div>
  );
}
