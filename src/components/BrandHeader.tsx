"use client";

import type { Locale } from "@/core/types";
import { t } from "@/core/i18n";

export interface BrandHeaderProps {
  variant: "full" | "compact";
  locale: Locale;
  nightMode: boolean;
  className?: string;
}

export function BrandHeader({
  variant,
  locale,
  nightMode,
  className,
}: BrandHeaderProps) {
  const isFull = variant === "full";

  const logoNode =
    locale === "zh" ? (
      <img
        src={nightMode ? "/brand-logo-dark.png" : "/brand-logo.png"}
        alt={t(locale, "brand.name")}
        className={
          isFull ? "h-9 w-auto object-contain" : "h-6 w-auto object-contain"
        }
      />
    ) : (
      <span className="inline-flex items-center gap-2">
        <img
          src="/icon.svg"
          alt=""
          className={isFull ? "w-8 h-8" : "w-5 h-5"}
        />
        <span
          className={
            isFull
              ? "font-bold text-xl tracking-tight text-ink"
              : "font-bold text-base tracking-tight text-ink"
          }
        >
          {t(locale, "brand.name")}
        </span>
      </span>
    );

  const sloganClass = [
    "font-slogan text-ink-muted",
    locale === "en" ? "italic" : "",
    isFull ? "text-xs" : "text-[11px] truncate",
  ]
    .filter(Boolean)
    .join(" ");

  const layoutClass = isFull
    ? `no-print flex flex-col items-start gap-1 ${className ?? ""}`
    : `no-print px-4 pt-3 pb-1.5 flex items-center justify-between gap-2 ${className ?? ""}`;

  return (
    <div className={layoutClass.trim()}>
      {logoNode}
      <span className={sloganClass}>{t(locale, "brand.slogan")}</span>
    </div>
  );
}
