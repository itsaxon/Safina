# AGENTS.md — Safina

面向在本仓库工作的编码智能体。先读本文件，再读 `docs/ARCHITECTURE.md`；历史背景和 0.3.1–0.3.14 的改动记录见 `SESSION-SUMMARY-2026-12-12.md`。

## 项目是什么

Safina 是 macOS 与 Windows 桌面客户端，包装 pi coding agent；优先使用本机 `pi`，找不到时使用随包的官方独立 pi 运行时。技术栈：Electron 45 + React 19 + TypeScript + Vite，无远程后端。

- `pi --mode rpc` 长驻进程负责模型访问；Safina 不直接对接模型 API（图像/视频供应商除外）。
- 渲染进程通过 preload 的 `window.pi` 走 IPC，不启用 `nodeIntegration`。
- 用户可见界面为中文。

## 常用命令

```powershell
npm run dev         # Vite 5273 + Electron，渲染层热更新；改主进程需重启
npm run pi:prepare  # 下载并校验官方独立 pi 运行时（本机没有 pi 时的开发/打包准备）
npm run pi:catalog  # 从固定版本的 pi 运行时重新生成供应商目录快照
npm run typecheck   # 主进程 + 渲染进程类型检查
npm test            # 单元/回归测试（tsc 到 .test-build 后 node --test）
npm run test:ui     # 10 组 Electron 界面测试（另有 preload smoke）
npm run dist        # 按当前平台打包（Windows 生成 Setup/Portable，macOS 生成 dmg）
npm run dist:win    # 显式打 Windows 包
npm run dist:mac    # 显式打 macOS dmg
.\scripts\verify-build.ps1   # 仅 Windows：校验产物并启动免安装版
```

Node 22.12+（当前机器 26）。`npm test` 里所有图像生成都必须走本地模拟服务。
macOS 不随包附带 FFmpeg；界面测试的视频夹具使用 `FFMPEG_PATH`、`PATH` 或 Homebrew 路径。

## 不可违反的约定

1. **pi 是事实来源**：模型列表、供应商分组、思考档位都从 `get_available_models` 读取，不在 UI 里硬编码选项。pi 返回什么就显示什么。
2. **思考档位解析顺序**：`thinkingLevels` → `thinkingLevelMap` → pi 默认值；`null` 不显示；只接受开关的适配器显示「关闭/开启」，内部仍走 pi 的 `off`/`medium`。参数映射的依据记录在 `docs/MODEL-THINKING.md`，改动需同步文档。
3. **只改自己启动的进程**：`src/main/pi-thinking.ts` 只改写 Safina 启动的 RPC 进程内的模型描述。不写全局扩展、不改 pi 安装目录、不覆盖用户 `~/.pi/agent` 配置。
4. **文件与路径安全**：预览必须对真实路径（含 junction）做根目录校验，文本上限 512 KiB、图片上限 8 MiB；媒体统一走 `safina-media://studio` 协议，不新增监听端口，不执行用户目录里的代码或配置。
6. **测试不花钱**：禁止在测试/验证中调用真实付费接口。图像生成固定 `gpt-image-2.5-flare` + 1K + LOW + 本地模拟；视频用预加载模拟任务，只对本地 FFmpeg 生成的测试夹具做真实解码校验。

## 设计语言（用户明确要求，改动前先遵守）

