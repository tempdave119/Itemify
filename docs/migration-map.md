---
name: "历史成果迁移对照表"
description: "Itemify 单文件历史版本 → 现行目录结构的「原位置 → 新位置」对照；用于核对是否漏搬、重复搬"
---

# 迁移对照表

- **底本**：`archive/legacy-2026-08-12/Codeify.html`（2026-08-12，1789 行 / 78,981 字节，单文件零依赖）
- **来源**：K先生 本地 `~/Downloads/工具/静态页面工具/Codeify.html`
- **迁移日期**：2026-10-15
- **迁移策略**：封存 + 迁移。底本在 `archive/` 冻结（只读），成果按目录契约拆到 `src/`，**业务逻辑逐行原样搬运，未做重写、优化或简化**
- **行号口径**：下表「原位置」均指底本文件内的行号

## 结构对照

| 原位置（行）     | 内容                    | 新位置                       | 状态 |
| ---------------- | ----------------------- | ---------------------------- | ---- |
| 1-6              | 文档头、meta、title     | `src/index.html` 头部        | 已迁移 |
| 7-192（`<style>`） | 全部样式              | `src/css/style.css`          | 已迁移 |
| 194-432          | body 标记（侧边导航、格式化面板、工具面板、footer） | `src/index.html` body | 已迁移 |
| 433-437          | CDN 引擎（Prettier / sql-formatter） | `src/index.html` 尾部 script 引用 | 已迁移（保持联网加载） |
| 442-483, 1249-1251 | DOM 引用、状态条、计数、结果渲染、getPlain | `src/js/core.js` | 已迁移 |
| 484-710          | XML 解析 / 格式化 / 压缩 / 校验 / 折叠树 | `src/js/xml.js` | 已迁移 |
| 712-790          | JSON 格式化 / 压缩 / 校验 / 高亮 | `src/js/json.js` | 已迁移 |
| 792-943          | CSS 格式化 / 压缩 / 括号校验 / 高亮 | `src/js/css.js` | 已迁移 |
| 945-1012         | HTML 格式化 / 压缩 / 解析校验 | `src/js/html.js` | 已迁移 |
| 1014-1124        | JS（Prettier）/ SQL（sql-formatter）/ Java 缩进 | `src/js/js-sql-java.js` | 已迁移 |
| 1126-1212        | XML ⇄ JSON 互转       | `src/js/convert.js`          | 已迁移 |
| 1214-1248, 1253-1338 | 格式化/压缩/校验分发、格式切换、文件读写 | `src/js/dispatch.js` | 已迁移 |
| 1340-1378, 1757-1786 | 事件绑定、copyText、初始化 | `src/js/main.js` | 已迁移 |
| 1380-1474        | 工具：密码生成          | `src/js/tool-password.js`    | 已迁移 |
| 1476-1517        | 工具：Base64 编解码     | `src/js/tool-base64.js`      | 已迁移 |
| 1519-1611        | 工具：MD5（纯 JS 实现） | `src/js/tool-md5.js`         | 已迁移 |
| 1613-1755        | 工具：IP 生成 / IP 解析 | `src/js/tool-ip.js`          | 已迁移 |

未覆盖的 13 行均为模块之间的空行分隔，无代码。

## 第二批：水印工具（2026-10-15）

- **底本**：`archive/legacy-2026-06-24/watermark.html`（2026-06-24，841 行 / 29,758 字节，单文件零依赖）
- **来源**：K先生 本地 `~/Downloads/工具/静态页面工具/watermark.html`（与第一批底本同目录）
- **迁移策略**：同第一批——封存 + 原样搬运绘制逻辑，UI 层改用 Itemify 既有样式变量与事件绑定方式

