# S03 离线优先（M0）

阶段编号：S03  
阶段状态：planned  
输入依赖：S00（可与 S01/S02 并行）  
输出产物：Service Worker、缓存策略、离线可练习入口、缓存清理入口  

## 1. 阶段目标说明

- 达成“断网可练习”：至少字符模式在 Offline 条件下可打开页面并完成练习。
- 达成“资源可控”：静态资源版本化缓存，可清理。
- 拆字图在离线条件下允许降级，不阻塞训练。

## 2. 功能明细清单

### S03-F01 Service Worker 注册与预缓存

- 注册 SW 并预缓存：
  - index.html、script(s)、style.css、alpinejs、本地内置文本（text.txt）

### S03-F02 拆字图运行时缓存策略

- `/cache/*.gif` 采用 Stale-While-Revalidate：
  - 有缓存先展示
  - 后台尝试更新

### S03-F03 离线状态提示与降级

- 离线时：
  - 明确提示“当前离线，拆字图可能缺失”
  - 不影响输入与进度推进

### S03-F04 缓存清理入口

- 在设置页提供：
  - 清理静态缓存
  - 清理拆字图缓存

## 3. 开发规范要求

- 缓存必须版本化（cacheName 包含版本号），避免长期陈旧资源。
- 失败必须降级：
  - 图片失败只影响展示，不影响训练流程。

## 4. 示例代码片段

### S03-F01 SW 注册（示例）

```js
async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return { ok: false };
  const reg = await navigator.serviceWorker.register("./sw.js");
  return { ok: true, scope: reg.scope };
}
```

### S03-F02 SW 缓存策略（伪代码）

```js
// install: precache core assets
// fetch:
// - if request matches /cache/*.gif => stale-while-revalidate
// - else => cache-first for precached assets
```

## 5. 验收标准与进度记录

### 5.1 可执行验收标准

- DevTools 切换 Offline 后：
  - 页面可打开
  - 可完成至少 10 个单位练习
- 缓存策略可验证：
  - 首次在线打开后再次离线打开仍可用
  - 清理缓存后需重新下载静态资源

### 5.2 验收进度记录区（可回写）

| 功能项 | 状态 | 完成时间 | 问题与备注 |
|---|---|---|---|
| S03-F01 | planned |  |  |
| S03-F02 | planned |  |  |
| S03-F03 | planned |  |  |
| S03-F04 | planned |  |  |

