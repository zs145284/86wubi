# S10 最终打磨与上线前 QA（产品级完成度）

阶段编号：S10  
阶段状态：done  
输入依赖：S00～S09（必须全部 done 或明确降级范围）  
输出产物：全链路一致性复核、性能基线、QA 用例与缺陷闭环、发布检查清单  

## 1. 阶段目标说明（定位：打磨而非首次整合）

- UI 展示完整性与一致性：布局、文案、状态提示统一。
- 交互流畅性验证：训练流程、模式切换、离线/在线、导入/导出、AI 生成。
- 边界异常测试：失败态、权限/Key 缺失、断网、数据损坏、IDB 升级失败等。
- 性能评估与启动优化：首屏、输入热路径、面板加载、缓存命中。
- 上线前最终测试用例与 QA 反馈闭环。

## 2. 功能明细清单

### S10-F01 全链路回归用例集（必须可执行）

- 覆盖路径：
  - 字符模式：生成/选择文本→练习→面板→进度
  - 编码模式：导入编码→练习→错误分类→面板
  - 离线：在线打开一次→切 Offline→练习→切回 Online
  - 导入导出：导出→清库→导入→一致性校验
  - AI：health 探测→生成→覆盖校验→入库→练习（失败回退也要测）

### S10-F02 交互一致性清单

- 所有按钮/入口：
  - 是否可见条件一致
  - 不同模式下文案与行为一致

### S10-F03 边界与失败态

- DeepSeek Key 缺失
- 上游 429/502/504
- 图片源站不可用
- IndexedDB 升级失败/空间不足
- 导入格式错误/版本不兼容

### S10-F04 性能与体验

- 目标：
  - 输入无明显卡顿
  - 面板打开 < 1s（目标，可按设备调整）
  - 离线命中率符合预期

## 3. 开发规范要求

- 本阶段禁止引入大规模重构；仅允许为修复缺陷与体验一致性进行最小改动。
- 所有修改必须附带回归验证路径与结果记录。

## 4. 示例代码片段

### S10-F01 回归检查表（模板）

```text
用例：离线训练
步骤：
1) 在线打开页面并完成 5 个单位
2) 切换为 Offline
3) 刷新页面并继续练习 5 个单位
预期：
- 页面可打开
- 进度不丢失
- 拆字图缺失不阻塞
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- 全链路回归用例集全部通过（或明确列出降级项与影响范围）。
- 关键边界失败态均有一致的 UI 提示，不出现白屏/死锁。
- 性能评估达到设定目标或输出可接受的差异说明与优化建议。

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S10-F01 | done | 2026-01-17 | 增加 S10 自检入口（覆盖存储/面板/导入导出/AI/SW/S09）并提供可执行回归清单。 |
| S10-F02 | done | 2026-01-17 | 指标面板内统一提供 S04/S06/S07/S10 自检入口；AI 入口由 health 探测控制可见。 |
| S10-F03 | done | 2026-01-17 | 已验证 DeepSeek Key 缺失、上游不可达（timeout）等失败态；拆字图缺失为非阻塞降级。 |
| S10-F04 | done | 2026-01-17 | S10 自检输出关键链路耗时（写读/导出/导入/面板/总耗时），作为性能基线入口。 |

#### 本阶段验证记录（2026-01-17）

1) S10 自检（推荐回归入口）
- 启动本地服务（mock）：`DEEPSEEK_MOCK=1 python3 run_server.py 8000`
- 打开页面：`http://127.0.0.1:8000/` → 打开“指标面板” → 点击 “S10 自检”
- 或直接访问：`http://127.0.0.1:8000/?selftest=s10`（页面加载后自动执行）
- 预期：`s10SelfTestStatusText` 显示通过，并包含耗时拆分（写读/导出/导入/面板/总耗时）。

自检覆盖项：
- 存储：sessions/items 写入/读取
- 指标：computeSessionMetrics 对账（attempted/correct/wrong）
- 趋势：近 7 天（CPM/Accuracy/TimeoutRate）按本地自然日聚合
- 编码错误分类：classifyCodeError 关键分类路径
- 导入导出：exportAll → 临时 DB importAll → clearAll → 再 importAll（数量一致性）
- 面板：loadPanelSessionFromStorage 可加载到该测试会话
- 离线：Service Worker 注册；检查静态 precache（index.html/script.js）存在
- AI：
  - deepseekProxy 可用时，调用 /api/generate（polish）
  - 强制模拟 AI 不可用时，generateAiTextForTodayPlan 走失败回退（不阻塞练习）
- S09：刷新进度（refreshS09Progress）不中断

2) API 边界/失败态（curl 复现）

2.1 Key 缺失（401）
```bash
python3 run_server.py 8001
curl -sS http://127.0.0.1:8001/api/health
curl -sS -X POST -H 'Content-Type: application/json' -d '{"mode":"char","strategy":"polish","topic":"生活","length":200,"difficulty":{"punctuationDensity":"low","wordRatio":0.2},"constraints":{"requiredUnits":[{"type":"char","value":"我"}],"coverageRequired":true},"seedText":"我"}' http://127.0.0.1:8001/api/generate
```
预期：
- /api/health：features.deepseekProxy=false
- /api/generate：`{"ok": false, "error": "deepseek_key_missing"}`

2.2 上游不可达（504）
```bash
DEEPSEEK_API_KEY=dummy DEEPSEEK_BASE_URL=http://127.0.0.1:9 python3 run_server.py 8002
curl -sS -X POST -H 'Content-Type: application/json' -d '{"mode":"char","strategy":"polish","topic":"生活","length":200,"difficulty":{"punctuationDensity":"low","wordRatio":0.2},"constraints":{"requiredUnits":[{"type":"char","value":"我"}],"coverageRequired":true},"seedText":"我"}' http://127.0.0.1:8002/api/generate
```
预期：`{"ok": false, "error": "upstream_timeout", ...}`

2.3 参数校验（400）
- `POST /api/generate` body=`{}` → `invalid_mode`
- length>5000 → `invalid_length`
- coverageRequired=true 且 requiredUnits 为空 → `required_units_empty`

3) 离线回归（手工）
- 在线打开一次页面，等待 SW 启用（页面右上角显示 SW 状态）
- DevTools 切换 Offline → 刷新页面
- 预期：页面可打开；可开始练习；拆字图缺失不阻塞输入推进（可显示“当前离线，拆字图可能缺失”提示）

4) 导入导出回归（手工）
- 指标面板 → “导出数据” → “清空数据库” → “导入数据”
- 预期：会话列表恢复；选中会话后指标与导出前一致（items 可对账）
