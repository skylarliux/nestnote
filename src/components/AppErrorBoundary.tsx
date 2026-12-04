"use client";

import React from "react";
import { STORAGE_KEYS } from "@/core/storage";

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  backupStatus: string | null;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
      backupStatus: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || "Unexpected rendering error",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Keep console logging minimal and safe for debugging
    if (typeof console !== "undefined" && console.error) {
      console.error("[NestNote ErrorBoundary]", error, info.componentStack);
    }
  }

  private handleEmergencyBackup = () => {
    if (typeof window === "undefined") return;
    try {
      const workspaces: Record<string, unknown> = {};
      let count = 0;
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith(STORAGE_KEYS.workspacePrefix)) continue;
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const code = key.slice(STORAGE_KEYS.workspacePrefix.length);
        try {
          workspaces[code] = JSON.parse(raw);
        } catch {
          workspaces[code] = raw;
        }
        count += 1;
      }

      const payload = {
        format: "nestnote-emergency-backup",
        exportedAt: new Date().toISOString(),
        workspaceCount: count,
        workspaces,
      };
      const json = JSON.stringify(payload, null, 2);
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `nestnote-emergency-backup-${dateStr}.json`;

      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      this.setState({
        backupStatus:
          count > 0
            ? `已导出本机 ${count} 份家庭档案 (${filename}) / Exported ${count} local workspace(s).`
            : `已导出空备份文件 (${filename}) / No local workspaces found.`,
      });
    } catch {
      this.setState({
        backupStatus:
          "导出备份失败，请尝试刷新页面或保留当前浏览器数据 / Backup export failed.",
      });
    }
  };

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="min-h-screen flex items-center justify-center px-5 py-8"
        style={{ backgroundColor: "var(--bg, #F7F9F7)", color: "var(--ink, #1F2D27)" }}
      >
        <div
          className="w-full max-w-md rounded-3xl p-6 border space-y-4 shadow-sm"
          style={{
            backgroundColor: "var(--surface, #FFFFFF)",
            borderColor: "var(--border, #E2EAE6)",
          }}
        >
          <div className="space-y-1.5">
            <div
              className="text-xs font-semibold tracking-wide uppercase"
              style={{ color: "var(--feed, #2E7D6B)" }}
            >
              NestNote · 暖巢记
            </div>
            <h1 className="text-lg font-bold leading-snug">
              页面遇到了一点小问题 · Something went wrong
            </h1>
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--ink-muted, #5A6B63)" }}
            >
              别担心，你的喂奶、排便与睡眠记录仍安全保存在本机浏览器中。你可以先一键导出紧急备份，再刷新页面恢复使用。
            </p>
            <p
              className="text-[11px] leading-relaxed"
              style={{ color: "var(--ink-muted, #5A6B63)" }}
            >
              Your baby logs are still safely stored in this browser. Export an
              emergency backup below or reload the page to recover.
            </p>
          </div>

          {this.state.backupStatus && (
            <div
              className="rounded-xl p-3 text-xs leading-relaxed border"
              style={{
                backgroundColor: "var(--feed-soft, #E9F3F0)",
                borderColor: "var(--feed, #2E7D6B)",
                color: "var(--feed, #2E7D6B)",
              }}
            >
              {this.state.backupStatus}
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleEmergencyBackup}
              className="w-full py-3 rounded-2xl text-xs font-semibold border transition-opacity active:opacity-90"
              style={{
                backgroundColor: "var(--feed, #2E7D6B)",
                borderColor: "var(--feed, #2E7D6B)",
                color: "#FFFFFF",
              }}
            >
              导出本机紧急备份 (.json) · Export Emergency Backup
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-3 rounded-2xl text-xs font-semibold border transition-opacity active:opacity-90"
              style={{
                backgroundColor: "var(--bg, #F7F9F7)",
                borderColor: "var(--border, #E2EAE6)",
                color: "var(--ink, #1F2D27)",
              }}
            >
              刷新页面重试 · Reload Page
            </button>
          </div>

          {this.state.errorMessage && (
            <div
              className="text-[11px] font-mono break-all pt-2 border-t opacity-70"
              style={{
                borderColor: "var(--border, #E2EAE6)",
                color: "var(--ink-muted, #5A6B63)",
              }}
            >
              {this.state.errorMessage}
            </div>
          )}
        </div>
      </div>
    );
  }
}
