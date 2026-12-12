import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Keyboard,
  Loader2,
  Monitor,
  Moon,
  Package,
  Palette,
  RefreshCw,
  Save,
  Search,
  Sliders,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import type {
  InstalledPackage,
  PiConfigPatch,
  PiConfigSnapshot,
  PiModelInfo,
} from '@shared/types';
import { getPi } from '../api';
import type { Dict, Locale } from '../i18n';
import SafinaLogo from './SafinaLogo';
import { thinkingLabel } from '../i18n';
import type { ThemeMode } from '../theme';
import type { AppPrefs, ChatFontSize, RimSpeed, RuntimeInfo } from '../ui-types';
import { errorText, formatModelName, formatProviderName, modelBrand, modelRef } from '../utils';
import type { WorkspaceEntry } from './Sidebar';

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'models'
  | 'instructions'
  | 'workspaces'
  | 'packages'
  | 'shortcuts'
  | 'runtime';

type SettingsModalProps = {
  open: boolean;
  themeMode: ThemeMode;
  locale: Locale;
  prefs: AppPrefs;
  runtimeInfo: RuntimeInfo | null;
  globalModels: PiModelInfo[];
  workspaces: WorkspaceEntry[];
  hiddenScopes: string[];
  sessionCount: number;
  dict: Dict;
  onThemeChange(mode: ThemeMode): void;
  onLocaleChange(locale: Locale): void;
  onPrefsChange(patch: Partial<AppPrefs>): void;
  onDefaultModelChange?(ref: string): void;
  onDefaultThinkingChange?(level: string): void;
  onToggleHiddenScope(key: string): void;
  onShowAllScopes(): void;
  onAddWorkspace(): void;
  onRefreshSessions(): void;
  onOpenPackages(): void;
  onClose(): void;
};

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'max'] as const;

function defaultModelRef(config: PiConfigSnapshot | null): string {
  const id = config?.defaultModel;
  if (!id) return '';
  return modelRef({ provider: config.defaultProvider ?? '', id, name: id });
}

