# Safina 内置 pi 运行时

本文记录 Safina 0.5.0 引入的官方 pi 独立运行时方案：背景、选择理由、运行时解析、打包流程、供应商目录快照、测试、升级和故障处理。后续维护内置 pi 或排查“找不到 pi / 运行时不可用”时，先读本文。

## 1. 目标与边界

- **开箱可用**：用户安装 Safina 后，不需要另外安装 pi CLI，也不需要系统 Node.js。
- **兼容本机 pi**：已经安装 pi 的用户继续优先使用自己的 `pi`，版本、登录状态、扩展和配置都不迁移。
- **通信方式不变**：聊天、任务、标题和追问建议仍然通过 `pi --mode rpc` / `pi --print` 等 CLI 接口调用 pi；不改为 SDK 进程内集成。
- **数据目录不变**：本机 pi 和内置 pi 共用 pi 配置目录（默认 `~/.pi/agent`，可由 `PI_CODING_AGENT_DIR` 覆盖），会话、设置、凭据和扩展继续互通。
- **只改运行时来源**：本次改动只决定“启动哪个 pi 可执行文件”，不改变 RPC 协议、渲染进程隔离、会话格式或模型目录的来源。

查找顺序固定为：

```text
PI_BIN（显式指定）
  → 本机 pi（PATH、macOS 登录 shell PATH、常见安装位置）
  → Safina 内置的官方独立 pi 运行时
  → 报错并提示重新安装 Safina 或设置 PI_BIN
```

`PI_BIN` 指向无效路径或本机 pi 无法启动时，Safina 会报错，不会静默切换到内置 pi。这样不会把用户自己的配置或安装问题藏起来；内置 pi 的“兜底”针对的是找不到本机 pi 的情况。

### 为什么不是其他方案

- **不是 npm 依赖树 + Electron Node**：完整 pi npm 依赖树解压约 166 MB，还需要处理 npm/原生模块和 Electron Node 的差异。官方独立二进制已经包含运行时，适合直接作为子进程使用。
- **不是 SDK 进程内集成**：SDK 适合深度定制宿主，但需要把会话、工具、扩展 UI 和文件系统边界搬进主进程或 utility process，改动远大于本次目标。
- **不是安装应用时静默安装系统 pi**：Windows 的 NSIS 安装器可以做安装钩子，但 Windows Portable 没有安装阶段；macOS DMG 没有可执行安装脚本。官方 pi 安装脚本还需要联网、Node/npm 和可能修改 PATH，离线或受限环境无法保证成功。静默安装还会影响用户已有的 pi。
- **不是官方 p4 桌面端**：官方仓库里的 p4 / p4-mac / p4-windows 是完整的“本地服务 + Web UI + 原生壳”产品，0.0.1 且未随 pi 1.10.0 的 Release 发布；它不是可以嵌入 Safina 的 UI 组件。

## 2. 固定版本与资源来源

内置运行时固定在官方 pi release：

- 版本：`1.10.0`（release `v1.10.0`）
- 来源：<https://github.com/earendil-works/pi/releases/tag/v1.10.0>
- 当前清单：`build/pi-runtime.json`
- 覆盖资产：`darwin-arm64`、`darwin-x64`、`linux-arm64`、`linux-x64`、`win32-arm64`、`win32-x64`（Safina 目前只打包 macOS arm64/x64 和 Windows x64）

每个资产的文件名和 SHA-256 都写入 `build/pi-runtime.json`。下载脚本会校验哈希后才解压。官方资产的实际结构与预期一致：

- macOS/Linux 的 `.tar.gz` 解压后是一个 `pi/` 目录（内含 `pi`、`package.json`、`assets/`、`docs/` 等）。
- Windows 的 `.zip` 把 `pi.exe` 等文件直接放在压缩包根目录，没有外层 `pi/` 目录。`scripts/prepare-pi-runtime.mjs` 会把两种布局统一成 `.pi-cache/runtime/<platform>-<arch>/pi/`。
- 官方压缩包不包含 LICENSE 文件；Safina 额外附带 pi 的 MIT 许可证、Bun 的许可证/链接库声明和说明文件。

