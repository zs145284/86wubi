# S04 存储改造（IndexedDB）与导入导出（M1）

阶段编号：S04  
阶段状态：done  
输入依赖：S02、S03  
输出产物：IndexedDB schema、批量写入队列、数据导入/导出、localStorage 迁移完成  

## 1. 阶段目标说明

- 迁移输入热路径：不再同步写 localStorage，改为异步批量写入 IndexedDB。
- 指标与进度可持久化且可迁移：导出→清库→导入后结果一致。
- 保持联动：训练→采集→存储→面板读取在本阶段就可验证。

## 2. 功能明细清单

### S04-F01 IndexedDB Schema 初始化与升级

- 按 [TECH_SPEC.md](file:///Users/zs/Documents/tools/86wubi/TECH_SPEC.md) 建立最小 store：
  - settings、sessions、items（events 可延后）

### S04-F02 写入队列与节流

- items 批量写入（例如每 200ms flush 或每 20 条 flush）。
- session 结束时强制 flush。

### S04-F03 读取接口与面板接入

- 面板从 IndexedDB 读取 session/items，并计算指标展示。

### S04-F04 导入/导出

- 导出 JSON：
  - meta + settings + sessions + items +（可选）unitStats/achievements
- 导入校验：
  - schemaVersion 校验
  - id 冲突覆盖策略

### S04-F05 localStorage 迁移与兼容

- 首次升级时：
  - 读取旧 `progress/target` 并迁移到 texts/sessions（按实现策略）
  - 完成后清理旧 key 或保持只读兼容一段时间

## 3. 开发规范要求

- 数据层必须提供最小抽象：
  - `storage.batchPutItems(items)`、`storage.getSession(id)`、`storage.listSessions(...)`
- 不引入 ORM，避免过度设计。
- DB 升级失败必须有可恢复策略（提示备份后重试）。

## 4. 示例代码片段

### S04-F02 批量写入队列（示例）

```js
function createBatchWriter({ flushFn, flushMs = 200, maxBatch = 20 }) {
  let queue = [];
  let timer = null;

  async function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    const batch = queue;
    queue = [];
    if (batch.length > 0) await flushFn(batch);
  }

  return {
    push(item) {
      queue.push(item);
      if (queue.length >= maxBatch) return flush();
      if (!timer) timer = setTimeout(flush, flushMs);
    },
    flushNow: flush
  };
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- 性能：
  - 长文本练习不出现明显输入卡顿（对比迁移前）
- 持久化：
  - 刷新页面后会话列表/最近进度可恢复
- 导入/导出：
  - 导出→清库→导入后：
    - sessions/items 数量一致
    - 面板指标一致
- 可交互验证入口（MTP）：
  - 打开“指标面板”：
    - 可选择会话并从 IndexedDB 刷新
    - 可执行“导出数据 / 导入数据 / 清空数据库 / S04 自检”

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S04-F01 | done | 2026-01-16 | DB：settings/sessions/items/texts（M1 需要文本持久化） |
| S04-F02 | done | 2026-01-16 | items 批量写入：200ms 或 20 条触发；结束会话强制 flush |
| S04-F03 | done | 2026-01-16 | 面板支持从 IndexedDB 读取 sessions/items 并计算指标 |
| S04-F04 | done | 2026-01-16 | 导出 JSON（含 meta+schemaVersion）；导入版本校验；id 冲突默认覆盖（put） |
| S04-F05 | done | 2026-01-16 | 首次升级迁移旧 target/progress 至 IndexedDB，并清理旧 key |

#### 本阶段验证记录（手工/交互）

1) 持久化回归
- 开始训练（字符/编码任一模式）→完成若干条目→结束训练→刷新页面→打开指标面板→下拉选择刚才会话→点击“从数据库刷新”，指标可展示

2) 导入/导出回归
- 打开指标面板→点击“导出数据”下载 JSON
- 点击“清空数据库”→再次打开下拉应为空
- 点击“导入数据”选择刚导出的 JSON→下拉会话恢复→指标一致

3) 自检回归（不污染用户数据）
- 打开指标面板→点击“S04 自检”
- 预期：显示“自检通过（写入/读取/导出/导入）”
