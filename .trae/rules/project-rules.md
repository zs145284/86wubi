# 86 五笔练习系统：AI 开发规则与规范（必须遵守）

适用范围：本仓库所有改动（前端静态站点 + 可选本地 Python 服务）。  
权威文档（改动必须与其一致）：[REQUIREMENTS.md](file:///Users/zs/Documents/tools/86wubi/REQUIREMENTS.md)、[ARCHITECTURE.md](file:///Users/zs/Documents/tools/86wubi/ARCHITECTURE.md)、[TECH_SPEC.md](file:///Users/zs/Documents/tools/86wubi/TECH_SPEC.md)、[API_SPEC.md](file:///Users/zs/Documents/tools/86wubi/API_SPEC.md)、[IMPLEMENTATION_PLAN_INDEX.md](file:///Users/zs/Documents/tools/86wubi/IMPLEMENTATION_PLAN_INDEX.md)。

## 0. 总原则（优先级从高到低）

- 以需求与口径为准：任何实现必须满足 TECH_SPEC/API_SPEC 的定义与公式口径，不得自行更改指标/判定规则。
- 最小改动可验证：每次改动都必须提供可交互的验证入口（按钮/页面路径/本地模拟），不把联动推迟到“最终再整合”。
- 离线优先：训练主流程不得依赖网络；网络能力（AI/补图）必须可降级且不阻塞练习。
- 性能优先于花哨：输入热路径禁止同步重 IO（例如频繁 localStorage 写入、频繁全量计算、频繁 DOM 重排）。
- 避免过度设计：不引入不必要的构建链、框架、ORM、复杂抽象；按实施计划分阶段演进。
- 数据安全：任何密钥（如 DeepSeek Key）不得出现在前端源码与仓库；仅允许在本地服务环境变量中使用。

## 1. 开发流程（不得跳过）

1) 先读再改  
   - 修改前必须阅读目标文件与关联文档口径（尤其 TECH_SPEC/API_SPEC）。  
2) 先计划后编码  
   - 对应实施计划阶段（S00～S10），明确本次改动属于哪个阶段、覆盖哪些验收项、如何验证。  
3) 实现与联动  
   - 同阶段内必须打通关联模块的最小联动与验证路径（MTP）。  
4) Double Check  
   - 复查：边界条件、数据口径、离线降级、回归影响、性能风险。  
5) 验证  
   - 运行或模拟验证路径；变更涉及数据口径必须可对账（items→指标）。  

## 2. 代码与风格规范（前端/后端通用）

### 2.1 命名约定

- JavaScript：
  - 变量/函数：camelCase
  - 类/构造器：PascalCase
  - 常量：SCREAMING_SNAKE_CASE
  - 布尔：is/has/can 开头（isOffline、hasCache）
- Python：
  - 函数/变量：snake_case
  - 类：PascalCase
  - 常量：UPPER_SNAKE_CASE

### 2.2 代码组织

- 单一职责：一个函数只做一件事；跨模式逻辑必须拆分为“模式适配器”而非堆条件分支。
- 避免深嵌套：优先提前返回；控制流清晰。
- 纯函数优先：
  - 指标计算、计划生成、覆盖校验应尽量写成纯函数（输入普通对象，输出普通对象）。
- 避免重复计算：
  - 指标汇总采用增量更新；面板读取汇总/快照，不扫描全量 events。

### 2.3 注释与文档

- 默认不新增注释；仅在用户要求或确有必要解释“为什么”时才添加。
- 任何新增/修改的接口与口径，必须同步更新对应文档（TECH_SPEC/API_SPEC/阶段文档）。

### 2.4 依赖与库使用

- 前端默认仅使用现有依赖（当前为 Alpine.js 本地文件）。
- 未确认仓库已存在的第三方库不得引入；如确需引入，必须先在文档中说明原因、替代方案与影响范围。
- 禁止把 DeepSeek Key 放进前端；AI 仅通过本地服务代理（API_SPEC）接入。

## 3. 性能与数据规范（必须）

### 3.1 输入热路径规则

- 禁止在每次 key 事件中执行：
  - 同步 localStorage setItem
  - 全量扫描历史 items/events
  - 大量 DOM 查询与强制布局（频繁 getBoundingClientRect 等）
