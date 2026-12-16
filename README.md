# 开发工具箱（Dev Tools）

一组运行在浏览器本地的开发者小工具，静态资源 + 一个轻量 API 层，部署在 **Cloudflare Workers（Static Assets）**，无需自建服务器。

当前包含：

| 工具 | 路径 | 说明 |
|---|---|---|
| Base64 编解码 | `/base64/` | 文本 ↔ Base64，UTF-8 安全，支持 URL-safe、padding、每 76 字符换行 |
| JS 代码混淆 | `/obfuscator/` | 将 JavaScript 编译为 VM 字节码（基于 Obscura 引擎），支持预设/开关、运行沙箱、下载 |

## 技术栈

- Node.js ≥ 18（开发机使用 nvm 管理的 v24.14.1）
- 原生 TypeScript + HTML/CSS，无前端框架
- esbuild 打包（前端 + Obscura 引擎浏览器包）
- Wrangler 4：本地预览与部署（Cloudflare Workers + Static Assets）

## 目录结构

```
tools/
├─ engine/                     # 合并进来的 Obscura 引擎源码（原 js-vm-obfuscator，已废弃原目录）
│  ├─ src/                     # 引擎 TS 源码 + runtime 模板（含一处 XOR 关闭路径修复）
│  ├─ tests/                   # 原引擎自带测试脚本
│  ├─ LICENSE / README.md      # 原作者的许可与说明
│  └─ package.json             # 仅用于声明 type=commonjs（dispatch-gen.js 是 CJS）
├─ src/
│  ├─ shared/
│  │  ├─ base64.ts             # Base64 核心实现（浏览器 / Workers / Node 通用，无 Buffer）
│  │  ├─ i18n.ts               # 全局中英文字典
│  │  ├─ theme.ts              # 主题（浅/深/跟随系统）+ 语言切换、事件派发
│  │  ├─ bootstrap.js          # 注入每个页面 <head> 的内联脚本（首屏防闪烁）
│  │  └─ layout.ts             # 顶部全局导航（Logo、工具链接、主题/语言按钮）
│  ├─ tools/
│  │  ├─ registry.ts           # 工具注册表（新增工具只需改这里 + 加页面）
│  │  ├─ home.ts               # 首页卡片渲染
│  │  ├─ base64/page.ts        # Base64 页面逻辑
│  │  └─ obfuscator/
│  │     ├─ page.ts            # 混淆页逻辑（选项/预设/输出/统计/sandbox 运行）
│  │     └─ engine/
│  │        ├─ types.ts        # 引擎无关的统一接口
│  │        └─ obscura.ts      # Obscura 适配器
│  ├─ entries/                 # 三个页面入口（home / base64 / obfuscator）
│  ├─ pages/                   # HTML 模板（构建时注入 bootstrap）
│  ├─ styles/app.css           # 全局样式与深浅色调色板
│  ├─ api/                     # API 层（Workers 运行时）
│  │  ├─ http.ts               # JSON 响应、CORS、请求体读取与 512KB 限制
│  │  ├─ health.ts             # GET  /api/health
│  │  ├─ base64.ts             # POST /api/base64
│  │  └─ obfuscate.ts          # POST /api/obfuscate
│  └─ worker.ts                # Worker 入口：/api/* 路由分发，其余交给 ASSETS
├─ scripts/
│  ├─ build.mjs                # 构建：引擎包、CSS、页面 JS、HTML 输出到 dist/
│  └─ obscura-cli.mjs          # 本地 CLI：npm run obscura:cli -- input.js -o output.js
├─ tests/
│  ├─ run.mjs                  # 单测：Base64 向量/边界 + 混淆三档预设运行一致性
│  └─ e2e-browser.mjs          # 可选：无头 Edge/Chrome CDP 冒烟测试
├─ wrangler.toml               # Workers 配置（main = src/worker.ts，assets = dist）
└─ package.json
```

## 常用命令

```bash
npm install

npm run build        # 构建到 dist/
npm run dev          # 构建 + wrangler dev（默认 http://localhost:8788）
npm run deploy       # 构建 + wrangler deploy（本地直接发布）
npm run preview      # 构建 + wrangler versions upload（生成预览版本，不接管流量）
npm run typecheck    # tsc --noEmit
npm test             # 单元测试（12 项）
npm run obscura:cli -- input.js -o output.js   # 原引擎 CLI
```

## 部署到 Cloudflare Workers

页面是纯静态文件，API 运行在 Workers 运行时上，**不需要自建云服务器**。静态资源请求不计费也不占请求额度，只有 `/api/*` 会调用 Worker。

### 配置要点（wrangler.toml）

```toml
main = "src/worker.ts"

[assets]
directory = "./dist"
binding = "ASSETS"
run_worker_first = ["/api/*"]
```

- `run_worker_first = ["/api/*"]`：只有 `/api/*` 进 Worker，其余请求直接由 CDN 返回静态文件，路径和性能跟纯静态站一致。
- 新增 API 时在 `src/api/` 写 handler，并在 `src/worker.ts` 的 `ROUTES` 里登记一条。

### 方式一：连接 Git 仓库（推荐，push 即部署）

在 Cloudflare 控制台 **Workers & Pages → Create application → Import a repository**，选 `kunkia/tools`：

| 字段 | 值 |
|---|---|
| 项目名称 | `dev-tools` |
| 构建命令 | `npm run build` |
| 部署命令 | `npx wrangler deploy` |
| 预览命令 | 留空，或 `npx wrangler versions upload` |

