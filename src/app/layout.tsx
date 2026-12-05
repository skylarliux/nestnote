import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { PwaBootstrap } from "@/components/PwaBootstrap";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "爱贝记 iBabyLog · 轻记每刻，静候花开",
  description:
    "轻记每刻，静候花开。极简专业的婴幼儿喂奶、排便、睡眠记录与节律看板，支持多端实时同步、月嫂交接与离线记录。",
  manifest: "/manifest.json?v=2",
  icons: {
    icon: [
      { url: "/ibabylog-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/ibabylog-icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icon.svg?v=2", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    shortcut: ["/ibabylog-icon-192.png"],
    apple: [
      {
        url: "/ibabylog-apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "爱贝记",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2E7D6B",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className={jakarta.variable}>
      <body className="antialiased">
        <PwaBootstrap />
        <AppErrorBoundary>{children}</AppErrorBoundary>
      </body>
    </html>
  );
}
