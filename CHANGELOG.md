# Changelog · 变更记录

All notable changes to **爱贝记 iBabyLog** (formerly **NestNote 暖巢记**) are documented in this file.

---

## [v2.0.3-ibabylog] — 快捷方式图标全量替换为爱贝记 Logo 左侧图形并强制防缓存

- **全新防缓存快捷方式图标组**：从 `爱贝记logo.png` 左侧图形提取生成 `public/ibabylog-icon-192.png`、`public/ibabylog-icon-512.png`、`public/ibabylog-apple-touch-icon.png` 及安全区 `public/ibabylog-icon-192-maskable.png`、`public/ibabylog-icon-512-maskable.png`，同步更新 `public/favicon.ico`（16/32/48px）与精确轮廓矢量图 `public/icon.svg`。
- **强刷 Manifest 与 Service Worker 缓存**：`public/manifest.json` 全部切换至全新 `ibabylog-icon-*.png` URL（移除矢量兜底避免部分桌面读取旧 SVG）；`src/app/layout.tsx` 显式配置 `manifest: "/manifest.json?v=2"`、`shortcut` 与 `/icon.svg?v=2`；`public/sw.js` 升级至 `nestnote-shell-v5` 并将 `/manifest.json` 改为 Network-First，彻底清除浏览器与桌面残留旧图标缓存。

---

## [v2.0.2-ibabylog] — 常驻「重新安装快捷方式」按钮与分步重装说明

- **一键安装 / 重装按钮与兜底高亮 (`FamilyTab.tsx`)**：展开后的 PWA 卡片在所有环境下均直接展示「重新安装 / 添加桌面快捷方式」按钮；若浏览器因残留记录未弹出原生安装框（`unavailable`），自动提示并高亮下方的「删掉快捷方式后如何重新生成」分步指引框（浏览器菜单直装与彻底卸载残留后刷新重装路径）。

---

## [v2.0.1-ibabylog] — 家庭档案底部常驻手动安装 / 重装引导入口

- **常驻轻量入口 (`FamilyTab.tsx`)**：在「家庭档案」底部增加 `no-print` 轻量展开入口（「添加到桌面 / 删掉图标后如何重装」），即使此前已关闭提醒、已安装独立模式、在电脑端浏览器或误删桌面图标后未再触发 `beforeinstallprompt`，也可随时点开查看对应环境（桌面 Chrome/Edge `chrome://apps` / `edge://apps`、独立应用模式、Android/华为荣耀权限、iOS Safari/非 Safari、微信内置浏览器）的手动安装与重装说明。
- **状态重置 helper (`pwa.ts`)**：新增 `resetPwaGuideDismissed()`（沿用 `nestnote:pwa-dismissed:v1` 键名），展开入口时同步清除已忽略标记，关闭卡片时收起回轻量入口而非永久隐藏。

---

## [v2.0.0-ibabylog] — 爱贝记 iBabyLog 品牌重塑与体验升级

### 品牌与视觉资产 (Brand & Visual Identity)
- **全新品牌名称与理念**：正式升级为 **爱贝记 iBabyLog**，Slogan 为「轻记每刻，静候花开」（*Lightly logged, lovingly grown.*），页脚署名 `AI VISION STUDIO · 艾维智能`。
- **自适应日夜透明资产**：新增 `public/brand-logo.png`（日间透明底）与 `public/brand-logo-dark.png`（适配 `html.night-mode` 的 `#E8E2D5` + `#5BA895` 重着色），更新简洁矢量图标 `public/icon.svg`、`public/apple-touch-icon.png` 及桌面图标 `public/icon-192.png`、`public/icon-512.png`。
- **Mask-safe PWA 图标**：新增 `public/icon-192-maskable.png` 与 `public/icon-512-maskable.png`（主图形位于中心 ~66% 安全区），并在 `public/manifest.json` 拆分 `purpose: "any"` 与 `purpose: "maskable"` 条目，兼容华为 / 荣耀 / 安卓圆形与圆角蒙版。
- **BrandHeader & BrandFooter**：新增 `src/components/BrandHeader.tsx`（中文显示透明 Logo，英文显示 `icon.svg` + `iBabyLog` 文本；`.font-slogan` 纯系统字体栈零网络加载）与 `src/components/BrandFooter.tsx`，并在 `OnboardingGate`、`HomePage`、`layout.tsx` 及 `AppErrorBoundary`（仅更新展示标题）完成统一替换，所有品牌页眉/页脚/切换器均支持 `no-print` 儿科打印隐藏。