生产分支为 `main`，之后每次 push 自动构建部署，生成 `https://dev-tools.<子域>.workers.dev`。

### 方式二：命令行发布

```bash
npx wrangler login      # 首次授权
npm run deploy          # 构建 + wrangler deploy
```

### 说明

- 免费版 Worker 有 CPU 时间限制（10ms/次），**重的混淆请用页面本地计算**，`/api/obfuscate` 仅作为编程入口。
- 页面本身不依赖任何 API，纯静态托管同样可用（此时只剩 `dist/` 有意义）。

## 页面与全局设置

- 顶部导航由 `src/shared/layout.ts` 根据 `src/tools/registry.ts` 生成，后续新增工具自动出现在导航和首页。
- 主题（浅色 / 深色 / 跟随系统）与语言（中文 / EN）按钮位于顶栏右侧，**所有页面共用**。
  - 存储键：`tools.theme`、`tools.lang`（首次读取会自动迁移旧的 `obscura.theme` / `obscura.lang`）。
  - `<head>` 内联 `src/shared/bootstrap.js` 在首屏渲染前设置 `data-theme` / `data-lang`，避免闪烁。
  - 切换时派发 `tools:themechange` / `tools:langchange` 事件，各页面脚本监听后重绘动态内容；静态文案通过 `data-i18n` / `data-i18n-ph` / `data-i18n-title` / `data-i18n-aria` 属性自动更新。
- 混淆页的「运行」按钮使用 `sandbox="allow-scripts"` 的 iframe 执行混淆产物，console 输出经 `postMessage` 回传，超过 5 秒自动销毁 iframe，不会触碰主页面 DOM / localStorage。

## API

所有接口返回 JSON，跨域开放（`Access-Control-Allow-Origin: *`），请求体上限 512 KB。

### GET /api/health

```json
{ "ok": true, "service": "dev-tools", "endpoints": ["/api/health", "/api/base64", "/api/obfuscate"], "time": "..." }
```

### POST /api/base64

请求：

```json
{ "action": "encode", "input": "你好 hello", "urlSafe": false, "padding": true, "wrap": 0 }
```

- `action`：`encode` 或 `decode`
- `encode` 可用 `urlSafe`（默认 false）、`padding`（默认 true）、`wrap`（每行字符数，0 表示不换行）
- `decode` 自动忽略空白，允许省略末尾 `=`，输出必须是合法 UTF-8

响应：`{ "ok": true, "result": "..." }`；出错时返回 400：`{ "ok": false, "error": "char", "detail": "*" }`（error 取值：`empty` / `char` / `length` / `utf8` / `invalid_action` / `invalid_input` / `invalid_json` / `payload_too_large`）。

### POST /api/obfuscate

请求：

```json
{
  "source": "console.log(1 + 2)",
  "engine": "obscura",
  "options": { "mangleIdentifiers": true, "injectJunkExpressions": false, "xorEncryptBytecode": true, "minifyOutput": true, "debugMode": false }
}
```

响应：`{ "ok": true, "engine": "obscura", "code": "...", "stats": { "sourceSize": ..., "bytecodeSize": ..., "constantCount": ..., "outputSize": ..., "excludedFunctions": [], "warnings": [] } }`；失败返回 400 / 500 `{ "ok": false, "error": "...", "message": "..." }`。

## 新增一个工具

1. 在 `src/tools/<id>/page.ts` 写页面挂载逻辑，在 `src/entries/<id>.ts` 写入口（`renderHeader('<id>')` → 挂载 → `initGlobalUi()`）。
2. 在 `src/pages/<id>.html` 添加模板，`src/shared/i18n.ts` 增加中英文文案。
3. 在 `src/tools/registry.ts` 的 `TOOLS` 中追加一条（id、path、名称/描述 key、图标 SVG）。
4. 在 `scripts/build.mjs` 的 `entries` 与 `pages` 列表中登记该页面。
5. 如需服务端能力，在 `src/api/` 新增 handler（签名 `(request: Request) => Promise<Response>`），并在 `src/worker.ts` 的 `ROUTES` 中登记路径。

绝大多数工具（二维码、图片水印等）算力都在浏览器端，新增时**不需要碰 `worker.ts`**，只有真正需要服务端的工具才加路由。

新页面天然继承全局主题、语言与导航。

## 混淆引擎说明

- 当前引擎：**Obscura（Community Edition）**，源码位于 `engine/`，浏览器打包产物为 `dist/assets/obscura-browser.js`（约 223 KB），只由混淆页加载。
- 页面通过 `src/tools/obfuscator/engine/types.ts` 定义的统一接口调用引擎，不直接依赖具体实现；将来替换为其它引擎（例如 KrakVm）只需新增一个适配器并在页面/接口中切换，UI 选项与预设由适配器声明，自动渲染。
- **本工程对引擎做了一处修复**（`engine/src/runtime/Builder.ts`）：原版在关闭「XOR 字节码加密」时，构建端不再加密字节码，但运行时仍用派生密钥解密，导致产物无法执行；现已在该分支跳过运行时解密。原 `D:\dev\work_space_ts\js-vm-obfuscator` 目录未做任何改动。
- 已知限制：不支持生成器（`function*`）、标签模板、运行时 `eval` / `new Function`、`import` / `export`、`extends Error/Array`、超过 1000 层递归；带 `// @no-vm` 注释的函数以普通 JavaScript 运行。

## 许可

- 本工程代码可自由使用。
- `engine/` 内的 Obscura 源码采用双许可：个人 / 非商用免费；**商用需向原作者购买授权**。详见 `engine/README.md` 与 `engine/LICENSE`。