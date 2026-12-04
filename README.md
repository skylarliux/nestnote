# NestNote（暖巢记）

专为宝妈、宝爸与月嫂换班协作打造的**离线优先（Local-First）婴幼儿节律记录与健康看板 Web PWA**。

- **0ms 极简本机记录**：免注册秒开，断网/地下室/月子中心弱网环境下依然 0ms 写入本机，绝不因网络阻塞任何按钮。
- **多端实时云同步（可选开启）**：基于 Supabase `SECURITY DEFINER` RPC + 轻量广播唤醒，输入同一「8 位家庭编号 + 6 位以上字母数字口令」即可多台手机秒级同步。
- **双保险无损备份**：内置 `NN3:` 高压缩比文本快照（体积缩减约 95%）、`.json` 系统分享/文件备份、以及极端故障下的全局 Error Boundary 紧急导出恢复。
- **纯静态边缘托管**：基于 Next.js `output: "export"` 纯静态导出，天然适配腾讯云 EdgePages（EdgeOne Pages）、Cloudflare Pages 或任意静态 CDN。

---

## 一、 核心功能速览

1. **记录页（Now）**
   - **本班交接快照卡**：一屏看清最近一次喂奶、排便、睡眠状态、下一顿/下一觉预测时间、交接留言，以及**每日补剂（D3 / AD / 益生菌）一键防重喂打卡**。
   - **喂奶面板**：区分「母乳亲喂（左/右/双侧，支持实时开始/结束打卡与手动补记起止时间自动算时长）」与「瓶喂/配方奶（快捷毫升 + 步进微调，仅记开始时间）」，喂奶间隔统一按 Start-to-Start 预测。
   - **排便面板**：尿湿/大便/大小便一键记录，支持儿科六色大便比色卡与性状标记。
   - **睡眠面板**：轻量「宝宝入睡了 -> 宝宝醒了 · 保存」状态流转，支持手动补记与醒来原因标记。
   - **一句话语音/文本速记**：支持中英文自然语言单条或分号 `;` 批量解析（确认预览后再入库）。
2. **时间轴（Timeline）**
   - 按日期分组展示，默认按最近 **7 个记录日分页加载**（长年累月上千条记录依然保持 60fps 流畅滚动）。
   - 支持单条记录编辑（自动留存修改人审计历史 `editHistory`）与带 5 秒撤销 Toast 的软删除。
3. **健康看板（Health）**
   - 支持 `24h / 3天 / 7天 / 14天 / 30天 / 自定义区间` 统计切换与儿科面诊一页纸打印导出（`window.print()`）。
   - 内置奶量趋势图、尿/便趋势图、**宝宝体重生长折线图（SVG）**、大便颜色分布、醒来原因占比及异常便色（如陶土白/带血丝/稀水样）健康观察提醒。
4. **家庭档案（Family）**
   - **上方核心档案区**：宝宝档案编辑（新建真实家庭首次进入时自动优先引导建档，保存后自动进入记录页）、照护身份切换与家庭档案编号卡片。
   - **下方分享与同步区**：一键复制微信换班摘要文本（含最近状态、今日已喂补剂、交接留言与 24h 汇总）；实时多端云同步管理（开启同步、口令显示/隐藏核对、更换家庭口令、暂停本机云同步、手动立即同步）；离线 `NN3:` 快照码与 `.json` 文件无损按 ID 合并（合并前自动在本地环形缓冲区留存最近 3 份备份）；以及 PWA 主屏幕安装引导。
5. **三态护眼模式**
   - 支持 `自动夜间 (21:00–06:30) -> 常开夜间 -> 常关日间` 循环切换，凌晨喂奶打开手机不刺眼。

---

## 二、 目录结构说明

