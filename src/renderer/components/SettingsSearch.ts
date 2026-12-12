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
    ['motion', MESSAGES.zh.composerMotionLabel, MESSAGES.en.composerMotionLabel, '输入框动效 composer animation motion glow 流光 动画 光效'],
  ],
  models: [
    ['model', '默认模型', 'Default model', '新对话 chat'],
    ['thinking', '默认思考强度', 'Reasoning effort', 'thinking 推理强度'],
    ['provider', '供应商', 'Provider', 'openai 千问 qwen deepseek anthropic gemini 智谱 openrouter moonshot'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
    ['compact', '自动压缩上下文', 'Auto compaction', 'context'],
    ['retry', '自动重试', 'Auto retry', '可靠性'],
    ['steer', '补充指令的发送方式', 'Steering queue mode', '逐条'],
    ['follow', '排队追问的发送方式', 'Follow-up queue mode', '逐条'],
  ],
  videos: [
    ['video-model', '默认模型', 'Default model', '视频创作 短剧'],
    ['provider', '供应商', 'Provider', '火山方舟 阿里百炼 Wan MiniMax Seedance'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
    ['writers', '创作指令', 'Writing instructions', '剧本 分镜 提示词'],
  ],
  images: [
    ['image-model', '默认模型', 'Default model', '图像创作 图片模型 生图'],
    ['budget', '单次运行费用上限', 'Spend limit per launch', '预算 花费 限额 成本 budget cost'],
    ['provider', '供应商', 'Provider', '火山方舟 ark openai'],
    ['key', 'API 密钥', 'API key', '凭据 token credential'],
    ['history', '生成历史', 'Generation history', '本地数据 恢复 清空生成记录 restore clear'],
  ],
  instructions: [['instructions', '全局指令', 'Global instructions', 'agents.md 提示词 偏好 自定义规则 prompt']],
  workspaces: [
    ['chats', MESSAGES.zh.refreshSessions, MESSAGES.en.refreshSessions, '刷新本地会话 本地对话存储目录 扫描 sessions chat storage directory'],
    ['projects', '项目工作目录', 'Project folders', '隐藏 显示 添加项目 hide show workspace'],
  ],
  packages: [['packages', '全局扩展包', 'Global packages', '更新 扩展市场 插件 update marketplace']],
  runtime: [
    ['pi-version', MESSAGES.zh.piVersion, MESSAGES.en.piVersion],
    ['binary', MESSAGES.zh.piBinary, MESSAGES.en.piBinary, 'pi 路径 binary cli path'],
    ['version', MESSAGES.zh.appVersion, MESSAGES.en.appVersion, '应用版本 关于 about app version'],
    ['agent', 'pi 配置目录', 'pi config directory', '文件夹 folder'],
  ],
  shortcuts: [
    ['navigation', '导航与对话', 'Navigation & chats', 'ctrl+n ctrl+k ctrl+b ctrl+, esc 新对话 侧栏 中止 打开设置 open settings'],
    ['composer', '输入框操作', 'Composer shortcuts', 'tab 快捷键 换行 粘贴 截图 命令 引用 技能 文件 bash slash'],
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
