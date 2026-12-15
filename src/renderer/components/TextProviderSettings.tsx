import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react';
import type {
  CustomProviderApi,
  CustomProviderInput,
  CustomProviderModel,
  PiModelInfo,
  TextProviderCatalog,
  TextProviderEntry,
} from '@shared/types';
import { getPi } from '../api';
import { Dropdown } from './Dropdown';
import { ProviderLogo } from './ProviderLogo';
import './ModelSettings.css';

type Props = {
  zh: boolean;
  toast(message: string, error?: boolean): void;
  onChange(): void;
  models: PiModelInfo[];
  preferred?: string;
};

type DialogInit = { mode: 'add' } | { mode: 'edit'; provider: TextProviderEntry };

const API_OPTIONS: Array<{ value: CustomProviderApi; label: string }> = [
  { value: 'openai-completions', label: 'OpenAI Chat Completions' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
  { value: 'anthropic-messages', label: 'Anthropic Messages' },
  { value: 'google-generative-ai', label: 'Google Generative AI' },
];

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,47}$/;

type ModelDraft = {
  key: string;
  id: string;
  name: string;
  reasoning: boolean;
  vision: boolean;
  contextWindow: string;
  maxTokens: string;
};

function nextCustomId(providers: TextProviderEntry[]): string {
  const used = new Set(providers.map((provider) => provider.id));
  for (let index = 1; index < 10_000; index += 1) {
    const id = `custom-${index}`;
    if (!used.has(id)) return id;
  }
  return `custom-${Date.now()}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function authBadge(provider: TextProviderEntry): string | undefined {
  if (!provider.oauth) return undefined;
  return provider.id === 'github-copilot' ? 'Copilot' : 'OAuth';
}

export function TextProviderSettings({ zh, toast, onChange, models, preferred }: Props) {
  const [catalog, setCatalog] = useState<TextProviderCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('');
  const [dialog, setDialog] = useState<DialogInit | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const api = getPi();
    if (typeof api.textProviders !== 'function') {
      setLoading(false);
      setError(zh ? '无法读取 pi 的提供商目录' : 'Could not read the pi provider catalog');
      return () => { alive = false; };
    }
    void api.textProviders().then(
      (next) => {
        if (!alive) return;
        setCatalog(next);
        setLoading(false);
      },
      (reason) => {
        if (!alive) return;
        setError(errorText(reason));
        setLoading(false);
      },
    );
    return () => { alive = false; };
  }, [revision, zh]);

  const providers = catalog?.providers ?? [];
  const builtins = useMemo(() => providers.filter((provider) => provider.kind === 'builtin'), [providers]);
  const liveCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const model of models) counts.set(model.provider, (counts.get(model.provider) ?? 0) + 1);
    return counts;
  }, [models]);
  const usable = useCallback(
    (provider: TextProviderEntry) =>
      provider.keyState === 'stored' || provider.keyState === 'environment' || liveCounts.has(provider.id),
    [liveCounts],
  );
  const isConfigured = useCallback(
    (provider: TextProviderEntry) =>
      provider.kind === 'custom' || usable(provider) || preferred === provider.id,
    [usable, preferred],
  );
  const configured = useMemo(
    () => providers.filter(isConfigured),
    [providers, isConfigured],
  );
  const unmodified = useMemo(
    () => builtins.filter((provider) => !isConfigured(provider)),
    [builtins, isConfigured],
  );
  const filteredConfigured = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return configured;
    return configured.filter((provider) =>
      `${provider.name} ${provider.id} ${provider.envVars.join(' ')}`.toLowerCase().includes(query));
  }, [configured, filter]);
  const filteredBuiltins = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return unmodified;
    return unmodified.filter((provider) =>
      `${provider.name} ${provider.id} ${provider.envVars.join(' ')}`.toLowerCase().includes(query));
  }, [unmodified, filter]);

  const handleChanged = useCallback(() => {
    setRevision((value) => value + 1);
    onChange();
  }, [onChange]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const api = getPi();
      const synced = typeof api.syncTokenPlanModels === 'function'
        ? await api.syncTokenPlanModels()
        : false;
      setRevision((value) => value + 1);
      onChange();
      toast(
        synced
          ? (zh ? '已同步最新模型列表' : 'Synced latest models')
          : (zh ? '模型列表已是最新' : 'Model list is up to date'),
      );
    } catch (reason) {
      toast(errorText(reason), true);
    } finally {
      setRefreshing(false);
    }
  }, [onChange, refreshing, toast, zh]);

  return (
    <section className="mp-pane" data-setting="provider">
      <div className="mp-header">
        <div className="mp-header-text">
          <h2 className="st-title">{zh ? '文本模型' : 'Text models'}</h2>
          <p className="mp-lead">
            {zh
              ? '填入各提供商的 API 密钥即可使用其模型。提供商目录、鉴权方式与模型均来自本机 pi。'
              : 'Add an API key to use a provider’s models. Providers, auth methods and models come from the local pi installation.'}
          </p>
        </div>
        <div className="mp-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="pkg-act-btn is-install st-refresh"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            title={zh ? '刷新模型列表' : 'Refresh model list'}
            aria-label={zh ? '刷新模型列表' : 'Refresh model list'}
          >
            <RefreshCw size={13} className={refreshing ? 'mp-spin' : undefined} />
            {zh ? '刷新' : 'Refresh'}
          </button>
          <label className="mp-search">
            <Search size={14} />
            <input
              type="text"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={zh ? '搜索模型提供商...' : 'Search model providers...'}
              aria-label={zh ? '搜索模型提供商' : 'Search model providers'}
            />
          </label>
        </div>
      </div>

      {error ? (
        <div className="mp-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setRevision((value) => value + 1)}>
            <RefreshCw size={13} />
            {zh ? '重试' : 'Retry'}
          </button>
        </div>
      ) : null}
      {catalog?.error ? (
        <div className="mp-warning" role="status">
          {zh ? `未能读取完整 pi 提供商目录，已显示基础列表（${catalog.error}）` : `Could not read the full pi provider catalog (${catalog.error})`}
        </div>
      ) : null}

      {loading && !catalog ? (
        <div className="mp-loading">
          <Loader2 size={15} className="mp-spin" />
          <span>{zh ? '正在读取 pi 提供商目录…' : 'Reading pi provider catalog…'}</span>
        </div>
      ) : (
        <>
          <div className="mp-section-head">
            <div className="st-group-title">
              {zh ? `已配置 (${filteredConfigured.length})` : `Configured (${filteredConfigured.length})`}
            </div>
          </div>
          <div className="mp-configured">
            {filteredConfigured.length === 0 ? (
              <div className="mp-empty">
                {configured.length === 0
                  ? (zh ? '还没有配置的提供商。' : 'No providers configured yet.')
                  : (zh ? '没有匹配的已配置提供商。' : 'No matching configured providers.')}
              </div>
            ) : filteredConfigured.map((provider) => {
              const ready = usable(provider);
              return (
                <div className="mp-card" key={provider.id} data-provider={provider.id} data-kind={provider.kind}>
                  <div className="mp-card-main">
                    <ProviderLogo providerId={provider.id} kind={provider.kind} size={28} />
                    <div className="mp-card-title">
                      <span className="mp-card-name">{provider.name}</span>
                      {preferred === provider.id ? (
                        <span className="mp-badge mp-badge--default">{zh ? '默认' : 'Default'}</span>
                      ) : ready ? (
                        <span className="mp-badge mp-badge--enabled">
                          <Check size={11} strokeWidth={2.4} />
                          {zh ? '已启用' : 'Enabled'}
                        </span>
                      ) : (
                        <span className="mp-badge">{zh ? '未启用' : 'Disabled'}</span>
                      )}
                    </div>
                  </div>
                  <button type="button" className="mp-edit-btn" onClick={() => setDialog({ mode: 'edit', provider })}>
                    {zh ? '管理' : 'Manage'}
                  </button>
                </div>
              );
            })}
          </div>

          <div data-setting="key">
            <button type="button" className="mp-add-btn" onClick={() => setDialog({ mode: 'add' })}>
              <Plus size={15} />
              <span>{zh ? '添加自定义提供商' : 'Add custom provider'}</span>
            </button>
          </div>

          <div className="mp-section-head mp-section-head--builtin">
            <div className="st-group-title">
              {zh ? '内置提供商' : 'Built-in providers'}
            </div>
          </div>

          <div className="mp-builtin-grid">
            {filteredBuiltins.map((provider) => (
              <div className="mp-card mp-card--builtin" key={provider.id} data-provider={provider.id} data-kind="builtin">
                <div className="mp-card-main">
                  <ProviderLogo providerId={provider.id} kind="builtin" size={28} />
                  <div className="mp-card-title">
                    <span className="mp-card-name">{provider.name}</span>
                    {provider.oauth ? (
                      <span className="mp-badge mp-badge--muted">{authBadge(provider)}</span>
                    ) : null}
                  </div>
                </div>
                <button type="button" className="mp-edit-btn" onClick={() => setDialog({ mode: 'edit', provider })}>
                  <Plus size={13} />
                  {zh ? '配置' : 'Configure'}
                </button>
              </div>
            ))}
            {filteredBuiltins.length === 0 ? (
              <div className="mp-empty mp-empty--full">
                {unmodified.length === 0
                  ? (zh ? '全部内置提供商均已配置。' : 'All built-in providers are configured.')
                  : (zh ? '没有匹配的内置提供商。' : 'No matching built-in providers.')}
              </div>
            ) : null}
          </div>
        </>
      )}

      {dialog ? (
        <ProviderDialog
          zh={zh}
          toast={toast}
          catalog={catalog}
          initial={dialog}
          onClose={() => setDialog(null)}
          onChanged={handleChanged}
        />
      ) : null}
    </section>
  );
}

type DialogProps = {
  zh: boolean;
  toast(message: string, error?: boolean): void;
  catalog: TextProviderCatalog | null;
  initial: DialogInit;
  onClose(): void;
  onChanged(): void;
};

function ProviderDialog({ zh, toast, catalog, initial, onClose, onChanged }: DialogProps) {
  const [tab, setTab] = useState<'builtin' | 'custom'>(
    initial.mode === 'edit' && initial.provider.kind !== 'custom' ? 'builtin' : 'custom',
  );
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    modalRef.current?.focus({ preventScroll: true });
  }, []);
  const editing = initial.mode === 'edit' ? initial.provider : undefined;
  const title = editing
    ? (zh ? '编辑模型提供商' : 'Edit model provider')
    : (zh ? '添加模型提供商' : 'Add model provider');
  return (
    <div
      className="model-provider-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={modalRef}
        className="model-provider-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      >
        <div className="mp-modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn sm" onClick={onClose} aria-label={zh ? '关闭' : 'Close'}>
            <X size={15} />
          </button>
        </div>
        {!editing ? (
          <div className="mp-tabs" role="tablist" aria-label={zh ? '提供商类型' : 'Provider type'}>
            <button
              type="button"
              role="tab"
              data-tab="builtin"
              aria-selected={tab === 'builtin'}
              className={`mp-tab${tab === 'builtin' ? ' is-active' : ''}`}
              onClick={() => setTab('builtin')}
            >
              {zh ? 'pi 内置提供商' : 'pi built-in provider'}
            </button>
            <button
              type="button"
              role="tab"
              data-tab="custom"
              aria-selected={tab === 'custom'}
              className={`mp-tab${tab === 'custom' ? ' is-active' : ''}`}
              onClick={() => setTab('custom')}
            >
              {zh ? '自定义模型 API' : 'Custom model API'}
            </button>
          </div>
        ) : null}
        {tab === 'builtin' ? (
          <BuiltinProviderForm
            zh={zh}
            toast={toast}
            catalog={catalog}
            initialProvider={editing?.kind === 'builtin' ? editing : undefined}
            onClose={onClose}
            onChanged={onChanged}
          />
        ) : (
          <CustomProviderForm
            zh={zh}
            toast={toast}
            catalog={catalog}
            initialProvider={editing?.kind === 'custom' ? editing : undefined}
            onClose={onClose}
            onChanged={onChanged}
          />
        )}
      </div>
    </div>
  );
}

function BuiltinProviderForm({
  zh,
  toast,
  catalog,
  initialProvider,
  onClose,
  onChanged,
}: {
  zh: boolean;
  toast(message: string, error?: boolean): void;
  catalog: TextProviderCatalog | null;
  initialProvider?: TextProviderEntry;
  onClose(): void;
  onChanged(): void;
}) {
  const builtins = useMemo(
    () => (catalog?.providers ?? []).filter((provider) => provider.kind === 'builtin'),
    [catalog],
  );
  const [providerId, setProviderId] = useState(
    initialProvider?.id ?? builtins.find((provider) => provider.envVars.length > 0)?.id ?? builtins[0]?.id ?? '',
  );
  const provider = initialProvider ?? builtins.find((item) => item.id === providerId);
  const [keyValue, setKeyValue] = useState('');
  const [keyError, setKeyError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const unavailable = catalog?.encryptedStorage === false;
  const env = provider?.envVars[0] ?? '';

  const placeholder = provider?.keyState === 'stored'
    ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
    : provider?.keyState === 'environment'
      ? (zh ? `来自环境变量 ${env}` : `Using ${env}`)
      : provider?.keyState === 'unavailable'
        ? (zh ? '无法解密，请重新输入' : 'Cannot decrypt · enter again')
        : unavailable
          ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable')
          : (zh ? `输入 ${env}` : `Enter ${env}`);

  const removeKey = async () => {
    if (!provider || pending) return;
    setPending(true);
    try {
      const result = await getPi().textKeys?.(provider.id, null);
      if (!result) throw new Error('Unavailable');
      toast(zh ? '密钥已移除' : 'Key removed');
      setConfirmRemove(false);
      onChanged();
      onClose();
    } catch {
      toast(zh ? '无法更新密钥' : 'Could not update key', true);
    } finally {
      setPending(false);
    }
  };

  const submit = async () => {
    if (!provider || pending) return;
    const trimmed = keyValue.trim();
    if (keyValue && !trimmed) {
      const message = zh ? '请输入有效的 API 密钥' : 'Enter a valid API key';
      setKeyError(message);
      toast(message, true);
      return;
    }
    if (provider.envVars.length === 0 || !trimmed) {
      onClose();
      return;
    }
    setPending(true);
    try {
      const result = await getPi().textKeys?.(provider.id, trimmed);
      if (!result) throw new Error('Unavailable');
      toast(zh ? '密钥已保存' : 'Key saved');
      onChanged();
      onClose();
    } catch {
      toast(zh ? '无法更新密钥' : 'Could not update key', true);
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="mp-form text-key-editor"
      noValidate
      onKeyDown={(event) => {
        if (confirmRemove && event.key === 'Escape' && !pending) {
          event.preventDefault();
          event.stopPropagation();
          setConfirmRemove(false);
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="mp-modal-body">
        <p className="mp-desc">
          {zh
            ? '从 pi 内置目录中选择提供商，填入其 API 密钥即可使用。密钥只保存在本机加密存储中，并仅注入 pi 子进程。'
            : 'Choose a provider from pi’s built-in catalog and add its API key. Keys stay in encrypted local storage and are injected only into pi child processes.'}
        </p>
        <div className="mp-field">
          <label className="mp-label">{zh ? '提供商' : 'Provider'}</label>
          {initialProvider ? (
            <div className="mp-static-value">
              <ProviderLogo providerId={provider?.id ?? initialProvider.id} kind="builtin" size={22} />
              <strong>{provider?.name ?? initialProvider.id}</strong>
              <span className="mp-mono">{initialProvider.id}</span>
            </div>
          ) : (
            <Dropdown
              className="mp-select"
              name="textProvider"
              label={zh ? '提供商' : 'Provider'}
              value={providerId}
              options={builtins.map((item) => ({
                value: item.id,
                label: item.name,
                detail: item.envVars[0] ?? (item.oauth ? 'OAuth' : 'pi'),
              }))}
              onChange={(next) => {
                setProviderId(next);
                setKeyValue('');
                setKeyError('');
                setConfirmRemove(false);
              }}
              disabled={pending}
            />
          )}
        </div>

        <div className="mp-field">
          <label htmlFor="text-key-input" className="mp-label">{zh ? 'API 密钥' : 'API key'}</label>
          {provider && provider.envVars.length > 0 ? (
            <>
              {confirmRemove ? (
                <div className="mp-confirm-row">
                  <span>{zh ? '移除本机保存的密钥？' : 'Remove this saved key?'}</span>
                  <div className="mp-foot-actions">
                    <button type="button" className="mp-btn" disabled={pending} onClick={() => setConfirmRemove(false)}>
                      {zh ? '取消' : 'Cancel'}
                    </button>
                    <button type="button" name="confirm-remove" className="mp-btn is-danger" disabled={pending} onClick={() => void removeKey()}>
                      {zh ? '确认移除' : 'Remove key'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mp-key-row">
                  <input
                    key={provider.id}
                    id="text-key-input"
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    maxLength={4096}
                    value={keyValue}
                    disabled={unavailable || pending}
                    placeholder={placeholder}
                    onChange={(event) => {
                      setKeyValue(event.target.value);
                      setKeyError('');
                    }}
                  />
                  {(provider.keyState === 'stored' || provider.keyState === 'unavailable') ? (
                    <button
                      type="button"
                      name="remove"
                      className="mp-btn mp-btn--ghost"
                      disabled={pending}
                      onClick={() => setConfirmRemove(true)}
                    >
                      {zh ? '移除' : 'Remove'}
                    </button>
                  ) : null}
                </div>
              )}
              <div className={`mp-hint${keyError ? ' is-error' : ''}`} role={keyError ? 'alert' : undefined}>
                {keyError || (provider.keyState === 'stored'
                  ? (zh ? '密钥已保存在系统加密存储中；输入新密钥可替换。' : 'Stored with system encryption. Enter a new key to replace it.')
                  : provider.keyState === 'environment'
                    ? (zh ? `已检测到环境变量 ${env}；填写后将优先使用本机保存的密钥。` : `Environment variable ${env} detected; a saved key takes priority.`)
                    : provider.keyState === 'unavailable'
                      ? (zh ? '无法解密已保存的密钥，请重新输入。' : 'Cannot decrypt the saved key. Enter it again.')
                      : (zh ? `留空使用环境变量 ${env}。` : `Leave empty to use ${env}.`))}
              </div>
            </>
          ) : (
            <div className="mp-hint">
              {provider?.oauth
                ? (zh
                  ? `此提供商由 pi 通过 OAuth 或环境凭据管理。订阅登录需在终端运行 pi auth login ${provider.id}；仅使用内置 pi 时，请改用支持 API 密钥的提供商。`
                  : `This provider is managed by pi OAuth or ambient credentials. Subscription sign-in requires pi auth login ${provider.id} in a terminal; with only the bundled pi, use an API-key provider instead.`)
                : (zh ? '此提供商使用 pi 环境凭据，请在系统环境中配置。' : 'This provider uses ambient pi credentials configured in the environment.')}
            </div>
          )}
        </div>

        <div className="mp-field">
          <div className="mp-models-head">
            <span className="mp-label">{zh ? '模型' : 'Models'}</span>
            <span className="mp-muted">{provider ? (zh ? `${provider.modelCount} 个内置模型` : `${provider.modelCount} built-in models`) : ''}</span>
          </div>
          <div className="mp-model-note">
            {zh
              ? '使用 pi 内置目录的全部模型；配置密钥后即可在新对话与模型菜单中选择。'
              : 'Uses every model in pi’s built-in catalog once credentials are available.'}
          </div>
        </div>
      </div>
      <div className="mp-modal-foot">
        <span className="mp-foot-note">
          {provider?.keyState === 'stored' ? <><Check size={13} /> {zh ? '已在本机保存' : 'Saved locally'}</> : null}
        </span>
        <div className="mp-foot-actions">
          <button type="button" className="mp-btn" onClick={onClose} disabled={pending}>
            {zh ? '取消' : 'Cancel'}
          </button>
          <button type="submit" className="mp-btn is-primary mp-save-btn" disabled={pending}>
            {pending ? <Loader2 size={14} className="mp-spin" /> : null}
            {zh ? '保存' : 'Save'}
          </button>
        </div>
      </div>
    </form>
  );
}

function CustomProviderForm({
  zh,
  toast,
  catalog,
  initialProvider,
  onClose,
  onChanged,
}: {
  zh: boolean;
  toast(message: string, error?: boolean): void;
  catalog: TextProviderCatalog | null;
  initialProvider?: TextProviderEntry;
  onClose(): void;
  onChanged(): void;
}) {
  const existing = initialProvider?.custom;
  const allProviders = catalog?.providers ?? [];
  const [providerId, setProviderId] = useState(existing?.id ?? nextCustomId(allProviders));
  const [name, setName] = useState(existing?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? '');
  const [api, setApi] = useState<CustomProviderApi>(existing?.api ?? 'openai-completions');
  const [keyValue, setKeyValue] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nextKey = useRef(1);
  const makeDraft = (model?: CustomProviderModel): ModelDraft => ({
    key: `draft-${nextKey.current++}`,
    id: model?.id ?? '',
    name: model?.name && model.name !== model.id ? model.name : '',
    reasoning: model?.reasoning === true,
    vision: Array.isArray(model?.input) && model.input.includes('image'),
    contextWindow: String(model?.contextWindow ?? 128_000),
    maxTokens: String(model?.maxTokens ?? 16_384),
  });
  const [models, setModels] = useState<ModelDraft[]>(() =>
    existing && existing.models.length > 0
      ? existing.models.map((model) => makeDraft(model))
      : [makeDraft()],
  );
  const keyEnv = initialProvider?.envVars[0] ?? '';
  const unavailable = catalog?.encryptedStorage === false;
  const builtinIds = useMemo(
    () => new Set(allProviders.filter((provider) => provider.kind === 'builtin').map((provider) => provider.id)),
    [allProviders],
  );

  const updateModel = (key: string, patch: Partial<ModelDraft>) => {
    setModels((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    setErrors((current) => {
      if (!Object.keys(current).some((name) => name.startsWith('model-'))) return current;
      const next = { ...current };
      for (const name of Object.keys(next)) if (name.startsWith('model-')) delete next[name];
      return next;
    });
  };

  const validate = (): CustomProviderInput | undefined => {
    const nextErrors: Record<string, string> = {};
    const id = providerId.trim();
    if (!PROVIDER_ID.test(id)) {
      nextErrors.id = zh ? '使用小写字母、数字、点、横线或下划线，最多 48 个字符' : 'Use lowercase letters, digits, dots, dashes or underscores (max 48).';
    } else if (!existing && builtinIds.has(id)) {
      nextErrors.id = zh ? '不能与 pi 内置提供商重名' : 'Conflicts with a pi built-in provider';
    } else if (!existing && allProviders.some((provider) => provider.id === id)) {
      nextErrors.id = zh ? '该提供商 ID 已存在' : 'Provider ID already exists';
    }
    if (!name.trim()) nextErrors.name = zh ? '请输入显示名称' : 'Enter a display name';
    let validUrl = false;
    try {
      const parsed = new URL(baseUrl.trim());
      validUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      validUrl = false;
    }
    if (!baseUrl.trim() || !validUrl) nextErrors.baseUrl = zh ? '请输入 http(s) Base URL' : 'Enter an http(s) base URL';
    if (models.length === 0) nextErrors.models = zh ? '至少添加一个模型' : 'Add at least one model';
    const seen = new Set<string>();
    const cleanModels: CustomProviderModel[] = [];
    models.forEach((model, index) => {
      const modelId = model.id.trim();
      let rowError = '';
      if (!modelId) rowError = zh ? '请输入模型 ID' : 'Enter a model ID';
      else if (/[\r\n]/.test(modelId) || modelId.length > 200) rowError = zh ? '模型 ID 无效' : 'Invalid model ID';
      else if (seen.has(modelId)) rowError = zh ? '模型 ID 重复' : 'Duplicate model ID';
      else seen.add(modelId);
      const contextWindow = Number(model.contextWindow);
      const maxTokens = Number(model.maxTokens);
      if (!rowError && (!Number.isInteger(contextWindow) || contextWindow <= 0 || contextWindow > 10_000_000)) {
        rowError = zh ? '上下文窗口需为正整数' : 'Context window must be a positive integer';
      }
      if (!rowError && (!Number.isInteger(maxTokens) || maxTokens <= 0 || maxTokens > 10_000_000)) {
        rowError = zh ? '最大输出需为正整数' : 'Max output must be a positive integer';
      }
      if (rowError) nextErrors[`model-${index}`] = rowError;
      if (!rowError) {
        cleanModels.push({
          id: modelId,
          name: model.name.trim() || modelId,
          reasoning: model.reasoning,
          input: model.vision ? ['text', 'image'] : ['text'],
          contextWindow,
          maxTokens,
        });
      }
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return undefined;
    return { id, name: name.trim(), baseUrl: baseUrl.trim(), api, models: cleanModels };
  };

  const finish = () => {
    onChanged();
    onClose();
  };

  const submit = async () => {
    if (pending) return;
    const input = validate();
    if (!input) return;
    const trimmed = keyValue.trim();
    setPending(true);
    try {
      const next = await getPi().saveTextProvider?.(input, trimmed || undefined);
      if (!next) throw new Error('Unavailable');
      toast(zh ? '提供商已保存' : 'Provider saved');
      finish();
    } catch {
      toast(zh ? '无法保存提供商，请检查配置' : 'Could not save provider. Check the configuration.', true);
    } finally {
      setPending(false);
    }
  };

  const removeKey = async () => {
    if (pending) return;
    const input = validate();
    if (!input) return;
    setPending(true);
    try {
      const next = await getPi().saveTextProvider?.(input, null);
      if (!next) throw new Error('Unavailable');
      toast(zh ? '密钥已移除' : 'Key removed');
      finish();
    } catch {
      toast(zh ? '无法移除密钥' : 'Could not remove key', true);
    } finally {
      setPending(false);
    }
  };

  const deleteProvider = async () => {
    if (!existing || pending) return;
    setPending(true);
    try {
      const next = await getPi().deleteTextProvider?.(existing.id);
      if (!next) throw new Error('Unavailable');
      toast(zh ? '提供商已删除' : 'Provider deleted');
      finish();
    } catch {
      toast(zh ? '无法删除提供商' : 'Could not delete provider', true);
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="mp-form"
      noValidate
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || pending) return;
        if (confirmRemoveKey) {
          event.preventDefault();
          event.stopPropagation();
          setConfirmRemoveKey(false);
        } else if (confirmDelete) {
          event.preventDefault();
          event.stopPropagation();
          setConfirmDelete(false);
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="mp-modal-body">
        <p className="mp-desc">
          {zh
            ? '连接兼容 OpenAI、Anthropic 或 Google 协议的服务端点。配置仅保存在 Safina，并由 pi 启动时临时注册，不修改 pi 的全局配置文件。'
            : 'Connect an OpenAI-, Anthropic- or Google-compatible endpoint. Safina stores it locally and registers it with pi at launch without editing pi’s global config.'}
        </p>
        <div className="mp-grid-2">
          <div className="mp-field">
            <label htmlFor="custom-provider-id" className="mp-label">{zh ? '提供商 ID' : 'Provider ID'}</label>
            <input
              id="custom-provider-id"
              type="text"
              value={providerId}
              disabled={Boolean(existing) || pending}
              placeholder="custom-gateway"
              aria-invalid={Boolean(errors.id)}
              onChange={(event) => {
                setProviderId(event.target.value.toLowerCase());
                setErrors((current) => ({ ...current, id: '' }));
              }}
            />
            {errors.id ? <div className="mp-hint is-error" role="alert">{errors.id}</div> : null}
          </div>
          <div className="mp-field">
            <label htmlFor="custom-provider-name" className="mp-label">{zh ? '显示名称' : 'Display name'}</label>
            <input
              id="custom-provider-name"
              type="text"
              value={name}
              disabled={pending}
              placeholder={zh ? '例如 本地网关' : 'e.g. Local gateway'}
              aria-invalid={Boolean(errors.name)}
              onChange={(event) => {
                setName(event.target.value);
                setErrors((current) => ({ ...current, name: '' }));
              }}
            />
            {errors.name ? <div className="mp-hint is-error" role="alert">{errors.name}</div> : null}
          </div>
        </div>

        <div className="mp-field">
          <label htmlFor="custom-base-url" className="mp-label">Base URL</label>
          <input
            id="custom-base-url"
            type="url"
            value={baseUrl}
            disabled={pending}
            placeholder="https://api.example.com/v1"
            aria-invalid={Boolean(errors.baseUrl)}
            onChange={(event) => {
              setBaseUrl(event.target.value);
              setErrors((current) => ({ ...current, baseUrl: '' }));
            }}
          />
          {errors.baseUrl ? <div className="mp-hint is-error" role="alert">{errors.baseUrl}</div> : null}
        </div>

        <div className="mp-field">
          <label className="mp-label">{zh ? 'API 类型' : 'API type'}</label>
          <Dropdown
            className="mp-select"
            name="customProviderApi"
            label={zh ? 'API 类型' : 'API type'}
            value={api}
            options={API_OPTIONS}
            onChange={(next) => setApi(next as CustomProviderApi)}
            disabled={pending}
          />
        </div>

        <div className="mp-field">
          <label htmlFor="custom-provider-key" className="mp-label">{zh ? 'API 密钥' : 'API key'}</label>
          {confirmRemoveKey ? (
            <div className="mp-confirm-row">
              <span>{zh ? '移除本机保存的密钥？' : 'Remove this saved key?'}</span>
              <div className="mp-foot-actions">
                <button type="button" className="mp-btn" disabled={pending} onClick={() => setConfirmRemoveKey(false)}>
                  {zh ? '取消' : 'Cancel'}
                </button>
                <button type="button" name="confirm-remove" className="mp-btn is-danger" disabled={pending} onClick={() => void removeKey()}>
                  {zh ? '确认移除' : 'Remove key'}
                </button>
              </div>
            </div>
          ) : (
            <div className="mp-key-row">
              <input
                id="custom-provider-key"
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                maxLength={4096}
                value={keyValue}
                disabled={unavailable || pending}
                placeholder={initialProvider?.keyState === 'stored'
                  ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
                  : initialProvider?.keyState === 'environment'
                    ? (zh ? `来自环境变量 ${keyEnv}` : `Using ${keyEnv}`)
                    : unavailable
                      ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable')
                      : (zh ? '输入 API 密钥（本地无鉴权可留空）' : 'Enter API key (leave empty for keyless local endpoints)')}
                onChange={(event) => setKeyValue(event.target.value)}
              />
              {(initialProvider?.keyState === 'stored' || initialProvider?.keyState === 'unavailable') ? (
                <button
                  type="button"
                  name="remove"
                  className="mp-btn mp-btn--ghost"
                  disabled={pending}
                  onClick={() => setConfirmRemoveKey(true)}
                >
                  {zh ? '移除' : 'Remove'}
                </button>
              ) : null}
            </div>
          )}
          <div className="mp-hint">
            {initialProvider?.keyState === 'stored'
              ? (zh ? `密钥已保存在系统加密存储中，仅注入 pi 子进程（${keyEnv}）。` : `Stored with system encryption and injected only into pi child processes (${keyEnv}).`)
              : (zh
                ? `留空时由 pi 使用环境变量 ${keyEnv}；本地无鉴权端点可填写任意占位密钥。`
                : `Leave empty to let pi use ${keyEnv}; keyless local endpoints accept any placeholder key.`)}
          </div>
        </div>

        <div className="mp-field">
          <div className="mp-models-head">
            <span className="mp-label">{zh ? '模型' : 'Models'}</span>
            <span className="mp-muted">{zh ? `${models.length} 个模型` : `${models.length} model${models.length === 1 ? '' : 's'}`}</span>
          </div>
          <div className="mp-model-list">
            {models.map((model, index) => (
              <div className="mp-model-row" key={model.key}>
                <div className="mp-model-row-head">
                  <span className="mp-model-index">{zh ? `模型 ${index + 1}` : `Model ${index + 1}`}</span>
                  <button
                    type="button"
                    className="icon-btn xs"
                    aria-label={zh ? '移除模型' : 'Remove model'}
                    disabled={pending || models.length <= 1}
                    onClick={() => setModels((list) => list.filter((item) => item.key !== model.key))}
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="mp-model-line">
                  <input
                    id={`custom-model-id-${index}`}
                    aria-label={zh ? `模型 ${index + 1} ID` : `Model ${index + 1} ID`}
                    type="text"
                    value={model.id}
                    disabled={pending}
                    placeholder={zh ? '模型 ID，如 gpt-4o-mini' : 'Model ID, e.g. gpt-4o-mini'}
                    aria-invalid={Boolean(errors[`model-${index}`])}
                    onChange={(event) => updateModel(model.key, { id: event.target.value })}
                  />
                  <input
                    id={`custom-model-name-${index}`}
                    aria-label={zh ? `模型 ${index + 1} 显示名称` : `Model ${index + 1} display name`}
                    type="text"
                    value={model.name}
                    disabled={pending}
                    placeholder={zh ? '显示名称（可选）' : 'Display name (optional)'}
                    onChange={(event) => updateModel(model.key, { name: event.target.value })}
                  />
                </div>
                <div className="mp-model-line mp-model-line--meta">
                  <label>
                    <span>{zh ? '上下文窗口' : 'Context window'}</span>
                    <input
                      type="number"
                      min={1}
                      max={10_000_000}
                      value={model.contextWindow}
                      disabled={pending}
                      onChange={(event) => updateModel(model.key, { contextWindow: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>{zh ? '最大输出' : 'Max output'}</span>
                    <input
                      type="number"
                      min={1}
                      max={10_000_000}
                      value={model.maxTokens}
                      disabled={pending}
                      onChange={(event) => updateModel(model.key, { maxTokens: event.target.value })}
                    />
                  </label>
                  <label className="mp-check">
                    <input
                      type="checkbox"
                      checked={model.reasoning}
                      disabled={pending}
                      onChange={(event) => updateModel(model.key, { reasoning: event.target.checked })}
                    />
                    <span>{zh ? '支持思考' : 'Thinking'}</span>
                  </label>
                  <label className="mp-check">
                    <input
                      type="checkbox"
                      checked={model.vision}
                      disabled={pending}
                      onChange={(event) => updateModel(model.key, { vision: event.target.checked })}
                    />
                    <span>{zh ? '图片输入' : 'Images'}</span>
                  </label>
                </div>
                {errors[`model-${index}`] ? <div className="mp-hint is-error" role="alert">{errors[`model-${index}`]}</div> : null}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="mp-add-model-btn"
            disabled={pending || models.length >= 64}
            onClick={() => setModels((list) => [...list, makeDraft()])}
          >
            <Plus size={13} />
            <span>{zh ? '添加模型' : 'Add model'}</span>
          </button>
          {errors.models ? <div className="mp-hint is-error" role="alert">{errors.models}</div> : null}
          <div className="mp-hint">
            {zh
              ? '模型 ID 与能力会写入 pi 的临时注册配置，由 pi 负责请求、思考档位与工具调用。'
              : 'Model IDs and capabilities are registered with pi; pi handles requests, thinking levels and tool calls.'}
          </div>
        </div>
      </div>
      <div className="mp-modal-foot">
        {existing ? (
          <div className="mp-foot-actions">
            {confirmDelete ? (
              <>
                <span className="mp-danger-text">{zh ? '删除此提供商？' : 'Delete this provider?'}</span>
                <button type="button" className="mp-btn" disabled={pending} onClick={() => setConfirmDelete(false)}>
                  {zh ? '取消' : 'Cancel'}
                </button>
                <button type="button" name="confirm-delete" className="mp-btn is-danger" disabled={pending} onClick={() => void deleteProvider()}>
                  {zh ? '确认删除' : 'Delete'}
                </button>
              </>
            ) : (
              <button type="button" name="delete-provider" className="mp-btn is-danger-ghost" disabled={pending} onClick={() => setConfirmDelete(true)}>
                {zh ? '删除提供商' : 'Delete provider'}
              </button>
            )}
          </div>
        ) : <span />}
        <div className="mp-foot-actions">
          <button type="button" className="mp-btn" onClick={onClose} disabled={pending}>
            {zh ? '取消' : 'Cancel'}
          </button>
          <button type="submit" className="mp-btn is-primary mp-save-btn" disabled={pending}>
            {pending ? <Loader2 size={14} className="mp-spin" /> : null}
            {zh ? '保存' : 'Save'}
          </button>
        </div>
      </div>
    </form>
  );
}
