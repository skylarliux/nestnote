"use client";

import React, { useState } from "react";
import { Check, History } from "lucide-react";
import { InlineTimePicker } from "@/components/InlineTimePicker";
import { STOOL_COLORS, STOOL_TEXTURES } from "@/core/constants";
import { t, type TranslationKey } from "@/core/i18n";
import { generateActivityId } from "@/core/time";
import type {
  ActivityEvent,
  CaregiverSession,
  DiaperKind,
  Locale,
  StoolColor,
  StoolTexture,
} from "@/core/types";

interface DiaperPanelProps {
  locale: Locale;
  session: CaregiverSession;
  note: string;
  onChangeNote: (val: string) => void;
  onAddActivity: (event: ActivityEvent) => void;
  onToast: (msg: string) => void;
}

export function DiaperPanel({
  locale,
  session,
  note,
  onChangeNote,
  onAddActivity,
  onToast,
}: DiaperPanelProps) {
  const [diaperKind, setDiaperKind] = useState<DiaperKind>("wet");
  const [stoolColor, setStoolColor] = useState<StoolColor | undefined>(
    undefined
  );
  const [stoolTexture, setStoolTexture] = useState<StoolTexture | undefined>(
    undefined
  );
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [diaperTimeIso, setDiaperTimeIso] = useState<string>(() =>
    new Date().toISOString()
  );

  const handleSaveDiaper = (useBackfillTime: boolean) => {
    const startAt = useBackfillTime ? diaperTimeIso : new Date().toISOString();
    const hasDirty = diaperKind === "dirty" || diaperKind === "both";
    onAddActivity({
      id: generateActivityId(),
      type: "diaper",
      startAt,
      caregiverName: session.caregiverName,
      caregiverRole: session.caregiverRole,
      diaper: {
        kind: diaperKind,
        stoolColor: hasDirty ? stoolColor : undefined,
        stoolTexture: hasDirty ? stoolTexture : undefined,
        urineAmount: "normal",
      },
      note: note.trim() || undefined,
    });
    onChangeNote("");
    setStoolColor(undefined);
    setStoolTexture(undefined);
    setBackfillOpen(false);
    onToast(
      `${t(locale, "log.savedToast")} · ${t(
        locale,
        `log.diaper.${diaperKind}` as TranslationKey
      )}`
    );
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {(["wet", "dirty", "both"] as const).map((k) => {
          const active = diaperKind === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setDiaperKind(k)}
              className={`py-2.5 rounded-xl text-xs font-semibold border ${
                active
                  ? "bg-diaper border-diaper text-white"
                  : "bg-bg border-border text-ink"
              }`}
            >
              {t(locale, `log.diaper.${k}` as TranslationKey)}
            </button>
          );
        })}
      </div>

      {(diaperKind === "dirty" || diaperKind === "both") && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink-muted">
                {t(locale, "log.stoolColor")}
              </span>
              <span
                className={`text-[11px] ${
                  stoolColor ? "text-diaper" : "text-ink-muted"
                }`}
              >
                {stoolColor
                  ? t(locale, `log.color.${stoolColor}` as TranslationKey)
                  : t(locale, "now.optionalUnset")}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {STOOL_COLORS.map((c) => {
                const active = stoolColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setStoolColor(active ? undefined : c.id)}
                    className={`px-2.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 text-ink ${
                      active
                        ? "bg-diaper-soft border-diaper"
                        : "bg-bg border-border"
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10"
                      style={{ backgroundColor: c.swatch }}
                    />
                    <span className="truncate">
                      {t(locale, `log.color.${c.id}` as TranslationKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink-muted">
                {t(locale, "log.stoolTexture")}
              </span>
              <span
                className={`text-[11px] ${
                  stoolTexture ? "text-diaper" : "text-ink-muted"
                }`}
              >
                {stoolTexture
                  ? t(locale, `log.texture.${stoolTexture}` as TranslationKey)
                  : t(locale, "now.optionalUnset")}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STOOL_TEXTURES.map((tex) => {
                const active = stoolTexture === tex;
                return (
                  <button
                    key={tex}
                    type="button"
                    onClick={() => setStoolTexture(active ? undefined : tex)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                      active
                        ? "bg-diaper border-diaper text-white"
                        : "bg-bg border-border text-ink"
                    }`}
                  >
                    {t(locale, `log.texture.${tex}` as TranslationKey)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {!backfillOpen && (
        <button
          type="button"
          onClick={() => handleSaveDiaper(false)}
          className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-1.5 active:opacity-90 bg-diaper text-white"
        >
          <Check className="w-4 h-4" />
          {t(locale, "log.saveDiaper")}
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          const next = !backfillOpen;
          setBackfillOpen(next);
          if (next) {
            setDiaperTimeIso(new Date().toISOString());
          }
        }}
        className={`w-full py-2.5 rounded-2xl text-xs font-semibold border border-diaper text-diaper flex items-center justify-center gap-1.5 transition-colors ${
          backfillOpen ? "bg-diaper-soft" : "bg-transparent"
        }`}
      >
        <History className="w-3.5 h-3.5" />
        {backfillOpen
          ? t(locale, "log.closeBackfillBtn")
          : t(locale, "log.manualBackfillBtn")}
      </button>

      {backfillOpen && (
        <div className="pt-3 border-t border-border space-y-3">
          <InlineTimePicker
            locale={locale}
            label={t(locale, "log.occurredAt")}
            value={diaperTimeIso}
            onChange={setDiaperTimeIso}
            accentVar="var(--diaper)"
          />

          <input
            type="text"
            value={note}
            onChange={(e) => onChangeNote(e.target.value)}
            placeholder={t(locale, "log.notePlaceholder")}
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-bg text-ink text-xs outline-none"
          />

          <button
            type="button"
            onClick={() => handleSaveDiaper(true)}
            className="w-full py-3.5 rounded-2xl font-semibold text-sm flex items-center justify-center gap-1.5 active:opacity-90 bg-diaper text-white"
          >
            <Check className="w-4 h-4" />
            {t(locale, "log.saveDiaper")}
          </button>
        </div>
      )}
    </div>
  );
}