官方独立二进制由 Bun 编译。Safina 不修改二进制内容，也不在运行时给它打补丁。

## 3. 代码和资源布局

| 路径 | 作用 |
|---|---|
| `build/pi-runtime.json` | 固定 pi 版本、官方资产文件名和 SHA-256；升级 pi 时先改这里 |
| `scripts/prepare-pi-runtime.mjs` | 下载、校验、解压并按目标平台/架构准备运行时；复制许可证、notice、供应商目录快照 |
| `scripts/update-pi-provider-catalog.mjs` | 从当前固定版本 pi 运行时重新生成供应商目录快照 |
| `resources/pi-runtime/PI-LICENSE.txt` | pi 的 MIT 许可证 |
| `resources/pi-runtime/BUN-LICENSE.md` | Bun 及其链接库的许可证/声明 |
| `resources/pi-runtime/NOTICE.md` | 内置 pi 运行时的来源和许可说明 |
| `resources/pi-runtime/provider-catalog.json` | 当前固定版本 pi 的供应商目录快照 |
| `src/main/pi-runtime.ts` | 查找打包资源中的 `pi-runtime` 目录和开发缓存目录 |
| `src/main/pi-rpc.ts` | 运行时解析、维持现有 RPC 启动流程 |
| `src/main/pi-provider-catalog.ts` | 优先读本机 pi-ai，失败时读内置快照 |
| `src/main/index.ts` | 把运行时来源写入 `info()` 返回给界面 |
| `src/renderer/components/SettingsModal.tsx`、`src/renderer/i18n.ts` | 显示 pi 来源和无运行时错误文案 |
| `package.json` 的 `build.mac` / `build.win` | 按目标架构把运行时复制为应用的 `pi-runtime` 资源 |
| `.pi-cache/` | 下载与解压缓存；已被 `.gitignore` 忽略，不提交 |

### 运行时解析

`src/main/pi-runtime.ts` 只负责定位内置运行时：

- 打包后：`process.resourcesPath/pi-runtime/pi`（Windows 为 `pi.exe`）。
- 开发时：从主进程模块目录向上查找 `.pi-cache/runtime/<platform>-<arch>/pi/pi`。构建主进程后 `__dirname` 在 `dist/main`，测试构建在 `.test-build/...`，都可以回溯到仓库根目录。
- 查找结果必须存在且可执行；Windows 检查文件，macOS/Linux 检查 `X_OK`。
- `findBundledPiCatalog()` 使用同一组候选目录查 `provider-catalog.json`。

`src/main/pi-rpc.ts` 的 `resolvePiRuntime()` 返回 `{ binaryPath, source }`，`source` 为 `pi-bin`、`local` 或 `bundled`。现有函数 `resolvePiBinary()` 保留，内部调用 `resolvePiRuntime().binaryPath`。所有已有调用者（RPC、print、列表模型、版本查询、任务等）不需要单独理解来源；它们仍拿到一个可执行路径并沿用现有启动方式。

内置运行时是普通可执行文件，不是 `.cmd` 或 shell 脚本，因此 Windows 上直接 `spawn`，不需要 `cmd.exe` 包装。macOS 上从应用资源目录直接执行官方二进制。

## 4. 打包流程

构建脚本：

```text
pack / dist / dist:win / dist:mac / dist:mac:both
  → npm run build
  → node scripts/prepare-pi-runtime.mjs ...
  → electron-builder
```

