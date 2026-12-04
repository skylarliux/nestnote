# NestNote（暖巢记）架构决策、数据字典与运维排障手册

本文档完整记录了 NestNote 从初版原型到三阶段收官的**核心设计取舍（ADR）、存储与云同步架构、安全模型、演进变更台账以及日常运维排障指南**，供后续功能迭代与问题定位查阅。

---

## 一、 核心产品与架构决策记录（ADR）

在早期迭代中，我们对照护者在凌晨 3 点单手抱娃的真实场景进行了严格审视，确立了以下**不可回退的设计决策**：

### ADR-01：瓶喂只记「开始时间」，母乳亲喂支持轻量起止时间并自动算时长（2026-12 修订）
- **背景**：初版曾同时提供瓶喂计时与亲喂时长预设胶囊（`10m / 15m / 20m`），造成操作冗杂；但在后续真实母乳照护反馈中，妈妈仍需要准确记录母乳亲喂的开始与结束时间以便追踪单次吃奶时长及在时间轴/编辑页核对修改。
- **决策**：
  - **瓶喂/配方奶**保持极简，仅记录发生时间 `startAt`（不记录 `endAt`）。
  - **母乳亲喂**采用与睡眠一致的轻量起止流转（不引入全屏滴答秒表，不恢复时长预设胶囊）：实时记录通过 `activeTimer = { type: "breast", startedAt, side }` 点「开始母乳亲喂 -> 结束喂奶 · 保存」，手动补记与时间轴编辑均支持调整开始/结束时间并自动计算 `durationMin` 写入记录与变更历史。
  - 儿科与日常喂养规律预测仍统一采用 **Start-to-Start（上顿开始时间 -> 下顿开始时间）** 计算间隔。
- **涉及代码**：`src/components/now/FeedingPanel.tsx`、`src/components/now/ActiveTimerBanner.tsx`、`src/components/ActivityEditModal.tsx`、`src/components/TimelineTab.tsx`、`src/core/predictions.ts`。

### ADR-02：手动调时间采用纯滚轮直选，砍掉快捷偏移胶囊与折叠开关
- **背景**：在时间选择器上方堆叠 `刚刚 / -10m / -15m / -30m` 胶囊不仅占用宝贵首屏纵向空间，还会与下方滚轮产生认知冲突。
- **决策**：`src/components/InlineTimePicker.tsx` 保持纯粹的「小时 : 分钟」滚轮直选，自动处理跨午夜场景（例如凌晨 `00:10` 将时间拨到 `23:50` 时，自动回退日期为“昨天”并给出温和文字提示）。

### ADR-03：睡眠与母乳亲喂共用轻量起止状态流转，不引入全屏读秒秒表（2026-12 修订）
- **背景**：睡眠与母乳亲喂都需要统计单次时长，但滴答跳动的全屏秒表会制造育儿焦虑且耗电。
- **决策**：
  - 复用 `activeTimer = { type: "sleep" | "breast", startedAt, side? }` 记录开始时间点（底层 `validateActiveTimer` 严格限定仅 `"sleep"` 与 `"breast"` 合法，并自动兼容云端 `active_timer jsonb` 与 `NN3:` 快照同步）。
  - 结束时一键保存，自动按起止时间算出时长生成 `ActivityEvent` 并置空 `activeTimer = null`；同时保留「手动补记」供事后补录。

### ADR-04：本地优先（Local-First）0ms 乐观写入 + 异步 Outbox 队列
- **背景**：月子中心、电梯间或地下室常出现弱网/断网；传统直调云端 API 的表单在弱网下转圈极易导致漏记或重复点击。
- **决策**：
  - `StorageAdapter.loadWorkspace` 与 `saveWorkspace` 保持 **100% 同步读写 `localStorage`**，UI 响应恒为 `0ms`。
  - 云同步通过 `SupabaseSyncAdapter` 装饰器在同步落盘后计算差异，写入持久化队列 `nestnote:outbox:v1:<CODE>`，后台异步批量推送并支持指数退避重试（`2s -> 5s -> 15s -> 30s`）。

