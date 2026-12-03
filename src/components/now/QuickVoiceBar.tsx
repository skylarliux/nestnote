"use client";

import React, { useRef, useState } from "react";
import { Check, Mic, MicOff, Send, SlidersHorizontal, X } from "lucide-react";
import { describeActivity } from "@/core/activity";
import { t } from "@/core/i18n";
import { parseQuickTextBatch } from "@/core/quickParser";
import {
  formatClock,
  fromDateTimeLocalValue,
  generateActivityId,
  toDateTimeLocalValue,
} from "@/core/time";
import type { ActivityEvent, CaregiverSession, Locale } from "@/core/types";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface QuickVoiceBarProps {
  locale: Locale;
  session: CaregiverSession;
  onAddActivity: (event: ActivityEvent) => void;
  onToast: (msg: string) => void;
}

export function QuickVoiceBar({
  locale,
  session,
  onAddActivity,
  onToast,
}: QuickVoiceBarProps) {
  const [quickText, setQuickText] = useState("");
  const [pendingBatch, setPendingBatch] = useState<ActivityEvent[]>([]);
  const [adjustingIndex, setAdjustingIndex] = useState<number | null>(null);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const runQuickParse = (textToParse: string) => {
    const parsedList = parseQuickTextBatch(
      textToParse,
      session.caregiverName,
      session.caregiverRole
    );
    if (parsedList.length === 0) {
      onToast(t(locale, "log.parseFail"));
      return;
    }
    setPendingBatch(parsedList);
    setAdjustingIndex(null);
  };

  const handleQuickParseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runQuickParse(quickText);
  };

  const handleToggleVoice = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      onToast(t(locale, "log.voiceUnsupported"));
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = locale === "zh" ? "zh-CN" : "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setQuickText(transcript);
          runQuickParse(transcript);
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      onToast(t(locale, "log.voiceUnsupported"));
    }
  };

  const handleConfirmBatch = () => {
    for (const ev of pendingBatch) {
      if (
        ev.endAt &&
        new Date(ev.endAt).getTime() < new Date(ev.startAt).getTime()
      ) {
        onToast(t(locale, "log.invalidTimeRange"));
        return;
      }
    }
    pendingBatch.forEach((ev) => {
      onAddActivity({ ...ev, id: generateActivityId() });
    });
    setPendingBatch([]);
    setAdjustingIndex(null);
    setQuickText("");
    onToast(t(locale, "log.parsedToast"));
  };

  return (
    <div className="space-y-2">
      <form
        onSubmit={handleQuickParseSubmit}
        className={`flex items-center gap-1.5 rounded-2xl p-2 border bg-surface ${
          isListening ? "border-feed" : "border-border"
        }`}
      >
        <button
          type="button"
          onClick={handleToggleVoice}
          title={
            isListening
              ? t(locale, "log.voiceListening")
              : t(locale, "log.voiceStart")
          }
          className={`p-2 rounded-xl shrink-0 transition-colors ${
            isListening ? "bg-feed text-white" : "bg-bg text-ink-muted"
          }`}
        >
          {isListening ? (
            <MicOff className="w-4 h-4 animate-pulse" />
          ) : (
            <Mic className="w-4 h-4" />
          )}
        </button>
        <input
          type="text"
          value={quickText}
          onChange={(e) => setQuickText(e.target.value)}
          placeholder={
            isListening
              ? t(locale, "log.voiceListening")
              : t(locale, "log.quickTextPlaceholder")
          }
          className="flex-1 bg-transparent px-1.5 py-1.5 text-xs text-ink outline-none min-w-0"
        />
        <button
          type="submit"
          className="px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 bg-surface-muted text-ink"
        >
          <Send className="w-3.5 h-3.5" />
          {t(locale, "log.quickTextBtn")}
        </button>
      </form>

      <p className="text-[11px] leading-relaxed px-1.5 text-ink-muted">
        {t(locale, "log.quickTextHint")}
      </p>

      {pendingBatch.length > 0 && (
        <div className="rounded-2xl p-3.5 border border-feed bg-surface space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold text-feed">
              {pendingBatch.length > 1
                ? t(locale, "log.parsedBatchCount", {
                    count: pendingBatch.length,
                  })
                : t(locale, "log.previewTitle")}
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingBatch([]);
                setAdjustingIndex(null);
              }}
              className="p-1 rounded-lg text-ink-muted"
              aria-label={t(locale, "log.cancel")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            {pendingBatch.map((ev, idx) => (
              <div
                key={ev.id}
                className="rounded-xl p-2.5 border border-border bg-bg space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold">
                      {describeActivity(ev, locale, { includeWakeReason: true })}
                    </div>
                    <div className="text-[11px] tabular-nums text-ink-muted">
                      {formatClock(ev.startAt)}
                      {ev.endAt && ev.endAt !== ev.startAt
                        ? ` → ${formatClock(ev.endAt)}`
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setAdjustingIndex(adjustingIndex === idx ? null : idx)
                      }
                      className="px-2 py-1 rounded-lg border border-border bg-surface text-[11px] font-medium flex items-center gap-1"
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      {t(locale, "log.adjust")}
                    </button>
                    {pendingBatch.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingBatch((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="p-1 rounded-lg text-ink-muted"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {adjustingIndex === idx && (
                  <div className="pt-2 border-t border-border space-y-2">
                    <input
                      type="datetime-local"
                      value={toDateTimeLocalValue(ev.startAt)}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const nextStart = fromDateTimeLocalValue(
                          e.target.value
                        );
                        setPendingBatch((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  startAt: nextStart,
                                  endAt:
                                    item.type === "feeding" &&
                                    item.feeding?.method === "bottle" &&
                                    item.endAt === item.startAt
                                      ? nextStart
                                      : item.endAt,
                                }
                              : item
                          )
                        );
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-border bg-surface text-ink text-xs tabular-nums outline-none"
                    />
                    {ev.type === "feeding" &&
                      ev.feeding?.method !== "breast" && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-ink-muted">ml</span>
                          <input
                            type="number"
                            min={5}
                            max={400}
                            value={ev.feeding?.amountMl ?? 120}
                            onChange={(e) =>
                              setPendingBatch((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.feeding
                                    ? {
                                        ...item,
                                        feeding: {
                                          ...item.feeding,
                                          amountMl: Math.max(
                                            5,
                                            Number(e.target.value)
                                          ),
                                        },
                                      }
                                    : item
                                )
                              )
                            }
                            className="w-24 px-2 py-1 rounded-xl border border-border bg-surface text-ink text-xs tabular-nums outline-none"
                          />
                        </div>
                      )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleConfirmBatch}
            className="w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-feed text-white"
          >
            <Check className="w-3.5 h-3.5" />
            {pendingBatch.length > 1
              ? t(locale, "log.confirmAllSave", {
                  count: pendingBatch.length,
                })
              : t(locale, "log.confirmSave")}
          </button>
        </div>
      )}
    </div>
  );
}