- 极简克制：只放真正有用的信息，不写解释性文案；删除/空状态压缩到一句话。
- 对话流只呈现最终回答：回答结束后过程行只显示用时（可展开看明细），运行中只显示当前活动（正在执行/思考/回答），不显示累计统计；工具明细留在右侧工作台。过程引导语写完整句子、不以冒号结尾（折叠层也会把尾冒号归一为句号）；单行引导语在运行中即折叠进过程行，不作临时正文显示，中断轮保留末条引导语为可见输出。左侧轮次刻度默认不突出当前轮，悬停/聚焦刻度轨才突出。
- 不要"像 ChatGPT"：布局、头像、光效、菜单都要有 Safina 自己的识别度。
- 字重只有 400 / 500 / 600（`--weight-regular/medium/semibold`），新增样式不得引入 700。回答正文按图二密度：字号为 `--chat-font-size` 减 1px（默认 13px）/ 400 / 1.75，答案列与输入框同为 736px 宽；段落间距 4px、标题段前 18px（h1 24 / h3 16 / h4 14）段后 5px；列表项距 0（顶层缩进 28px、嵌套 18px）；表格无外框和竖线、等宽列、字号 13px / 行高 1.25 / 单元格纵向 12px。侧边栏条目比 `--chat-font-size` 小 1px（默认 13px）、行高 28 / 行距 30、图标 16px（对标 Codex，见 `docs/TYPOGRAPHY-DIFF.md`）；输入框 14px / 400 / 1.45。提问气泡用主题色实底淡色、无边框、16px 圆角、14px / 500 / 1.45；多图时缩略图卡片独立排在气泡上方且强制单行（可收缩，超量横向滚动）。
- 禁止原生 `select`、`window.confirm`、`window.prompt`；统一用 `Dropdown`、`DeleteChatDialog` 等项目内组件。
- 次要操作默认隐藏，悬停时才出现；窄侧栏的空间优先给标题，多余操作收进「…」菜单。侧边栏导航只保留图像创作、视频创作与「更多」；默认只显示新对话与图像创作，视频创作收进「更多」，自定义边栏入口保留在「更多」菜单中。折叠后侧边栏完全收起，不留窄轨或左侧图标栏：标题栏左侧只保留侧栏开关与新建对话两个按钮（有对话时保留标题，首页无会话时用透明标题栏）；Ctrl/⌘+K 仍会展开侧栏并聚焦搜索。用量卡片为三段式：上下文窗口（大百分比 + 用量/窗口 + 85% 刻度条 + 压缩按钮）、累计/输入/输出/缓存命中行、轮次·工具 + 速度页脚；速度单一读数：流式实时、结束后 600ms 缓动滑向本次均速（减少动态效果时 1200ms）。
- Windows 与 macOS 使用同一套界面几何；唯一允许的差异是 macOS 窗口态为红黄绿交通灯保留的左侧空间（以及 Windows 自己的窗口控制区）。所有顶栏/页头在侧边栏折叠后都必须为 macOS 交通灯留出空间，不能与其重叠。
- 追问建议光效：输入框为空并显示继续追问的智能推荐提示词时，左侧为纯白发光光标（左侧溢光 ≤3px，向右投射），向右展开约 18° 扇形丁达尔光锥（暗色 screen 混合、多重径向/线性渐变、16–20px 羽化并用 mask 羽化四边）；提示文字 500 字重，前 4 字纯白带微弱外发光，其余按白色→灰蓝渐变向右渐隐；光锥内仅有 0.8–1.5px 极细浮尘（透明度 0.15–0.5、极慢漂浮呼吸）；仅在建议出现时显示，不提供速度档。
- 首页：头像居中、无装饰；输入框固定在底部并下沉 12px；项目是输入区上沿页签。
- 图像创作（0.3.15 起恢复 0.3.7 形态）：左侧画布、右侧提示词；单张默认完整显示，可切换铺满（裁切）；生成按钮显示估算价格；成图自动入图库（保留 0.3.8 服务端链路）。0.3.16 按用户要求移除顶部「添加图片/导入图库/文件夹」工具组、空图库导入按钮、「提示词」标题与「从图库选择」按钮；图库只靠自动入库填充。
- 动画必须处理 `prefers-reduced-motion`：降级为更慢的可见动效，不能直接停掉。目标机器默认开启「减少动态效果」。

## 测试要求

- 改 UI：`npm run typecheck` + `npm test` + 至少相关的一组 `electron tests/*.cjs`；涉及布局、悬停、主题的改动要在浅色/深色、窄窗口下实际截图检查。
- 改主进程/RPC：补 `tests/*.test.ts`，避免依赖真实 pi（用 `tests/pi-thinking-native.cjs` 这类离线构造请求的方式）。
- 改视频：`tests/video-providers.test.ts` 与 `tests/video-storage.test.ts` 覆盖存储、供应商参数和本地媒体协议；界面走 `tests/video-ui.cjs`。
- 测试使用临时 profile / 临时目录，不读写用户真实会话、图库等个人数据。
- 首次加载/性能敏感处（侧栏长列表、模型菜单）要有可复现的量化结论，而不是"感觉更快"。