### ADR-05：零信任 RPC 鉴权 + 轻量广播唤醒（免后台配置、防撞库、零隐私外泄）
- **背景**：应用主打免邮箱/手机号注册，若直接开放 Supabase 匿名表级读写策略，任何拿到 `ANON_KEY` 的人都能遍历查询表数据；同时若使用传统 `postgres_changes` 监听，需在后台逐表配置 Publication 与复杂 RLS。
- **决策**：
  1. **表级完全封锁**：`nestnote_families` 与 `nestnote_activities` 开启 RLS 且**不创建任何匿名表读写策略**，PostgREST 无法直接读写任何表。
  2. **口令哈希门禁 RPC**：所有读写统一经由 `SECURITY DEFINER` 存储过程，每次调用均校验 `SHA-256("nestnote:v1:" + familyCode + ":" + pin)`。
  3. **高熵家庭码 + 强口令**：默认生成 8 位无歧义字符码（剔除易混淆的 `I / O / 0 / 1`，组合空间 $32^8 \approx 1.1 \times 10^{12}$），口令要求至少 6 位且同时包含字母与数字。
  4. **无隐私广播唤醒**：WebSocket 频道 `nestnote:sync:<CODE>:<pinHash前12位>` 仅广播不含任何业务数据的 `{ event: "sync_poke" }` 信号，对端收到后立即调用受口令保护的增量拉取 RPC。

### ADR-06：补剂打卡与生长曲线内聚于 `BabyProfile`（`baby jsonb`），实现零 SQL 迁移演进
- **背景**：阶段 2 已在线上部署 `supabase/schema.sql`，其中 `nestnote_activities.type` 带有 `check (type in ('feeding', 'diaper', 'sleep'))` 约束。
- **决策**：阶段 3 新增的每日补剂打卡（`supplementsByDate`）与体重生长记录（`growthLogs`）挂载在 `BabyProfile` 下，直接复用云端 `nestnote_families.baby` (`jsonb`) 列传输；并在 `mergeBabyProfiles` 与 `executeSync`（Push 前预拉取远端 `baby` 合并）中实现**按日期/按记录 ID 的细粒度 LWW 合并**，无需改动任何线上数据库表结构即可支持多手机并发打卡与称重。

---

## 二、 本地存储字典（`localStorage` Keys）

所有键名集中在 `src/core/storage.ts`（及 `src/core/pwa.ts`）管理：

| 键名模式 | 存储内容与用途 | 清理/生命周期策略 |
| :--- | :--- | :--- |
| `nestnote:session:v1` | 当前登录的 `CaregiverSession`（`familyCode`、`caregiverName`、`caregiverRole`、可选 `familyPin`） | 点击“切换家庭/演示”时清除 |
| `nestnote:last_family:v1` | 最近一次进入的**非演示**真实家庭 `CaregiverSession`，用于从演示模式或引导页一键秒回 | 永久保留，除非用户在引导页手动点 `×` 清除 |
| `nestnote:ws:v1:<CODE>` | 指定家庭的完整 `FamilyWorkspace`（含 `baby`、`activities`、`activeTimer`、`handoverNote` 及各 `UpdatedAt`） | 核心账本数据，受 `navigator.storage.persist()` 保护；超过 90 天的软删除墓碑自动裁剪 |
| `nestnote:outbox:v1:<CODE>` | 待推送到云端的脏数据索引（`activityIds`、`babyDirty`、`timerDirty`、`handoverDirty`） | 云端确认写入后按批次自动清空 |
| `nestnote:cursor:v1:<CODE>` | 上次成功从云端拉取变更的 `server_time` 游标（ISO 字符串） | 每次增量 Pull 成功后刷新 |
| `nestnote:backup:v1:<CODE>:<TS>` | 手动执行快照合并前自动创建的本机快照保护副本 | 环形缓冲区，每个家庭最多保留最新 **3** 份 |
| `nestnote:locale:v1` | 界面语言（`"zh"` \| `"en"`） | 用户手动切换时更新 |
| `nestnote:night:v1` | 夜间护眼偏好（`"auto"` \| `"on"` \| `"off"`，兼容旧版 `"1"`/`"0"`） | 默认 `"auto"`（`21:00–06:30` 自动护眼） |
| `nestnote:feedmode:v1` | 最近偏好的喂奶子面板（`"breast"` \| `"bottle"`） | 随宝宝档案默认喂养方式联动保存 |
| `nestnote:pwa-dismissed:v1` | 是否已关闭「添加到主屏幕」引导卡片（`"1"`） | 用户点暂不提醒或完成安装后写入 |