- 允许的模式：
  - 内存累积 → 节流/批量写入（IndexedDB）
  - 结束会话强制 flush

### 3.2 指标口径与对账

- 指标来源：以 items 为唯一事实来源；events 仅用于诊断。
- 必须遵循 TECH_SPEC 的口径：
  - Accuracy/CPM/KSPC/RT/Timeout 的公式与字段含义不得随意改变。
- 所有“汇总值”必须能从 items 反算验证。

### 3.3 离线与降级

- Service Worker 缓存策略遵循 TECH_SPEC 8。
- 图片/AI 失败必须降级：
  - 拆字图缺失不影响练习推进
  - AI 不可用时回退模板文本

## 4. 项目目录结构（现状 + 演进）

### 4.1 当前仓库（现状）

- index.html：页面入口（Alpine 绑定与 UI 骨架）
- script.js：主要交互逻辑（后续将逐步模块化）
- style.css：样式
- alpinejs-3.12.2.js：本地 Alpine.js
- run_server.py：本地服务（静态资源 + 缓存补图，后续可扩展 AI 代理）
- cache/：拆字图缓存（gif）
- text.txt / text02.txt：内置练习文本
- dict*.txt：历史/辅助数据（当前运行逻辑不依赖）
- 文档：REQUIREMENTS/ARCHITECTURE/TECH_SPEC/API_SPEC/计划文档

### 4.2 演进目录（按阶段逐步引入，避免一次性大改）

- 允许在后续阶段引入 `src/` 目录进行模块化（不强制构建工具）：
  - src/app/
  - src/training/
  - src/metrics/
  - src/storage/
  - src/content/
  - src/offline/
- 若引入 ES Modules：
  - index.html 使用 `<script type="module" src="...">`
  - 保持可静态部署（不依赖 bundler）

## 5. 文件生成与变更规范（必须）

### 5.1 新文件创建规则

- 只有在满足以下任一条件时允许新增文件：
  - 现有文件无法保持可读性/可维护性（例如 script.js 已无法合理组织）
  - 需要新增明确的阶段产物（例如 sw.js、API 端点实现文件）
  - 需要新增计划/规范文档且用户明确要求
- 新增文件必须：
  - 命名清晰、用途单一
  - 在相关文档中登记（例如阶段文档、API_SPEC）

### 5.2 文档文件规范

- 根目录文档命名：
  - REQUIREMENTS.md、ARCHITECTURE.md、TECH_SPEC.md、API_SPEC.md
  - IMPLEMENTATION_PLAN_INDEX.md、PLAN_STAGE_Sxx_*.md
- 阶段文档必须包含：
  - 阶段目标、功能清单、开发规范、示例代码、验收标准、可回写进度区

### 5.3 代码文件规范

- 前端：
  - 单文件阶段允许在 script.js 内按模块分区组织，但必须避免巨型函数与全局污染。
  - 若拆分：每个模块导出清晰的接口；不得在模块内部直接操作 localStorage/IDB（由 storage 层统一处理）。
- 后端（本地服务）：
  - run_server.py 允许扩展，但必须保持“本地单机安全默认”：
    - 默认仅 bind 127.0.0.1 或显式参数
    - 不输出密钥、不开放危险能力

## 6. 测试与验证规范（阶段性可追踪）

- 每个阶段必须具备至少一个可交互验证入口（MTP），并写入对应阶段文档。
- 变更必须更新“验收进度记录区”：
  - planned → in_progress → done（或 blocked）
  - 必须记录问题与备注，便于追踪。
- 若引入自动化测试：
  - 先检查仓库是否已有测试框架/脚本，再决定形式。
  - 不得凭空引入复杂测试栈；优先使用最小可运行的验证脚本或浏览器手工用例清单。

## 7. 常见坑点（开发时必须对照）

- IME 组合输入导致 key 事件与上屏不一致：RT/keystroke 口径必须遵循 TECH_SPEC。
- Unicode 字符切分：训练单位为 code point；避免错误 substring 索引。
- 统计的“今日”口径：按本地时区自然日聚合。
- events 容量膨胀：默认不长期保留，必须有保留策略。
- 数据集许可风险：编码/拆字图/字频来源需确认许可；不确定时优先做“用户导入”路径。
