# 开发工具箱（Dev Tools）

一组运行在浏览器本地的开发者小工具：静态资源 + 一个可选的轻量 API 层，可本地运行，也可作为静态站点部署到任意托管平台。

当前包含：

| 工具 | 路径 | 说明 |
|---|---|---|
| Base64 编解码 | `/base64/` | 文本 ↔ Base64，UTF-8 安全，支持 URL-safe、padding、每 76 字符换行 |
| JS 代码混淆 | `/obfuscator/` | 将 JavaScript 编译为 VM 字节码（nodejs_obfuscator 作用域链 VM 引擎），支持预设/开关、运行沙箱、下载 |
| 二维码 | `/qrcode/` | 文字 ↔ 二维码：本地生成（容错等级、尺寸、配色，下载 PNG/SVG、复制图片）；选择图片 / 拖拽（解码页内任意位置）/ 粘贴剪贴板图片（按钮或 Ctrl+V）/ 摄像头扫码识别，全程浏览器本地处理 |

## 技术栈

- Node.js ≥ 18（开发机使用 nvm 管理的 v24.14.1）
- 原生 TypeScript + HTML/CSS，无前端框架
- esbuild 打包（前端 + nodejs_obfuscator 引擎浏览器包）
- Wrangler 4：本地预览（`wrangler dev`，同时提供静态页面与 `/api/*` 接口）

## 目录结构

```
tools/
├─ engine-nodejs/              # nodejs_obfuscator 字节码 VM 引擎源码
│  ├─ browser.js               # 浏览器 / Workers 入口（纯字符串变换，无 fs）
│  ├─ browser.d.ts             # 入口类型声明
│  ├─ src/                     # 字节码编译器、VM 运行时、产物生成、运行时源码混淆器
│  ├─ vendor/                  # 构建期生成（已 gitignore）：单文件 uglify-js
│  └─ package.json             # 声明 type=commonjs，version 供引擎 CLI 读取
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
│  │  ├─ obfuscator/
│  │  │  ├─ page.ts            # 混淆页逻辑（选项/预设/输出/统计/sandbox 运行）
│  │  │  └─ engine/
│  │  │     ├─ types.ts        # 引擎无关的统一接口（开关 + 下拉选项）
│  │  │     └─ nodejs-vm.ts    # nodejs_obfuscator 适配器
│  │  └─ qrcode/
│  │     ├─ qr.ts              # 二维码编解码核心（qrcode-generator + jsQR 封装，无 DOM 依赖部分可单测）
│  │     └─ page.ts            # 二维码页逻辑（生成、下载/复制、图片/粘贴/摄像头识别）
│  ├─ entries/                 # 四个页面入口（home / base64 / obfuscator / qrcode）
│  ├─ pages/                   # HTML 模板（构建时注入 bootstrap）
│  ├─ styles/app.css           # 全局样式与深浅色调色板
│  ├─ api/                     # API 层（/api/* 接口，运行在 Worker 运行时）
│  │  ├─ http.ts               # JSON 响应、CORS、请求体读取与 512KB 限制
│  │  ├─ health.ts             # GET  /api/health
│  │  ├─ base64.ts             # POST /api/base64
│  │  └─ obfuscate.ts          # POST /api/obfuscate
│  └─ worker.ts                # Worker 入口：/api/* 路由分发，其余交给 ASSETS
├─ scripts/
│  ├─ build.mjs                # 构建：引擎包、CSS、页面 JS、HTML 输出到 dist/
│  ├─ vendor-uglify.mjs        # 从 node_modules/uglify-js 生成单文件 CommonJS 包
│  └─ obf-cli.mjs              # 本地 CLI：npm run obf:cli -- input.js -o output.js
├─ tests/
│  ├─ run.mjs                  # 单测（20 项）：Base64 向量/边界 + 混淆四档预设运行一致性 + 二维码往返
│  └─ e2e-browser.mjs          # 可选：无头 Edge/Chrome CDP 冒烟测试
├─ LICENSE
├─ wrangler.toml               # Workers 配置（main = src/worker.ts，assets = dist）
└─ package.json
```

## 本地运行

只需要 Node.js ≥ 18：