> **演示空间隔离规则**：`MAMA-2026`、`NURSE-2026`、`DEMO-2026` 在代码层被 `isDemoCode()` 严格拦截，永远只读写本机 `nestnote:ws:v1:MAMA-2026` 等本地键，绝不触发任何云端请求，也不覆盖 `nestnote:last_family:v1`。

---

## 三、 多端数据合并与防复活机制（LWW + Tombstone）

无论通过 **Supabase 实时云同步**、**`NN3:` 文本快照导入** 还是 **`.json` 备份文件合并**，底层均调用同一套确定性合并函数 `mergeWorkspacesById`（位于 `src/core/storage.ts`）：

1. **活动记录（`ActivityEvent`）**：
   - 以记录 `id` 为主键，提取版本时间戳 `getActivityVersionMs(act)`（优先级：`updatedAt > deletedAt > endAt > startAt`）。
   - 时间戳更新者胜出（Last-Write-Wins）；若时间戳完全相同且其中一方带有 `deletedAt`，**软删除墓碑优先胜出**，彻底防止已删记录在跨机合并时“死而复生”。
   - 删除操作不物理移除元素，而是写入 `{ deletedAt: nowIso, updatedAt: nowIso }`；所有界面展示与预测统计均统一通过 `getActiveActivities()` 过滤 `!a.deletedAt`。
   - 超过 **90 天** 的软删除墓碑由 `pruneExpiredTombstones()` 自动回收。
2. **进行中睡眠（`activeTimer`）与交接留言（`handoverNote`）**：
   - 独立维护 `timerUpdatedAt` 与 `handoverUpdatedAt`。
   - 当手机 B 点击“宝宝醒了”将 `activeTimer` 置为 `null` 并刷新 `timerUpdatedAt` 时，手机 A 拉取到更新的 `timerUpdatedAt` 后会准确将本机 `activeTimer` 置空，不会卡在旧睡眠状态。
3. **宝宝档案、补剂打卡与生长曲线（`mergeBabyProfiles`）**：
   - 基础属性（昵称、生日、默认喂养方式）按 `babyUpdatedAt` LWW 合并。
   - `supplementsByDate` 按 `YYYY-MM-DD` 日期 + 补剂键（`d3 / ad / probiotics`）的 `updatedAt` 逐项合并（保留近 90 天）。
   - `growthLogs` 按称重记录 `id` 的 `updatedAt` + `deletedAt` 逐条合并（软删除墓碑保留 90 天），并自动取最新有效称重值同步更新 `baby.weightKg`。

---

## 四、 版本演进与变更台账（Changelog）

### 阶段 0：架构重构与极简交互纠偏
- 将臃肿的单文件 `NowTab` 拆分为 `src/components/now/*` 独立职责子组件；清理废弃计时器弹窗与死代码。
- 升级 Tailwind CSS v4 `@theme inline` 语义化设计令牌（`bg-feed`、`text-ink` 等），实现 `TranslationKey` 编译期中英文词条强校验。
- **确立三大极简交互红线**：喂奶仅记开始时间（去计时器/去时长胶囊）、时间选择纯滚轮直选（去快捷偏移按钮）、睡眠保留轻量入睡/醒来打卡。

### 阶段 1：离线优先 Web PWA 与 Sync-Ready 数据底座
- 新增 `public/sw.js` 离线缓存引擎（页面导航 Network-First 兜底 App Shell，静态资源 Stale-While-Revalidate）与 `PwaBootstrap`（提前捕获安装事件 + 静默请求 `navigator.storage.persist()` 防系统清理）。
- 引入 `updatedAt` + `deletedAt` 软删除墓碑模型，解决跨机修改与删除同步难题。
- 新增 `NN3:` 原生 `CompressionStream('deflate-raw')` 压缩快照格式（600 条记录从 `169 KB` 压至 `8.5 KB`，压缩率 `95%`），兼容旧版 `NN2:/NN1:`，并增加 `.json` 备份文件导出（移动端原生系统分享）与严格 Schema 校验器。

