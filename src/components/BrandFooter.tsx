"use client";

import type { Locale } from "@/core/types";
import { t } from "@/core/i18n";

export interface BrandFooterProps {
  locale: Locale;
  className?: string;
}

export function BrandFooter({ locale, className }: BrandFooterProps) {
  return (
    <div
      className={`no-print text-[11px] text-ink-muted text-center py-2 ${className ?? ""}`}
    >
      {t(locale, "brand.poweredBy")}
    </div>
  );
}
