# 技术架构文档：86 五笔练习系统（升级版）

本文档基于 [REQUIREMENTS.md](file:///Users/zs/Documents/tools/86wubi/REQUIREMENTS.md) 的升级需求，给出可落地的技术架构设计。当前代码形态为静态站点（[index.html](file:///Users/zs/Documents/tools/86wubi/index.html) + [script.js](file:///Users/zs/Documents/tools/86wubi/script.js) + [style.css](file:///Users/zs/Documents/tools/86wubi/style.css)），并包含本地开发/自部署的 Python 服务器 [run_server.py](file:///Users/zs/Documents/tools/86wubi/run_server.py)（用于静态资源服务与拆字图缓存拉取）。

## 1. 架构目标

- 模式分离：字符模式 / 编码模式互不干扰，各自采集与统计。
- 指标体系：CPM / Accuracy / KSPC / RT / Timeout 等指标可对账、可追溯。
- 离线优先：在弱网/断网下仍可练习；拆字图对训练字集尽量高命中率。
- 高性能存储：输入热路径不阻塞主线程；事件流批量写入与增量汇总。
- 安全：DeepSeek API Key 不进入前端源码，默认本地数据不出端。
- 可迁移：支持导入/导出训练档案。

## 2. 总体架构（组件与边界）

### 2.1 客户端（Web App）

- UI 层
  - 练习页（字符模式/编码模式）
  - 指标面板（今日/趋势/薄弱点）
  - 设置页（模式默认、离线缓存策略、数据导入导出等）
- 训练引擎（Training Engine）
  - 训练计划生成（SRS/遗忘曲线、薄弱点调度）
  - 训练执行（会话、条目、计时、判定、事件采集）
- 数据层（Storage）
  - IndexedDB 主存储（结构化表 + 索引）
  - 内存缓存（热数据：当前会话、当前条目、计划摘要）
- 资源层（Assets）
  - 拆字图本地缓存（cache/ 或 Cache Storage）
  - 静态资源缓存（Service Worker）

### 2.2 本地服务（可选，自部署/开发增强）

- 静态文件服务：提供本地访问与调试。
- 拆字图缺失时按需拉取并缓存（现有 CacheServer 逻辑）。
- DeepSeek 代理（建议）：提供 `/api/generate` 等端点，Key 存在服务端环境变量。

### 2.3 外部依赖

- DeepSeek API（通过本地服务代理调用为默认方案）。
- 拆字图源站（仅用于缺失补全；训练核心不依赖网络可用性）。

## 3. 运行形态

### 3.1 纯静态部署（GitHub Pages 等）

- 适合：字符模式 + 离线缓存 + 本地存储 + 指标面板（无 AI 生成、无站点拉图能力）。
- DeepSeek：不启用或使用用户自带 Key 的纯前端模式（仅自用，不推荐默认）。

### 3.2 本地服务部署（推荐用于 AI 与补图）

- 适合：启用 DeepSeek 代理与拆字图缺失自动补全。
- Key 管理：DeepSeek Key 仅以环境变量方式存放在本地服务进程。

## 4. 模块拆分（建议目录/文件级划分）

为避免一次性大改，可先在现有 `script.js` 内按模块化组织（IIFE/对象拆分），后续再迁移为 ES Modules。

- app/state：应用状态与模式切换（当前模式、当前会话 id、UI 开关）。
- training/engine：训练流程编排（startSession、nextItem、commitResult）。
- training/modes/charMode：字符模式判定与事件采集适配。
- training/modes/codeMode：编码模式判定与错误分类（依赖编码库）。
- metrics/collector：统一事件采集接口（recordEvent、recordItemResult）。
- metrics/aggregator：指标增量汇总（按 session/day/char 聚合）。
- storage/db：IndexedDB schema、读写接口、批量写入队列。
- content/library：字库/词库读取与筛选、训练集合构建。
- content/generator：
  - templateGenerator：非 AI 的文本拼装（确保覆盖约束）
  - aiGenerator：调用本地服务生成/润色（可选）
- offline/sw：Service Worker 与 Cache 策略。

## 5. 数据架构（IndexedDB Schema）

以下为推荐表设计，按需求逐步启用。所有表均以版本号管理（dbVersion），支持迁移。

### 5.1 settings（键值配置）

- key（主键）
- value（JSON）
- updatedAt

用途：默认模式、阈值参数、离线缓存策略、导入导出版本等。

### 5.2 texts（训练文本库）

- id（主键）
- title
- content
- source（builtin/manual/ai）
- constraints（JSON：覆盖集合、长度、主题等）
- createdAt

### 5.3 sessions（会话）

- id（主键）
- mode（char/code）
- planId（可空）
- startedAt / endedAt
- summary（JSON：完成量、准确率等快照，便于列表页展示）

### 5.4 items（会话条目：字/词）

- id（主键）
- sessionId（索引）
- unitType（char/word）
- unitValue（例如“字”或“词组”）
- orderIndex
- startedAt / endedAt
- result（correct/wrong/timeout/skip）
- errorCount
- keystrokeCount
- rtMs
- extra（JSON：错误类型、候选依赖标记等）

### 5.5 events（可选：事件流）

量大但价值高，建议只在需要“复盘/诊断”时开启或设置保留策略（例如仅保留最近 N 天）。

- id（主键）
- sessionId（索引）
- itemId（索引，可空）
- ts
- type（keydown/backspace/commit/timeout/focus/blur 等）
- payload（JSON）

### 5.6 characters（基础字库）

- char（主键）
- level（可空）
- freqRank / freq（可空）
- tags（JSON/位图）
- updatedAt

### 5.7 words（可选：词组库）

- word（主键）
- freqRank / freq（可空）
- tags

### 5.8 characterStats / wordStats（个体掌握度）

以“单位”为主键，维护训练相关状态。

- unit（主键：char 或 word）
- unitType（char/word）
- seenCount / correctCount / wrongCount
- avgRtMs / p90RtMs（可渐进维护）
- lastSeenAt / lastCorrectAt
- dueAt（下次复习时间）
- stability / difficulty（可选，SRS 参数）
- updatedAt

### 5.9 achievements（成就与里程碑）

- id（主键）
- unlockedAt
- progress（JSON）

## 6. 关键流程设计

### 6.1 模式切换

- UI 选择模式 → 写入 settings.defaultMode（可选） → 新会话按 mode 创建。
- 数据隔离原则：
  - sessions/items/events 均带 mode 或按 sessionId 间接区分。
  - 统计汇总按 mode 分开计算，面板可提供合并视图。

### 6.2 字符模式（Char Mode）判定与采集

现有逻辑为“输入框字符与目标文本逐字符匹配并推进 progress”。升级后建议改为“条目驱动”，但仍可复用现有渲染方式：

- 当前条目：目标文本的下一个“训练单位”（默认单字，可扩展词组）。
- 计时：item.startedAt 在条目显示时记录；首次有效输入或提交时记录 rt。
- 判定：
  - 以最终上屏字符与目标字符/词是否一致为准。
  - 对空白/标点可配置为“跳过”或作为训练单位（默认跳过）。
- 采集：
  - 每次 commit 生成 items 记录，事件可选写入 events。
  - 统计汇总增量更新（见 6.4）。

### 6.3 编码模式（Code Mode）判定与错误分类

编码模式需要“unit → wubiCode”数据源（本地表或离线包）。

输入策略二选一：

- 提交式：用户输入字母 → 按 Enter/提交按钮 → 系统校验。
- 自动判定式：当输入长度达到目标编码长度时自动校验（需要处理用户多打一位/少打一位的体验）。

错误分类建议口径（写入 items.extra）：

- wrong_prefix：前缀错误（第一处错误位置 i）
- wrong_suffix：前缀正确，后缀错误
- extra_keystrokes：多打导致失败
- missing_keystrokes：少打导致失败/超时
- backspace_overuse：回退次数高（可作为 KSPC 的解释项）

### 6.4 指标汇总（增量聚合）

避免每次输入全量扫描历史，采用“写 item 时同步更新聚合表/或更新 session.summary 快照”：

- session 级：完成量、正确量、错误量、平均 rt、cpM（按时间窗计算）、kspc。
- 日维度：以 startedAt 所在日期为 key（例如 `YYYY-MM-DD|mode`）。
- 单位维度：按 char/word 更新 stats（seenCount、correctCount、avgRt、dueAt 等）。

### 6.5 离线缓存策略（Service Worker）

- 静态资源：Cache First（版本化缓存，发布时更新 cacheName）。
- 训练文本：内置文本可随静态资源缓存；用户/AI 文本存 IndexedDB。
- 拆字图：
  - 训练字集优先预缓存（或在首次进入训练前后台批量缓存）。
  - 运行时缓存：Stale-While-Revalidate（先用缓存，后台更新）。
  - 对缺失图片：允许降级（不阻塞输入）。

## 7. DeepSeek 接入架构

### 7.1 默认推荐：本地服务代理

- 客户端请求 `POST /api/generate`，payload 包含：
  - 主题、长度、难度参数
  - 必须覆盖的字/词集合（或集合摘要与版本）
  - 生成策略（生成/润色/改写）
- 服务端读取环境变量 `DEEPSEEK_API_KEY`，调用 DeepSeek，再返回文本与元信息。
- 客户端将结果写入 texts，并记录 constraints 与生成参数，支持复盘。

### 7.2 纯前端模式（可选，自用）

- 用户在设置中手动输入 Key，仅保存在 IndexedDB（或 session memory），不写入仓库与静态资源。
- 风险：Key 仍可能被恶意扩展窃取，不作为默认启用方案。

## 8. 性能设计要点

- 输入热路径零阻塞：
  - 采集事件写入内存队列，定时/批量 flush 到 IndexedDB。
  - UI 更新与写库分离，必要时使用 `requestIdleCallback`（有兼容时降级为 setTimeout）。
- 大文本/大量事件：
  - events 表设置保留策略（仅保留最近 N 天，或只保留诊断会话）。
  - 指标面板读取汇总表/快照，不直接扫描 events。

## 9. 安全与隐私

- 默认训练数据本地保存，导入/导出由用户显式操作触发。
- DeepSeek Key 不进入前端源码；推荐仅在本地服务环境变量中存在。
- 若未来做多端同步：
  - 必须显式授权
  - 传输加密
  - 提供一键删除云端数据

## 10. 迁移与演进策略（从现有代码到升级架构）

### M0（基础可用）

- 在现有界面基础上新增：
  - 模式切换入口（字符/编码）
  - 会话与条目模型（至少 sessions/items）
  - 指标面板最小版（今日、薄弱点、趋势）
  - Service Worker 静态缓存

### M1（长期训练）

- localStorage → IndexedDB（热路径改造）
- 引入基础字库/词库与掌握度表
- 限时与个性化阈值

### M2（自适应增强）

- SRS/遗忘曲线调度
- 动态文本生成（模板拼装优先）

### M3（内容体验）

- DeepSeek 代理与可复盘生成记录
- 成就体系完善

## 11. 风险与应对

- 编码数据来源：需决定“字/词 → 五笔编码”数据来源与授权；架构上以 characters/words + 映射表解耦，便于替换数据集。
- 拆字图版权与可用性：离线预置需确认来源与许可；架构上允许缺图降级并支持本地补全。
- 事件量膨胀：默认只保留汇总；开启复盘时再采集细粒度 events 并设置保留策略。