### 阶段 2：Supabase 实时多端云同步、安全新规与 EdgePages 托管
- 新增 `supabase/schema.sql`（4 个 `SECURITY DEFINER` RPC：`nestnote_connect_family`、`nestnote_pull_changes`、`nestnote_push_batch`、`nestnote_change_pin`）与 `src/core/supabaseSync.ts`（持久化 Outbox、100 条分片推送、指数退避重试、局域网 HTTP 纯 JS `SHA-256` 兜底、`sync_poke` 实时广播唤醒）。
- 修复新接入设备未改档案时用本机默认时间戳覆盖云端的边界隐患，补齐真“更换口令”与“暂停本机云同步”能力。
- **家庭编号与密码升级**：家庭码改为 8 位去歧义随机字符（兼容自定义字母/数字/短横线），同步口令升级为“至少 6 位字母+数字”。
- **演示模式切换优化**：顶部新增演示模式提示条与快速退出入口。
- **托管迁移**：启用 `next.config.ts` `output: "export"` 静态导出，托管至腾讯云 EdgePages 并建立 GitHub 仓库持续部署。

### 阶段 3：体验打磨与工程稳健性收官
- 新增「最近使用的真实家庭」记忆与双入口一键秒回（引导页快捷卡片 + 演示横幅一键回真家）。
- 补齐 90 天软删除墓碑自动 GC 与全套高清 PWA 图标（`apple-touch-icon.png`、`icon-192.png`、`icon-512.png`，SW 缓存升至 `v3`）。
- 新增每日营养补剂（`D3 / AD / 益生菌`）一键防重喂打卡并联动微信交接日报。
- 新增宝宝体重生长趋势 SVG 折线图与双向档案体重联动。
- 升级三态夜间护眼模式（默认 `auto` 在 `21:00–06:30` 自动开启低蓝光护眼）。
- 新增时间轴按 7 天分页加载、全局 `AppErrorBoundary` 崩溃自救（一键导出紧急 `.json` 备份）与 Vitest 核心单测套件。

### 阶段 3.1：母乳亲喂起止时间、口令可见性切换与「家庭档案」首进建档优化（2026-12）
- **母乳亲喂起止时间与自动算时长**：
  - 扩展 `ActiveTimer` 支持 `"sleep" | "breast"`（含可选 `side`），在 `FeedingPanel`、`NowTab`、`ActiveTimerBanner`、`ShiftSnapshotCard` 实现母乳亲喂实时「开始 → 结束」打卡（进行中可改开始时间、切换左右双侧或取消）。
  - 母乳亲喂「手动补记」新增开始/结束双时间滚轮并实时自动计算亲喂时长。
  - `TimelineTab` 与 `activity.ts` 展示亲喂 `开始–结束` 时间段和时长；`ActivityEditModal` 支持变更某条亲喂记录的开始/结束时间并自动重算时长，变更记录同步写入 `editHistory`；`demoData.ts` 补齐亲喂示例起止时间；`storage.test.ts` 新增亲喂 `activeTimer` 的 `NN3:` 快照往返单测。
- **家庭同步口令显示/隐藏切换**：
  - 在 `OnboardingGate` 口令输入框、`FamilyTab` 云同步口令输入框以及已连接状态的「当前口令」展示行新增眼睛按钮（显示/隐藏口令），降低手机端输错或核对口令的成本。
- **首次使用建档流程与「家庭档案」页面重组**：
  - 底部第 4 个标签由「交接协作 / Handover」更名为「家庭档案 / Family」。
  - 重排 `FamilyTab` 信息层级：上方展示「家庭与宝宝信息」（宝宝档案、照护身份、家庭档案编号），下方展示「交接分享与同步」（本班交接摘要、实时多端云同步、跨手机无损快照合并、PWA 安装引导）。
  - 新建真实家庭首次进入（`!babyUpdatedAt && activeActivities.length === 0`，演示空间除外）时自动跳转至「家庭档案」顶部引导建档，点击「保存并开始记录」后自动回到「记录」页；若通过云同步拉取到已有家庭数据则自动解除建档提示。
