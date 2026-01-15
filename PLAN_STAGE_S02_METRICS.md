# S02 指标采集与面板（M0）

阶段编号：S02  
阶段状态：planned  
输入依赖：S01  
输出产物：items 级数据采集、指标计算、最小指标面板入口（可对账）  

## 1. 阶段目标说明

- 将 [TECH_SPEC.md](file:///Users/zs/Documents/tools/86wubi/TECH_SPEC.md) 中的指标口径落到实现。
- 指标必须可对账：从 items 反算 Accuracy/CPM/KSPC/RT/Timeout，不依赖 events。
- 每个阶段必须包含至少一个可交互验证入口：练完后打开面板查看指标。

## 2. 功能明细清单

### S02-F01 Item 数据采集完善

- 为每个 item 记录：
  - startedAt、firstInputAt、endedAt、rtMs
  - keystrokeCount
  - result（correct/wrong/timeout/skip）
  - 编码模式额外：expected、inputNormalized、errorType、commonPrefixLen 等

### S02-F02 指标计算模块（纯函数优先）

- 输入：session、items
- 输出：
  - Accuracy、CPM、KSPC、平均 RT、超时率
  - TopN：错误高发、RT 过长、超时

### S02-F03 指标面板 UI（最小版）

- 至少提供一个面板入口（按钮或新页面区域）。
- 展示：
  - 今日（当前 session）指标
  - 薄弱点 TopN（基于当前 session 即可，S04 后可做跨天）

## 3. 开发规范要求

- 指标计算应可复用：
  - 不直接依赖 DOM/Alpine
  - 参数与输出均为普通对象，便于后续单测
- 事件采集与指标计算分离：
  - 采集写 item 字段
  - 指标模块只读 items

## 4. 示例代码片段

### S02-F02 指标计算接口（示例）

```js
function computeSessionMetrics({ session, items }) {
  const attempted = items.filter(i => i.result !== "skip");
  const correct = attempted.filter(i => i.result === "correct");
  const wrong = attempted.filter(i => i.result === "wrong");
  const timeout = attempted.filter(i => i.result === "timeout");

  const durationMinutes = Math.max(0.001, (session.endedAt - session.startedAt) / 60000);
  const cpm = correct.length / durationMinutes;

  const kspc = correct.length === 0
    ? 0
    : correct.reduce((s, i) => s + (i.keystrokeCount ?? 0), 0) / correct.length;

  const avgRtMs = correct.length === 0
    ? 0
    : correct.reduce((s, i) => s + (i.rtMs ?? 0), 0) / correct.length;

  return {
    accuracy: attempted.length === 0 ? 0 : correct.length / attempted.length,
    cpm,
    kspc,
    avgRtMs,
    timeoutRate: attempted.length === 0 ? 0 : timeout.length / attempted.length,
    counts: { attempted: attempted.length, correct: correct.length, wrong: wrong.length, timeout: timeout.length }
  };
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- 完成一次会话后，面板中展示的：
  - attempted/correct/wrong/timeout 与 items 数量一致
  - Accuracy/CPM/KSPC 的计算与 TECH_SPEC 口径一致
- 具备最小可演示路径：
  - 开始会话 → 完成 10 个 item → 结束会话 → 打开面板查看指标
- 多模块联动在本阶段就可验证：
  - 训练引擎产生 items → 指标模块计算 → UI 展示

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S02-F01 | planned |  |  |
| S02-F02 | planned |  |  |
| S02-F03 | planned |  |  |

