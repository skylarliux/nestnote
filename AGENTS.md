# AGENTS.md — NestNote（暖巢记）AI 协作守则与架构红线

任何接手本仓库进行功能开发、Bug 修复或重构的 AI 编程助手，在编写代码前**必须严格遵守以下所有红线与工程约定**。

---

## 一、 产品交互极简红线（绝对禁止违背）

1. **瓶喂保持极简单时间点；母乳亲喂保持轻量「开始 -> 结束」起止记录**
   - 保护文件：`src/components/now/FeedingPanel.tsx`
   - 瓶喂/配方奶**只记录开始时间 `startAt`**（不记录结束时间 `endAt`，不提供计时器）。
   - 母乳亲喂支持轻量「开始母乳亲喂 -> 结束喂奶 · 保存」（复用 `activeTimer = { type: "breast", startedAt, side }`）及手动补记起止时间，按起止时间自动计算并保存时长 `durationMin`；严禁弹出全屏滴答读秒秒表，不添加 `10m/15m` 等时长预设胶囊。
   - 喂奶间隔预测统一按 **Start-to-Start**（上顿 `startAt` 到下顿 `startAt`）计算。
2. **手动时间选择器保持纯滚轮直选**
   - 保护文件：`src/components/InlineTimePicker.tsx`
   - 严禁在滚轮旁添加 `刚刚 / -5m / -10m / -15m` 等快捷偏移胶囊按钮或折叠开关，保持直接拨动滚轮调整时间。
3. **进行中状态（睡眠与母乳亲喂）保持轻量起止打卡，严禁全屏读秒秒表**
   - 保护文件：`src/components/now/SleepPanel.tsx`、`src/components/now/FeedingPanel.tsx`、`src/components/now/ActiveTimerBanner.tsx`
   - 仅通过 `activeTimer = { type: "sleep" | "breast", startedAt, side? }` 记录开始时间点，严禁弹出全屏滴答读秒的秒表界面；`ActiveTimer.type` 仅允许 `"sleep"` 与 `"breast"`。
4. **0ms 本地乐观写入原则**
   - 任何新增/修改/删除记录操作必须立即同步写入 `localStorage` 并更新 React 状态，**严禁 `await` 网络请求阻塞 UI 交互**。

---

## 二、 架构、安全与托管硬约束

1. **严守纯静态导出（EdgePages 托管兼容）**
   - `next.config.ts` 已启用 `output: "export"`。
   - **禁止**使用 Next.js Server Actions、API Route Handlers（`src/app/api/*`）、动态服务端渲染路由或需要 Node 运行时的 `ImageResponse`。所有静态资源直接放置在 `public/` 目录。
2. **保持线上 Supabase 数据库向后兼容**
   - 线上已运行 `supabase/schema.sql`（其中 `nestnote_activities.type` 限定为 `'feeding' | 'diaper' | 'sleep'`，且两张表开启 RLS 无匿名直接读写策略，全走口令哈希校验的 `SECURITY DEFINER` RPC）。
   - 新增扩展属性优先放入 `BabyProfile`（对应 `nestnote_families.baby` `jsonb` 列）或 `ActivityEvent` 的 `payload jsonb` 内，并在 `src/core/storage.ts`（`mergeWorkspacesById` / `mergeBabyProfiles` / `validateAndNormalizeWorkspace`）中补齐运行时校验与细粒度 LWW 合并，避免破坏线上已有表结构。
   - 未配置 `NEXT_PUBLIC_SUPABASE_URL` 与 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 时，应用必须 100% 无报错降级为纯本地模式。
3. **演示空间绝对隔离**
   - 凡命中 `isDemoCode(code)`（`MAMA-2026`、`NURSE-2026`、`DEMO-2026`）的会话，一律走纯本机存储，严禁触发 Supabase 读写或污染 `nestnote:last_family:v1`。
4. **软删除与防复活规则**
   - 删除记录或称重项必须使用软删除墓碑（同时写入 `deletedAt` 与最新的 `updatedAt`），禁止在同步前直接物理剔除数组元素导致跨机合并时旧记录复活。
   - 修改 `activeTimer`、`baby`、`handoverNote` 时必须同步刷新对应的 `timerUpdatedAt`、`babyUpdatedAt`、`handoverUpdatedAt`（严禁用每次保存都会变化的整包 `workspace.updatedAt` 冒充子字段修改时间）。

---

## 三、 代码规范与交付自检要求

1. **双语词条强制对齐**：所有界面文案必须通过 `src/core/i18n.ts` 的 `t(locale, key)` 输出，在 `zh` 与 `en` 字典中严格对称添加，禁止组件内硬编码裸文案（`AppErrorBoundary` 兜底页除外）。
2. **样式主题令牌**：统一使用 `src/app/globals.css` 中定义的语义类名（`bg-bg`、`bg-surface`、`text-ink`、`text-ink-muted`、`bg-feed`、`bg-diaper`、`bg-sleep`、`bg-caution` 等），确保日间模式、夜间护眼模式（`html.night-mode`）与儿科打印模式（`no-print`）视觉一致。
3. **修改完成后的必跑自检三件套**：
   - `npm test`（Vitest 单元测试 100% 通过）
   - `npx tsc --noEmit`（TypeScript 0 报错）
   - `npm run build`（静态导出 `out/` 100% 成功）
