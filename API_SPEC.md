# API 规范：本地服务（run_server 扩展）

本文档定义“本地服务模式”下的接口契约，确保前端可在不暴露密钥的情况下使用 DeepSeek，并在缺失拆字图时自动补全缓存。

适用范围：

- 静态资源服务（已有）
- 拆字图缓存补全（已有 `/cache/<字>.gif` 行为）
- DeepSeek 代理（新增，M3）

非目标：

- 不提供云端账号体系与多端同步接口
- 不提供公开部署的多租户 API

## 1. 服务运行与配置

### 1.1 运行方式

- 默认在本机运行，监听 `http://127.0.0.1:<port>`
- 仅用于个人训练与本地调试，不建议暴露到公网

### 1.2 环境变量

- `DEEPSEEK_API_KEY`：DeepSeek API Key（仅服务端读取）
- `DEEPSEEK_BASE_URL`（可选）：自定义 API Base URL
- `DEEPSEEK_MODEL`（可选）：默认模型名

### 1.3 安全约束

- 服务端不得在日志中输出 `DEEPSEEK_API_KEY`
- `POST /api/*` 默认仅接受同源请求；若需要跨域，必须显式开启并限制 origin

## 2. 静态资源服务

沿用现有行为：对任意路径按静态文件处理（SimpleHTTPRequestHandler 语义）。

## 3. 拆字图缓存接口

### 3.1 GET /cache/{char}.gif

用途：前端按需加载拆字图（字符模式展示）。

行为：

- 若本地存在 `cache/{char}.gif`：直接返回文件
- 若本地不存在：
  - 服务端尝试从远端源站拉取并写入 `cache/`（缓存补全）
  - 随后返回本地文件（若拉取失败则返回 404 或源站错误后的缺省结果，具体以实现为准）

约束：

- `{char}` 必须进行 URL 编码；服务端需正确 decode 后落盘，避免文件名注入
- 远端源站不可用时，不应阻塞前端训练流程（前端需允许图片缺失降级）

响应：

- 200 image/gif
- 404 Not Found
- 5xx：仅表示服务端异常

## 4. DeepSeek 代理接口（新增）

### 4.1 GET /api/health

用途：前端检测本地服务可用性。

响应（200）：

```json
{
  "ok": true,
  "service": "86wubi-local",
  "time": 1730000000000,
  "features": {
    "deepseekProxy": true,
    "cacheFetch": true
  }
}
```

### 4.2 POST /api/generate

用途：生成训练文本或对骨架文本润色，避免在前端暴露 Key。

请求头：

- `Content-Type: application/json`

请求体：

```json
{
  "mode": "char",
  "strategy": "generate",
  "topic": "生活",
  "length": 300,
  "difficulty": {
    "punctuationDensity": "low",
    "wordRatio": 0.2
  },
  "constraints": {
    "requiredUnits": [
      { "type": "char", "value": "我" },
      { "type": "char", "value": "们" }
    ],
    "coverageRequired": true
  },
  "seedText": ""
}
```

字段说明：

- mode：与训练模式一致（char/code），用于生成风格与口径对齐
- strategy：
  - generate：直接生成文本
  - polish：对 seedText 润色，但不得删除 requiredUnits
- topic：生活/学习/研究/社交等
- length：建议为“目标字符数量”（允许上下浮动，前端需二次裁剪/分段）
- constraints.requiredUnits：必须覆盖的单位列表（字/词）
- constraints.coverageRequired：是否要求 100% 覆盖；若 true，服务端与前端都应校验覆盖率
- seedText：当 strategy=polish 时必填

响应体（200）：

```json
{
  "ok": true,
  "textId": "t_1730000000000_ab12",
  "content": "生成的训练文本……",
  "meta": {
    "model": "deepseek-xxx",
    "promptHash": "sha256:...",
    "createdAt": 1730000000000,
    "coverage": {
      "required": 120,
      "covered": 120,
      "coverageRate": 1.0
    }
  }
}
```

错误响应：

- 400：参数不合法（缺字段、长度超限、requiredUnits 为空但 coverageRequired=true 等）
- 401/403：未配置 Key 或鉴权失败（本地服务一般不鉴权，主要用于提示 Key 缺失）
- 429：调用频率过高（若实现了限流）
- 502/504：上游 DeepSeek 不可用

实现约束：

- 服务端必须过滤与限制输入：
  - requiredUnits 最大长度（例如 2000）
  - length 上限（例如 5000）
  - topic 字符串长度
- 服务端不得把原始 prompt 或用户文本写入明文日志（可记录 hash）

## 5. 前端对接要求（必须）

- 启用 AI 功能前先请求 `/api/health`，根据 features 决定是否展示 AI 入口。
- 对所有 AI 输出执行覆盖校验（见 [TECH_SPEC.md](file:///Users/zs/Documents/tools/86wubi/TECH_SPEC.md) 7.2），不满足时重试或回退模板文本。
- 网络失败不影响训练：AI 仅用于内容生成，不作为训练执行的强依赖。