- **验证与发布**：本地 `http://localhost:3000` 实测验收通过，`npm test`（18/18）、`npx tsc --noEmit`、`npm run build` 全部通过后推送至 GitHub `main` 分支触发 EdgePages 线上自动构建部署。

---

## 五、 常见故障排查手册（Troubleshooting Runbook）

### 问题 1：部署到 EdgePages 后，进入真实家庭没有看到「实时多端云同步」卡片？
- **原因**：`isSupabaseConfigured()` 检测到 `NEXT_PUBLIC_SUPABASE_URL` 或 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 为空，自动降级为了纯本地模式。因为 Next.js 启用了 `output: "export"`，环境变量是在**构建打包阶段**静态注入 JS 代码里的。
- **解决**：
  1. 检查 **EdgePages 控制台 -> 项目设置 -> 环境变量** 是否已正确填写 `NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_ANON_KEY`（注意变量名拼写和前后不要有多余空格）。
  2. 保存环境变量后，必须**手动触发一次重新构建部署（Redeploy）**。
  3. 确认当前进入的不是 `MAMA-2026` / `NURSE-2026` 演示账号（演示账号强制隐藏云同步）。

### 问题 2：点击开启云同步或状态标提示「家庭同步口令不匹配（`invalid_pin`）」？
- **原因**：
  - 情况 A：家人建档时设置了口令 A，当前手机输错了口令（注意字母区分大小写）。
  - 情况 B：你自定义了一个常见家庭编号（如 `BABY-2026`），恰好已被其他用户抢先在云端注册了不同口令。
- **解决**：
  - 若是自家已有家庭：核对大小写后在「家庭档案 -> 实时多端云同步」重新输入正确口令点「验证并重连」。
  - 若是刚创建的新家庭撞号：点「家庭档案 -> 切换家庭/演示」回到首页，使用系统随机生成的 8 位编号重新进入并设置口令即可。
  - 若全家都忘记了旧口令（但某台手机里还有完整本地记录）：先在有完整记录的手机上点击「导出备份文件 (`.json`)」，然后新建一个 8 位家庭码 + 新口令进入，再通过「从备份文件导入合并」一键无损迁入全部历史并自动同步上云。

### 问题 3：代码更新推送到线上后，手机添加到桌面的 PWA 图标打开还是旧版界面？
- **原因**：生产环境启用了 `public/sw.js` 离线缓存。静态 JS/CSS 采用 Stale-While-Revalidate（首次打开用旧缓存秒开同时后台静默下载新版，第二次打开生效）。
- **解决与开发约定**：
  - 用户侧：彻底划掉桌面 App 重新打开一次即可加载新版。
  - 维护侧：若以后修改了 `public/` 下的核心壳资源（如 `manifest.json`、图标或缓存逻辑），请顺手将 `public/sw.js` 第 1 行的 `CACHE_NAME = "nestnote-shell-v3"` 递增为 `v4`，激活时会自动清理旧版本缓存。

### 问题 4：两台手机都显示「云端已同步」，但某条修改没有传过去？
- **排查步骤**：
  1. 检查两台手机显示的**家庭档案编号**是否完全一致（注意不要一台在真实家庭、另一台误在 `MAMA-2026` 演示模式）。
  2. 检查两台手机的系统时间是否被手动调乱（LWW 依赖设备时钟判断先后，若某台手机系统时间慢了几个小时，它的修改时间戳会小于云端已有版本而被忽略）。
  3. 在「家庭档案」页点击一次「立即同步」触发全量状态对账。

### 问题 5：极端情况下页面白屏或报渲染错误，如何抢救手机里的育儿记录？
- **解决**：`src/components/AppErrorBoundary.tsx` 会自动拦截渲染崩溃并弹出安全恢复页。
  1. **切勿清除浏览器缓存/网站数据**！
  2. 直接点击恢复页上的绿色主按钮 **「导出本机紧急备份 (.json)」**，会将本机 `localStorage` 中所有 `nestnote:ws:v1:*` 空间完整下载到本地。
  3. 点击「刷新页面重试」；若需导入恢复，只需从紧急备份 JSON 的 `workspaces.<家庭码>` 提取对应对象，即可通过「从备份文件导入合并」无损还原。