```bash
npm install
npm run dev          # 构建 + 启动本地预览，打开 http://localhost:8788
```

`npm run build` 生成的 `dist/` 全部是静态文件（页面、样式、引擎包），可由任意静态服务器托管；混淆、Base64 等计算都在浏览器本地完成，不依赖后端。

## 常用命令

```bash
npm install

npm run build        # 构建到 dist/
npm run dev          # 构建 + 启动本地预览（默认 http://localhost:8788）
npm run typecheck    # tsc --noEmit
npm test             # 单元测试（20 项：Base64 + 混淆预设差分 + 二维码编解码往返）
npm run obf:cli -- input.js -o output.js   # 引擎 CLI（--strength max / --no-obfuscate 等，--help 看全部）
```

## 页面与全局设置

- 顶部导航由 `src/shared/layout.ts` 根据 `src/tools/registry.ts` 生成，后续新增工具自动出现在导航和首页。
- 主题（浅色 / 深色 / 跟随系统）与语言（中文 / EN）按钮位于顶栏右侧，**所有页面共用**。
  - 存储键：`tools.theme`、`tools.lang`（首次读取会自动迁移旧的 `obscura.theme` / `obscura.lang`）。
  - `<head>` 内联 `src/shared/bootstrap.js` 在首屏渲染前设置 `data-theme` / `data-lang`，避免闪烁。
  - 切换时派发 `tools:themechange` / `tools:langchange` 事件，各页面脚本监听后重绘动态内容；静态文案通过 `data-i18n` / `data-i18n-ph` / `data-i18n-title` / `data-i18n-aria` 属性自动更新。
- 混淆页的「运行」按钮使用 `sandbox="allow-scripts"` 的 iframe 执行混淆产物，console 输出经 `postMessage` 回传，超过 5 秒自动销毁 iframe，不会触碰主页面 DOM / localStorage。

## API

`/api/*` 是**可选的编程接口**，供脚本、curl 等外部调用。**本站页面完全不调用这些接口**：Base64 编解码、JS 混淆、混淆产物沙箱运行、二维码生成与识别都在浏览器本地完成，打开和使用页面不会产生任何 `/api` 请求，只加载静态资源。接口运行在服务端 Worker 运行时，受其 CPU 时间限制，大文件或大批量处理请直接在页面上操作。

二维码页使用的 `qrcode-generator`（生成）与 `jsQR`（识别）已随页面打包进 `dist/assets/qrcode.js`，不加载任何第三方 CDN；摄像头扫码由 `getUserMedia` 在浏览器内取帧并本地解码，画面与识别结果都不会上传（摄像头需要 HTTPS 或 localhost，且由按钮手动开启，默认不启动）。

所有接口返回 JSON，跨域开放（`Access-Control-Allow-Origin: *`），请求体上限 512 KB（超出返回 413 `payload_too_large`），请求方法不符返回 405 `method_not_allowed`。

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

响应：`{ "ok": true, "result": "..." }`；出错时返回 `{ "ok": false, "error": "..." }`：`empty` / `char`（附带 `detail`）/ `length` / `utf8` / `invalid_action` / `invalid_input` / `invalid_json` / `invalid_body` 为 400，`payload_too_large` 为 413，其它意外异常为 500 `internal_error`。

### POST /api/obfuscate

请求：

```json
{
  "source": "console.log(1 + 2)",
  "engine": "nodejs-obfuscator",
  "options": {
    "obfuscate": true,
    "strength": "standard",
    "stringEncryption": true,
    "hashCompare": true,
    "identifierRenaming": true,
    "deadCode": true,
    "runtimeObfuscation": true,
    "opcodeVariants": true
  }
}
```

- `engine` 可省略，默认 `nodejs-obfuscator`；传其它值返回 400 `unknown_engine`
- `options` 可省略：布尔开关只接受 `true` / `false`，`strength` 只接受 `"light"` / `"standard"` / `"max"`，类型不符或未知值会被忽略并沿用默认