## 交付流程（沿用本仓库历史做法）

1. 递增 `package.json` 的 `version`，提交信息用英文 `feat:` / `fix:` 并以版本号结尾。
2. `npm run dist` 按当前平台生成产物：Windows 为 `release/Safina-Setup-<ver>.exe`、`release/Safina-Portable-<ver>.exe`，macOS 为 `release/Safina-<ver>-<arch>.dmg`。
3. 打包后必须运行 `node scripts/archive-release.cjs` 建立 `release/<ver>/` 版本文件夹：移入安装包/blockmap/latest.yml/builder-debug.yml，复制文档快照与 win-unpacked，生成 SHA256SUMS.txt 和 previews（截图取自 `.test-build/ui` + 可离线打开的 `index.html`，动效加 `--motion release/0.3.7/previews/Safina-image-motion.html`）。补归档旧版本用 `--docs-from <提交>`、`--no-unpacked`；文件被运行中的便携版锁定时脚本自动改为复制。
4. `release/` 与 `dist/` 均被 git 忽略，不要提交构建产物。
5. 默认**只做本地提交，不推送远程、不做代码签名**，除非用户明确要求。
6. 交付说明里必须提醒：Safina 单实例运行，需要先完全退出旧版再启动新版，否则看到的还是旧界面。

## 源码地图

| 路径 | 职责 |
|---|---|
| `src/main/index.ts` | 窗口、生命周期、IPC 注册 |
| `src/main/pi-rpc.ts` | 解析运行时（`PI_BIN` → 本机 pi → 内置 pi）、启动子进程、按请求 ID 收发 JSON |
| `src/main/pi-runtime.ts`、`build/pi-runtime.json`、`scripts/prepare-pi-runtime.mjs`、`resources/pi-runtime/` | 内置官方独立 pi 运行时的定位、固定版本与校验、准备脚本和供应商目录快照 |
| `src/main/session-manager.ts` | 会话、队列、事件转写、分支 |
| `src/main/session-store.ts` | 读取 pi 设置、历史会话、用量 |
| `src/main/pi-thinking.ts` | 模型思考档位修正（仅本进程） |
| `src/main/text-credentials.ts`、`src/main/text-provider-config.ts`、`src/main/pi-provider-catalog.ts` | 文本模型提供商目录（优先读取本机 pi-ai，否则读取内置快照）、加密密钥注入、自定义 API 提供商与生成的临时 pi 扩展 |
| `src/main/workspace-tools.ts` | 文件发现、只读预览、Git 变更 |
| `src/main/media.ts`、`resources/real-media/` | 图像创作页面、图库、供应商适配（Apache-2.0 第三方代码） |
| `src/main/video*.ts`、`src/shared/video.ts`、`src/renderer/components/video/` | 单镜头视频生成、供应商适配、首帧、调用记录与本地媒体协议 |
| `src/preload/index.ts` | 类型化 `window.pi` 桥 |
| `src/renderer/App.tsx`、`state.ts`、`transcript.ts` | 实时事件、快照合并、按轮分组 |
| `src/renderer/components/` | 侧栏、对话、输入区、设置、预览、图像/视频工作台 |
| `docs/` | 架构、构建、模型思考档位、模型图标、中文说明 |

## 当前状态与坑

