"use client";

import React, { useState } from "react";
import {
  Eye,
  EyeOff,
  Home,
  KeyRound,
  Languages,
  Lock,
  Moon,
  Sparkles,
  Sun,
  UserCheck,
  X,
} from "lucide-react";
import { BrandFooter } from "@/components/BrandFooter";
import { BrandHeader } from "@/components/BrandHeader";
import { ROLES } from "@/core/constants";
import { t } from "@/core/i18n";
import {
  DEMO_CODES,
  generateFamilyCode,
  isDemoCode,
  isValidFamilyCode,
  isValidFamilyPin,
  loadLastFamilySession,
  normalizeFamilyCode,
  saveLastFamilySession,
} from "@/core/storage";
import { isSupabaseConfigured } from "@/core/supabaseSync";
import type {
  CaregiverRole,
  CaregiverSession,
  Locale,
  NightModePref,
} from "@/core/types";

interface OnboardingGateProps {
  locale: Locale;
  nightMode: boolean;
  nightPref?: NightModePref;
  initialCode?: string;
  onToggleLocale: () => void;
  onToggleNight: () => void;
  onEnter: (session: CaregiverSession) => void;
}

export function OnboardingGate({
  locale,
  nightMode,
  nightPref = "auto",
  initialCode,
  onToggleLocale,
  onToggleNight,
  onEnter,
}: OnboardingGateProps) {
  const initialIsDemo = initialCode ? isDemoCode(initialCode) : false;
  const [entryMode, setEntryMode] = useState<"family" | "demo">(
    initialIsDemo ? "demo" : "family"
  );
  const [code, setCode] = useState(
    initialCode || generateFamilyCode()
  );
  const [demoCode, setDemoCode] = useState(
    initialIsDemo && initialCode ? initialCode : "MAMA-2026"
  );
  const [role, setRole] = useState<CaregiverRole>("mom");
  const [name, setName] = useState(locale === "zh" ? "妈妈" : "Mom");
  const [familyPin, setFamilyPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [lastFamily, setLastFamily] = useState<CaregiverSession | null>(() =>
    loadLastFamilySession()
  );
  const cloudConfigured = isSupabaseConfigured();

  const showLastFamilyCard =
    Boolean(lastFamily) &&
    (!initialCode ||
      normalizeFamilyCode(initialCode) ===
        normalizeFamilyCode(lastFamily!.familyCode));

  const handleGenerate = () => {
    setCode(generateFamilyCode());
    if (codeError) setCodeError(null);
  };

  const handleRolePick = (nextRole: CaregiverRole) => {
    setRole(nextRole);
    const defaultLabel = t(locale, `role.${nextRole}`);
    setName(
      nextRole === "nanny" && locale === "zh" ? "李阿姨" : defaultLabel
    );
  };

  const handleEnterFamily = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeFamilyCode(code);
    if (!cleaned) return;
    if (!isDemoCode(cleaned) && !isValidFamilyCode(cleaned)) {
      setCodeError(t(locale, "onboard.codeErrorShort"));
      return;
    }
    setCodeError(null);
    const trimmedPin = familyPin.trim();
    if (cloudConfigured && !isDemoCode(cleaned) && trimmedPin && !isValidFamilyPin(trimmedPin)) {
      setPinError(t(locale, "sync.error.weak_pin"));
      return;
    }
    setPinError(null);
    onEnter({
      familyCode: cleaned,
      caregiverRole: role,
      caregiverName: name.trim() || t(locale, `role.${role}`),
      ...(cloudConfigured && !isDemoCode(cleaned) && trimmedPin
        ? { familyPin: trimmedPin }
        : {}),
    });
  };

  const handleEnterDemo = (presetCode: string) => {
    const meta = DEMO_CODES[presetCode];
    onEnter({
      familyCode: presetCode,
      caregiverRole: meta?.role ?? "mom",
      caregiverName:
        locale === "zh"
          ? meta?.defaultNameZh ?? "妈妈"
          : meta?.defaultNameEn ?? "Mom",
    });
  };

  return (
    <div className="min-h-screen flex flex-col justify-between px-5 py-6 max-w-md mx-auto">
      {/* Top Bar */}
      <header className="flex items-start justify-between gap-2">
        <div className="space-y-1.5 min-w-0">
          <BrandHeader variant="full" locale={locale} nightMode={nightMode} />
          <div className="inline-block text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-surface-muted text-ink-muted">
            {t(locale, cloudConfigured ? "onboard.badgeCloud" : "onboard.badge")}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleNight}
            aria-label={
              nightPref === "auto"
                ? t(locale, "night.auto")
                : nightPref === "on"
                ? t(locale, "night.on")
                : t(locale, "night.off")
            }
            title={
              nightPref === "auto"
                ? t(locale, "night.auto")
                : nightPref === "on"
                ? t(locale, "night.on")
                : t(locale, "night.off")
            }
            className="relative p-2 rounded-xl border border-border bg-surface text-ink transition-colors"
          >
            {nightMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {nightPref === "auto" && (
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-feed text-white text-[9px] font-bold flex items-center justify-center leading-none">
                A
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onToggleLocale}
            className="px-2.5 py-2 rounded-xl border border-border bg-surface text-ink text-xs font-medium flex items-center gap-1 transition-colors"
          >
            <Languages className="w-3.5 h-3.5" />
            {locale === "zh" ? "EN" : "中文"}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="my-6 space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight leading-snug">
            {t(locale, "onboard.title")}
          </h1>
          <p className="text-sm leading-relaxed text-ink-muted">
            {t(locale, "onboard.desc")}
          </p>
        </div>

        {/* Clear Entry Mode Split: Real Family vs Demo */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl border border-border bg-surface">
          <button
            type="button"
            onClick={() => setEntryMode("family")}
            className={`py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              entryMode === "family"
                ? "bg-feed text-white"
                : "bg-transparent text-ink-muted"
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            {t(locale, "onboard.tabFamily")}
          </button>
          <button
            type="button"
            onClick={() => setEntryMode("demo")}
            className={`py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              entryMode === "demo"
                ? "bg-feed text-white"
                : "bg-transparent text-ink-muted"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t(locale, "onboard.tabDemo")}
          </button>
        </div>

        {entryMode === "family" ? (
          <form
            onSubmit={handleEnterFamily}
            className="rounded-3xl p-5 border border-border bg-surface space-y-4"
          >
            {showLastFamilyCard && lastFamily && (
              <div className="rounded-2xl p-3 border border-feed/40 bg-feed-soft flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-ink-muted">
                    {t(locale, "onboard.lastFamilyTitle")}
                  </div>
                  <div className="text-xs font-semibold text-ink truncate mt-0.5">
                    <span className="tabular-nums font-bold text-feed">
                      {lastFamily.familyCode}
                    </span>
                    <span className="text-ink-muted font-normal">
                      {" "}
                      ({lastFamily.caregiverName} ·{" "}
                      {t(locale, `role.${lastFamily.caregiverRole}`)})
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onEnter(lastFamily)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-feed text-white transition-opacity active:opacity-90"
                  >
                    {t(locale, "onboard.lastFamilyEnter")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveLastFamilySession(null);
                      setLastFamily(null);
                    }}
                    aria-label={t(locale, "onboard.lastFamilyClear")}
                    title={t(locale, "onboard.lastFamilyClear")}
                    className="p-1.5 rounded-xl text-ink-muted hover:text-ink transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-ink-muted">
                  {t(locale, "onboard.codeLabel")}
                </label>
                <button
                  type="button"
                  onClick={handleGenerate}
                  className="text-xs font-medium underline underline-offset-2 text-feed"
                >
                  {t(locale, "onboard.createNew")}
                </button>
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""));
                    if (codeError) setCodeError(null);
                  }}
                  placeholder={t(locale, "onboard.codePlaceholder")}
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-2xl border border-border bg-bg text-ink text-base font-semibold tracking-wider tabular-nums outline-none"
                />
              </div>
              {codeError && (
                <p className="text-[11px] leading-relaxed text-caution">
                  {codeError}
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {t(locale, "onboard.codeHint")}
              </p>
            </div>

            {cloudConfigured && !isDemoCode(code) && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-muted">
                  {t(locale, "onboard.pinLabel")}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <input
                    type={showPin ? "text" : "password"}
                    autoComplete="off"
                    maxLength={24}
                    value={familyPin}
                    onChange={(e) => {
                      setFamilyPin(e.target.value);
                      if (pinError) setPinError(null);
                    }}
                    placeholder={t(locale, "onboard.pinPlaceholder")}
                    className="w-full pl-10 pr-10 py-2.5 rounded-2xl border border-border bg-bg text-ink text-sm tracking-widest tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={t(locale, showPin ? "sync.hidePin" : "sync.showPin")}
                    title={t(locale, showPin ? "sync.hidePin" : "sync.showPin")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-ink-muted hover:text-ink transition-colors"
                  >
                    {showPin ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {pinError && (
                  <p className="text-[11px] leading-relaxed text-caution">
                    {pinError}
                  </p>
                )}
                <p className="text-[11px] leading-relaxed text-ink-muted">
                  {t(locale, "onboard.pinHint")}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-muted">
                {t(locale, "onboard.roleLabel")}
              </label>
              <div className="flex flex-wrap gap-2">
                {ROLES.map((r) => {
                  const active = role === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleRolePick(r)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                        active
                          ? "bg-feed border-feed text-white"
                          : "bg-bg border-border text-ink"
                      }`}
                    >
                      {t(locale, `role.${r}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-muted">
                {t(locale, "onboard.nameLabel")}
              </label>
              <div className="relative">
                <UserCheck className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t(locale, "onboard.namePlaceholder")}
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl border border-border bg-bg text-ink text-sm outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl font-semibold text-sm bg-feed text-white transition-opacity active:opacity-90"
            >
              {t(locale, "onboard.enter")}
            </button>
          </form>
        ) : (
          <div className="rounded-3xl p-5 border border-border bg-surface space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5 text-feed">
                <Sparkles className="w-3.5 h-3.5" />
                {t(locale, "onboard.quickDemo")}
              </div>
              <p className="text-xs leading-relaxed text-ink-muted">
                {t(locale, "onboard.demoDesc")}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setDemoCode("MAMA-2026");
                  handleEnterDemo("MAMA-2026");
                }}
                className={`px-4 py-3.5 rounded-2xl text-sm font-semibold text-left border bg-feed-soft text-ink flex items-center justify-between transition-colors ${
                  demoCode === "MAMA-2026" ? "border-feed" : "border-border"
                }`}
              >
                <span>{t(locale, "onboard.demoMom")}</span>
                <span className="text-xs text-feed">→</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDemoCode("NURSE-2026");
                  handleEnterDemo("NURSE-2026");
                }}
                className={`px-4 py-3.5 rounded-2xl text-sm font-semibold text-left border bg-bg text-ink flex items-center justify-between transition-colors ${
                  demoCode === "NURSE-2026" ? "border-feed" : "border-border"
                }`}
              >
                <span>{t(locale, "onboard.demoNanny")}</span>
                <span className="text-xs text-feed">→</span>
              </button>
            </div>
          </div>
        )}
      </main>

      <div className="space-y-1">
        <footer className="text-xs leading-relaxed text-center px-2 text-ink-muted">
          {t(locale, cloudConfigured ? "onboard.cloudHint" : "onboard.localHint")}
        </footer>
        <BrandFooter locale={locale} className="mt-2" />
      </div>
    </div>
  );
}
