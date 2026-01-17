# S08 AI 生成与本地服务联动（DeepSeek 代理）（M3）

阶段编号：S08  
阶段状态：done  
输入依赖：S07  
输出产物：本地服务 API 实现、前端调用与结果入库、生成结果可复盘  

## 1. 阶段目标说明

- 按 [API_SPEC.md](file:///Users/zs/Documents/tools/86wubi/API_SPEC.md) 实现 `/api/health` 与 `/api/generate`。
- 前端以“可选增强”方式使用 AI：不可用/失败时回退模板文本，不阻断训练。
- 生成结果入库并可复盘（promptHash、覆盖校验结果、生成参数）。

## 2. 功能明细清单

### S08-F01 本地服务 health

- `GET /api/health` 返回功能开关与时间戳。

### S08-F02 本地服务 generate（DeepSeek 代理）

- `POST /api/generate`：
  - 支持 strategy=generate/polish
  - 输入限制与错误码遵循 API_SPEC
  - 不在日志输出敏感信息

### S08-F03 前端 AI 集成

- 启动时探测 health：
  - 仅当 deepseekProxy=true 才显示 AI 入口
- 生成流程：
  - 先生成模板骨架（unitList）
  - 请求 AI 生成/润色
  - 覆盖校验失败则重试或回退模板
- 结果入库：
  - texts：source=ai，constraints/参数/coverage 记录完整

## 3. 开发规范要求

- Key 管理：
  - 仅服务端环境变量
  - 前端禁止硬编码
- 网络失败必须降级：
  - AI 失败不影响训练主流程

## 4. 示例代码片段

### S08-F03 前端调用（示例）

```js
async function generateTextViaLocalServer(payload) {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`generate failed: ${res.status}`);
  return await res.json();
}
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- health：
  - 本地服务运行时返回 ok=true，前端显示 AI 入口
  - 本地服务不可用时，前端隐藏 AI 入口且不报致命错误
- generate：
  - 返回文本可入库
  - 覆盖校验通过（requiredUnits 覆盖率 100%）
- 联动验证（MTP）：
  - 生成今日计划 → 点击 AI 生成文本 → 入库 → 开始练习 → stats 更新

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S08-F01 | done | 2026-01-17 | run_server.py 支持 GET /api/health，并返回 features.deepseekProxy/cacheFetch。 |
| S08-F02 | done | 2026-01-17 | run_server.py 支持 POST /api/generate（generate/polish），按 API_SPEC 做输入限制与覆盖校验；Key 仅从环境变量读取。 |
| S08-F03 | done | 2026-01-17 | 前端启动探测 health，deepseekProxy=true 才显示入口；对“今日计划”支持 AI 生成（polish）→覆盖校验→入库 texts（source=ai，记录 payload/coverage/promptHash 等），失败回退模板文本。 |

本阶段验证记录（2026-01-17）：

- 本地服务（mock）：`DEEPSEEK_MOCK=1 python3 run_server.py 8000`
  - `GET http://127.0.0.1:8000/api/health` 返回 ok=true，features.deepseekProxy=true
  - `POST http://127.0.0.1:8000/api/generate`（strategy=polish）返回 ok=true，meta.coverage.coverageRate=1.0
- 前端联动（MTP）：
  - 生成今日计划 → AI 生成文本(今日计划) → 预览返回 meta/promptHash/coverage 并写入 texts（source=ai）→ 开始今日计划可进入练习流程
