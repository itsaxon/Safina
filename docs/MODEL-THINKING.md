# 模型思考档位

2026-12-18 在 macOS 上复核了 pi 1.10.0 的千问 Token Plan 快照；此前于 2026-12-12 在 Windows 上核对了 pi 1.9.1。下表记录本机 pi 的模型目录、官方接口说明和离线验证范围。账号能否使用某个模型仍取决于供应商授权。

## 选择规则

- pi 实际返回的思考状态可能是最高档的另一个别名（如 `max` ↔ `xhigh`）；模型只列出其中一个时，界面按列表中的那个档位显示并选中，不回退成「默认」。
- 每次读取模型时，按 pi 的供应商和完整模型 ID 区分记录。项目会话使用自己的 pi 进程。更新密钥会使旧目录请求失效，结束预热进程。运行中的任务、待处理请求和未落盘消息会保留，等会话空闲且已保存后再重启对应的 pi 进程。
- 优先读取明确的 `thinkingLevels`，其次读取 `thinkingLevelMap`。值为 `null` 的档位不可选。没有可靠档位信息的模型使用 pi 默认值。旧版 CLI 表格只返回是否支持思考时，不显示推测的五档或七档菜单。只有一个有效选择时无需展开菜单。
- 对只接受开关的适配器，界面显示「关闭」「开启」。内部使用 pi 的 `off` 和 `medium` 表达，后者只会发送启用标志。换模型时丢弃不适用的选择。切换后从 pi 的 `get_state` 读取实际值。
- [pi 扩展](../src/main/pi-thinking.ts)只修改 Safina 启动的 RPC 进程中的模型描述。它检查供应商、接口、端点、模型 ID 及原映射形状。使用其他地址、其他供应商、自定义档位或更新后的映射时会跳过修正。不会写入全局扩展或改动 pi 安装目录。pi 可能在加载扩展之前就把冷启动的 `off` 调为 `low`，因此启动后按本次选择、会话记录或 pi 的模型偏好恢复有效值。

### 2026-12-18 复核