```text
NestNote/
├── AGENTS.md                        # AI 编程助手必读的产品红线与防回退守则
├── docs/
│   └── ARCHITECTURE_AND_RUNBOOK.md  # 架构决策(ADR)、数据字典、同步原理、变更台账与排障手册
├── public/
│   ├── sw.js                        # 生产环境离线 Service Worker (App Shell + SWR 静态缓存)
│   ├── manifest.json                # Web App Manifest
│   ├── apple-touch-icon.png         # iOS 主屏幕高清不透明图标 (180x180)
│   ├── icon-192.png / icon-512.png  # Android / 桌面 PWA 图标
│   └── icon.svg                     # 矢量图标
├── supabase/
│   └── schema.sql                   # 幂等可重复执行的 Supabase 表结构与安全 RPC 脚本
├── src/
│   ├── app/
│   │   ├── globals.css              # Tailwind CSS v4 @theme 语义颜色令牌与夜间护眼色板
│   │   ├── layout.tsx               # 根布局、PWA 启动挂载与全局 AppErrorBoundary
│   │   └── page.tsx                 # 主状态容器、顶栏同步状态指示器、演示横幅与底部导航
│   ├── components/
│   │   ├── OnboardingGate.tsx       # 首页引导门禁（创建/进入家庭、上次家庭秒回、体验演示）
│   │   ├── NowTab.tsx               # 记录页主容器
│   │   ├── now/                     # 记录页拆分子组件（喂奶/排便/睡眠面板、快照卡、速记栏等）
│   │   ├── InlineTimePicker.tsx     # 纯滚轮直选发生时间选择器（含跨午夜“昨天”自动识别）
│   │   ├── TimelineTab.tsx          # 按天分组分页时间轴
│   │   ├── ActivityEditModal.tsx    # 记录详情修改弹窗
│   │   ├── HealthTab.tsx            # 健康统计看板、SVG 体重生长曲线与面诊打印页
│   │   ├── FamilyTab.tsx            # 家庭档案（宝宝档案、照护身份、家庭码）与交接分享/实时云同步/快照合并
│   │   ├── PwaBootstrap.tsx         # 客户端启动时捕获安装事件、持久化存储申请与 SW 注册
│   │   └── AppErrorBoundary.tsx     # 客户端全局渲染异常捕获与本地紧急备份(.json)导出
│   └── core/
│       ├── types.ts                 # 全局严格 TypeScript 数据模型定义
│       ├── storage.ts               # 本地存储适配器、LWW 合并、墓碑 GC、NN3 压缩与运行时校验
│       ├── supabaseSync.ts          # 离线 Outbox 队列、Supabase RPC 通信与 Realtime 广播唤醒引擎
│       ├── predictions.ts           # 喂奶/排便/小睡节律预测算法与健康统计聚合
│       ├── quickParser.ts           # 中英文自然语言单条及批量速记解析器
│       ├── i18n.ts                  # 中英双语严格类型对齐字典 (TranslationKey)
│       ├── activity.ts / audit.ts / time.ts / pwa.ts / demoData.ts / constants.ts
│       └── __tests__/               # Vitest 核心逻辑自动化单元测试套件
├── next.config.ts                   # Next.js 静态导出配置 (output: "export")
└── vitest.config.ts                 # Vitest 测试运行配置
```

---

## 三、 本地开发与常用命令

环境要求：**Node.js >= 20**。

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（开发环境下不会注册 sw.js，避免干扰热更新 HMR）
npm run dev

# 3. 运行 Vitest 核心单元测试套件
npm test

# 4. 运行 TypeScript 全量严格类型检查
npx tsc --noEmit

# 5. 构建纯静态导出生产包（产物输出在 out/ 目录）
npm run build
```

> **纯本地模式说明**：不创建 `.env.local` 时，项目会 100% 平滑运行在纯本地离线模式，所有构建与功能均正常，不会报错。

---

## 四、 开启实时云同步与 EdgePages 部署指南

### 第 1 步：初始化 Supabase 数据库（仅首次需操作一次）
1. 登录 [Supabase](https://supabase.com) 创建一个免费项目。
2. 进入左侧 **SQL Editor** -> 新建查询 -> 将仓库内 [`supabase/schema.sql`](./supabase/schema.sql) 的全部内容完整粘贴并点击 **Run**。
   - *注：本架构采用零信任 RPC + Realtime Broadcast 唤醒，**无需**在 Supabase 后台手动开启 Anonymous Sign-Ins，也**无需**手动勾选数据库表的 Realtime 开关。*
3. 在 Supabase **Project Settings -> API** 中获取：
   - `Project URL`（对应 `NEXT_PUBLIC_SUPABASE_URL`）
   - `anon public` Key（对应 `NEXT_PUBLIC_SUPABASE_ANON_KEY`）

### 第 2 步：本地配置（可选）
复制 `.env.example` 为 `.env.local`（`.gitignore` 已忽略，切勿提交到 Git）：

```env
NEXT_PUBLIC_SUPABASE_URL=https://你的项目ID.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=你的_anon_public_key
```

### 第 3 步：腾讯云 EdgePages（EdgeOne Pages）自动部署配置
1. 将 GitHub 仓库关联到 EdgePages 项目。
2. **构建配置**：
   - 构建命令：`npm run build`
   - 输出目录：`out`
3. **环境变量配置（关键！）**：
   - 因为 `output: "export"` 会在**云端构建打包阶段**将 `NEXT_PUBLIC_*` 内联编译进前端静态 JS 中，必须在 **EdgePages 控制台 -> 项目设置 -> 环境变量** 中添加：
     - `NEXT_PUBLIC_SUPABASE_URL`
     - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - 若环境变量是在首次部署之后才添加或修改的，请手动点击一次 **「重新部署（Redeploy）」** 使其生效。

---

## 五、 维护与排障文档

关于产品的核心设计取舍、底层数据结构、LWW 合并与防复活规则、历史演进变更记录，以及线上常见问题的排查步骤，请查阅：

- **[架构决策、数据字典与运维排障手册 (`docs/ARCHITECTURE_AND_RUNBOOK.md`)](./docs/ARCHITECTURE_AND_RUNBOOK.md)**
- **[AI 协作红线守则 (`AGENTS.md`)](./AGENTS.md)**