export default function SettingsModal({
  open,
  themeMode,
  locale,
  prefs,
  runtimeInfo,
  globalModels,
  workspaces,
  hiddenScopes,
  sessionCount,
  dict,
  onThemeChange,
  onLocaleChange,
  onPrefsChange,
  onDefaultModelChange,
  onDefaultThinkingChange,
  onToggleHiddenScope,
  onShowAllScopes,
  onAddWorkspace,
  onRefreshSessions,
  onOpenPackages,
  onClose,
}: SettingsModalProps) {
  const isZh = locale === 'zh';
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [query, setQuery] = useState('');
  const [piConfig, setPiConfig] = useState<PiConfigSnapshot | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configRevision, setConfigRevision] = useState(0);
  const [savingConfig, setSavingConfig] = useState(false);
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null);
  const [savingInstructions, setSavingInstructions] = useState(false);
  const [installedPackages, setInstalledPackages] = useState<InstalledPackage[] | null>(null);
  const [updatingPkgs, setUpdatingPkgs] = useState(false);
  const [statusNote, setStatusNote] = useState<{ message: string; error: boolean } | null>(null);

  const showToast = useCallback((message: string, error = false) => {
    setStatusNote({ message, error });
  }, []);

  useEffect(() => {
    if (!statusNote) return;
    const timer = window.setTimeout(() => setStatusNote(null), statusNote.error ? 6000 : 2800);
    return () => window.clearTimeout(timer);
  }, [statusNote]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatusNote(null);
    setConfigError(null);
    setPiConfig(null);
    const api = getPi();
    if (!api.readPiConfig) {
      setConfigError(isZh ? '无法连接到本地 pi 配置' : 'Local pi settings are unavailable');
      return;
    }
    void api.readPiConfig().then(
      (cfg) => { if (!cancelled) setPiConfig(cfg); },
      (error) => { if (!cancelled) setConfigError(errorText(error)); },
    );
    return () => { cancelled = true; };
  }, [open, configRevision, isZh]);

  // Loading packages can spawn pi. Defer it until needed and never reset an unsaved draft.
  useEffect(() => {
    if (!open || activeTab !== 'packages' || updatingPkgs) return;
    let cancelled = false;
    setInstalledPackages(null);
    void getPi().listInstalledPackages?.().then(
      (pkgs) => { if (!cancelled) setInstalledPackages(pkgs.filter((p) => p.scope === 'user')); },
      (error) => { if (!cancelled) showToast(errorText(error), true); },
    );
    return () => { cancelled = true; };
  }, [open, activeTab, updatingPkgs, showToast]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if (event.key === 'Escape' && !document.querySelector('.modal-tree, .modal-ext-ui, .img-lightbox')) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const patchPiConfig = async (patch: PiConfigPatch) => {
    const api = getPi();
    if (!api.updatePiConfig || !piConfig || savingConfig || savingInstructions) return;
    setSavingConfig(true);
    try {
      const next = await api.updatePiConfig(patch);
      setPiConfig(next);
      if (patch.defaultModel) onDefaultModelChange?.(defaultModelRef(next));
      if (patch.defaultThinkingLevel) onDefaultThinkingChange?.(patch.defaultThinkingLevel);
      showToast(isZh ? '已保存 pi 设置' : 'pi settings saved');
    } catch (error) {
      showToast(errorText(error), true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveInstructions = async () => {
    const api = getPi();
    if (!api.saveGlobalInstructions || !piConfig || savingInstructions || savingConfig || instructionsDraft === null) return;
    setSavingInstructions(true);
    try {
      await api.saveGlobalInstructions(instructionsDraft);
      setPiConfig((cfg) => cfg && { ...cfg, globalInstructions: instructionsDraft });
      setInstructionsDraft(null);
      showToast(isZh ? '全局指令已保存' : 'Global instructions saved');
    } catch (error) {
      showToast(errorText(error), true);
    } finally {
      setSavingInstructions(false);
    }
  };

  const handleUpdatePackages = async () => {
    const api = getPi();
    if (typeof api.updatePackages !== 'function') return;
    setUpdatingPkgs(true);
    try {
      const res = await api.updatePackages();
      if (res.ok) {
        showToast(dict.packagesUpdated);
      } else {
        showToast(res.error || dict.packagesUpdateError, true);
      }
    } catch (error) {
      showToast(errorText(error), true);
    } finally {
      setUpdatingPkgs(false);
    }
  };

  const openPath = (p?: string) => {
    if (p) void getPi().openInExplorer?.(p).catch((error) => showToast(errorText(error), true));
  };

  const navItems = useMemo<
    Array<{ id: SettingsTab; label: string; keywords: string; icon: typeof Sliders }>
  >(
    () => [
      {
        id: 'general',
        label: isZh ? '通用' : 'General',
        keywords: 'general send enter ctrl editor vscode cursor notify prewarm 通用 发送 快捷键 补充指令 排队追问 编辑器 通知 预热',
        icon: Sliders,
      },
      {
        id: 'appearance',
        label: isZh ? '外观与动效' : 'Appearance',
        keywords: 'appearance theme dark light language font size motion glow 外观 主题 语言 字号 动效 流光',
        icon: Palette,
      },
      {
        id: 'models',
        label: isZh ? '模型与行为' : 'Models & behavior',
        keywords: 'models thinking slider default compact retry steering followup 模型 推理 思考 压缩 重试 补充指令 排队追问',
        icon: Cpu,
      },
      {
        id: 'instructions',
        label: isZh ? '全局指令' : 'Instructions',
        keywords: 'instructions agents.md system prompt rules 全局指令 提示词 规则',
        icon: FileText,
      },
      {
        id: 'workspaces',
        label: isZh ? '项目与对话' : 'Projects & chats',
        keywords: 'projects folders chats storage rescan 工作目录 项目 对话 存储 扫描',
        icon: Folder,
      },
      {
        id: 'packages',
        label: dict.packages,
        keywords: 'packages extensions skills themes prompts 扩展 市场 插件 技能',
        icon: Package,
      },
      {
        id: 'shortcuts',
        label: dict.shortcuts,
        keywords: 'shortcuts hotkeys slash file bash tab keyboard 快捷键 命令行',
        icon: Keyboard,
      },
      {
        id: 'runtime',
        label: dict.runtime,
        keywords: 'runtime pi cli version binary path about 运行时 版本 路径 关于',
        icon: Terminal,
      },
    ],
    [isZh, dict.packages, dict.shortcuts, dict.runtime],
  );

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q),
    );
  }, [navItems, query]);

  useEffect(() => {
    if (query.trim() && filteredNav.length > 0 && !filteredNav.some((i) => i.id === activeTab)) {
      setActiveTab(filteredNav[0].id);
    }
  }, [query, filteredNav, activeTab]);

  const settingsModelGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; items: PiModelInfo[] }>();
    for (const m of globalModels) {
      const brand = modelBrand(m.id || m.name);
      const key = brand ?? (m.provider || 'other');
      const label = brand ?? (formatProviderName(m.provider) || m.provider || dict.model);
      const g = map.get(key) ?? { key, label, items: [] };
      g.items.push(m);
      map.set(key, g);
    }
    return [...map.values()];
  }, [globalModels, dict.model]);

  if (!open) return null;

  const hiddenSet = new Set(hiddenScopes);
  const currentDefaultModel = defaultModelRef(piConfig);
  const currentThinking = piConfig?.defaultThinkingLevel || 'medium';
  const configuredModel = globalModels.find((m) => modelRef(m) === currentDefaultModel);
  const levels = configuredModel?.thinkingLevels;
  const thinkingLevels = levels?.length ? levels : THINKING_LEVELS;
  const configBusy = !piConfig || savingConfig || savingInstructions;
  const settingsDisabled = configBusy || !getPi().updatePiConfig;
  const hasDraft = instructionsDraft !== null && instructionsDraft !== piConfig?.globalInstructions;
  const sendKey = prefs.sendKey === 'ctrl-enter' ? 'Ctrl+Enter' : 'Enter';
  const alternateKey = prefs.sendKey === 'ctrl-enter' ? 'Ctrl+Alt+Enter' : 'Alt+Enter';

  return (
    <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="modal modal-settings"
        role="dialog"
        aria-modal="true"
        aria-label={dict.settingsTitle}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Left Navigation Column */}
        <aside className="st-nav">
          <div className="st-search">
            <Search size={13} />
            <input
              type="text"
              value={query}
              autoFocus
              aria-label={isZh ? '搜索设置' : 'Search settings'}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isZh ? '搜索设置…' : 'Search settings…'}
              spellCheck={false}
            />
            {query ? (
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => setQuery('')}
                aria-label={dict.clearSearch}
              >
                <X size={11.5} />
              </button>
            ) : null}
          </div>

          <div className="st-nav-heading">{dict.settingsTitle}</div>

          <div className="st-nav-list" role="tablist" aria-orientation="vertical">
            {filteredNav.length === 0 ? (
              <div className="menu-empty">{isZh ? '没有匹配的设置' : 'No matching settings'}</div>
            ) : null}
            {filteredNav.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`st-nav-item${active ? ' active' : ''}`}
                  onClick={() => setActiveTab(item.id)}
                >
                  <Icon size={14} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="st-nav-foot">
            <SafinaLogo mark className="st-foot-logo" decorative />
            <div className="st-foot-meta">
              <div className="st-foot-name">{dict.appName}</div>
              <div className="st-foot-sub mono">
                {runtimeInfo?.version ? `v${runtimeInfo.version}` : dict.notDetected}
              </div>
            </div>
          </div>
        </aside>

        {/* Right Content Pane */}
        <section className="st-content">
          <button
            type="button"
            className="icon-btn st-close"
            onClick={onClose}
            title={dict.close}
            aria-label={dict.close}
          >
            <X size={15} />
          </button>

          {statusNote ? (
            <div
              className="st-toast"
              role={statusNote.error ? 'alert' : 'status'}
              style={{ color: statusNote.error ? 'var(--err)' : undefined, overflowWrap: 'anywhere', maxWidth: '80%' }}
            >
              {statusNote.message}
            </div>
          ) : null}

          <div className="st-scroll" key={activeTab}>
            {configError && ['models', 'instructions', 'workspaces', 'runtime'].includes(activeTab) ? (
              <div className="st-row" role="alert">
                <span className="st-row-desc">{configError}</span>
                <button type="button" className="tb-btn" onClick={() => setConfigRevision((n) => n + 1)}>
                  {dict.retryLoad}
                </button>
              </div>
            ) : null}
            {activeTab === 'general' ? (
              <div className="st-pane">
                <h2 className="st-title">{isZh ? '通用' : 'General'}</h2>
                <p className="st-sub">
                  {isZh
                    ? '设置发送方式、代码编辑器、后台启动和通知。'
                    : 'Choose how to send messages and manage your editor, startup, and notifications.'}
                </p>

                <div className="st-group-title">{isZh ? '发送消息' : 'Sending messages'}</div>
                <div className="st-card">
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '发送快捷键' : 'Send message'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '选择发送消息的按键组合'
                          : 'Choose which key sends a message in the chat composer'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        className={`seg-opt${prefs.sendKey === 'enter' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ sendKey: 'enter' })}
                      >
                        Enter
                      </button>
                      <button
                        type="button"
                        className={`seg-opt${prefs.sendKey === 'ctrl-enter' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ sendKey: 'ctrl-enter' })}
                      >
                        Ctrl+Enter
                      </button>
                    </div>
                  </div>

                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">
                        {isZh ? '回复期间的发送方式' : 'Default action while running'}
                      </div>
                      <div className="st-row-desc">
                        {isZh
                          ? '选择发送键的默认操作。按住 Alt 再发送可切换到另一种方式。'
                          : 'Hold Alt while sending to use the other action.'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        className={`seg-opt${prefs.runningSubmit === 'steer' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ runningSubmit: 'steer' })}
                      >
                        {dict.steer}
                      </button>
                      <button
                        type="button"
                        className={`seg-opt${prefs.runningSubmit === 'follow-up' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ runningSubmit: 'follow-up' })}
                      >
                        {dict.followUp}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="st-group-title">{isZh ? '开发环境与提醒' : 'Developer & Alerts'}</div>
                <div className="st-card">
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '外部代码编辑器' : 'Code editor'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '选择“在编辑器中打开”使用的应用'
                          : 'Choose the app to use for Open in Editor'}
                      </div>
                    </div>
                    <select
                      className="st-select"
                      aria-label={isZh ? '外部代码编辑器' : 'Code editor'}
                      value={prefs.editorCmd}
                      onChange={(e) => onPrefsChange({ editorCmd: e.target.value })}
                    >
                      <option value="code">VS Code (code)</option>
                      <option value="cursor">Cursor (cursor)</option>
                      <option value="windsurf">Windsurf (windsurf)</option>
                      <option value="trae">Trae (trae)</option>
                      <option value="zed">Zed (zed)</option>
                    </select>
                  </div>

                  <label className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '提前启动 pi' : 'Start pi in advance'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '在首页选择项目后提前启动 pi，缩短首次回复的等待时间'
                          : 'Start pi when you choose a project on the home screen to reduce startup time'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={prefs.prewarmEnabled}
                      onChange={(e) => onPrefsChange({ prewarmEnabled: e.target.checked })}
                    />
                  </label>

                  <label className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{dict.desktopNotifyLabel}</div>
                      <div className="st-row-desc">{dict.desktopNotifyDesc}</div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={prefs.desktopNotify}
                      onChange={(e) => onPrefsChange({ desktopNotify: e.target.checked })}
                    />
                  </label>
                </div>
              </div>
            ) : null}

            {activeTab === 'appearance' ? (
              <div className="st-pane">
                <h2 className="st-title">{isZh ? '外观与动效' : 'Appearance & Motion'}</h2>
                <p className="st-sub">
                  {isZh
                    ? '调整主题、语言、字号和动效。'
                    : 'Choose a theme, language, font size, and animations.'}
                </p>

                <div className="st-group-title">{dict.appearance}</div>
                <div className="st-theme-grid">
                  {(
                    [
                      { id: 'system', icon: Monitor, title: dict.themeSystem, sub: isZh ? '自动匹配系统外观' : 'Match OS appearance' },
                      { id: 'light', icon: Sun, title: dict.themeLight, sub: isZh ? '浅色背景，深色文字' : 'Dark text on a light background' },
                      { id: 'dark', icon: Moon, title: dict.themeDark, sub: isZh ? '深色背景，浅色文字' : 'Light text on a dark background' },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = themeMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`st-choice-card${active ? ' active' : ''}`}
                        onClick={() => onThemeChange(item.id)}
                      >
                        <Icon size={16} />
                        <div className="st-choice-title">{item.title}</div>
                        <div className="st-choice-sub">{item.sub}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="st-group-title">{isZh ? '语言与排版' : 'Language & Typography'}</div>
                <div className="st-card">
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{dict.language}</div>
                      <div className="st-row-desc">
                        {isZh ? '切换应用界面显示语言' : 'Switch interface language'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        className={`seg-opt${locale === 'zh' ? ' active' : ''}`}
                        onClick={() => onLocaleChange('zh')}
                      >
                        简体中文
                      </button>
                      <button
                        type="button"
                        className={`seg-opt${locale === 'en' ? ' active' : ''}`}
                        onClick={() => onLocaleChange('en')}
                      >
                        English
                      </button>
                    </div>
                  </div>

                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '对话正文字号' : 'Chat font size'}</div>
                      <div className="st-row-desc">
                        {isZh ? '调整对话中的文字大小' : 'Adjust reading size for chat messages'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      {(
                        [
                          { id: 'compact', label: isZh ? '紧凑' : 'Compact' },
                          { id: 'standard', label: isZh ? '标准' : 'Standard' },
                          { id: 'relaxed', label: isZh ? '舒展' : 'Large' },
                        ] as Array<{ id: ChatFontSize; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`seg-opt${prefs.chatFontSize === opt.id ? ' active' : ''}`}
                          onClick={() => onPrefsChange({ chatFontSize: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="st-group-title">{isZh ? '微光与动效' : 'Ambience & Motion'}</div>
                <div className="st-card">
                  <label className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '首页背景动效' : 'Animated background'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '在首页显示动态光影和线条'
                          : 'Animate the light and lines on the home screen'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={prefs.homeHeroFx}
                      onChange={(e) => onPrefsChange({ homeHeroFx: e.target.checked })}
                    />
                  </label>

                  <label className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{dict.composerMotionLabel}</div>
                      <div className="st-row-desc">{dict.composerMotionDesc}</div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={prefs.composerRimGlow}
                      onChange={(e) => onPrefsChange({ composerRimGlow: e.target.checked })}
                    />
                  </label>

                  {prefs.composerRimGlow ? (
                    <div className="st-row">
                      <div className="st-row-text">
                        <div className="st-row-title">{isZh ? '动效速度' : 'Rim light speed'}</div>
                        <div className="st-row-desc">
                          {isZh ? '调整边框光晕的移动速度' : 'Adjust how slowly the rim light travels'}
                        </div>
                      </div>
                      <div className="seg-ctrl">
                        {(
                          [
                            { id: 'gentle', label: isZh ? '舒缓' : 'Gentle' },
                            { id: 'medium', label: isZh ? '适中' : 'Medium' },
                            { id: 'brisk', label: isZh ? '轻快' : 'Brisk' },
                          ] as Array<{ id: RimSpeed; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`seg-opt${prefs.rimSpeed === opt.id ? ' active' : ''}`}
                            onClick={() => onPrefsChange({ rimSpeed: opt.id })}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {activeTab === 'models' ? (
              <div className="st-pane">
                <h2 className="st-title">{isZh ? '模型与行为' : 'Models & behavior'}</h2>
                <p className="st-sub">
                  {isZh
                    ? '这些设置与本地 pi 共享，在新对话中生效。'
                    : 'These settings are shared with your local pi installation and apply to new chats.'}
                </p>

                <div className="st-group-title">{isZh ? '默认模型与思考强度' : 'Default Model & Effort'}</div>
                <div className="st-card">
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '默认模型' : 'Default model'}</div>
                      <div className="st-row-desc">
                        {isZh ? '开始新对话时使用的模型' : 'Model used for new chats'}
                      </div>
                    </div>
                    <select
                      className="st-select st-select-wide"
                      value={currentDefaultModel}
                      disabled={settingsDisabled || !globalModels.length}
                      aria-label={isZh ? '默认模型' : 'Default model'}
                      title={currentDefaultModel}
                      onChange={(e) => {
                        const model = globalModels.find((m) => modelRef(m) === e.target.value);
                        if (model) {
                          void patchPiConfig({
                            defaultProvider: model.provider,
                            defaultModel: model.id || model.name,
                          });
                        }
                      }}
                    >
                      {!currentDefaultModel ? (
                        <option value="">{globalModels.length ? dict.defaultLabel : dict.noModels}</option>
                      ) : null}
                      {settingsModelGroups.map((group) => (
                        <optgroup key={group.key} label={group.label}>
                          {group.items.map((m) => {
                            const ref = modelRef(m);
                            return (
                              <option key={ref} value={ref}>
                                {formatModelName(m.id || m.name)}{m.provider ? ` · ${m.provider}` : ''}
                              </option>
                            );
                          })}
                        </optgroup>
                      ))}
                      {currentDefaultModel &&
                      !globalModels.some((m) => modelRef(m) === currentDefaultModel) ? (
                        <option value={currentDefaultModel}>{formatModelName(currentDefaultModel)}</option>
                      ) : null}
                    </select>
                  </div>

                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '默认思考强度' : 'Default reasoning effort'}</div>
                      <div className="st-row-desc">
                        {isZh ? '仅适用于支持推理的模型' : 'Applied to reasoning-capable models'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      {thinkingLevels.map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          disabled={settingsDisabled}
                          aria-pressed={currentThinking === lvl}
                          className={`seg-opt${currentThinking === lvl ? ' active' : ''}`}
                          onClick={() => void patchPiConfig({ defaultThinkingLevel: lvl })}
                        >
                          {thinkingLabel(lvl, dict)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="st-group-title">{isZh ? '上下文与可靠性' : 'Context & Reliability'}</div>
                <div className="st-card">
                  <label className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '自动压缩上下文' : 'Auto compaction'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '接近上下文上限时，自动总结较早的消息'
                          : 'Automatically summarize older turns when approaching the context window limit'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={piConfig?.autoCompaction ?? true}
                      disabled={settingsDisabled}
                      onChange={(e) => void patchPiConfig({ autoCompaction: e.target.checked })}
                    />
                  </label>

                  <label className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '自动重试' : 'Auto retry'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '遇到限流或临时服务错误时，稍后自动重试'
                          : 'Automatically retry transient rate-limit and 5xx provider errors'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={piConfig?.autoRetry ?? true}
                      disabled={settingsDisabled}
                      onChange={(e) => void patchPiConfig({ autoRetry: e.target.checked })}
                    />
                  </label>

                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '补充指令的发送方式' : 'Steering queue mode'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '有多条补充指令时，逐条发送或一次性发送'
                          : 'Deliver queued steering messages one-by-one or all at once'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        className={`seg-opt${(piConfig?.steeringMode ?? 'one-at-a-time') === 'one-at-a-time' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ steeringMode: 'one-at-a-time' })}
                      >
                        {isZh ? '逐条' : 'One-by-one'}
                      </button>
                      <button
                        type="button"
                        className={`seg-opt${piConfig?.steeringMode === 'all' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ steeringMode: 'all' })}
                      >
                        {isZh ? '全部' : 'All'}
                      </button>
                    </div>
                  </div>

                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '排队追问的发送方式' : 'Follow-up queue mode'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '有多条追问时，逐条发送或一次性发送'
                          : 'Deliver queued follow-up messages one-by-one or all at once'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        className={`seg-opt${(piConfig?.followUpMode ?? 'one-at-a-time') === 'one-at-a-time' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ followUpMode: 'one-at-a-time' })}
                      >
                        {isZh ? '逐条' : 'One-by-one'}
                      </button>
                      <button
                        type="button"
                        className={`seg-opt${piConfig?.followUpMode === 'all' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ followUpMode: 'all' })}
                      >
                        {isZh ? '全部' : 'All'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'instructions' ? (
              <div className="st-pane">
                <h2 className="st-title">{isZh ? '全局指令 (AGENTS.md)' : 'Global Instructions (AGENTS.md)'}</h2>
                <p className="st-sub">
                  {isZh
                    ? '保存后，pi 会在新对话中加载这些偏好和项目约定。'
                    : 'After you save, pi loads these preferences and conventions in new chats.'}
                </p>

                <div className="st-card st-editor-card">
                  <div className="st-editor-head">
                    <span className="mono">{piConfig?.agentsMdPath || '~/.pi/agent/AGENTS.md'}</span>
                    <button
                      type="button"
                      className="pkg-act-btn is-install"
                      disabled={configBusy || !hasDraft || !getPi().saveGlobalInstructions}
                      onClick={() => void handleSaveInstructions()}
                    >
                      {savingInstructions ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <Save size={12} />
                      )}
                      <span>{isZh ? '保存指令' : 'Save'}</span>
                    </button>
                  </div>
                  <textarea
                    className="st-instructions-area"
                    rows={12}
                    value={instructionsDraft ?? piConfig?.globalInstructions ?? ''}
                    aria-label={isZh ? '全局指令' : 'Global instructions'}
                    disabled={savingInstructions || !piConfig}
                    onChange={(e) => setInstructionsDraft(
                      e.target.value === piConfig?.globalInstructions ? null : e.target.value,
                    )}
                    placeholder={
                      isZh
                        ? '例如：\n- 默认使用简体中文回答，代码注释清晰简洁\n- 修改代码前先说明思路，优先做最小必要改动\n- 每次改动后运行类型检查或单元测试验证'
                        : 'Example:\n- Reply concisely and explain tradeoffs clearly\n- Run typecheck/tests after code edits'
                    }
                    spellCheck={false}
                  />
                </div>
              </div>
            ) : null}

            {activeTab === 'workspaces' ? (
              <div className="st-pane">
                <h2 className="st-title">{isZh ? '项目与对话' : 'Projects & chats'}</h2>
                <p className="st-sub">
                  {isZh
                    ? `共有 ${sessionCount} 个本地对话。可在下方选择要在侧栏显示的项目。`
                    : `${sessionCount} local chat${sessionCount === 1 ? '' : 's'}. Choose which projects to show in the sidebar.`}
                </p>

                <div className="st-card">
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '本地对话存储目录' : 'Chat storage directory'}</div>
                      <div className="st-row-desc mono">{piConfig?.sessionsDir || '~/.pi/agent/sessions'}</div>
                    </div>
                    <div className="st-row-acts">
                      <button
                        type="button"
                        className="pkg-act-btn is-remove"
                        onClick={onRefreshSessions}
                      >
                        <RefreshCw size={12} />
                        <span>{isZh ? '重新扫描' : 'Rescan'}</span>
                      </button>
                      <button
                        type="button"
                        className="pkg-act-btn is-remove"
                        onClick={() => openPath(piConfig?.sessionsDir)}
                        disabled={!piConfig?.sessionsDir}
                      >
                        <FolderOpen size={12} />
                        <span>{isZh ? '打开目录' : 'Open'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="st-group-head">
                  <span className="st-group-title">{isZh ? '项目工作目录' : 'Project working directories'}</span>
                  <div className="st-row-acts">
                    {hiddenScopes.length > 0 ? (
                      <button type="button" className="scope-pop-link" onClick={onShowAllScopes}>
                        {dict.showAllWorkspaces}
                      </button>
                    ) : null}
                    <button type="button" className="pkg-act-btn is-remove" onClick={onAddWorkspace}>
                      <FolderPlus size={12} />
                      <span>{dict.newProject}</span>
                    </button>
                  </div>
                </div>

                <div className="st-card">
                  {workspaces.length === 0 ? (
                    <div className="st-row">
                      <div className="st-row-desc">{dict.noProjects}</div>
                    </div>
                  ) : (
                    workspaces.map((ws) => {
                      const isHidden = hiddenSet.has(ws.key);
                      return (
                        <div className="st-row" key={ws.key}>
                          <div className="st-row-text">
                            <div className="st-row-title">
                              {ws.label}{' '}
                              <span className="st-pill-cnt num">{ws.count}</span>
                            </div>
                            <div className="st-row-desc mono">{ws.cwd}</div>
                          </div>
                          <button
                            type="button"
                            className="pkg-act-btn is-remove"
                            onClick={() => onToggleHiddenScope(ws.key)}
                          >
                            {isHidden ? <Eye size={12} /> : <EyeOff size={12} />}
                            <span>{isHidden ? (isZh ? '显示' : 'Show') : isZh ? '隐藏' : 'Hide'}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : null}

            {activeTab === 'packages' ? (
              <div className="st-pane">
                <h2 className="st-title">{dict.packagesTitle}</h2>
                <p className="st-sub">{dict.packagesSubtitle}</p>

                <div className="st-card">
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">
                        {isZh ? '全局扩展包' : 'Global packages'}{' '}
                        <span className="st-pill-cnt num">{installedPackages?.length ?? '—'}</span>
                      </div>
                      <div className="st-row-desc">
                        {isZh
                          ? '浏览、安装、卸载或更新 pi 扩展、技能、主题与提示模板'
                          : 'Browse, install, remove, or update pi extensions, skills, themes, and prompts'}
                      </div>
                    </div>
                    <div className="st-row-acts">
                      <button
                        type="button"
                        className="pkg-act-btn is-remove"
                        disabled={updatingPkgs || !getPi().updatePackages}
                        onClick={() => void handleUpdatePackages()}
                      >
                        {updatingPkgs ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />}
                        <span>{updatingPkgs ? dict.packagesUpdating : dict.packagesUpdateAll}</span>
                      </button>
                      <button
                        type="button"
                        className="pkg-act-btn is-install"
                        onClick={() => {
                          onClose();
                          onOpenPackages();
                        }}
                      >
                        <Package size={12} />
                        <span>{isZh ? '打开扩展市场' : 'Browse packages'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'shortcuts' ? (
              <div className="st-pane">
                <h2 className="st-title">{dict.shortcuts}</h2>
                <p className="st-sub">
                  {isZh ? '查看导航快捷键和输入框操作。' : 'Keyboard navigation and composer triggers.'}
                </p>

                <div className="st-group-title">{isZh ? '导航与对话' : 'Navigation & chats'}</div>
                <div className="st-card">
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutNew}</span>
                    <kbd>Ctrl+N</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutSearch}</span>
                    <kbd>Ctrl+K</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutSidebar}</span>
                    <kbd>Ctrl+B</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutAbort}</span>
                    <kbd>Esc</kbd>
                  </div>
                </div>

                <div className="st-group-title">{isZh ? '输入框操作' : 'Composer Triggers'}</div>
                <div className="st-card">
                  <div className="st-row">
                    <span className="st-row-title">{dict.send}</span>
                    <kbd>{sendKey}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '换行' : 'New line'}</span>
                    <kbd>{prefs.sendKey === 'ctrl-enter' ? 'Enter' : 'Shift+Enter'}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.steerTitle}</span>
                    <kbd>{prefs.runningSubmit === 'steer' ? sendKey : alternateKey}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.followUpTitle}</span>
                    <kbd>{prefs.runningSubmit === 'follow-up' ? sendKey : alternateKey}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '采纳建议' : 'Accept suggested follow-up'}</span>
                    <kbd>Tab</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '打开命令与技能面板' : 'Slash commands & skills palette'}</span>
                    <kbd>/</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '搜索并引用项目文件' : 'Find and mention a project file'}</span>
                    <kbd>@</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '在已有对话中直接运行终端命令' : 'Run a shell command in an existing chat'}</span>
                    <kbd>!cmd</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '粘贴截图或图片' : 'Paste screenshot or image file'}</span>
                    <kbd>Ctrl+V</kbd>
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'runtime' ? (
              <div className="st-pane">
                <h2 className="st-title">{dict.runtime}</h2>
                <p className="st-sub">
                  {isZh
                    ? 'Safina 通过本地 pi 运行，使用你已配置的账号、模型和扩展。'
                    : 'Powered by your local pi CLI (--mode rpc), reusing your auth, models, and extensions.'}
                </p>

                <div className="st-card">
                  <div className="st-row">
                    <span className="st-row-title">{dict.piVersion}</span>
                    <span className={runtimeInfo?.piVersion ? 'v-ok mono' : 'st-row-val mono'}>
                      {runtimeInfo?.piVersion ? <span className="dot-ok" aria-hidden="true" /> : null}
                      <span>{runtimeInfo?.piVersion || dict.notDetected}</span>
                    </span>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.piBinary}</span>
                    <span className="st-row-val mono">{runtimeInfo?.piPath || dict.notDetected}</span>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.appVersion}</span>
                    <span className="st-row-val mono">{runtimeInfo?.version || dict.notDetected}</span>
                  </div>
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? 'pi 配置目录' : 'pi config directory'}</div>
                      <div className="st-row-desc mono">{piConfig?.agentDir || '~/.pi/agent'}</div>
                    </div>
                    <button
                      type="button"
                      className="pkg-act-btn is-remove"
                      onClick={() => openPath(piConfig?.agentDir)}
                      disabled={!piConfig?.agentDir}
                    >
                      <ExternalLink size={12} />
                      <span>{isZh ? '打开目录' : 'Open'}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
