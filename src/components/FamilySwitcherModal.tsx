"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { ROLES } from "@/core/constants";
import { t } from "@/core/i18n";
import {
  generateFamilyCode,
  isDemoCode,
  isValidFamilyCode,
  isValidFamilyPin,
  normalizeFamilyCode,
} from "@/core/storage";
import { isSupabaseConfigured } from "@/core/supabaseSync";
import type {
  CaregiverRole,
  CaregiverSession,
  Locale,
  SavedFamilyEntry,
} from "@/core/types";

interface FamilySwitcherModalProps {
  open: boolean;
  locale: Locale;
  currentFamilyCode: string;
  savedFamilies: SavedFamilyEntry[];
  onClose: () => void;
  onSwitchFamily: (session: CaregiverSession, babyName?: string) => void;
  onRemoveFamily: (familyCode: string) => void;
}

export function FamilySwitcherModal({
  open,
  locale,
  currentFamilyCode,
  savedFamilies,
  onClose,
  onSwitchFamily,
  onRemoveFamily,
}: FamilySwitcherModalProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [codeDraft, setCodeDraft] = useState(() => generateFamilyCode());
  const [pinDraft, setPinDraft] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [role, setRole] = useState<CaregiverRole>("mom");
  const [nameDraft, setNameDraft] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cloudConfigured = isSupabaseConfigured();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setShowAddForm(false);
      setErrorMsg(null);
      setPinDraft("");
      setShowPin(false);
    }
  }, [open]);

  if (!open) return null;

  const normalizedCurrent = normalizeFamilyCode(currentFamilyCode);
  const normalizedDraft = normalizeFamilyCode(codeDraft);
  const showPinField = cloudConfigured && !isDemoCode(normalizedDraft);

  const handleToggleAddForm = () => {
    setShowAddForm((prev) => {
      const next = !prev;
      if (next) {
        setCodeDraft(generateFamilyCode());
        setPinDraft("");
        setShowPin(false);
        setErrorMsg(null);
      }
      return next;
    });
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeFamilyCode(codeDraft);
    if (!isValidFamilyCode(code)) {
      setErrorMsg(t(locale, "onboard.codeErrorShort"));
      return;
    }
    const trimmedPin = pinDraft.trim();
    if (
      cloudConfigured &&
      !isDemoCode(code) &&
      trimmedPin &&
      !isValidFamilyPin(trimmedPin)
    ) {
      setErrorMsg(t(locale, "sync.error.weak_pin"));
      return;
    }
    setErrorMsg(null);
    const defaultName =
      role === "nanny"
        ? t(locale, "role.nannyDefaultName")
        : t(locale, `role.${role}`);
    const displayName = nameDraft.trim() || defaultName;
    onSwitchFamily({
      familyCode: code,
      caregiverName: displayName,
      caregiverRole: role,
      ...(cloudConfigured && !isDemoCode(code) && trimmedPin
        ? { familyPin: trimmedPin }
        : {}),
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, "switcher.title")}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-border bg-surface text-ink shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-border">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-ink">
              {t(locale, "switcher.title")}
            </h2>
            <p className="text-[11px] leading-relaxed text-ink-muted mt-0.5">
              {t(locale, "switcher.subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, "switcher.close")}
            className="p-1.5 rounded-xl text-ink-muted hover:text-ink transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 overflow-y-auto">
          {savedFamilies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-bg p-4 text-center text-xs text-ink-muted">
              {t(locale, "switcher.empty")}
            </div>
          ) : (
            <div className="space-y-2">
              {savedFamilies.map((entry) => {
                const isCurrent =
                  normalizeFamilyCode(entry.familyCode) === normalizedCurrent;
                return (
                  <div
                    key={entry.familyCode}
                    role={isCurrent ? undefined : "button"}
                    tabIndex={isCurrent ? undefined : 0}
                    onClick={() => {
                      if (isCurrent) return;
                      onSwitchFamily(
                        {
                          familyCode: entry.familyCode,
                          caregiverName: entry.caregiverName,
                          caregiverRole: entry.caregiverRole,
                          ...(entry.familyPin
                            ? { familyPin: entry.familyPin }
                            : {}),
                        },
                        entry.babyName
                      );
                    }}
                    onKeyDown={(e) => {
                      if (isCurrent) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSwitchFamily(
                          {
                            familyCode: entry.familyCode,
                            caregiverName: entry.caregiverName,
                            caregiverRole: entry.caregiverRole,
                            ...(entry.familyPin
                              ? { familyPin: entry.familyPin }
                              : {}),
                          },
                          entry.babyName
                        );
                      }
                    }}
                    className={`rounded-2xl p-3 border flex items-center justify-between gap-2.5 transition-colors ${
                      isCurrent
                        ? "border-feed bg-feed-soft"
                        : "border-border bg-bg hover:border-feed cursor-pointer"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-ink truncate">
                          {entry.babyName}
                        </span>
                        {isCurrent && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-feed text-white shrink-0">
                            <Check className="w-2.5 h-2.5" />
                            {t(locale, "switcher.currentTag")}
                          </span>
                        )}
                        {Boolean(entry.familyPin) && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border border-border bg-surface text-ink-muted shrink-0">
                            <Lock className="w-2.5 h-2.5 text-feed" />
                            {t(locale, "switcher.cloudPinSaved")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-ink-muted flex-wrap">
                        <span className="truncate">
                          {entry.caregiverName} ·{" "}
                          {t(locale, `role.${entry.caregiverRole}`)}
                        </span>
                        <span className="font-mono tracking-wider tabular-nums text-ink">
                          {entry.familyCode}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveFamily(entry.familyCode);
                      }}
                      aria-label={t(locale, "switcher.remove")}
                      title={t(locale, "switcher.remove")}
                      className="p-2 rounded-xl text-ink-muted hover:text-caution transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Collapsible "+ Join / Create Family" toggle & form */}
          <div className="pt-1 space-y-2.5">
            <button
              type="button"
              onClick={handleToggleAddForm}
              className="w-full py-2.5 px-3 rounded-2xl text-xs font-semibold border border-border bg-bg text-ink flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-feed" />
              {t(locale, "switcher.addToggle")}
            </button>

            {showAddForm && (
              <form
                onSubmit={handleAddSubmit}
                className="rounded-2xl p-3.5 border border-border bg-bg space-y-3"
              >
                {errorMsg && (
                  <div className="rounded-xl p-2.5 border border-caution bg-caution-soft text-[11px] text-caution leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-ink-muted">
                      {t(locale, "onboard.codeLabel")}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setCodeDraft(generateFamilyCode());
                        setErrorMsg(null);
                      }}
                      className="text-[11px] font-medium text-feed flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {t(locale, "onboard.createNew")}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={codeDraft}
                    onChange={(e) => {
                      setCodeDraft(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder={t(locale, "onboard.codePlaceholder")}
                    maxLength={24}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-ink text-xs font-semibold tracking-widest uppercase tabular-nums outline-none"
                  />
                </div>

                {showPinField && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-ink-muted">
                      {t(locale, "onboard.pinLabel")}
                    </label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                      <input
                        type={showPin ? "text" : "password"}
                        autoComplete="off"
                        maxLength={24}
                        value={pinDraft}
                        onChange={(e) => {
                          setPinDraft(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder={t(locale, "onboard.pinPlaceholder")}
                        className="w-full pl-8 pr-9 py-2 rounded-xl border border-border bg-surface text-ink text-xs tracking-widest tabular-nums outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        aria-label={t(
                          locale,
                          showPin ? "sync.hidePin" : "sync.showPin"
                        )}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ink-muted hover:text-ink transition-colors"
                      >
                        {showPin ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-ink-muted">
                    {t(locale, "onboard.roleLabel")}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ROLES.map((r) => {
                      const active = role === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setRole(r)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border ${
                            active
                              ? "bg-feed border-feed text-white"
                              : "bg-surface border-border text-ink"
                          }`}
                        >
                          {t(locale, `role.${r}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-ink-muted">
                    {t(locale, "onboard.nameLabel")}
                  </label>
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder={t(locale, "onboard.namePlaceholder")}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-ink text-xs outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-feed text-white"
                >
                  {t(locale, "switcher.addSubmit")}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
