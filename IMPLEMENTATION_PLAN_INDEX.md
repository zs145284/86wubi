# 开发实施计划总索引（分阶段）

本文档是本项目的开发实施计划主索引，基于：

- [REQUIREMENTS.md](file:///Users/zs/Documents/tools/86wubi/REQUIREMENTS.md)
- [ARCHITECTURE.md](file:///Users/zs/Documents/tools/86wubi/ARCHITECTURE.md)
- [TECH_SPEC.md](file:///Users/zs/Documents/tools/86wubi/TECH_SPEC.md)
- [API_SPEC.md](file:///Users/zs/Documents/tools/86wubi/API_SPEC.md)

状态标识（用于可追踪性）：

- planned：未开始
- in_progress：进行中
- done：已完成
- blocked：阻塞（需先解决依赖/决策）

## 阶段清单（执行顺序与依赖）

| 阶段编号 | 阶段名称 | 主要目标 | 输入依赖 | 最小可演示/可测试路径（MTP） | 输出接口/产物 | 文档路径 | 状态 |
|---|---|---|---|---|---|---|---|
| S00 | 基线与可运行性 | 形成可回归基线与开发约束 | 现有源码 | 本地启动并完成一次练习 | 运行基线、关键开关占位 | [PLAN_STAGE_S00_BASELINE.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S00_BASELINE.md) | planned |
| S01 | 模式分离（M0） | 字符/编码两模式跑通且互不污染 | S00 | 进入页面切换模式，完成 10 个单位练习 | 模式路由、会话/条目模型、最小面板入口 | [PLAN_STAGE_S01_MODE_SPLIT.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S01_MODE_SPLIT.md) | planned |
| S02 | 指标采集与面板（M0） | CPM/Accuracy/KSPC/RT/Timeout 可对账 | S01 | 完成一次会话后打开面板查看指标 | items 采集、增量汇总、面板页 | [PLAN_STAGE_S02_METRICS.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S02_METRICS.md) | planned |
| S03 | 离线优先（M0） | 静态资源离线可用，拆字图缓存策略落地 | S00（可并行） | DevTools 切换 Offline 仍能练习 | SW、缓存清理入口、降级策略 | [PLAN_STAGE_S03_OFFLINE.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S03_OFFLINE.md) | planned |
| S04 | 存储改造（M1） | localStorage → IndexedDB，导入/导出 | S02、S03 | 练习→导出→清库→导入→指标一致 | DB schema、写入队列、导入导出 | [PLAN_STAGE_S04_STORAGE.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S04_STORAGE.md) | planned |
| S05 | 字库/编码库接入（M1） | 4000+ 字库与编码映射可用 | S04 | 选择训练集合并在两模式训练 | characters/unitStats、编码导入流程 | [PLAN_STAGE_S05_DATASETS.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S05_DATASETS.md) | planned |
| S06 | 限时与个性化阈值（M1） | timeout 可配置并个性化 | S02、S04 | 薄弱字被标记并进入下一次计划 | timeout 规则、阈值计算、薄弱点输出 | [PLAN_STAGE_S06_TIMEOUT.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S06_TIMEOUT.md) | planned |
| S07 | SRS/遗忘曲线（M2） | 每日计划自动生成并可解释 | S05、S06 | 生成今日计划→执行→更新 dueAt | 计划生成器、模板文本生成 | [PLAN_STAGE_S07_SRS.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S07_SRS.md) | planned |
| S08 | AI 生成与本地服务（M3） | DeepSeek 代理与可复盘生成 | S07 | 本地服务生成文本→入库→执行训练 | /api/health /api/generate、文本约束校验 | [PLAN_STAGE_S08_AI_LOCAL_SERVER.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S08_AI_LOCAL_SERVER.md) | planned |
| S09 | 成就与产品级进度（M3） | 成就/里程碑与训练处方 | S07 | 练完展示“下一步练什么” | achievements、进度阈值定义、处方输出 | [PLAN_STAGE_S09_ACHIEVEMENTS.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S09_ACHIEVEMENTS.md) | planned |
| S10 | 最终打磨与上线前 QA | 全链路一致性、性能、边界测试 | S00～S09 | 全流程回归+离线+AI+导入导出 | QA 用例集、性能基线、发布检查清单 | [PLAN_STAGE_S10_FINAL_QA.md](file:///Users/zs/Documents/tools/86wubi/PLAN_STAGE_S10_FINAL_QA.md) | planned |

## 项目级追踪约定

- 每完成一个阶段的验收，更新本索引表“状态”列与阶段文档中的“验收进度记录区”。
- 阶段间联动必须在所属阶段就提供验证入口（按钮/页面/模拟触发），不允许把联动推迟到 S10 才统一整合。
- S10 只做产品级打磨与全链路验证，不承接“首次整合”工作。