- `pack`、`dist` 按当前平台/架构准备。
- `dist:win` 准备 `win32-x64`，对应 `build.win.target` 当前的 x64 目标。
- `dist:mac` 准备宿主架构；`dist:mac:both` 准备 `darwin-arm64` 和 `darwin-x64`。
- 所有打包脚本都带 `--require-catalog`：供应商目录快照的 `piVersion` 与固定版本不一致、或者快照缺失时，打包直接失败。
- mac 的 `extraResources` 使用 `.pi-cache/runtime/darwin-${arch}/pi`；Windows 使用 `.pi-cache/runtime/win32-${arch}/pi`。目标资源目录都是 `Resources/pi-runtime/`（Windows 为 `resources/pi-runtime/`）。
- 运行时放在 asar 之外，因为 pi 不能从 `app.asar` 内部读自己的资源或执行。
- 打包不需要登录 pi，不需要模型密钥，也不会把 `~/.pi/agent` 里的个人数据、会话、密钥或扩展放进安装包。

准备脚本的缓存和选项：

```text
.pi-cache/downloads/<pi-version>/<asset>     # 压缩包缓存
.pi-cache/runtime/<platform>-<arch>/pi/      # 解压后的官方目录
```

- `--force` 忽略已有解压结果重新解压。
- `--optional` 失败时不阻塞调用方（用于开发环境），并提示仍可使用本机 pi；打包脚本不使用它。
- `--quiet` 减少输出。
- `--require-catalog` 要求供应商快照与版本匹配。
- 下载最多重试 3 次；每次设置 5 分钟超时。下载失败不会留下有效缓存。
- `SAFINA_PI_RUNTIME_BASE_URL` 可以指向镜像地址；未设置时使用 GitHub Release URL。

当前项目不构建 universal macOS 应用。如果未来改为 universal，需要同时处理两套架构的运行时或单独选择，现有 `${arch}` 资源映射不足以直接支持。

启用 macOS 签名/公证时，需要确认 `Safina.app/Contents/Resources/pi-runtime/pi` 这个嵌套可执行文件也在签名范围内；如果 electron-builder 的签名流程没有覆盖它，必须显式签名后再公证。当前发布配置为不签名。

## 5. 供应商目录快照

文本模型设置页需要 pi 的内置供应商列表（id、显示名、环境变量、OAuth 标记、模型数量）。此前 Safina 直接 `import` 本机安装的 `@earendil-works/pi-ai`；官方独立二进制不提供这个 npm 目录，随包再带完整 pi-ai 依赖树会增加很多体积。

因此：

1. 本机 pi-ai 存在时，继续动态读取（和以前一样，最贴近用户本机版本）。
2. 读不到时，读取 `provider-catalog.json`。该文件由 `scripts/update-pi-provider-catalog.mjs` 通过运行当前固定版本的 pi 二进制生成：脚本临时写一个扩展，导入 pi 自带的 `builtinProviders()` / `findEnvKeys()`，把结果写到临时文件，再格式化为 `{ piVersion, providers }`。
3. 仍然失败时，退回 Safina 里原有的 12 个基础提供商，并保留目录错误提示。

快照当前包含 43 个内置供应商（pi 1.10.0）。

不要把快照手工编辑成与 `build/pi-runtime.json` 不同版本；`tests/pi-runtime.test.ts` 会检查 `piVersion` 和固定版本一致，打包时 `--require-catalog` 也会拦截。

## 6. 数据、登录和已知限制

### 6.1 共用数据

本机和内置 pi 都使用同一个 pi agent 目录。已有用户的会话、设置、模型配置、技能、扩展和 `auth.json` 不需要迁移。内置运行时不会创建另一套配置目录。

### 6.2 没有本机 pi 的用户

- 可以在「设置 → 文本模型」保存 API 密钥，或配置环境变量。密钥仍由 `safeStorage` 加密，只注入 Safina 启动的 pi 子进程。
- 界面不再把“安装 pi”作为必要条件；没有运行时（例如安装包损坏）时，首页显示“pi 运行时不可用”，并引导重新安装 Safina 或配置 `PI_BIN`。
- **OAuth 登录仍然受限**：订阅账号登录需要交互式终端运行 `pi auth login <provider>`。只使用内置运行时、没有本机 `pi` 命令的用户只能使用支持 API 密钥的提供商。供应商设置页已提示这一点。若要支持无 pi 的订阅登录，需要另做应用内 OAuth 流程，并注意 pi 对 Google AI Ultra OAuth 客户端的品牌限制。
- **pi 包/扩展安装**：依赖 npm 的 `pi install npm:...` 等操作在没有 Node/npm 的机器上可能失败；当前内置运行时只保证 chat/task 等核心功能。后续如有需要，可以打包 npm 或在 UI 中给出明确提示。