### 记录体验与多家庭协同 (UX & Multi-Family)
- **记录页极简模式 (`MinimalNowView`)**：在「记录」页新增独立的「标准 / 极简」切换胶囊（持久化至 `ibabylog:minimal_mode:v1`）。极简模式提供单手大按钮布局（母乳亲喂起止、瓶喂 `-10ml / +10ml` 快速步进且默认继承最近一次瓶喂奶量、一键排便、睡眠入睡/醒来），内置 600ms 防连点保护与单槽位防冲突提示，并在极简模式下隐藏顶部重复的 `ActiveTimerBanner`。
- **多家庭 0ms 切换 (`FamilySwitcherModal`)**：新增 `ibabylog:saved_families:v1` 本地档案索引（上限 20 条、按最近使用排序、严格隔离 `MAMA-2026` / `NURSE-2026` / `DEMO-2026` 演示码且不在列表明文展示 `familyPin`）。支持顶栏一键唤起弹窗 0ms 本地切换家庭、先断开旧云同步再后台重连、移除条目及折叠添加/加入家庭。
- **精准 PWA 安装引导**：在 `src/core/pwa.ts` 新增 `getPwaInstallEnvironment()`，在 `FamilyTab` 为原生安装弹窗、iOS Safari、iOS 非 Safari、微信/QQ/微博/钉钉内置浏览器及国产安卓机型（含华为/荣耀桌面快捷方式权限路径）展示对应指引；`public/sw.js` 缓存升级至 `nestnote-shell-v4`。

### 向后兼容与架构红线 (Compatibility & Guardrails)
- **核心记录交互零改动**：`FeedingPanel.tsx`、`SleepPanel.tsx`、`InlineTimePicker.tsx`、`ActiveTimerBanner.tsx` 保持原样（瓶喂仅记 `startAt`，亲喂/睡眠仅做轻量起止状态，无全屏秒表与时长预设）。
- **既有数据与云同步 100% 兼容**：保留全部 `nestnote:*` 存储键、`format: "nestnote-backup"` / `"nestnote-emergency-backup"`、`nestnote:pwa-dismissed:v1` 以及 `src/core/supabaseSync.ts` 的 PIN 盐值、RPC 与 Realtime 协议。

---

## [v1.0.0-nestnote-legacy] — NestNote 暖巢记归档基线 (`e3973b9`)

> 已通过 Git 分支 `archive/nestnote-legacy` 与标签 `v1.0.0-nestnote-legacy` 完整归档。

- **Phase 1（离线优先基线）**：0ms 本地 `localStorage` 乐观写入、喂奶/排便/睡眠快捷记录、一句话语音/文本速记解析（`quickParser`）、基于月龄基线与近期记录的喂奶/睡眠节律预测、大便比色卡、儿科面诊一页纸打印视图、微信交接日报与 `NN3` 无损跨机快照合并。
- **Phase 2（多端实时云同步）**：接入基于口令哈希校验的 Supabase `SECURITY DEFINER` RPC 与 Realtime 订阅，支持离线队列与 LWW（Last-Write-Wins）细粒度合并。
- **Phase 3（照护增强）**：今日补剂打卡（D3 / AD / 益生菌）、体重生长折线趋势图、自动夜间护眼模式（21:00–06:30）、时间轴按天分页与编辑审计日志、`AppErrorBoundary` 紧急本地备份兜底。
- **最近一次基线修复 (`e3973b9`)**：母乳亲喂轻量「开始 -> 结束」起止时长统计、PIN 显示/隐藏切换、喂奶/睡眠摘要展示优化、时间轴信息层级与时间选择器跨午夜日期自动识别。
