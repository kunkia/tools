# nodejs_obfuscator

私有 JavaScript 字节码 VM 混淆器，面向公司内部使用。支持 **Node.js 服务端脚本**和浏览器脚本。

## 目的

公司需要一套**可商用、无授权风险**的 JS 混淆工具，效果对标 `js-vm-obfuscator`（Obscura）。

选型结论（2026-12-16 调研）：

| 项目 | 许可证 | 公司可用 | 备注 |
|---|---|---|---|
| js-vm-obfuscator / Obscura | 自定义双许可，**企业使用必须购买商业授权** | ❌ | 禁止商用、禁止 fork 后商用 |
| javascript-obfuscator | BSD-2-Clause | ✅ | 可商用，但**不是字节码 VM**，防护思路不同 |
| KrakVm | **MIT** | ✅ | 可商用、可闭源修改，作为本项目起点 |

因此本项目**基于 KrakVm（MIT）重写编译器与虚拟机**，独立实现，不复制 Obscura 任何源码。

## 为什么重写而不是改造 KrakVm

KrakVm 是**寄存器 VM**：256 个全局共享寄存器、无调用帧隔离。实测硬限制：

- 变量槽位上限 **196**（真实项目需要 ~250）
- **不支持 async/await**（10 个 async 函数、34 个 await 的项目直接编译失败）
- **不支持** class、for-of、解构、展开、默认参数
- `require` / `__dirname` / `module` 拿不到（VM 全局环境是 `window`/`global`，而这些是 CommonJS 模块局部变量）
- 递归、闭包隔离能力不足

这些是**架构性上限**，不是补几个 `case` 能解决的。因此采用**作用域链 VM**重写，KrakVm 保留为对照基线。

## 目标能力

编译产物 = **数组字面量字节码 + 自包含 VM 解释器**，单文件，无外部依赖。

- 语法覆盖：变量/运算/控制流/函数/闭包/对象数组/解构/展开/默认参数/模板串/class/try-catch-finally/**async-await**
- Node 环境：`require` / `module` / `__dirname` / `process` 可用
- 防护层：多态 opcode 变体表、字符串 XOR、DJB2 哈希比较、标识符重命名、死代码注入、字节码 XOR
- **产物不含 `eval` / `new Function` / `atob`**（实测不触发 Windows Defender 启发式查杀）

## 当前状态

**P9 完成（P0–P9 全部完成）**：工具化就绪——命令行 CLI、本地网页 UI（编译 / 编译并运行 / 下载）、构建配置项（防护强度与细粒度开关）。`npm test` 与 `npm run test:obf` 均 91/91 通过。详见 `docs/PLAN.md`。

## 快速开始

```bash
npm install --ignore-scripts

# 差分测试
npm test
npm run test:obf            # 带完整防护层

# 指定验证到哪个阶段
node tests/run.js --phase 3

# 命令行（默认开启防护，默认输出 <input>.protected.js）
node src/cli.js input.js -o output.js
node src/cli.js input.js -o output.js --strength max
node src/cli.js input.js -o output.js --no-obfuscate
node src/cli.js --help

# 网页界面（默认 http://127.0.0.1:8789/，可用 PORT 覆盖）
npm run web
```

## 构建配置

`build(inputPath, outputPath, options)` / CLI / Web UI 共用同一套配置：

| 选项 | 默认 | 说明 |
|---|---|---|
| `obfuscate` | `true`（CLI/Web） | 总开关；`false` 时关闭全部防护（仍编译为字节码 VM） |
| `strength` | `standard` | `light` / `standard` / `max`，控制 opcode 变体数量与死代码预算 |
| `stringEncryption` | `true` | 常量池字符串 XOR 编码（CLI: `--no-strings`） |
| `hashCompare` | `true` | 字符串字面量 `===`/`!==` 改为 DJB2 哈希比较（CLI: `--no-hash-compare`） |
| `identifierRenaming` | `true` | 用户标识符重命名（CLI: `--no-rename`） |
| `deadCode` | `true` | 永假不透明谓词死代码注入（CLI: `--no-dead-code`） |
| `runtimeObfuscation` | `true` | 内嵌 VM 运行时源码混淆（CLI: `--no-runtime-obfuscation`） |
| `opcodeVariants` | `true` | 多态 opcode 变体表（CLI: `--no-opcode-variants`） |

```js
const { build } = require('./src/index.js');
build('app.js', 'app.protected.js');                       // 兼容旧写法：boolean 亦可
build('app.js', 'app.protected.js', { strength: 'max', stringEncryption: true });
```

## 目录结构

```
src/
  index.js              build 入口与配置解析
  cli.js                命令行工具
  compiler/
    opcodes.js          opcode 编号表（编译期与运行期共用）
    compiler.js         字节码编译器（P1 起）
  vm/
    runtime.js          VM 运行时（自包含函数源码）
    generator.js        产物生成（字节码 + 常量池 + 运行时）
  obfuscator/
    obfuscate.js        VM 运行时源码混淆（已从 KrakVm 迁移）
web/web_ui.js           本地网页界面
tests/
  harness.js            差分测试框架
  fixtures.js           测试用例（按阶段标注）
  run.js                测试入口
docs/
  PLAN.md               实施计划 P0-P9
  ARCHITECTURE.md       架构设计
  MIGRATION.md          从 KrakVm 迁移的资产
```

## 重要原则

1. **差分测试是硬门槛**：每个阶段结束必须跑"原代码 vs 产物，同输入输出完全一致"。这类工具最大的风险是**静默算错**（不报错但结果不对）。
2. **不支持的语法必须编译期明确报错**，绝不静默算错或静默丢弃。
3. **不做反调试 / 完整性校验**：这两项最容易触发杀软启发式判定。
4. **独立实现**：只参考通用技术方案（作用域链 VM、常量池、async 解释器），不复制 Obscura 源码。

## 相关项目

- `D:/dev/work_space_ts/KrakVm` — 起点项目（MIT），保持不动，作为对照/回退基线
- `D:/dev/work_space_ts/js-vm-obfuscator` — 能力对标参考，**不可商用，仅供阅读理解架构思路**
