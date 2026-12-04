"use client";

import React, { useState } from "react";
import { Check, ChevronDown, ChevronUp, History, Trash2, X } from "lucide-react";
import { InlineTimePicker } from "@/components/InlineTimePicker";
import { STOOL_COLORS, STOOL_TEXTURES, WAKE_REASONS } from "@/core/constants";
import { t } from "@/core/i18n";
import {
  diffMinutes,
  formatClock,
  formatDurationMinutes,
  shiftMinutesIso,
} from "@/core/time";
import type {
  ActivityEvent,
  BreastSide,
  DiaperKind,
  Locale,
  StoolColor,
  StoolTexture,
  WakeReason,
} from "@/core/types";

interface ActivityEditModalProps {
  locale: Locale;
  activity: ActivityEvent;
  onSave: (updated: ActivityEvent) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  onError: (msg: string) => void;
}

export function ActivityEditModal({
  locale,
  activity,
  onSave,
  onDelete,
  onClose,
  onError,
}: ActivityEditModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [startAt, setStartAt] = useState(activity.startAt);
  const [endAt, setEndAt] = useState(() => {
    if (activity.endAt) return activity.endAt;
    if (activity.type === "feeding" && activity.feeding?.method === "breast") {
      return shiftMinutesIso(
        activity.startAt,
        activity.feeding.durationMin && activity.feeding.durationMin > 0
          ? activity.feeding.durationMin
          : 15
      );
    }
    return activity.startAt;
  });
  const [note, setNote] = useState(activity.note ?? "");

  // Feeding fields
  const [feedMethod, setFeedMethod] = useState<"bottle" | "breast">(
    activity.feeding?.method === "breast" ? "breast" : "bottle"
  );
  const [amountMl, setAmountMl] = useState(activity.feeding?.amountMl ?? 120);
  const [breastSide, setBreastSide] = useState<BreastSide>(
    activity.feeding?.side ?? "left"
  );

  // Diaper fields
  const [diaperKind, setDiaperKind] = useState<DiaperKind>(
    activity.diaper?.kind ?? "wet"
  );
  const [stoolColor, setStoolColor] = useState<StoolColor>(
    activity.diaper?.stoolColor ?? "yellow"
  );
  const [stoolTexture, setStoolTexture] = useState<StoolTexture>(
    activity.diaper?.stoolTexture ?? "soft"
  );

  // Sleep fields
  const [wakeReason, setWakeReason] = useState<WakeReason | undefined>(
    activity.sleep?.wakeReason
  );
  const [showHistory, setShowHistory] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const startMs = new Date(startAt).getTime();
    const endMs = new Date(endAt).getTime();

    if (activity.type === "sleep" && endMs <= startMs) {
      onError(t(locale, "log.invalidTimeRange"));
      return;
    }

    if (activity.type === "feeding") {
      if (feedMethod === "breast") {
        if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
          onError(t(locale, "log.invalidFeedTimeRange"));
          return;
        }
        const durationMin = Math.max(
          1,
          Math.round((endMs - startMs) / 60_000)
        );
        const updated: ActivityEvent = {
          ...activity,
          startAt,
          endAt,
          note: note.trim() || undefined,
          feeding: {
            method: "breast",
            side: breastSide,
            durationMin,
          },
        };
        onSave(updated);
        return;
      }

      const updated: ActivityEvent = {
        ...activity,
        startAt,
        endAt: undefined,
        note: note.trim() || undefined,
        feeding: {
          method: "bottle",
          amountMl: Math.max(5, Math.min(400, amountMl)),
        },
      };
      onSave(updated);
      return;
    }

    if (activity.type === "diaper") {
      const hasDirty = diaperKind === "dirty" || diaperKind === "both";
      const updated: ActivityEvent = {
        ...activity,
        startAt,
        note: note.trim() || undefined,
        diaper: {
          ...activity.diaper,
          kind: diaperKind,
          stoolColor: hasDirty ? stoolColor : undefined,
          stoolTexture: hasDirty ? stoolTexture : undefined,
          urineAmount: activity.diaper?.urineAmount ?? "normal",
        },
      };
      onSave(updated);
      return;
    }

    // Sleep
    const updated: ActivityEvent = {
      ...activity,
      startAt,
      endAt,
      note: note.trim() || undefined,
      sleep: {
        quality: activity.sleep?.quality ?? "calm",
        location: activity.sleep?.location ?? "crib",
        wakeReason,
      },
    };
    onSave(updated);
  };

  const durationMins = diffMinutes(startAt, endAt);
  const showEndTimePicker =
    activity.type === "sleep" ||
    (activity.type === "feeding" && feedMethod === "breast");

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-border bg-surface text-ink p-5 space-y-4 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">
            {t(locale, "time.editTitle")} · {t(locale, `log.${activity.type}`)}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-ink-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Time Fields: Single startAt for bottle/diaper; Start + End for sleep & breastfeeding */}
        <div className="space-y-2.5">
          <InlineTimePicker
            locale={locale}
            label={
              activity.type === "sleep"
                ? t(locale, "log.sleepStart")
                : activity.type === "diaper"
                ? t(locale, "log.occurredAt")
                : feedMethod === "breast"
                ? t(locale, "log.breastStart")
                : t(locale, "log.startTime")
            }
            value={startAt}
            onChange={setStartAt}
            accentVar={
              activity.type === "sleep"
                ? "var(--sleep)"
                : activity.type === "diaper"
                ? "var(--diaper)"
                : "var(--feed)"
            }
          />

          {showEndTimePicker && (
            <div className="space-y-1">
              <InlineTimePicker
                locale={locale}
                label={
                  activity.type === "sleep"
                    ? t(locale, "log.sleepEnd")
                    : t(locale, "log.breastEnd")
                }
                value={endAt}
                onChange={setEndAt}
                accentVar={
                  activity.type === "sleep" ? "var(--sleep)" : "var(--feed)"
                }
              />
              <div className="text-[11px] text-right tabular-nums px-1 text-ink-muted">
                {t(locale, "log.durationAuto", {
                  dur: formatDurationMinutes(durationMins, locale),
                })}
              </div>
            </div>
          )}
        </div>

        {/* Feeding Details */}
        {activity.type === "feeding" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {(["bottle", "breast"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setFeedMethod(m);
                    if (
                      m === "breast" &&
                      new Date(endAt).getTime() <= new Date(startAt).getTime()
                    ) {
                      setEndAt(shiftMinutesIso(startAt, 15));
                    }
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold border ${
                    feedMethod === m
                      ? "bg-feed-soft border-feed text-feed"
                      : "bg-bg border-border text-ink-muted"
                  }`}
                >
                  {t(locale, `log.${m}`)}
                </button>
              ))}
            </div>

            {feedMethod === "bottle" ? (
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={20}
                  max={260}
                  step={5}
                  value={amountMl}
                  onChange={(e) => setAmountMl(Number(e.target.value))}
                  className="flex-1 accent-[#2E7D6B]"
                />
                <input
                  type="number"
                  min={5}
                  max={400}
                  value={amountMl}
                  onChange={(e) => setAmountMl(Math.max(5, Number(e.target.value)))}
                  className="w-20 px-2 py-1.5 rounded-xl border border-border bg-bg text-center text-sm font-bold tabular-nums"
                />
                <span className="text-xs">ml</span>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {(["left", "right", "both"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setBreastSide(s)}
                    className={`py-2 rounded-xl text-xs font-semibold border ${
                      breastSide === s
                        ? "bg-feed border-feed text-white"
                        : "bg-bg border-border text-ink"
                    }`}
                  >
                    {t(locale, `log.side.${s}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Diaper Details */}
        {activity.type === "diaper" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(["wet", "dirty", "both"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDiaperKind(k)}
                  className={`py-2.5 rounded-xl text-xs font-semibold border ${
                    diaperKind === k
                      ? "bg-diaper border-diaper text-white"
                      : "bg-bg border-border text-ink"
                  }`}
                >
                  {t(locale, `log.diaper.${k}`)}
                </button>
              ))}
            </div>

            {(diaperKind === "dirty" || diaperKind === "both") && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {STOOL_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setStoolColor(c.id)}
                      className={`px-2 py-1.5 rounded-xl border text-xs flex items-center gap-1.5 ${
                        stoolColor === c.id
                          ? "bg-diaper-soft border-diaper"
                          : "bg-bg border-border"
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                        style={{ backgroundColor: c.swatch }}
                      />
                      <span className="truncate">
                        {t(locale, `log.color.${c.id}`)}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {STOOL_TEXTURES.map((tex) => (
                    <button
                      key={tex}
                      type="button"
                      onClick={() => setStoolTexture(tex)}
                      className={`px-2.5 py-1 rounded-xl border text-xs ${
                        stoolTexture === tex
                          ? "bg-diaper border-diaper text-white"
                          : "bg-bg border-border text-ink"
                      }`}
                    >
                      {t(locale, `log.texture.${tex}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sleep Details */}
        {activity.type === "sleep" && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink-muted">
              {t(locale, "log.wakeReason")}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WAKE_REASONS.map((r) => {
                const active = wakeReason === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setWakeReason(active ? undefined : r)}
                    className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
                      active
                        ? "bg-sleep border-sleep text-white"
                        : "bg-bg border-border text-ink"
                    }`}
                  >
                    {t(locale, `log.wake.${r}`)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Note */}
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t(locale, "log.notePlaceholder")}
          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
        />

        {/* Edit Audit History */}
        {activity.editHistory && activity.editHistory.length > 0 && (
          <div className="rounded-2xl border border-border bg-bg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-ink-muted"
            >
              <span className="flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                {t(locale, "audit.historyTitle", {
                  count: activity.editHistory.length,
                })}
              </span>
              {showHistory ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {showHistory && (
              <div className="px-3 pb-2.5 pt-1.5 border-t border-border space-y-2">
                {activity.editHistory.map((h, i) => (
                  <div key={`${h.editedAt}-${i}`} className="text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between text-ink-muted">
                      <span className="font-medium">
                        {h.editorName} ({t(locale, `role.${h.editorRole}`)})
                      </span>
                      <span className="tabular-nums">
                        {h.editedAt.slice(5, 10)} {formatClock(h.editedAt)}
                      </span>
                    </div>
                    <div className="text-ink">{h.summary}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center gap-2 pt-1">
          {confirmDelete ? (
            <button
              type="button"
              onClick={() => {
                onDelete(activity.id);
                onClose();
              }}
              className="px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center gap-1 bg-caution text-white"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t(locale, "common.confirmDelete")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="px-3.5 py-3 rounded-xl border border-border bg-bg text-caution text-xs font-semibold flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t(locale, "time.delete")}
            </button>
          )}
          <button
            type="submit"
            className="flex-1 py-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-feed text-white"
          >
            <Check className="w-4 h-4" />
            {t(locale, "time.saveChanges")}
          </button>
        </div>
      </form>
    </div>
  );
}
