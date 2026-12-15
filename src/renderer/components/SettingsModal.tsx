import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Clapperboard,
  Keyboard,
  Loader2,
  Package,
  Palette,
  RefreshCw,
  Save,
  Search,
  Sliders,
  Terminal,
  X,
} from 'lucide-react';
import type {
  InstalledPackage,
  PiConfigPatch,
  PiConfigSnapshot,
} from '@shared/types';
import { getPi } from '../api';
import type { Dict, Locale } from '../i18n';
import SafinaLogo from './SafinaLogo';
import { ImageStudioIcon } from './ImageStudioIcon';
import { thinkingDescription, thinkingLabel } from '../i18n';
import { modKey } from '../utils';
import type { Appearance, ThemeMode } from '../theme';
import type { AppPrefs, ChatFontSize, ModelMenuState, RuntimeInfo } from '../ui-types';
import { errorText, modelRef } from '../utils';
import { findModel, selectedThinking } from '../model-catalog';
import { Dropdown } from './Dropdown';
import { ModelSelect } from './ModelSelect';
import type { WorkspaceEntry } from './Sidebar';
import { VideoPreferences } from './video/VideoPreferences';
import { ImagePreferences } from './ModelSettings';
import { TextProviderSettings } from './TextProviderSettings';
import ThemeSettings from './ThemeSettings';
import { searchSettings } from './SettingsSearch';
import './SettingsModal.css';

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'models'
  | 'images'
  | 'videos'
  | 'instructions'
  | 'workspaces'
  | 'packages'
  | 'shortcuts'
  | 'runtime';

type SettingsModalProps = {
  open: boolean;
  initialTab?: SettingsTab;
  themeMode: ThemeMode;
  appearance: Appearance;
  locale: Locale;
  prefs: AppPrefs;
  runtimeInfo: RuntimeInfo | null;
  globalModels: ModelMenuState;
  onLoadModels(): void;
  videoSettings?: boolean;
  imageProvider?: 'openai' | 'ark';
  onHistory(action: 'restore' | 'clear'): Promise<boolean>;
  onCredentialsChanged(): void;
  workspaces: WorkspaceEntry[];
  hiddenScopes: string[];
  sessionCount: number;
  dict: Dict;
  onThemeChange(mode: ThemeMode): void;
  onAppearanceChange(next: Appearance): void;
  onLocaleChange(locale: Locale): void;
  onPrefsChange(patch: Partial<AppPrefs>): void;
  onDefaultModelChange?(ref: string): void;
  onDefaultThinkingChange?(level?: string): void;
  onToggleHiddenScope(key: string): void;
  onShowAllScopes(): void;
  onAddWorkspace(): void;
  onRefreshSessions(): Promise<boolean>;
  onOpenPackages(): void;
  onClose(): void;
};

function defaultModelRef(config: PiConfigSnapshot | null): string {
  const id = config?.defaultModel;
  if (!id) return '';
  return modelRef({ provider: config.defaultProvider ?? '', id, name: id });
}

