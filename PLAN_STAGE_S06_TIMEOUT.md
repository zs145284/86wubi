# S06 限时训练与个性化阈值（M1）

阶段编号：S06  
阶段状态：planned  
输入依赖：S02、S04  
输出产物：timeout 机制、阈值配置与个性化、薄弱点输出联动  

## 1. 阶段目标说明

- 建立 item 级限时与超时判定，且口径固定（见 TECH_SPEC 4.5）。
- 从固定阈值演进到个性化阈值（基于历史 RT 分布）。
- 让 timeout/RT 直接影响薄弱点与下一阶段计划生成（S07）。

## 2. 功能明细清单

### S06-F01 固定阈值超时

- settings 配置 `defaultTimeoutMs`
- item 开始后启动计时，到阈值触发 timeout

### S06-F02 个性化阈值

- unitStats 维护 p90RtMs（或近似指标）
- perUnitTimeoutMs = max(minTimeoutMs, p90RtMs * factor)

### S06-F03 薄弱点输出（为 S07 输入）

- 基于最近 N 次 items 统计：
  - 高错误率单位
  - 高 RT 单位
  - 高超时单位
- 输出为 `weakUnits` 列表供计划生成使用

## 3. 开发规范要求

- 超时判定必须可复现：
  - 记录 timeoutMs 到 item.extra
- 个性化阈值计算必须可解释：
  - UI 可展示“该字阈值来自 p90*factor”

## 4. 示例代码片段

### S06-F01 超时触发（伪代码）

```js
function startTimeoutTimer({ item, getTimeoutMs, onTimeout }) {
  const timeoutMs = getTimeoutMs(item);
  const timer = setTimeout(() => onTimeout({ item, timeoutMs }), timeoutMs);
  return () => clearTimeout(timer);
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- 固定阈值：
  - 设置为 2000ms 后，停顿不输入会触发 timeout，并记录到 items
- 个性化阈值：
  - 对重复练习的单位，阈值会随历史 RT 变化
- 联动验证：
  - 面板能展示 timeoutTopN/rtTopN
  - weakUnits 可被导出为下一阶段输入（可先打印在 UI）

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S06-F01 | planned |  |  |
| S06-F02 | planned |  |  |
| S06-F03 | planned |  |  |