响应：`{ "ok": true, "engine": "nodejs-obfuscator", "code": "...", "stats": { "sourceSize": ..., "bytecodeSize": ..., "constantCount": ..., "outputSize": ..., "excludedFunctions": [], "warnings": [], "strength": "standard" } }`；失败返回 `{ "ok": false, "error": "...", "message": "..." }`：`invalid_source` / `invalid_json` / `invalid_body` / `unknown_engine` / `obfuscation_failed`（不支持的语法，附带编译错误信息）为 400，`payload_too_large` 为 413。

## 新增一个工具

1. 在 `src/tools/<id>/page.ts` 写页面挂载逻辑，在 `src/entries/<id>.ts` 写入口（`renderHeader('<id>')` → 挂载 → `initGlobalUi()`）。
2. 在 `src/pages/<id>.html` 添加模板，`src/shared/i18n.ts` 增加中英文文案。
3. 在 `src/tools/registry.ts` 的 `TOOLS` 中追加一条（id、path、名称/描述 key、图标 SVG）。
4. 在 `scripts/build.mjs` 的 `entries` 与 `pages` 列表中登记该页面。
5. 如需服务端能力，在 `src/api/` 新增 handler（签名 `(request: Request) => Promise<Response>`），并在 `src/worker.ts` 的 `ROUTES` 中登记路径。

绝大多数工具（图片水印等）算力都在浏览器端，新增时**不需要碰 `worker.ts`**，只有真正需要服务端的工具才加路由。

新页面天然继承全局主题、语言与导航。

## 混淆引擎说明

- 当前引擎：**nodejs_obfuscator**（作用域链字节码 VM），源码位于 `engine-nodejs/`，浏览器打包产物为 `dist/assets/njs-obf-browser.js`（约 591 KB，内含 acorn / estraverse / astring / UglifyJS），只由混淆页加载。
- 引擎为适配浏览器 / Workers 运行做了三处处理：
  1. `src/obfuscator/obfuscate.js` 改为引用 `vendor/uglifyjs.bundle.cjs`：uglify-js 默认的 Node 入口用 `fs + new Function` 动态拼接 lib 文件，浏览器 / Workers 无法运行；`scripts/vendor-uglify.mjs` 在构建期按 uglify-js 自身的加载顺序把 lib 静态拼成单文件 CommonJS 包（已 gitignore，`npm run build` / `npm run obf:cli` 自动生成）。
  2. `browser.js` 是纯字符串入口（不碰 fs，Node 的 `build()` 仍在 `src/index.js`），两者共用 `src/options.js` 的选项归一化。
  3. `src/vm/generator.js` 包装混淆后的运行时改用 `runtimeFactory.name` 而非硬编码 `__runtimeFactory`：esbuild 压缩引擎包后函数名会变，硬编码会让产物运行时抛 `__runtimeFactory is not defined`。
- 页面通过 `src/tools/obfuscator/engine/types.ts` 的统一接口调用引擎，适配器为 `engine/nodejs-vm.ts`：选项与预设由适配器声明、页面自动渲染（`type: 'boolean'` 渲染为开关，`type: 'select'` 渲染为下拉），中英文文案走 `i18n.ts`。
- 选项：`obfuscate`（总开关，关闭后仅编译为字节码 VM）、`strength`（`light` / `standard` / `max`，对应 opcode 变体数 2 / 2–5 / 5–8，死代码预算 2 / 8 / 20）、`stringEncryption`、`hashCompare`、`identifierRenaming`、`deadCode`、`runtimeObfuscation`、`opcodeVariants`。
- 预设四档：最强（max + 全开）、标准（standard + 全开，默认）、轻量（light，关哈希比较与死代码）、仅字节码（`obfuscate: false`）。
- 语法覆盖：变量/运算/控制流/函数/闭包/对象数组/解构/展开/默认参数/模板串/class/try-catch-finally/async-await；Node 环境 `require` / `module` / `__dirname` / `process` 可用。
- 已知限制（不支持时编译期明确报错，不会静默算错）：生成器 `function*`、标签模板、`with`、运行时 `eval` / `new Function`、`import` / `export`、`for await`、带标签的 `break` / `continue`、对象字面量 getter / setter、类字段 / 私有成员；过深递归受 JS 调用栈限制。
- 产物不含 `eval` / `new Function` / `atob`。