- `deepseek-v4.1-flash-1214`：`reasoning_effort` 为 low、high、max，默认 high；另有 `enable_thinking: false` 关闭思考。pi 1.10.0 给该快照的映射少了关闭、用了 medium/xhigh，已按[百炼 DeepSeek 文档](https://help.aliyun.com/zh/model-studio/deepseek-api)和 [OpenAI 兼容 Chat 参考](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)恢复为 关闭、low、high、max（同步补充表与 `pi-thinking` 都按模型 ID 写回这个映射）。
- `glm-5.4`：可选 low、high、max，默认 max，思考始终开启、不能关闭；[GLM 智谱文档](https://help.aliyun.com/zh/model-studio/glm-zhipu)。它被 Token Plan 同步作为新模型加入时会从 GLM-5.2 的模板复制，曾因此显示为 关闭、high、max。现由 Token Plan 同步扩展在生成补充表时按模型 ID 写回 low、high、max。
- `qwen4-max`：关闭、low、high、xhigh，默认 high；与[Qwen4 Max 文档](https://help.aliyun.com/zh/model-studio/qwen4-max)一致，无需修改。
- 同步补充表有格式版本；启动时若发现旧版表，会重新生成并写回上述 `thinkingLevelMap`，因此已导入的提供商不需要重新配置。

## 默认思考强度

「设置 → 文本模型 → 默认思考强度」不再提供笼统的「默认」选项：每个模型的默认强度取自其官方文档，选中默认模型、没有可用默认模型而自动选择，或移走当前默认模型时，会把对应默认档位写入 pi 的 `defaultThinkingLevel`。设置值仍与 pi 共享；在首页为某次新对话临时改档位不会改写这个默认值。

| 模型 | 默认强度 |
| --- | --- |
| `deepseek-v4.1-flash`、`deepseek-v4.1-flash-1017`、`deepseek-v4.1-flash-1214`、`deepseek-v4-flash-0731`、`deepseek-v4-pro`、`deepseek-v4-pro-0813` | high |
| `glm-5.2` | high |
| `glm-5.3`、`glm-5.4` | max |
| `qwen4-max` | high |
| `qwen3.8-max`、`qwen3.8-flash`、`qwen3.6-flash` | xhigh |
| `qwen3.7-max`、`qwen3.7-plus` | 开启思考（内部值 `medium`） |

2026-12-18 核对自[千问 AI 平台 OpenAI 兼容 Chat 参考](https://platform.qianwenai.com/docs/api-reference/chat/openai-chat)、[思考模式](https://platform.qianwenai.com/docs/developer-guides/text-generation/thinking)和[阿里云 Codex 模型定义](https://help.aliyun.com/zh/model-studio/codex)。未列出的模型按可选项顺序取 `medium`、`high`、`low`、`xhigh`、`max`、`minimal`，并跳过不可用档位；代码见 `defaultThinkingFor()`。

## 千问 Token Plan

依据[百炼 Token Plan 常见问题](https://help.aliyun.com/zh/model-studio/token-plan-faq)、[OpenAI 兼容 Chat 参数表](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions/)和[深度思考说明](https://help.aliyun.com/zh/model-studio/deep-thinking)。同一效果的多个参数取值只展示一个。关闭时发送 `enable_thinking: false`，打开时发送 `true`，支持分档才附带 `reasoning_effort`。

| 模型 ID | 可选项 |
| --- | --- |
| `qwen4-max` | 关闭、low、high、xhigh |
| `qwen3.8-max`、`qwen3.8-flash`、`qwen3.6-flash` | 关闭、low、medium、xhigh |
| `qwen3.7-max`、`qwen3.7-plus` | 关闭、开启 |
| `deepseek-v4.1-flash`、`deepseek-v4.1-flash-1017`、`deepseek-v4.1-flash-1214` | 关闭、low、high、max |
| `deepseek-v4-flash-0731`、`deepseek-v4-pro-0813` | 关闭、low、high、max |
| `deepseek-v4-pro`、`glm-5.2` | 关闭、high、max |
| `glm-5.3` | low、high、max |
| 团队版另有 `glm-5.4` | low、high、max |
| 团队版另有 `glm-5.1` | 关闭、high、xhigh |
| 团队版另有 `qwen3.6-plus`、`kimi-k2.6` | 关闭、开启 |
| 团队版另有 `kimi-k2.7-code` | 固定开启 |
| 团队版另有 `kimi-k3.1-pro` | 关闭、low、medium、high、max |

核对时，中国内地个人版返回 13 款模型，团队版返回 19 款。其他地区按实际返回的记录匹配。以下差异影响界面和发出的参数。

- [Qwen4 Max](https://help.aliyun.com/zh/model-studio/qwen4-max) 的 `max` 是 `xhigh` 的别名，`medium` 映射到 `high`。千问 3.8 和 3.6 Flash 的 `high` 与 `max` 都映射到 `xhigh`。
- [百炼 DeepSeek API](https://help.aliyun.com/zh/model-studio/deepseek-api)列出了 1017 快照。未找到该快照独立的强度表。它沿用 V4.1 Flash 的开关和 pi 给出的三个强度。旧版 pi 的千问映射把关闭标为不可用，直接传入 `off` 会被改成 `low`。扩展只在匹配到这套旧映射时恢复开关。
- [百炼 GLM 专页](https://help.aliyun.com/zh/model-studio/glm)明确表示 GLM-5.1 拒绝 `max`，而兼容 Chat 通用表把 `xhigh` 与 `max` 归在一起。采用专页允许的 `xhigh`。GLM-5.2 使用通用表中实际生效的两个强度。GLM-5.3 和 GLM-5.4 不能关闭。

## 直连供应商

供应商不同，开关字段也会不同。以下分组记录此次核对的 pi 目录，实际菜单根据当前目录生成。

### OpenAI

依据 [Responses 推理指南](https://developers.openai.com/api/docs/guides/reasoning)及模型专页。关闭时发送 `reasoning.effort = "none"`。原生目录中 [GPT-5.3-Codex](https://developers.openai.com/api/docs/models/gpt-5.3-codex) 多列了 `none`，专页只列出 low 至 xhigh，故跳过关闭。其余型号沿用 pi 提供的明确映射。

| 模型 ID | 可选项 |
| --- | --- |
| `gpt-4.1`、`gpt-4.1-mini`、`gpt-4o`、`gpt-4o-2024-08-06`、`gpt-4o-2024-11-20`、`gpt-4o-mini` | 无思考菜单 |
| [chat-latest](https://developers.openai.com/api/docs/models/chat-latest) | pi 缺少明确档位，使用默认值 |
| `gpt-5`、`gpt-5-mini`、`gpt-5-nano` | minimal、low、medium、high |
| `gpt-5-pro` | 固定 high |
| `gpt-5.1` | 关闭、low、medium、high |
| `gpt-5.2`、`gpt-5.4`、`gpt-5.4-mini`、`gpt-5.4-nano`、[gpt-5.5](https://developers.openai.com/api/docs/models/gpt-5.5) | 关闭、low、medium、high、xhigh |
| `gpt-5.3-codex` | low、medium、high、xhigh |
| `gpt-5.2-pro`、`gpt-5.4-pro`、`gpt-5.5-pro` | medium、high、xhigh |
| `gpt-5.6-cyber`、`gpt-6-cyber`、`gpt-6-astra`、`gpt-6.1-sol`、`gpt-6.2-astra`、[gpt-6.2-sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) 及目录中的 Astra、Sol 同版 `-healthcare` 型号 | low、medium、high、xhigh、max |
| `gpt-5.6-luna`、`gpt-5.6-sol`、`gpt-5.6-terra`、`gpt-6-luna`、`gpt-6-sol`、`gpt-6.1-terra`、`gpt-daybreak-blue-latest`、`gpt-daybreak-red-latest` | 关闭、low、medium、high、xhigh、max |
| `o3`、`o3-pro` | low、medium、high |

### 其他供应商

- [DeepSeek 官方思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)通过 `thinking.type` 切换启用和禁用。pi 的直连 `deepseek-flash` 支持关闭、low、high、max。直连 `deepseek-v4-pro` 的 pi 映射仅允许关闭、high、max。
- [智谱思考模式](https://docs.bigmodel.cn/cn/guide/capabilities/thinking-mode.md)和 [GLM-5.3 参数](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3.md)规定 GLM-5.3、5.3 Flash 和 5.4 必须思考。pi 的 `zai` 和 `zai-coding-cn` 返回 low、high、max。直连 `zai` 的 `glm-5.2` 与 `glm-5.2-highspeed` 支持关闭、high、max。其 `glm-4.7` 和 `glm-5-turbo` 只显示开关。
- [Claude 思考模式](https://platform.claude.com/docs/en/build-with-claude/thinking)及[强度](https://platform.claude.com/docs/en/build-with-claude/effort)按型号区分。pi 的 Anthropic 原生适配器使用部分映射，沿用其基础 low、medium、high，禁止关闭的型号遵循 `off: null`，xhigh 和 max 要求显式支持。
- [Gemini 思考说明](https://ai.google.dev/gemini-api/docs/thinking)区分思考预算和强度。没有明确强度表的预算制型号保留默认值。[Kimi](https://platform.kimi.com/) 直连、[OpenRouter](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) 及其他网关沿用各自 pi 适配器的明确映射，不套用百炼的同名模型修正。

## 离线复核

运行 `npm test` 验证能力解析、同名供应商隔离、默认值恢复及密钥刷新。安装了托管版 pi 的机器还可以运行以下命令。

```sh
npm run build:main
node tests/pi-thinking-native.cjs
```

集成测试使用临时 pi 目录、占位凭据和模拟打包路径，加载真实的外置 `pi-thinking.cjs`。它通过 pi RPC 切换模型并读回档位，用 pi-ai 原生适配器构造请求，在 `onPayload` 处终止。此次验证了千问中国内地个人版与团队版、OpenAI、DeepSeek 和 Z.AI 共 294 种请求组合。测试不发送 HTTP 请求，未验证供应商在线响应、账号配额或每个模型实际输出的思考长度。
