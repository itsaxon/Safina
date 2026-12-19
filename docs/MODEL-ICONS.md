# Safina 模型图标

图标来自各品牌的官方网站或官方代码仓库，用于标识模型。相关商标归各权利人所有。Safina 将文件随应用打包，打开模型菜单时无需向图标来源网站发送请求。

| 品牌 | 官方来源 | 本地文件 |
| --- | --- | --- |
| [OpenAI](https://openai.com/brand/) | [官网图标](https://openai.com/favicon.svg) | openai.svg |
| [Qwen 千问](https://github.com/QwenLM) | [官方 GitHub 组织头像](https://github.com/QwenLM.png?size=96) | qwen.png |
| [DeepSeek](https://github.com/deepseek-ai/awesome-deepseek-integration) | [官方集成仓库图标](https://github.com/deepseek-ai/awesome-deepseek-integration/blob/main/docs/_logo%20svg/ICON.svg) | deepseek.svg |
| [Claude](https://claude.com/) | [官网图标](https://claude.com/icon.svg) | claude.svg |
| [Gemini](https://gemini.google.com/app) | [Google 图标](https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png) | gemini.png |
| [GLM 智谱](https://bigmodel.cn/) | [开放平台图标](https://bigmodel.cn/static/images/favicon.png) | glm.png |
| [Kimi](https://www.kimi.com/en/resources/kimi-brand) | [官网图标](https://www.kimi.com/favicon-light.ico) | kimi.ico |
| [MiniMax](https://www.minimax.io/) | [官网图标](https://www.minimax.io/favicon.ico) | minimax.ico |
| [Mistral](https://mistral.ai/brand/) | [官网图标](https://mistral.ai/favicon.ico) | mistral.ico |
| [Grok](https://grok.com/) | [官网图标](https://grok.com/images/apple-touch-icon.png) | grok.png |
| [Meta Llama](https://ai.meta.com/) | [Meta AI 官网图标](https://static.xx.fbcdn.net/rsrc.php/yf/r/-7pQO6hUGK_.svg) | meta.svg |

本地文件位于 `src/renderer/assets/models/`。菜单按 pi 返回的供应商分组。图标优先匹配模型 ID、显示名称，再匹配来源和供应商。无法识别的模型使用通用图标。

图像创作页的供应商分组与当前模型选择器使用单独的官方标识，位于 `resources/real-media/`：

| 供应商 | 官方来源 | 本地文件 |
| --- | --- | --- |
| 火山方舟（火山引擎） | [火山方舟产品文档页使用的官方品牌标识](https://lf3-static.bytednsdoc.com/obj/eden-cn/shayvw_lmjsvc/ljhwZthlaukjlkulzlp/logo-theme-light.svg) | ark-logo.svg（仅图形部分） |
| OpenAI | [官网图标](https://openai.com/favicon.svg) | openai-logo.svg |
| 蚂蚁科技 | [蚂蚁 MaaS 官网](https://maas.antdigital.com/) favicon（[Ant Group mark](https://mdn.alipayobjects.com/huamei_vkzm6g/afts/img/GIDPQ6_WJz8AAAAAQCAAAAgADqvUAQFr/original)，网页图标标题 AntGroup） | antdigital-logo.svg |

## 模型设置页的提供商图标

`设置 → 文本模型 / 图像模型 / 视频模型` 的提供商卡片使用随包打包的 SVG，位于 `src/renderer/assets/providers/`。`src/renderer/provider-brand.ts` 按 pi 的提供商 ID 与图像/视频服务 ID 映射到图标文件，未知或自定义提供商回退为通用图标；图标内的 `currentColor` 继承界面前景色，以适配浅色/深色主题。图像与视频服务的 `ark` 复用火山方舟官方标识（`ark.svg`），`wan` 使用 LobeHub Icons 的阿里云百炼（BaiLian）标识，蚂蚁科技使用官网 favicon 的 Ant Group mark（`antdigital.svg`）。

这些图标下载自以下公开图标集，相关商标归各权利人所有：

- [LobeHub Icons](https://github.com/lobehub/lobe-icons)（MIT）：Anthropic、Ant Group（蚂蚁集团）、Ant Ling（Ling）、Azure、Baseten、Amazon Bedrock、Cerebras、Cloudflare、OpenAI Codex、DeepSeek、Fireworks、GitHub Copilot、Google、Google Vertex AI、Groq、Hugging Face、Kimi、Meta、MiniMax、Mistral、Moonshot AI、NVIDIA、OpenAI、OpenCode、OpenRouter、Qwen、Radius（Pi 标识）、Together、TypeSafe、Vercel、xAI、Z.AI、阿里云百炼。
- [Simple Icons](https://github.com/simple-icons/simple-icons)（CC0）：Xiaomi。