### 6.3 登录状态和版本

- 用户有本机 pi 时，Safina 优先使用本机 pi；本机 pi 的版本和登录状态决定行为。
- 内置 pi 版本随 Safina 版本更新，不自行执行 `pi update self`。Safina 的扩展管理功能仍按 pi 的包命令工作；不要对内置运行时执行自更新。
- 两套 pi 可能版本不同，但共用会话文件格式（当前 pi v3）。升级 pi 时应按 `docs/PI-INTEGRATION.md` 的检查清单验证。

## 7. 测试与开发

### 7.1 开发命令

```bash
npm ci
npm run pi:prepare   # 只有本机没有 pi 时才需要；打包命令自动执行
npm run dev
npm run pi:catalog   # 升级 pi 版本后重新生成供应商目录
```

`npm run pi:prepare` 默认按当前平台/架构准备。也可以显式指定：

```bash
npm run pi:prepare -- --platform win32 --arch x64
npm run pi:prepare -- --platform darwin --arch arm64 --arch x64
```

### 7.2 自动化测试

- `tests/pi-runtime.test.ts`：打包资源优先、开发缓存回退、`PI_BIN`/本机/内置的优先级、供应商快照解析、清单和快照版本一致。
- `tests/pi-provider-catalog.test.ts`：本机 pi-ai 的供应商元数据读取（原有测试）。
- `tests/home.test.ts`：旧的/新的 pi 失败文案都能映射为可操作的本地化提示。
- `tests/home-layout.cjs`：无运行时时首页显示“pi 运行时不可用”并能打开“本地运行时”设置。
- `tests/preferences-ui.cjs`：设置 → 本地运行时显示 pi 来源、版本和可执行文件路径（fixture 使用内置来源）。
- 常规回归：`npm run typecheck`、`npm test`、`npm run test:ui`（视频界面组需要 FFmpeg）。

### 7.3 手工冒烟

在本机没有系统 pi 的情况下，以下步骤验证了内置路径（结果见第 9 节）：

```bash
npm run build:main
node -e "const r=require('./dist/main/pi-rpc.js').resolvePiRuntime(); console.log(r)"
```

返回的 `source` 应为 `bundled`。RPC 冒烟应使用临时 `PI_CODING_AGENT_DIR`，发送 `get_state` 后关闭，不读取用户的真实会话。

## 8. 升级官方 pi 的步骤

1. 阅读上游 release notes，重点看 RPC 命令、JSON 事件、模型思考档位描述和 `@earendil-works/pi-ai` 导出是否变化。
2. 从新的 GitHub Release 更新 `build/pi-runtime.json` 的 `version`、`release`、资产文件名和 SHA-256（全部支持的平台/架构）。
3. 运行 `npm run pi:prepare` 下载、校验、解压新版本；更新脚本会在版本变化时要求解压，并复制新的许可证/notice。
4. 运行 `npm run pi:catalog` 重新生成 `resources/pi-runtime/provider-catalog.json`，检查供应商数量与上游差异；提交生成的快照。
5. 运行 `npm run pi:prepare` 一次（或让打包脚本执行），确保缓存的运行时里也有新快照。
6. 运行：

   ```bash
   npm run verify:release-version
   npm run lint
   npm run typecheck
   npm test
   npm run test:ui
   npm run dist:mac:both   # 或 dist:win
   ```

7. 检查安装包里的 `Resources/pi-runtime/`：二进制、`provider-catalog.json`、许可证和 notice 都在，且版本正确。macOS 的 arm64/x64 两个 DMG 都要检查。
8. 更新相关文档、版本号和提交信息；默认只做本地提交。

