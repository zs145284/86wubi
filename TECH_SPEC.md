# 技术规格文档（可实现级）：86 五笔练习系统

本文档补齐实现细节，确保可在不依赖口头约定的情况下完成开发。它与 [REQUIREMENTS.md](file:///Users/zs/Documents/tools/86wubi/REQUIREMENTS.md)、[ARCHITECTURE.md](file:///Users/zs/Documents/tools/86wubi/ARCHITECTURE.md) 一起构成完整开发依据。

## 1. 结论：当前是否具备完整开发条件

不具备。

原因：现有文档已明确需求边界与总体架构，但缺少可直接落地实现所需的“接口契约、数据结构细节、指标口径公式、计时与超时判定、SRS/遗忘曲线算法口径、离线缓存策略细则、编码模式错误分类规则、数据集接入与许可风险说明”等关键细节，容易在开发中出现口径不一致与返工。

本文件与 [API_SPEC.md](file:///Users/zs/Documents/tools/86wubi/API_SPEC.md) 即为补齐项。

## 2. MVP 切分与交付边界（避免过度设计）

### 2.1 M0（必须）

- 模式分离：字符模式/编码模式
- 指标采集与面板：CPM/Accuracy/KSPC/RT/Timeout
- 离线优先：静态资源离线可用 + 拆字图缓存策略

### 2.2 M1（紧随其后）

- IndexedDB 替代 localStorage（热路径写入异步化）
- 4000+ 字库（基础数据入库）与掌握度表
- 限时训练与个性化阈值

### 2.3 M2/M3（后续）

- SRS/遗忘曲线调度
- DeepSeek 生成文本与本地存储
- 成就系统完善

## 3. UI 与交互流（实现必须遵循的口径）

### 3.1 页面/模块

- 练习页
  - 顶部：模式切换（字符/编码）、当前计划摘要（今日剩余/到期）、设置入口
  - 中部：目标文本/条目展示、光标定位与输入框（沿用现有思路即可）
  - 右侧/下方：当前条目拆字图（字符模式）、当前编码提示（编码模式可选开关）
  - 底部：快捷操作（跳过/暂停/结束会话）
- 指标页（面板）
  - 今日：CPM、Accuracy、KSPC、用时、完成量
  - 薄弱点：错误 TopN、超时 TopN、RT TopN
  - 趋势：近 7 天（CPM/Accuracy/超时率）
- 设置页
  - 默认模式
  - 限时与阈值策略（默认/个性化）
  - 离线缓存策略（预缓存/按需缓存、缓存清理）
  - 数据导入/导出
  - AI（DeepSeek）配置（仅本地服务模式启用）

### 3.2 训练单位（Unit）

- UnitType:
  - char：单字
  - word：词组（M1+）
- UnitValue:
  - char：单个 Unicode 字符（CJK）
  - word：字符串（2～N 字）

默认训练单位为 char。word 在 M1 之后引入，但数据结构从一开始就支持。

### 3.3 字符模式判定（Char Mode）

判定对象是“最终上屏字符/词组是否正确”，不尝试解析系统输入法内部的五笔字根。

- 跳过规则（默认）：
  - 空白字符：自动跳过，不计入训练单位
  - 标点符号：默认跳过；可在设置中开启“包含标点训练”
- 正确判定：
  - 当前 unit 为 char：当用户输入提交的字符等于目标字符，判为 correct
  - 错误判定：
    - 用户输入提交与目标不一致：wrong
    - 超时未提交：timeout

### 3.4 编码模式判定（Code Mode）

编码模式判定对象是“五笔编码字符串是否正确”，输入框只接收 `[a-z]`（大小写不敏感）。

- 数据依赖：必须有 `unit → wubiCode` 映射（至少覆盖训练字集）
- 输入策略：提交式（M0 默认）
  - 用户输入编码，按 Enter/提交按钮触发校验
- 校验规则：
  - `inputNormalized = lower(trim(input))`
  - `expected = lower(wubiCode)`
  - `inputNormalized === expected` → correct
  - 否则 wrong（并做错误分类，见 5.4）
- 超时：
  - 到达阈值仍未提交 → timeout（允许继续尝试或自动跳过，取决于设置）

## 4. 指标口径（必须一致，可对账）

所有指标均以 “session → items” 为主数据源，events 仅用于诊断与复盘。

### 4.1 Accuracy

- sessionAccuracy = correctItems / attemptedItems
- attemptedItems = correct + wrong + timeout（skip 默认不计入 attempted）

编码模式额外：

- codeAccuracy：同 sessionAccuracy（因为判定即编码）
- charAccuracy（可选）：如果未来引入“编码正确但上屏不正确”之类混合流程，再定义；M0 不需要

### 4.2 CPM

- sessionDurationMinutes = (endedAt - startedAt) / 60000
- CPM = correctUnits / sessionDurationMinutes

约束：

- 若会话过短（例如 < 10 秒），CPM 仅在 UI 展示时标记为“不稳定”，但仍可计算存储

### 4.3 KSPC

定义：每个正确单位的平均击键数（含回退/重输）。

- item.keystrokeCount：统计该 item 生命周期内用户按键次数（至少包含 a-z、Backspace、Enter；字符模式还包含其它字符按键）
- KSPC = sum(keystrokeCount of correct items) / correctItems

### 4.4 RT（Reaction Time）

定义：条目开始展示时刻到“首次有效输入事件”的时间差，单位毫秒。

- item.startedAt：条目切换/展示时刻
- item.firstInputAt：首次有效输入（见 5.3 事件采集）
- rtMs = firstInputAt - startedAt

补充统计：

- p50RtMs/p90RtMs：按最近 N 次（建议 N=50）对该单位的 rt 分位数估计（可用近似算法或仅存数组后再计算）

### 4.5 Timeout

- 超时阈值计算（M0 默认固定阈值，M1 切个性化）
  - defaultTimeoutMs：设置项（例如 5000ms）
- 个性化阈值（M1+）：
  - perUnitTimeoutMs = max(minTimeoutMs, p90RtMs * factor)
  - factor 默认 1.5；minTimeoutMs 默认 1500ms
- timeout 判定：
  - now - item.startedAt >= timeoutMs 且未发生 commit → timeout

## 5. 数据采集与存储（可实现级）

### 5.1 存储分层

- 运行时内存：
  - currentSession
  - currentItem
  - pendingEvents（批量队列）
  - pendingItems（批量队列）
- 持久化（IndexedDB，M1 必须；M0 可先 localStorage+内存，但需保留迁移路径）

### 5.2 ID 规范

为避免引入依赖，使用简易字符串 ID：

- sessionId: `s_${startedAtMs}_${rand}`
- itemId: `i_${sessionId}_${orderIndex}`
- eventId: `e_${tsMs}_${rand}`

rand 为 4～8 位 base36。

### 5.3 事件采集（events）

M0 最小采集集（用于计算 KSPC 与 RT）：

- item_start（payload：unitType/unitValue）
- first_input（payload：key/type）
- key（payload：key, isBackspace, isEnter, isLetter）
- commit（payload：input, expected, result）
- timeout（payload：timeoutMs）
- skip（payload：reason）

规则：

- first_input：每个 item 只记录一次（首次有效输入），用于 rtMs
- key：用于 keystrokeCount 统计（也可不落 events，只增量计数写入 item）

### 5.4 编码模式错误分类（写入 item.extra.errorType）

令 expected 与 inputNormalized 长度分别为 E、I。

- missing_keystrokes：I < E 且 inputNormalized 为 expected 的前缀
- extra_keystrokes：I > E 且 expected 为 inputNormalized 的前缀
- wrong_prefix：从左到右第一处不同位置 idx < min(E,I) 且 idx < prefixOkLenThreshold（默认 2）
- wrong_suffix：从左到右第一处不同位置 idx >= prefixOkLenThreshold
- totally_wrong：无共同前缀（commonPrefixLen = 0）

额外字段：

- commonPrefixLen
- firstDiffIndex

### 5.5 IndexedDB 表与索引（M1 必须）

与 [ARCHITECTURE.md](file:///Users/zs/Documents/tools/86wubi/ARCHITECTURE.md) 一致，但补充索引与字段类型。

建议 ObjectStore：

- settings（keyPath: key）
  - index: updatedAt
- texts（keyPath: id）
  - index: createdAt, source
- sessions（keyPath: id）
  - index: startedAt, mode
- items（keyPath: id）
  - index: sessionId, unitType, unitValue, startedAt
- events（keyPath: id）
  - index: sessionId, itemId, ts, type
- characters（keyPath: char）
  - index: freqRank, updatedAt
- words（keyPath: word）
  - index: freqRank
- unitStats（keyPath: `${unitType}:${unit}`）
  - index: dueAt, updatedAt
- achievements（keyPath: id）
  - index: unlockedAt

数据保留策略：

- events：默认关闭或仅保留最近 7/30 天（设置项）
- items/sessions：默认长期保留（可导出备份）

### 5.6 导入/导出格式（M1 必须）

导出文件为 JSON（可后续压缩）：

- meta：schemaVersion、exportedAt、appVersion
- settings
- texts（可选：仅导出用户/AI 文本，内置文本不导出）
- sessions/items（可选：允许只导出汇总而不导出 events）
- unitStats
- achievements

导入原则：

- schemaVersion 不一致时走迁移或拒绝导入并提示
- 同 id 冲突：以导入数据为准或提示合并策略（默认覆盖）

## 6. SRS/遗忘曲线（M2，实现口径先固定）

为避免一次引入复杂模型，采用“简化 SM-2”作为起点；实现必须与以下口径一致。

### 6.1 质量分（Quality）

每次 item 结束得到 quality ∈ {0,1,2,3,4,5}：

- correct 且 rtMs <= unitTimeoutMs * 0.5 → 5
- correct 且 rtMs <= unitTimeoutMs → 4
- correct 且 rtMs > unitTimeoutMs → 3
- wrong → 2
- timeout → 1
- skip → 0（默认不更新间隔；或视为 1，取决于设置）

### 6.2 复习间隔（Interval）与难度（EF）

unitStats 需要字段：

- repetitions（连续正确次数）
- intervalDays（下次复习间隔，天）
- ef（easiness factor，初始 2.5）

更新规则（SM-2 变体）：

- 若 quality < 3：
  - repetitions = 0
  - intervalDays = 1
- 否则：
  - repetitions += 1
  - 若 repetitions == 1 → intervalDays = 1
  - 若 repetitions == 2 → intervalDays = 6
  - 否则 → intervalDays = round(intervalDays * ef)
  - ef = max(1.3, ef + (0.1 - (5-quality) * (0.08 + (5-quality) * 0.02)))

dueAt = now + intervalDays * 86400000

### 6.3 计划生成（Daily Plan）

输入：

- 目标模式（char/code）
- 今日可用时长（可选）
- newUnitsPerDay（默认 20）

输出：

- dueUnits：dueAt <= now 的单位，按 dueAt 升序取前 N
- weakUnits：近期错误率高或 rt 高的单位（可选）
- newUnits：从字库/词库按频率与领域筛选选取

组合策略（默认）：

- 70% dueUnits + 20% weakUnits + 10% newUnits
- 若 dueUnits 不足，按 weak/new 补齐

## 7. 文本生成（模板优先，AI 仅润色）

### 7.1 模板拼装策略（M2 最小可用）

目标：确保覆盖集合被练到，同时保持可读性最低限度。

- 输入：unitList（今日计划的单位列表）、分隔符策略（空格/标点）、段落长度
- 输出：content（字符串）

拼装规则（最小版）：

- 按 unitList 顺序直接拼接为连续文本
- 每 20～40 个单位插入换行
- 标点与空白可选插入（不作为训练单位时）

### 7.2 覆盖校验（必须）

生成后必须验证：

- coverageRate = 计划单位在文本中出现次数 > 0 的比例
- coverageRate 必须为 100%（除非用户允许降级）

### 7.3 AI 生成/润色（M3）

- AI 只能在“骨架文本”基础上润色或扩写，且不允许删除计划单位
- 必须二次校验覆盖率；失败则重试或回退模板文本

## 8. 离线优先（Service Worker 细则）

### 8.1 缓存分层

- precache：核心静态资源（index.html、script、css、内置文本、alpinejs）
- runtime cache：
  - 拆字图 `/cache/*.gif`
  -（可选）AI 生成文本不走 Cache，进 IndexedDB

### 8.2 策略建议

- precache：Cache First（版本化 cacheName）
- `/cache/*.gif`：Stale-While-Revalidate
- 失败降级：图片失败不影响输入；UI 隐藏图片区域或显示占位

### 8.3 缓存清理

- 设置页提供：
  - 清理拆字图缓存
  - 清理静态资源缓存（触发 reload）

## 9. 坑点清单（必须提前规避）

### 9.1 输入法/浏览器事件

- IME 组合输入会触发 compositionstart/compositionend，key 事件可能不代表“上屏”：
  - 字符模式计算 RT 时，first_input 要以“用户开始输入”而不是“最终上屏”作为口径，且要忽略无效事件抖动。
- keyup/keydown 差异：计数 keystroke 时建议以 keydown 为准（避免长按重复或被输入法吞掉带来的差异），并统一口径。

### 9.2 Unicode 与字符串切分

- 单字训练以“Unicode code point”为单位；避免对 surrogate pair 的错误切分（虽然 CJK 基本不涉及，但 emoji/特殊符号可能出现）。
- 若未来支持词组训练，注意字符串索引与光标定位策略。

### 9.3 时区与“今日”统计

- “按天聚合”必须明确时区口径：默认使用本地时区的自然日。
- dueAt 与今日到期计算同样使用本地时区，避免跨时区迁移导致计划错乱（导入时需提示）。

### 9.4 存储与性能

- 避免输入热路径同步写 localStorage（当前实现会卡顿），必须迁移到异步队列写入。
- IndexedDB 升级（onupgradeneeded）要可回滚；升级失败要提示用户备份再重试。
- events 数据量易爆：默认不全量保留，采用保留策略。

### 9.5 数据集与许可

- 拆字图/编码数据/字频数据来源必须确认许可；若不确定，默认只做“用户自行导入”路径，避免侵权风险。

## 10. 扩展性原则（不做过度设计）

- 插件式模式（char/code）仅在逻辑层接口化，UI 尽量复用同一套组件与布局。
- 数据层提供最小抽象：`Storage` 接口（get/set/batchPut/query），不引入复杂 ORM。
- 计划生成与指标汇总保持纯函数/可测试：输入为 items/stats，输出为 plan/metrics。
- 先实现 M0/M1 需要的字段与索引，M2/M3 再按版本升级 schema，避免一次性把所有表做全。

