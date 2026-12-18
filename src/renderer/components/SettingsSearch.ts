import type { SettingsTab } from './SettingsModal';

// Targets point to stable control groups. No hidden panels need to mount, read
// credentials or start pi just to index their labels.
type Target = [anchor: string, zh: string, en: string, aliases?: string];
const targets: Record<SettingsTab, Target[]> = {
  general: [
    ['mode', '颜色模式', 'Color mode', 'light dark system 浅色 深色 暗色 跟随系统 白天 夜间'],
    ['preset', '主题', 'Theme', 'preset 配色 视觉风格 safina graphite ocean grove iris rose sand 石墨 深海 松林 鸢尾 玫瑰 暖砂'],
    ['language', '语言', 'Language', '简体中文 english locale'],
    ['running', '回答时发送消息', 'Send while replying', 'running queue steer follow-up 排队 直接发送 补充指令 排队追问 插话'],
  ],
  models: [
    ['provider', '模型提供商', 'Model providers', 'pi openai qwen deepseek anthropic gemini 智谱 openrouter moonshot 自定义提供商 custom'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
    ['model', '默认模型', 'Default model', '新对话 chat'],
    ['thinking', '默认思考强度', 'Reasoning effort', 'thinking 推理强度'],
    ['compact', '自动压缩上下文', 'Auto compaction', 'context 上下文'],
  ],
  videos: [
    ['video-model', '默认模型', 'Default model', '视频创作 视频生成 轻量生成 模型'],
    ['provider', '模型提供商', 'Model providers', '供应商 火山方舟 阿里云百炼 百炼 Token Plan Seedance'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
  ],
  images: [
    ['image-model', '默认模型', 'Default model', '图像创作 图片模型 生图'],
    ['provider', '模型提供商', 'Model providers', '供应商 火山方舟 ark openai'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
  ],
};

type Tab = { id: SettingsTab; label: string; keywords: string };
export function searchSettings<T extends Tab>(tabs: T[], query: string, zh: boolean): Array<T & { anchor?: string }> {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tabs;
  const compact = (text: string) => text.toLowerCase().replace(/\s/g, '');
  const matches = (text: string) => {
    const normalized = compact(text);
    return words.every(word => normalized.includes(word));
  };
  const results = tabs.flatMap(tab => {
    const title = tab.label;
    if (matches(title)) return [tab];
    const hits = targets[tab.id].filter(row => matches(title + ' ' + row.slice(1).join(' ')));
    if (!hits.length) return matches(title + ' ' + tab.keywords) ? [tab] : [];
    return hits.map(([anchor, cn, en]) => ({ ...tab, anchor, label: zh ? cn : en }));
  });
  const exact = results.filter(item => compact(item.label) === words.join(''));
  return exact.length ? exact : results;
}
