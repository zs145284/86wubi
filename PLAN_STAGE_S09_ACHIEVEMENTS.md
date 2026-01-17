# S09 成就与产品级进度体系（M3）

阶段编号：S09  
阶段状态：done  
输入依赖：S07  
输出产物：掌握度阈值定义、进度面板完善、成就系统、训练处方输出  

## 1. 阶段目标说明

- 用户能清晰知道“学到哪了、差多少、下一步练什么”。
- 成就与里程碑不只是展示，还要驱动训练节奏与用户动机。
- 本阶段必须提供可交互验证入口：练完会话后展示处方与进度变化。

## 2. 功能明细清单

### S09-F01 掌握度阈值定义

- 定义“已掌握”的判定阈值（示例，可配置）：
  - 近 30 天 correctRate ≥ 0.95
  - p90RtMs ≤ 个性化阈值
  - repetitions ≥ 3

### S09-F02 进度面板扩展

- 覆盖：
  - 已掌握字数/词数
  - 覆盖率（已训练/总目标）
  - 连续天数、累计时长

### S09-F03 成就系统

- 里程碑：
  - 掌握 100/500/1000/2000/4000
- 行为：
  - 连续训练 3/7/30 天
  - 每日目标达成

### S09-F04 训练处方输出

- 每次训练结束输出：
  - 今日薄弱 TopN
  - 明日到期数量
  - 推荐下一次训练规模与预计用时

## 3. 开发规范要求

- 成就计算必须基于可对账数据（unitStats/items），避免纯 UI 自增。
- 指标阈值可配置并版本化，避免口径漂移导致“掌握数”跳变。

## 4. 示例代码片段

### S09-F01 掌握判定接口（示例）

```js
function isMastered(stat, rules) {
  if (!stat) return false;
  if (stat.repetitions < rules.minRepetitions) return false;
  if ((stat.recentCorrectRate ?? 0) < rules.minRecentCorrectRate) return false;
  if ((stat.p90RtMs ?? Infinity) > rules.maxP90RtMs) return false;
  return true;
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- 进度面板展示的“掌握数/覆盖率”可由数据反算验证。
- 完成一次训练后：
  - 处方输出可见且包含薄弱 TopN 与预计用时
  - 若满足阈值，掌握数会变化
- 成就：
  - 达成条件时自动解锁并记录 unlockedAt

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S09-F01 | done | 2026-01-17 | 掌握判定：repetitions + 近窗 correctRate + p90RtMs 上限（随 timeoutDefaultMs 因子）。 |
| S09-F02 | done | 2026-01-17 | 指标面板增加 S09 区块，展示进度快照与连续天数/累计时长。 |
| S09-F03 | done | 2026-01-17 | 成就：掌握里程碑 100/500/1000/2000/4000、连续天数 3/7/30、每日目标达成（基于当日 attempted≥dailyPlanSize）。 |
| S09-F04 | done | 2026-01-17 | 会话结束自动输出处方：薄弱 TopN、明日到期数量、推荐训练规模与预计用时。 |

#### 本阶段验证记录（手工/交互）

1) 进度与掌握变化（可对账）
- 导入字库（characters）与 unitStats 已存在的前提下，打开“指标面板”→点击“S09 刷新进度”
- 预期：进度快照包含 trained/mastered/coverage，且 trained/mastered 可由 unitStats 反算

2) 会话结束自动处方
- 生成今日计划→开始今日计划→完成若干条目→结束训练
- 预期：面板 S09 区块出现“训练处方（上次结束会话）”，包含 weakTopN、dueTomorrowCount、recommendedSize、estimatedMinutes

3) 成就解锁
- 连续训练：跨自然日完成会话后点击“S09 刷新进度”，streak_* 达到阈值自动写入 unlockedAt
- 里程碑：当 mastered 达到阈值后点击“S09 刷新进度”，mastered_* 自动写入 unlockedAt
