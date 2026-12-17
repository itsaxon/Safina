import type { SettingsTab } from './SettingsModal';
import { MESSAGES } from '../i18n';

// Targets point to stable control groups. No hidden panels need to mount, read
// credentials or start pi just to index their labels.
type Target = [anchor: string, zh: string, en: string, aliases?: string];
const targets: Record<SettingsTab, Target[]> = {
  general: [
    ['send', '发送快捷键', 'Send message', 'ctrl enter 发送消息 回车'],
    ['running', '回复期间的发送方式', 'Default action while running', 'alt steer follow up 排队追问 补充指令'],
    ['editor', '外部代码编辑器', 'Code editor', 'vscode vs code cursor windsurf trae zed 开发环境'],
    ['prewarm', '提前启动 pi', 'Start pi in advance', 'prewarm 预热 首次回复'],
    ['notify', MESSAGES.zh.desktopNotifyLabel, MESSAGES.en.desktopNotifyLabel, '桌面通知 提醒 alerts desktop notifications'],
  ],
  appearance: [
    ['mode', '颜色模式', 'Color mode', 'light dark system 浅色 深色 暗色 跟随系统 白天 夜间'],
    ['preset', '主题', 'Theme', 'preset 配色 视觉风格 safina graphite ocean grove iris rose sand 石墨 深海 松林 鸢尾 玫瑰 暖砂'],
    ['accent', '强调色', 'Accent color', 'hex 按钮 颜色 高亮'],
    ['background', '背景', 'Background', 'hex 背景色 颜色'],
    ['foreground', '前景', 'Foreground', 'hex 文字颜色 对比度 contrast'],
    ['font', '界面字体', 'Interface font', 'inter serif 衬线'],
    ['language', '语言', 'Language', '简体中文 english locale'],
    ['size', '对话正文字号', 'Chat font size', '排版 字体大小 紧凑 舒展'],
  ],
  models: [
    ['provider', '模型提供商', 'Model providers', 'pi openai qwen deepseek anthropic gemini 智谱 openrouter moonshot 自定义提供商 custom'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
    ['model', '默认模型', 'Default model', '新对话 chat'],
    ['thinking', '默认思考强度', 'Reasoning effort', 'thinking 推理强度'],
    ['compact', '自动压缩上下文', 'Auto compaction', 'context'],
    ['retry', '自动重试', 'Auto retry', '可靠性'],
    ['steer', '补充指令的发送方式', 'Steering queue mode', '逐条'],
    ['follow', '排队追问的发送方式', 'Follow-up queue mode', '逐条'],
  ],
  videos: [
    ['video-model', '默认模型', 'Default model', '视频创作 视频生成 轻量生成 模型'],
    ['provider', '模型提供商', 'Model providers', '供应商 火山方舟 阿里云百炼 百炼 Token Plan Seedance'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
  ],
  images: [
    ['image-model', '默认模型', 'Default model', '图像创作 图片模型 生图'],
    ['openai-balance', 'OpenAI 美元余额', 'OpenAI USD balance', '预算 花费 余额 成本 budget cost balance'],
    ['provider', '模型提供商', 'Model providers', '供应商 火山方舟 ark openai'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
    ['history', '生成历史', 'Generation history', '本地数据 恢复 清空生成记录 restore clear'],
  ],
};

type Tab = { id: SettingsTab; label: string; group: string; keywords: string };
export function searchSettings<T extends Tab>(tabs: T[], query: string, zh: boolean): Array<T & { anchor?: string }> {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tabs;
  const compact = (text: string) => text.toLowerCase().replace(/\s/g, '');
  const matches = (text: string) => {
    const normalized = compact(text);
    return words.every(word => normalized.includes(word));
  };
  const results = tabs.flatMap(tab => {
    const title = tab.group + ' ' + tab.label;
    if (matches(title)) return [tab];
    const hits = targets[tab.id].filter(row => matches(title + ' ' + row.slice(1).join(' ')));
    if (!hits.length) return matches(title + ' ' + tab.keywords) ? [tab] : [];
    return hits.map(([anchor, cn, en]) => ({ ...tab, anchor, label: zh ? cn : en, group: tab.label }));
  });
  const exact = results.filter(item => compact(item.label) === words.join(''));
  return exact.length ? exact : results;
}