- 版本 `0.6.0`。0.5.0 集成官方独立 pi 运行时（RPC 集成不变，本机 pi 优先、内置兜底），设计、构建、测试和升级步骤见 `docs/EMBEDDED-PI.md`。0.3.36 为 macOS 源码适配：登录 shell PATH 查找、跨平台 FFmpeg、macOS 快捷键标签与 dmg 打包；Windows 行为保持不变。0.3.27/0.3.28 的哑光首页重构已作废（用户要求回到 0.3.26），不要再引用 `本地 ·` 胶囊、三点「更多」图标、28px 大圆角居中输入框等方案。0.3.15 内容为图像模块回退 0.3.7 + 保留自动入库；此前作废的 0.3.15（对话流去过程摘要）已丢弃，不要引用。图像 OpenAI 环境变量自 0.3.17 起为 `OPENAI_API_KEY`（与文本模型一致）。
- 本轮移除定时任务/任务看板、pi 扩展市场，以及设置中的快捷键、全局指令、扩展市场、项目与对话、本地运行时 5 个分类；侧栏导航仅保留图像创作、视频创作与「更多」。相关源码、IPC、类型与测试已删除，不要再恢复。
- 默认工作区是系统文档目录（macOS `~/Documents`，Windows `%USERPROFILE%\Documents`）；测试或自定义 profile 可用 `SAFINA_DEFAULT_WORKSPACE` 覆盖。默认工作区的新会话由 pi 以 `--session-dir` 写入 `Documents/YYYY-MM-DD`，项目会话仍在 pi 会话目录；旧 home 与默认工作区会话都显示在侧栏「对话」中，不按日期分组。`src/main/default-workspace.ts` 是这些路径的唯一来源。
- 0.3.9 的 Token 活动热力图与捏泡泡已在 0.3.13 移除；0.4.3 起的首页 Token 热力图是极简重做版：仅读取本机 pi 日志，默认显示截至今天的最近 53 周，格子组成完整长方形且最后一格是今天；只有月份标签和悬停/方向键读数，不恢复来源切换、年份/日周月切换或捏泡泡。0.4.4 起热力图的格子、间距、圆角和原点按设备像素向下/四舍五入取整并重算（resize/DPR 变化时更新），不同缩放比例下保持整像素对齐；宽度放不下时整体居中并允许比 760px 略窄。
- 视频创作自 0.4.5 起改为单镜头取景台：没有项目、分镜、时间线或本地导出；旧的 `video-studio/projects.json` 与素材保留但不读取。真实付费图像/视频接口未验证，均为模拟。
- 文本模型设置的提供商目录优先读取本机 pi 的 `@earendil-works/pi-ai`（`builtinProviders()` 与 `findEnvKeys()`），找不到时读取内置运行时对应的 `resources/pi-runtime/provider-catalog.json` 快照，再退回 12 个基础提供商并显示提示；自定义提供商配置与生成的扩展位于 `<userData>/text-models`，不写 `~/.pi/agent`。
- 图像模型与视频模型设置页与文本模型共用提供商卡片与编辑弹窗（`src/renderer/components/MediaProviderSettings.tsx`、`ModelSettings.css` 的 `.mp-*` 样式）；图像服务为 `ark`、`openai`、`bailian`、`bailian-token-plan`，视频服务为 `ark`（火山方舟）、`wan`（阿里云百炼）、`bailian-token-plan`（阿里云百炼 Token Plan），品牌图标同样位于 `src/renderer/assets/providers/`。文本模型中国站的 `qwen-token-plan-individual-cn` 与 `qwen-token-plan-cn`（个人版、团队版）的已保存密钥会由 `src/main/token-plan-link.ts` 镜像到图像和视频的 `bailian-token-plan`（同一个中国区 Token Plan 端点）；国际站 Token Plan 文本提供商不联动，移除文本密钥只清掉值相同的媒体密钥。
- 图像创作的任务与画布分开：`generate.js` 的 `state.viewingJobs` / `state.stackFocusSeq` 决定画布是显示一组层叠中的生成卡，还是显示 `selectedKey` 指向的历史图片。点历史图会进入查看态并留出 `gen-stack-return` 返回按钮；任务完成/失败不要抢走正在查看的历史。单个任务时层叠布局与旧的单格生成画面一致；提交不会被清空提示词，不额外添加说明文案。
- 侧栏搜索不覆盖对话正文。
- 图像模块客户端（creator/generate/gallery/index.html/picker/i18n/MediaStudio.tsx）在 0.3.15 整体恢复为 0.3.7；服务端自动入库链路（desktop.cjs、server/gallery.mjs、jobs.mjs、output-store.mjs、api.mjs）与 gallery-archive 测试保留 0.3.14 版本。改图像样式看 `resources/real-media/creator.css`，不是 MediaStudio.css。
- `resources/real-media` 是独立授权的第三方目录，改动需保留 `LICENSE`/`NOTICE`，不要把它重构成应用主代码。
