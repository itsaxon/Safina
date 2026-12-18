# 模型列表默认排序

更新于 2026-12-18。模型顺序来自官方资料，**不要**用接口返回的原始顺序替代。

## 规则

- 按系列分组（`qwen`、`deepseek`、`glm`、`gpt`、`claude` 等），组间顺序按系列首次出现的顺序。
- 组内按 `src/renderer/model-order.ts` 的 `KNOWN_SERIES_ORDER` 从新到旧排序；未登记的模型排在已登记模型之后，保持原有相对顺序。
- 首页/对话的模型选择器（`groupModels`）和 Qwen Token Plan 的模型管理区共用 `sortModelsBySeries()`。
- 「仅留最新」使用 `latestModelPerSeries()`：每个系列保留一个最新模型，其余移到「幕后」。
- 新增供应商或新模型时，只需要在 `KNOWN_SERIES_ORDER` 的对应系列里，按官方模型表的「最新 → 最旧」顺序补 ID；无需改 UI。资料链接必须记在本文件里。

## Qwen Token Plan（2026-12-18）

来源：[Token Plan 个人版 · 支持的模型](https://platform.qianwenai.com/docs/token-plan/personal/token-plan-personal-overview)、
[模型更新记录](https://docs.qwencloud.com/changelog/models)。

| 系列 | 最新 → 最旧 |
| --- | --- |
| Qwen | qwen4-max → qwen3.8-max → qwen3.8-flash → qwen3.7-max → qwen3.7-plus → qwen3.6-flash |
| DeepSeek | deepseek-v4.1-flash-1214 → deepseek-v4.1-flash-1017 → deepseek-v4.1-flash → deepseek-v4-pro → deepseek-v4-pro-0813 → deepseek-v4-flash-0731 |
| GLM | glm-5.4 → glm-5.3 → glm-5.2 |

`qwen4-max`（2026-11-16）、`deepseek-v4.1-flash-1214`（2026-12-15）和 `glm-5.4`（2026-12-04）分别是各系列当前最新模型。
以上顺序取自 Token Plan 官方模型清单的排列，并用更新记录中的发布时间交叉核对；后续官方变更时同步更新本表与 `KNOWN_SERIES_ORDER`。