| 原位置（行）     | 内容                    | 新位置                       | 状态 |
| ---------------- | ----------------------- | ---------------------------- | ---- |
| 8-275（`<style>`） | 页面与水印条目样式    | 未直接搬：改用 `src/css/style.css` 既有变量重写（原样式为独立配色，与 Itemify 主题不一致） | 重写 |
| 278-321          | body 标记（选图、水印配置、导出设置、预览区） | `src/index.html` `#tool-wm` | 已迁移（id / class 改为 Itemify 命名） |
| 333-340          | 字体列表 fontOptions    | `src/js/tool-watermark.js` `WM_FONTS` / `wmFontOptionsHtml` | 已迁移 |
| 344-360          | 水印数据模型 createWatermark | `src/js/tool-watermark.js` `wmCreateMark` | 已迁移 |
| 364-383          | escapeHtml / fmt / dataURItoBlob | `src/js/tool-watermark.js` `wmEscapeHtml` / `wmFmt` / `wmDataURItoBlob` | 已迁移 |
| 387-413          | 重绘与下载（含 downloadAllPic） | `src/js/tool-watermark.js` `wmRedrawCanvas` / `wmDownloadCanvas` / `wmDownloadAll` | 已迁移 |
| 417-460          | 水印绘制 makeStyle / drawText | `src/js/tool-watermark.js` `wmMakeStyle` / `wmDrawText` | 已迁移（平铺算法未改） |
| 464-519          | 读图、预览容器、移除图片 | `src/js/tool-watermark.js` `wmReadFile` / `wmRemoveImage` | 已迁移 |
| 523-577          | 重绘辅助、增删水印条目 | `src/js/tool-watermark.js` `wmRedrawAll` / `wmAddMark` / `wmRemoveMark` | 已迁移 |
| 580-770          | 水印条目渲染与全部事件绑定 | `src/js/tool-watermark.js` `wmRenderEntry` | 已迁移 |
| 775-800          | 导出格式切换、质量滑块 | `src/js/tool-watermark.js` `wmSetPicType` + `src/js/main.js` 事件绑定 | 已迁移（HTML onclick 改为 main.js 绑定） |
| 803-833          | 选图入口、添加按钮、默认水印初始化 | `src/js/main.js` + `src/js/tool-watermark.js` 末尾 | 已迁移 |

### 相对底本的刻意改动

- **去掉 IIFE 包裹**：底本整个脚本在 `(function(){...})()` 内，迁出后与 Itemify 其余模块一致，改为模块级变量与全局函数（`wm` 前缀避免与既有全局冲突）。
- **不再用 `window.downloadAllPic` 暴露给 HTML onclick**：Itemify 的事件统一在 `src/js/main.js` 绑定。
- **不支持的格式由 `alert` 改为状态条 `setStatus("err", …)`**：与其余工具的错误反馈方式一致。
- **下载链接挂 `document.body`**：底本挂在预览容器 `#graph` 上，现容器为纯预览区，不再夹带临时 `<a>`。

## 迁移时的刻意保留

- **脚本仍用经典 `<script>` 顺序加载，未改 ES Module**：原工具主打「双击单文件即可用」，改成 module 后 `file://` 直接打开会因 CORS 失败。
- **跨文件共享全局函数/常量**：拆分只挪位置，未加 IIFE 或命名空间包裹，避免改动调用关系。
- **JS / SQL 仍走 CDN**：`js-sql-java.js` 里 Prettier、sql-formatter 的加载方式未改。

## 待确认

- （无；第二批已把同目录的 `watermark.html` 一并迁移）

## 接手迁移对照（2026-10-17）

第三轮迁移：把历史项目整体接手进本工作区，记录「底本 → 新位置」。底本冻结于 `archive/legacy-itemify-2026-10-17/`。

| 底本内的路径 | 新位置 | 状态 |
| --- | --- | --- |
| `src/`（index.html / css/style.css / js 21 个模块 / vendor 3 个 IIFE） | `src/` | 已迁移（逐文件 `diff -r` 零差异） |
| `tests/net-helper.test.mjs` | `tests/` | 已迁移，2026-10-18 随「网络命令」面板一并移除 |
| `scripts/net-helper.mjs` | `scripts/` | 已迁移，2026-10-18 随「网络命令」面板一并移除 |
| `docs/migration-map.md` | `docs/`（本文件） | 已迁移 |
| `archive/legacy-2026-08-12/Codeify.html` | `archive/legacy-2026-08-12/` | 已迁移 |
| `archive/legacy-2026-06-24/watermark.html` | `archive/legacy-2026-06-24/` | 已迁移 |
| `README.md` | `README.md` | 已迁移（依新骨架重排，内容保留） |
| `_project/`（CHARTER / ROADMAP / CONTENTS / CHANGELOG，共 587 行） | `_project/` | 已合并（逐份行数一致，未被占位模板覆盖） |
| `AGENTS.md`、`SPECS-PROJECTS.md`（旧规范层） | — | **不迁移**，随底本冻结；规范层以本工作区 `AGENTS.md` + `_agents/` 为准 |
| `src-tauri/`（gen/schemas + 1.8G target） | — | **不迁移**；Tauri 方案已暂缓，源码只在底本的 `feat/net-cmd-tauri` 分支上 |
| `node_modules/`、`dist/` | — | **不迁移**（依赖按需重装；`dist/` 本就不入库） |
| `.git`（5 个提交 / 4 个分支） | — | **不迁移**（K先生 决定历史 git 不沿用），随底本冻结留存 |
| `assets/`、`config/`、`deploy/`（空占位） | — | **不迁移**（新规范按需创建，不预铺空目录） |

### 与底本的差异

- **无功能差异**：所有迁入文件与底本 `diff -r` 零差异，未改一个字节。
- 本次只动三件事：项目根位置、规范层归属、管理记录所在仓库。
