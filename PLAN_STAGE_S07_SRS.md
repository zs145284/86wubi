# S07 SRS/遗忘曲线与计划生成（M2）

阶段编号：S07  
阶段状态：done  
输入依赖：S05、S06  
输出产物：每日计划生成器、模板文本生成器、dueAt 更新与可解释摘要  

## 1. 阶段目标说明

- 按 TECH_SPEC 6 的简化 SM-2 固定口径实现 unitStats 更新。
- 每日计划可自动生成并可解释（为什么选这些字/词）。
- 计划与训练联动在本阶段就可验证：生成→练习→dueAt 更新→下一次计划变化。

## 2. 功能明细清单

### S07-F01 unitStats（SRS 字段）维护

- 字段：repetitions、intervalDays、ef、dueAt
- 每个 item 结束后根据 quality 更新 stats

### S07-F02 计划生成（Daily Plan）

- 输入：
  - dueUnits（到期）
  - weakUnits（薄弱点）
  - newUnits（字库筛选）
- 输出：
  - planId
  - unitList（按比例组合，70/20/10 为默认）
  - explainSummary（可读摘要）

### S07-F03 模板文本生成器（覆盖 100%）

- 输入：unitList
- 输出：content
- 必须覆盖校验：
  - coverageRate 必须 100%，否则失败重试/回退

### S07-F04 计划执行联动

- 练习页支持“开始今日计划”入口：
  - 从 plan 取 unitList
  - 执行完成后更新 stats 与面板展示

## 3. 开发规范要求

- 计划生成与统计更新必须可测试：
  - 优先实现为纯函数
- 覆盖校验为强约束：
  - 不允许生成文本遗漏 plan 单位（除非用户设置允许）

## 4. 示例代码片段

### S07-F02 计划生成接口（示例）

```js
function generateDailyPlan({ dueUnits, weakUnits, newUnits, size }) {
  const take = (arr, n) => arr.slice(0, Math.max(0, n));
  const a = take(dueUnits, Math.round(size * 0.7));
  const b = take(weakUnits, Math.round(size * 0.2));
  const c = take(newUnits, size - a.length - b.length);
  const unitList = [...a, ...b, ...c];
  return {
    id: makeId("p"),
    unitList,
    explainSummary: `到期 ${a.length}，薄弱 ${b.length}，新字 ${c.length}`
  };
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- stats 更新：
  - 对同一单位多次练习后 dueAt 能延后（正确）或回到 1 天（错误）
- 计划生成：
  - 今日计划包含到期/薄弱/新字的组合，且 explainSummary 与实际一致
- 模板文本覆盖：
  - 校验 coverageRate = 100%
- 联动验证（MTP）：
  - 生成今日计划→练习 20 个单位→完成后 dueAt 更新→再次生成计划发生变化

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S07-F01 | done | 2026-01-17 | item 结束后按 TECH_SPEC 6 更新 repetitions/intervalDays/ef/dueAt。 |
| S07-F02 | done | 2026-01-17 | 今日计划生成：到期/薄弱/新字按 70/20/10 组合，并输出可解释摘要。 |
| S07-F03 | done | 2026-01-17 | 模板文本生成并做覆盖校验（coverageRate=100%）。 |
| S07-F04 | done | 2026-01-17 | 练习页支持“生成/开始今日计划”，执行后 dueAt 更新并影响下次计划。 |