export default function SettingsModal({
  open,
  initialTab,
  themeMode,
  appearance,
  locale,
  prefs,
  runtimeInfo,
  globalModels,
  onLoadModels,
  imageProvider,
  videoSettings,
  onHistory,
  onCredentialsChanged,
  workspaces,
  hiddenScopes,
  sessionCount,
  dict,
  onThemeChange,
  onAppearanceChange,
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
  const backdrop = useRef<HTMLDivElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [target, setTarget] = useState<string>();
  const [deepLinkImage, setDeepLinkImage] = useState<'openai' | 'ark'>();
  const [query, setQuery] = useState('');
  const [piConfig, setPiConfig] = useState<PiConfigSnapshot | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configRevision, setConfigRevision] = useState(0);
  const [savingConfig, setSavingConfig] = useState(false);
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null);
  const [savingInstructions, setSavingInstructions] = useState(false);
  const [installedPackages, setInstalledPackages] = useState<InstalledPackage[] | null>(null);
  const [updatingPkgs, setUpdatingPkgs] = useState(false);
  const [packageError, setPackageError] = useState(false);
  const [packageRevision, setPackageRevision] = useState(0);
  const [statusNote, setStatusNote] = useState<{ message: string; error: boolean } | null>(null);

  const showToast = useCallback((message: string, error = false) => {
    setStatusNote({ message, error });
  }, []);

  useLayoutEffect(() => {
    if (!open || !backdrop.current) return;
    const previous = document.activeElement;
    // Keep the conversation mounted without exposing its shortcuts, controls or iframes to Tab.
    const background = Array.from(backdrop.current.parentElement?.children ?? [])
      .filter((node): node is HTMLElement => node instanceof HTMLElement && !node.inert && !node.matches('.modal-backdrop'));
    background.forEach((node) => { node.inert = true; });
    backdrop.current.querySelector<HTMLInputElement>('.st-search input')?.focus();
    return () => {
      background.forEach((node) => { node.inert = false; });
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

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

  useLayoutEffect(() => {
    if (!open) return;
    if (initialTab) {
      setQuery('');
      setTarget(undefined);
      setActiveTab(initialTab);
      return;
    }
    if (imageProvider || videoSettings) {
      setQuery('');
      setActiveTab(videoSettings ? 'videos' : 'images');
    }
  }, [open, imageProvider, videoSettings, initialTab]);

  // A studio deep link opens the provider dialog once, not on every tab switch.
  useLayoutEffect(() => {
    if (!open) { setDeepLinkImage(undefined); return; }
    if (imageProvider) setDeepLinkImage(imageProvider);
  }, [open, imageProvider]);

  // Loading packages can spawn pi. Defer it until needed and never reset an unsaved draft.
  useEffect(() => {
    if (!open || activeTab !== 'packages' || updatingPkgs) return;
    let cancelled = false;
    setInstalledPackages(null);
    setPackageError(false);
    const list = getPi().listInstalledPackages;
    if (!list) { setPackageError(true); return; }
    void list().then(
      (pkgs) => { if (!cancelled) setInstalledPackages(pkgs.filter((p) => p.scope === 'user')); },
      () => { if (!cancelled) setPackageError(true); },
    );
    return () => { cancelled = true; };
  }, [open, activeTab, updatingPkgs, packageRevision]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        const input = backdrop.current?.querySelector<HTMLInputElement>('.st-search input');
        input?.focus();
        input?.select();
        return;
      }
      if (event.key === 'Escape' && !document.querySelector('.modal-tree, .modal-ext-ui, .img-lightbox, .model-provider-modal')) {
        event.preventDefault();
        event.stopPropagation();
        if (query) setQuery('');
        else onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, query]);

  const refreshLocalChats = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const ok = await onRefreshSessions();
      if (ok) showToast(isZh ? '已刷新本地对话' : 'Local chats refreshed');
      else showToast(isZh ? '无法刷新本地对话，请重试' : 'Could not refresh local chats. Please retry.', true);
    } catch (error) {
      showToast(errorText(error), true);
    } finally {
      setRefreshing(false);
    }
  };

  const patchPiConfig = async (patch: PiConfigPatch) => {
    const api = getPi();
    if (!api.updatePiConfig || !piConfig || savingConfig || savingInstructions) return;
    setSavingConfig(true);
    try {
      const next = await api.updatePiConfig(patch);
      setPiConfig(next);
      if (patch.defaultModel !== undefined) onDefaultModelChange?.(defaultModelRef(next));
      if (patch.defaultModel !== undefined || patch.defaultThinkingLevel !== undefined) {
        onDefaultThinkingChange?.(next.defaultThinkingLevel);
      }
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
      setInstructionsDraft(current => current === instructionsDraft ? null : current);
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
    Array<{ id: SettingsTab; group: string; label: string; keywords: string; icon: typeof Sliders }>
  >(
    () => [
      {
        id: 'general',
        group: isZh ? '应用' : 'Application',
        label: isZh ? '通用' : 'General',
        keywords: 'general send enter ctrl editor vscode cursor notify prewarm 通用 发送 快捷键 补充指令 排队追问 编辑器 通知 预热',
        icon: Sliders,
      },
      {
        id: 'appearance',
        group: isZh ? '应用' : 'Application',
        label: isZh ? '外观' : 'Appearance',
        keywords: 'appearance theme accent colors dark light language font size motion glow 外观 主题 颜色 配色 强调色 前景 背景 字体 深色 浅色 语言 字号 动效 流光',
        icon: Palette,
      },
      {
        id: 'shortcuts',
        group: isZh ? '应用' : 'Application',
        label: dict.shortcuts,
        keywords: 'shortcuts hotkeys slash file bash tab keyboard 快捷键 命令行',
        icon: Keyboard,
      },
      {
        id: 'models',
        group: isZh ? '模型与扩展' : 'Models & extensions',
        label: isZh ? '文本模型' : 'Text models',
        keywords: '文本 API 密钥 key models thinking slider default compact retry steering followup 模型 推理 思考 压缩 重试 补充指令 排队追问',
        icon: Cpu,
      },
      {
        id: 'images',
        group: isZh ? '模型与扩展' : 'Models & extensions',
        label: isZh ? '图像模型' : 'Image models',
        keywords: 'images api keys budget history providers 图像创作 图片模型 密钥 费用 预算 历史 火山方舟 OpenAI',
        icon: ImageStudioIcon,
      },
      {
        id: 'videos',
        group: isZh ? '模型与扩展' : 'Models & extensions',
        label: isZh ? '视频模型' : 'Video models',
        keywords: '视频创作 视频生成 首帧 视频模型 video seedance wan minimax',
        icon: Clapperboard,
      },
      {
        id: 'instructions',
        group: isZh ? '模型与扩展' : 'Models & extensions',
        label: isZh ? '全局指令' : 'Instructions',
        keywords: 'instructions agents.md system prompt rules 全局指令 提示词 规则',
        icon: FileText,
      },
      {
        id: 'packages',
        group: isZh ? '模型与扩展' : 'Models & extensions',
        label: dict.packages,
        keywords: 'packages extensions skills themes prompts 扩展 市场 插件 技能',
        icon: Package,
      },
      {
        id: 'workspaces',
        group: isZh ? '本地数据与系统' : 'Local data & system',
        label: isZh ? '项目与对话' : 'Projects & chats',
        keywords: 'projects folders chats storage rescan refresh local chats sessions 工作目录 项目 刷新本地对话 刷新本地会话 存储 扫描',
        icon: Folder,
      },
      {
        id: 'runtime',
        group: isZh ? '本地数据与系统' : 'Local data & system',
        label: dict.runtime,
        keywords: 'runtime pi cli version binary path about 运行时 版本 路径 关于',
        icon: Terminal,
      },
    ],
    [isZh, dict.packages, dict.shortcuts, dict.runtime],
  );

  const filteredNav = useMemo(() => searchSettings(navItems, query, isZh), [navItems, query, isZh]);
  const current = filteredNav.find(item => item.id === activeTab && item.anchor === target)
    ?? filteredNav.find(item => item.id === activeTab) ?? filteredNav[0];
  const panelLabel = current ? 'st-tab-' + current.id + (current.anchor ? '-' + current.anchor : '') : undefined;

  useLayoutEffect(() => {
    if (!open || !current) return;
    if (current.id !== activeTab) { setActiveTab(current.id); return; }
    if (!current.anchor) return;
    const row = backdrop.current?.querySelector<HTMLElement>('[data-setting="' + current.anchor + '"]');
    if (!row) return;
    row.dataset.match = 'true';
    row.scrollIntoView({ block: 'nearest' });
    return () => { delete row.dataset.match; };
  }, [open, current, activeTab]);

  if (!open) return null;

  const hiddenSet = new Set(hiddenScopes);
  const currentDefaultModel = defaultModelRef(piConfig);
  const currentThinking = piConfig?.defaultThinkingLevel ?? '';
  const selectedDefault = findModel(globalModels.items, currentDefaultModel);
  const thinkingLevels = selectedDefault?.thinkingLevels ?? [];
  const fixedThinking = thinkingLevels.length === 1 ? thinkingLevels[0] : undefined;
  const modelWarning = globalModels.status === 'error' || globalModels.status === 'unavailable'
    ? (isZh ? '暂时无法读取模型列表' : 'Could not load the model list')
    : globalModels.status === 'ready' && !globalModels.items.length
      ? (isZh ? '暂无可用模型，请检查供应商密钥' : 'No models available. Check your provider credentials.')
      : globalModels.status === 'ready' && currentDefaultModel && !selectedDefault
        ? (isZh ? '已保存的模型当前不可用' : 'Saved model unavailable')
        : '';
  const configBusy = !piConfig || savingConfig || savingInstructions;
  const settingsDisabled = configBusy || !getPi().updatePiConfig;
  const hasDraft = instructionsDraft !== null && instructionsDraft !== piConfig?.globalInstructions;
  const sendKey = prefs.sendKey === 'ctrl-enter' ? modKey('Enter') : 'Enter';
  const alternateKey = prefs.sendKey === 'ctrl-enter' ? modKey('Alt+Enter') : 'Alt+Enter';

  return (
    <div ref={backdrop} className="modal-backdrop st-window" role="presentation">
      <div
        className="modal modal-settings"
        role="dialog"
        aria-modal="true"
        aria-label={dict.settingsTitle}
      >
        {/* Left Navigation Column */}
        <aside className="st-nav">
          <div className="st-nav-top">
            <button type="button" className="st-close" onClick={onClose} title="Esc">
              <ArrowLeft size={16} />
              {isZh ? '返回应用' : 'Back to app'}
            </button>
          </div>
          <div className="st-search">
            <Search size={15} />
            <input
              type="text"
              value={query}
              aria-label={isZh ? '搜索设置' : 'Search settings'}
              onChange={(e) => { setTarget(undefined); setQuery(e.target.value); }}
              aria-keyshortcuts="Control+F Meta+F"
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                if (event.key === 'Escape' && query) {
                  event.preventDefault();
                  setQuery('');
                } else if (event.key === 'Enter' && current?.anchor) {
                  event.preventDefault();
                  const hit = backdrop.current?.querySelector<HTMLElement>('[data-match]');
                  const control = hit?.querySelector<HTMLElement>('textarea:not(:disabled),input:not(:disabled):not([type=color])')
                    ?? hit?.querySelector<HTMLButtonElement>('button[aria-pressed=true]:enabled')
                    ?? hit?.querySelector<HTMLButtonElement>('button:enabled');
                  (control ?? backdrop.current?.querySelector<HTMLElement>('.st-nav-item.active'))?.focus();
                } else if (event.key === 'ArrowDown' || event.key === 'Enter') {
                  event.preventDefault();
                  backdrop.current?.querySelector<HTMLButtonElement>('.st-nav-item.active')?.focus();
                }
              }}
              placeholder={isZh ? '搜索设置…' : 'Search settings…'}
              spellCheck={false}
            />
            {!query && <kbd aria-hidden="true">{runtimeInfo?.platform === 'darwin' ? '⌘F' : 'Ctrl F'}</kbd>}
            {query ? (
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => {
                  setQuery('');
                  backdrop.current?.querySelector<HTMLInputElement>('.st-search input')?.focus();
                }}
                aria-label={dict.clearSearch}
              >
                <X size={11.5} />
              </button>
            ) : null}
          </div>

          <div
            className="st-nav-list" role="tablist" aria-orientation="vertical" aria-label={dict.settingsTitle}
            onKeyDown={(event) => {
              if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
              const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]'));
              const index = tabs.findIndex((tab) => tab === document.activeElement);
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                : (index + (event.key === 'ArrowUp' ? -1 : 1) + tabs.length) % tabs.length;
              event.preventDefault();
              tabs[next]?.focus();
              tabs[next]?.click();
            }}
          >
            {filteredNav.length === 0 ? (
              <div className="menu-empty">{isZh ? '没有匹配的设置' : 'No matching settings'}</div>
            ) : null}
            {filteredNav.map((item, index) => {
              const Icon = item.icon;
              const active = current === item;
              const tabId = 'st-tab-' + item.id + (item.anchor ? '-' + item.anchor : '');
              return (
                <Fragment key={tabId}>
                  {filteredNav[index - 1]?.group !== item.group && (
                    <div className="st-nav-heading" role="presentation">{item.group}</div>
                  )}
                  <button
                    type="button"
                    id={tabId}
                    role="tab"
                    aria-selected={active}
                    aria-controls="st-panel"
                    tabIndex={active ? 0 : -1}
                    className={`st-nav-item${active ? ' active' : ''}`}
                    onClick={() => {
                      if (active) backdrop.current?.querySelector('[data-match]')?.scrollIntoView({ block: 'nearest' });
                      setTarget(item.anchor);
                      setActiveTab(item.id);
                    }}
                  >
                    <Icon size={16} />
                    <span>{item.label}</span>
                    {item.id === 'instructions' && hasDraft && <i className="st-draft-dot" title={isZh ? '未保存' : 'Unsaved'} />}
                  </button>
                </Fragment>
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
          <div className="st-drag-area" aria-hidden="true" />

          {statusNote ? (
            <div
              className="st-toast"
              role={statusNote.error ? 'alert' : 'status'}
              style={{ color: statusNote.error ? 'var(--err)' : undefined, overflowWrap: 'anywhere', maxWidth: '80%' }}
            >
              {statusNote.message}
            </div>
          ) : null}

          {!filteredNav.length && (
            <div className="st-no-results">
              <Search size={22} />
              <span>{isZh ? '换个关键词试试' : 'Try a different search'}</span>
              <button type="button" className="tb-btn" onClick={() => setQuery('')}>{dict.clearSearch}</button>
            </div>
          )}
          <div className="st-scroll" key={activeTab} id="st-panel" role="tabpanel" hidden={!filteredNav.length}
            aria-labelledby={panelLabel}>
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

                <div className="st-group-title">{isZh ? '发送消息' : 'Sending messages'}</div>
                <div className="st-card">
                  <div data-setting="send" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '发送快捷键' : 'Send message'}</div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        aria-pressed={prefs.sendKey === 'enter'}
                        className={`seg-opt${prefs.sendKey === 'enter' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ sendKey: 'enter' })}
                      >
                        Enter
                      </button>
                      <button
                        type="button"
                        aria-pressed={prefs.sendKey === 'ctrl-enter'}
                        className={`seg-opt${prefs.sendKey === 'ctrl-enter' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ sendKey: 'ctrl-enter' })}
                      >
                        {modKey('Enter')}
                      </button>
                    </div>
                  </div>

                  <div data-setting="running" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">
                        {isZh ? '回复期间的发送方式' : 'Default action while running'}
                      </div>
                      <div className="st-row-desc">
                        {isZh
                          ? '按住 Alt 发送可临时切换。'
                          : 'Hold Alt while sending to use the other action.'}
                      </div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        aria-pressed={prefs.runningSubmit === 'steer'}
                        className={`seg-opt${prefs.runningSubmit === 'steer' ? ' active' : ''}`}
                        onClick={() => onPrefsChange({ runningSubmit: 'steer' })}
                      >
                        {dict.steer}
                      </button>
                      <button
                        type="button"
                        aria-pressed={prefs.runningSubmit === 'follow-up'}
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
                  <div data-setting="editor" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '外部代码编辑器' : 'Code editor'}</div>
                    </div>
                    <Dropdown
                      className="st-select" name="editor" label={isZh ? '外部代码编辑器' : 'Code editor'}
                      value={prefs.editorCmd} onChange={editorCmd => onPrefsChange({ editorCmd })}
                      align="right" options={[
                        { value: 'code', label: 'VS Code', title: 'code' },
                        { value: 'cursor', label: 'Cursor', title: 'cursor' },
                        { value: 'windsurf', label: 'Windsurf', title: 'windsurf' },
                        { value: 'trae', label: 'Trae', title: 'trae' },
                        { value: 'zed', label: 'Zed', title: 'zed' },
                      ]}
                    />
                  </div>

                  <label data-setting="prewarm" className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '提前启动 pi' : 'Start pi in advance'}</div>
                      <div className="st-row-desc">
                        {isZh
                          ? '选择项目时启动，缩短首次回复的等待时间。'
                          : 'Start when you select a project for a faster first reply.'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={prefs.prewarmEnabled}
                      onChange={(e) => onPrefsChange({ prewarmEnabled: e.target.checked })}
                    />
                  </label>

                  <label data-setting="notify" className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{dict.desktopNotifyLabel}</div>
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
                <h2 className="st-title">{isZh ? '外观' : 'Appearance'}</h2>


                <ThemeSettings
                  locale={locale} dict={dict} themeMode={themeMode} appearance={appearance}
                  onThemeChange={onThemeChange} onAppearanceChange={onAppearanceChange}
                />

                <div className="st-group-title">{isZh ? '语言与排版' : 'Language & Typography'}</div>
                <div className="st-card">
                  <div data-setting="language" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{dict.language}</div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        aria-pressed={locale === 'zh'}
                        className={`seg-opt${locale === 'zh' ? ' active' : ''}`}
                        onClick={() => onLocaleChange('zh')}
                      >
                        简体中文
                      </button>
                      <button
                        type="button"
                        aria-pressed={locale === 'en'}
                        className={`seg-opt${locale === 'en' ? ' active' : ''}`}
                        onClick={() => onLocaleChange('en')}
                      >
                        English
                      </button>
                    </div>
                  </div>

                  <div data-setting="size" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '对话正文字号' : 'Chat font size'}</div>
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
                          aria-pressed={prefs.chatFontSize === opt.id}
                          className={`seg-opt${prefs.chatFontSize === opt.id ? ' active' : ''}`}
                          onClick={() => onPrefsChange({ chatFontSize: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'videos' && <VideoPreferences zh={isZh} toast={showToast} />}

            {activeTab === 'images' && (
              <ImagePreferences zh={isZh} initialProvider={deepLinkImage}
                onInitialProviderConsumed={() => setDeepLinkImage(undefined)}
                onHistory={onHistory} toast={showToast} />
            )}

            {activeTab === 'models' ? (
              <div className="st-pane">
                <TextProviderSettings
                  zh={isZh}
                  toast={showToast}
                  onChange={onCredentialsChanged}
                  models={globalModels.items}
                  preferred={selectedDefault?.provider}
                />

                <div className="st-group-title">{isZh ? '新对话' : 'New chats'}</div>
                <div className="st-card">
                  <div data-setting="model" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '默认模型' : 'Default model'}</div>
                      {modelWarning && (
                        <div role="status" className="st-row-desc st-model-warning">
                          {modelWarning}
                          <button type="button" onClick={onLoadModels}>{dict.retryLoad}</button>
                        </div>
                      )}
                    </div>
                    <ModelSelect
                      className="st-select st-select-wide" name="defaultModel" dict={dict}
                      label={isZh ? '默认模型' : 'Default model'}
                      value={currentDefaultModel} models={globalModels.items}
                      loading={globalModels.status === 'loading'} error={globalModels.message}
                      disabled={settingsDisabled} onOpen={onLoadModels}
                      onChange={next => {
                        const model = findModel(globalModels.items, next);
                        if (!model) return;
                        // Preserve a compatible level, including adapters with a binary switch.
                        const nextThinking = selectedThinking(model, currentThinking) ?? '';
                        void patchPiConfig({
                          defaultProvider: model.provider,
                          defaultModel: model.id || model.name,
                          ...(nextThinking !== currentThinking ? { defaultThinkingLevel: nextThinking } : {}),
                        });
                      }}
                    />
                  </div>

                  <div data-setting="thinking" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '默认思考强度' : 'Default reasoning effort'}</div>
                    </div>
                    <Dropdown
                      className="st-select" name="defaultThinking" align="right"
                      label={isZh ? '默认思考强度' : 'Default reasoning effort'}
                      value={fixedThinking ?? selectedThinking(selectedDefault, currentThinking) ?? ''}
                      disabled={settingsDisabled || thinkingLevels.length < 2}
                      options={[
                        { value: '', label: dict.defaultLabel },
                        ...thinkingLevels.map(value => ({
                          value, label: thinkingLabel(value, dict, selectedDefault), title: thinkingDescription(value, dict, selectedDefault),
                        })),
                      ]}
                      onChange={defaultThinkingLevel => void patchPiConfig({ defaultThinkingLevel })}
                    />
                  </div>
                </div>

                <div className="st-group-title">{isZh ? '上下文与可靠性' : 'Context & Reliability'}</div>
                <div className="st-card">
                  <label data-setting="compact" className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '自动压缩上下文' : 'Auto compaction'}</div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={piConfig?.autoCompaction ?? true}
                      disabled={settingsDisabled}
                      onChange={(e) => void patchPiConfig({ autoCompaction: e.target.checked })}
                    />
                  </label>

                  <label data-setting="retry" className="st-row is-clickable">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '自动重试' : 'Auto retry'}</div>
                    </div>
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={piConfig?.autoRetry ?? true}
                      disabled={settingsDisabled}
                      onChange={(e) => void patchPiConfig({ autoRetry: e.target.checked })}
                    />
                  </label>

                  <div data-setting="steer" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '补充指令的发送方式' : 'Steering queue mode'}</div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        aria-pressed={(piConfig?.steeringMode ?? 'one-at-a-time') === 'one-at-a-time'}
                        className={`seg-opt${(piConfig?.steeringMode ?? 'one-at-a-time') === 'one-at-a-time' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ steeringMode: 'one-at-a-time' })}
                      >
                        {isZh ? '逐条' : 'One-by-one'}
                      </button>
                      <button
                        type="button"
                        aria-pressed={piConfig?.steeringMode === 'all'}
                        className={`seg-opt${piConfig?.steeringMode === 'all' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ steeringMode: 'all' })}
                      >
                        {isZh ? '全部' : 'All'}
                      </button>
                    </div>
                  </div>

                  <div data-setting="follow" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '排队追问的发送方式' : 'Follow-up queue mode'}</div>
                    </div>
                    <div className="seg-ctrl">
                      <button
                        type="button"
                        aria-pressed={(piConfig?.followUpMode ?? 'one-at-a-time') === 'one-at-a-time'}
                        className={`seg-opt${(piConfig?.followUpMode ?? 'one-at-a-time') === 'one-at-a-time' ? ' active' : ''}`}
                        disabled={settingsDisabled}
                        onClick={() => void patchPiConfig({ followUpMode: 'one-at-a-time' })}
                      >
                        {isZh ? '逐条' : 'One-by-one'}
                      </button>
                      <button
                        type="button"
                        aria-pressed={piConfig?.followUpMode === 'all'}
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
                <h2 className="st-title">{isZh ? '全局指令' : 'Global instructions'}</h2>
                <p className="st-sub">
                  {isZh ? '保存后对所有新对话生效。' : 'Applies to every new chat once saved.'}
                </p>

                <div data-setting="instructions" className="st-card st-editor-card">
                  <div className="st-editor-head">
                    <span className="mono">{piConfig?.agentsMdPath || '~/.pi/agent/AGENTS.md'}</span>
                    {hasDraft && !savingInstructions && (
                      <button type="button" className="st-discard" onClick={() => setInstructionsDraft(null)}>
                        {isZh ? '还原' : 'Revert'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="pkg-act-btn is-install"
                      aria-keyshortcuts="Control+S Meta+S"
                      title={runtimeInfo?.platform === 'darwin' ? '⌘S' : 'Ctrl+S'}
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
                    onKeyDown={event => {
                      if (event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (hasDraft) void handleSaveInstructions();
                    }}
                    onChange={(e) => setInstructionsDraft(
                      e.target.value === piConfig?.globalInstructions ? null : e.target.value,
                    )}
                    placeholder={isZh ? '写下你的回复偏好、编码规范或工作习惯…' : 'Add response preferences, coding conventions or work habits…'}
                    spellCheck={false}
                  />
                </div>
              </div>
            ) : null}

            {activeTab === 'workspaces' ? (
              <div className="st-pane">
                <h2 className="st-title">{isZh ? '项目与对话' : 'Projects & chats'}</h2>

                <p className="st-sub">{isZh ? `${sessionCount} 个本地对话` : `${sessionCount} local chats`}</p>

                <div className="st-card">
                  <div data-setting="chats" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '项目对话存储目录' : 'Project chat storage directory'}</div>
                      <div className="st-row-desc mono">{piConfig?.sessionsDir || '~/.pi/agent/sessions'}</div>
                    </div>
                    <div className="st-row-acts">
                      <button
                        type="button"
                        className="pkg-act-btn is-install st-refresh"
                        onClick={() => void refreshLocalChats()}
                        disabled={refreshing}
                      >
                        <RefreshCw size={14} className={refreshing ? 'spin' : undefined} />
                        <span>{dict.refreshSessions}</span>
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
                  <div className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">{isZh ? '默认工作区对话目录' : 'Default workspace chat directory'}</div>
                      <div className="st-row-desc mono">{`${runtimeInfo?.defaultWorkspaceDir || 'Documents'}/YYYY-MM-DD`}</div>
                    </div>
                    <div className="st-row-acts">
                      <button
                        type="button"
                        className="pkg-act-btn is-remove"
                        onClick={() => openPath(runtimeInfo?.defaultWorkspaceDir)}
                        disabled={!runtimeInfo?.defaultWorkspaceDir}
                      >
                        <FolderOpen size={12} />
                        <span>{isZh ? '打开目录' : 'Open'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="st-group-head" data-setting="projects">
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

                <div className="st-card">
                  <div data-setting="packages" className="st-row">
                    <div className="st-row-text">
                      <div className="st-row-title">
                        {isZh ? '全局扩展包' : 'Global packages'}{' '}
                        <span className="st-pill-cnt num">{installedPackages?.length ?? '—'}</span>
                      </div>
                      {packageError && <div className="st-row-desc st-model-warning" role="alert">
                        {isZh ? '无法读取扩展包列表' : 'Could not load packages'}
                        <button type="button" onClick={() => setPackageRevision(n => n + 1)}>{dict.retryLoad}</button>
                      </div>}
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

                <div className="st-group-title">{isZh ? '导航与对话' : 'Navigation & chats'}</div>
                <div className="st-card" data-setting="navigation">
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutNew}</span>
                    <kbd>{modKey('N')}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutSearch}</span>
                    <kbd>{modKey('K')}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutSidebar}</span>
                    <kbd>{modKey('B')}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '打开设置' : 'Open settings'}</span>
                    <kbd>{modKey(',')}</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{dict.shortcutAbort}</span>
                    <kbd>Esc</kbd>
                  </div>
                </div>

                <div className="st-group-title">{isZh ? '输入框操作' : 'Composer shortcuts'}</div>
                <div className="st-card" data-setting="composer">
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
                    <span className="st-row-title">{isZh ? '在已有对话中直接运行终端命令' : 'Run a shell command in an existing chat'}</span>
                    <kbd>!cmd</kbd>
                  </div>
                  <div className="st-row">
                    <span className="st-row-title">{isZh ? '粘贴截图或图片' : 'Paste screenshot or image file'}</span>
                    <kbd>{modKey('V')}</kbd>
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'runtime' ? (
              <div className="st-pane">
                <h2 className="st-title">{dict.runtime}</h2>

                <div className="st-card">
                  <div data-setting="pi-source" className="st-row">
                    <span className="st-row-title">{dict.piSource}</span>
                    <span className="st-row-val">
                      {runtimeInfo?.piSource === 'bundled'
                        ? dict.piSourceBundled
                        : runtimeInfo?.piSource === 'pi-bin'
                          ? dict.piSourcePiBin
                          : runtimeInfo?.piSource === 'local' || runtimeInfo?.piPath
                            ? dict.piSourceLocal
                            : dict.notDetected}
                    </span>
                  </div>
                  <div data-setting="pi-version" className="st-row">
                    <span className="st-row-title">{dict.piVersion}</span>
                    <span className={runtimeInfo?.piVersion ? 'v-ok mono' : 'st-row-val mono'}>
                      {runtimeInfo?.piVersion ? <span className="dot-ok" aria-hidden="true" /> : null}
                      <span>{runtimeInfo?.piVersion || dict.notDetected}</span>
                    </span>
                  </div>
                  <div data-setting="binary" className="st-row">
                    <span className="st-row-title">{dict.piBinary}</span>
                    <span className="st-row-val mono">{runtimeInfo?.piPath || dict.notDetected}</span>
                  </div>
                  <div data-setting="version" className="st-row">
                    <span className="st-row-title">{dict.appVersion}</span>
                    <span className="st-row-val mono">{runtimeInfo?.version || dict.notDetected}</span>
                  </div>
                  <div data-setting="agent" className="st-row">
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
