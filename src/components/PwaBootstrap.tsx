"use client";

import { useEffect } from "react";
import { initPwaRuntime } from "@/core/pwa";

export function PwaBootstrap() {
  useEffect(() => {
    initPwaRuntime();
  }, []);

  return null;
}