升级 pi 时应保留对应的 Bun/JavaScriptCore 声明；如果正式签名分发需要更完整的第三方依赖清单，按法务要求补充并与上游包同步。

## 9. 验证记录

日期：2026-12-15。环境：macOS 27.2.1（arm64）、Node 26.15.0、Electron 45.7.0；官方 pi `1.10.0`。

已验证：

- 官方资产下载与 SHA-256 校验通过：`pi-darwin-arm64.tar.gz`、`pi-darwin-x64.tar.gz`、`pi-windows-x64.zip`。
- 直接用内置二进制运行 `--version` 得到 `1.10.0`；在临时 `PI_CODING_AGENT_DIR` 下通过 `--mode rpc` 发送 `get_state` 成功，并成功加载 `pi-thinking` 扩展。
- 无本机 pi 时，`resolvePiRuntime()` 返回 `source: 'bundled'`；`loadPiBuiltinProviders()` 返回 43 个供应商；`PiRpc` 使用内置运行时完成 `get_state`。
- `npm run typecheck`、`npm run lint`、`npm test`（129 项）通过。
- Electron 界面：`tests/home-layout.cjs`、`tests/preferences-ui.cjs` 通过（运行时来源行和无运行时提示均有断言）；除视频组外，其余 11 组 Electron 界面回归全部通过。视频组未在本地运行，原因是本机没有 FFmpeg。
- `npm run dist:mac:both` 生成 0.5.0 的 arm64/x64 DMG（本地产物约为 173 MB 和 180 MB；0.4.11 约为 127 MB 和 131 MB）。挂载 arm64 DMG 后，`Safina.app/Contents/Resources/pi-runtime/pi` 为 arm64 且 `--version` 输出 `1.10.0`；解包 x64 应用后，运行时为 x86_64 且供应商目录为 1.10.0。Windows 安装包未在本地 macOS 环境生成。

## 10. 故障排查

| 现象 | 处理 |
|---|---|
| 首页显示“pi 运行时不可用”，启动报 `Could not find a pi runtime` | 安装包坏了或运行时被删除。重新安装 Safina；临时使用本机 pi 时设置 `PI_BIN` |
| 本机 pi 存在但报启动失败 | 修正或移除 `PI_BIN`/本机 pi 安装；Safina 不会在本地 pi 失败时静默切换 |
| 文本模型设置出现 12 个基础提供商 + 目录提示 | 本机 pi-ai 读不到，且内置快照缺失或损坏。运行 `npm run pi:catalog`，重新打包/重新安装 |
| `provider-catalog.json is for pi ...` | 快照与 `build/pi-runtime.json` 版本不一致，执行 `npm run pi:catalog` 后重跑打包 |
| 打包时下载失败/校验失败 | 检查 GitHub Releases 网络；设置 `SAFINA_PI_RUNTIME_BASE_URL` 镜像；删除 `.pi-cache` 后重试 |
| 设置页持续显示错误的架构或版本 | 运行 `npm run pi:prepare -- --platform <平台> --arch <架构> --force`，然后重启应用；开发态检查 `.pi-cache/runtime/<platform>-<arch>/pi/` |
| 视频界面测试失败提示找不到 ffmpeg | 这是测试环境缺少 FFmpeg，不是内置 pi 故障；按 `docs/BUILD-MACOS.md` 安装或设置 `FFMPEG_PATH` |

## 11. 相关文档

- [架构](ARCHITECTURE.md)
- [pi 集成约定](PI-INTEGRATION.md)
- [构建 Windows](BUILD.md)
- [构建 macOS](BUILD-MACOS.md)
- [中文使用说明](SAFINA-ZH.md)
- [pi 官方仓库](https://github.com/earendil-works/pi)
- [pi 1.10.0 Release](https://github.com/earendil-works/pi/releases/tag/v1.10.0)
- [pi 独立二进制的官方构建脚本](https://github.com/earendil-works/pi/blob/main/scripts/build-binaries.sh)
