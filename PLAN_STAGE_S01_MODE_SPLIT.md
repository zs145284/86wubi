# S01 模式分离（字符/编码）（M0）

阶段编号：S01  
阶段状态：done  
输入依赖：S00  
输出产物：模式切换入口、两模式各自可交互跑通、会话/条目模型最小版  

## 1. 阶段目标说明

- 在不引入复杂框架的前提下，完成字符模式与编码模式的“功能与数据隔离”。
- 形成可复用的训练流程骨架：session → items（无需先落库，先跑通交互）。
- 提供至少一个可交互入口验证：切换模式并完成练习。

## 2. 功能明细清单

### S01-F01 模式切换 UI

- 在练习页提供模式切换入口（char/code）。
- 模式状态需可持久化（暂存 localStorage 或内存，S04 再迁移）。

### S01-F02 会话（Session）最小实现

- 每次点击“开始训练”或进入练习自动创建 session：
  - sessionId、mode、startedAt
- 提供“结束会话”按钮，记录 endedAt。

### S01-F03 条目（Item）最小实现

- 当前训练单位默认按 char（单字），从文本流中取下一个 unit。
- item 生命周期：
  - start（展示 unit）
  - commit（判定正确/错误）或 timeout/skip

### S01-F04 编码模式最小可用（不依赖 4000+ 数据集）

- 为了 M0 可验证：先内置一个极小映射（例如 20～50 个字的编码映射，用于跑通逻辑）。
- 编码模式提供：
  - 目标字显示
  - 目标编码显示（可切开关，默认显示以便调试）
  - 输入框仅接收字母，Enter 提交判定

## 3. 开发规范要求

- 模块边界：
  - `TrainingEngine`：负责 session/item 流程，不直接操作 DOM
  - `CharModeAdapter` / `CodeModeAdapter`：负责输入事件与判定
  - `UIBindings`：把状态渲染到 DOM/Alpine
- 不在 S01 引入 IndexedDB；允许临时使用 localStorage 保存 mode 与少量状态。

## 4. 示例代码片段

### S01-F02 Session/Item 数据结构（示例）

```js
const session = {
  id: "s_1730000000000_ab12",
  mode: "char",
  startedAt: Date.now(),
  endedAt: null
};

const item = {
  id: "i_s_..._0",
  sessionId: session.id,
  unitType: "char",
  unitValue: "冰",
  orderIndex: 0,
  startedAt: Date.now(),
  endedAt: null,
  result: null
};
```

### S01-F03 训练引擎接口（伪代码）

```js
function createTrainingEngine({ getNextUnit, judge, onItemFinished }) {
  let currentSession = null;
  let currentItem = null;

  return {
    startSession(mode) {
      currentSession = { id: makeId("s"), mode, startedAt: Date.now(), endedAt: null };
      return currentSession;
    },
    startNextItem() {
      const { unitType, unitValue } = getNextUnit();
      currentItem = {
        id: makeId("i"),
        sessionId: currentSession.id,
        unitType,
        unitValue,
        orderIndex: (currentItem?.orderIndex ?? -1) + 1,
        startedAt: Date.now(),
        endedAt: null,
        result: null
      };
      return currentItem;
    },
    commit(input) {
      const r = judge({ item: currentItem, input });
      currentItem.endedAt = Date.now();
      currentItem.result = r.result;
      onItemFinished(currentItem, r);
      return { item: currentItem, judge: r };
    },
    endSession() {
      currentSession.endedAt = Date.now();
      return currentSession;
    }
  };
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- 练习页存在模式切换入口，切换后：
  - 字符模式：照打可推进
  - 编码模式：输入字母并提交可判定正确/错误
- 两模式数据隔离：
  - 切换模式不会污染对方会话与条目计数
  - 最小化口径：UI 状态与内存状态一致
- 本阶段必须具备可交互入口：
  - 用户可完成至少 10 个条目并看到“会话结束摘要”（可简版）

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S01-F01 | done | 2026-01-16 | 练习页提供字符/编码单选切换；mode 写入 localStorage。 |
| S01-F02 | done | 2026-01-16 | 两模式各自维护 session；开始/结束会话均可用，结束后展示简版摘要。 |
| S01-F03 | done | 2026-01-16 | 会话内记录最小 item（correct/wrong）；切换模式不污染对方条目计数。 |
| S01-F04 | done | 2026-01-16 | 内置演示字→编码映射；编码模式支持目标字/编码提示开关、字母输入、Enter/按钮提交判定。 |

#### 本阶段验证路径（MTP）

1) 启动本地服务：`python3 run_server.py`，浏览器打开 `http://127.0.0.1:8000/`  
2) 字符模式：
   - 选择“字符模式” → 点击“开始训练”
   - 连续完成至少 10 次输入（允许包含错误键）→ 点击“结束训练”
   - 观察右侧状态文本出现“上次会话（char），条目：X，正确：Y，错误：Z”
3) 编码模式：
   - 切换到“编码模式” → 点击“开始训练”
   - 观察“目标”为演示字；输入框仅保留字母（自动过滤非字母）
   - 输入任意演示编码并按 Enter 或点“提交”，重复至少 10 次 → 点击“结束训练”
   - 观察状态文本出现“上次会话（code）...”且与字符模式统计互不影响
