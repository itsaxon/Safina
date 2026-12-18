import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Brain, Check, Eye, EyeOff, Image as ImageIcon, Loader2, Pencil, Plus, RefreshCw, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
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
const TOKEN_PLAN_PROVIDERS = new Set([
  'qwen-token-plan-individual-cn',
  'qwen-token-plan-cn',
  'qwen-token-plan-individual',
  'qwen-token-plan',
]);

type ModelDraft = {
  key: string;
  id: string;
  name: string;
  reasoning: boolean;
  vision: boolean;
  contextWindow: string;
  maxTokens: string;
  enabled: boolean;
};

function tokenCount(value: string): string {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return '—';
  if (count >= 1_000_000) return `${Number((count / 1_000_000).toFixed(1))}M`;
  if (count >= 1000) return `${Math.round(count / 1000)}K`;
  return String(count);
}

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

export function TextProviderSettings({ zh, toast, onChange, models, preferred }: Props) {
  const [catalog, setCatalog] = useState<TextProviderCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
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
  const handleChanged = useCallback(() => {
    setRevision((value) => value + 1);
    onChange();
  }, [onChange]);

  return (
    <section className="mp-pane" data-setting="provider">
      <div className="mp-header">
        <div className="mp-header-text">
          <h2 className="st-title">{zh ? '文本模型' : 'Text models'}</h2>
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
              {zh ? `已配置 (${configured.length})` : `Configured (${configured.length})`}
            </div>
          </div>
          <div className="mp-configured">
            {configured.map((provider) => {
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
              <span>{zh ? '添加供应商' : 'Add provider'}</span>
            </button>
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
    initial.mode === 'edit' && initial.provider.kind === 'custom' ? 'custom' : 'builtin',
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
        className={`model-provider-modal${tab === 'custom' ? ' is-custom' : ''}`}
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
              {zh ? '内置提供商' : 'Built-in provider'}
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
  const [syncing, setSyncing] = useState(false);
  const unavailable = catalog?.encryptedStorage === false;
  const env = provider?.envVars[0] ?? '';
  const canSyncTokenPlan = !!provider && TOKEN_PLAN_PROVIDERS.has(provider.id)
    && (provider.keyState === 'stored' || provider.keyState === 'environment');

  const syncTokenPlanModels = async () => {
    if (syncing) return;
    const api = getPi();
    if (typeof api.syncTokenPlanModels !== 'function') return;
    setSyncing(true);
    try {
      const synced = await api.syncTokenPlanModels();
      toast(
        synced
          ? (zh ? '已同步最新模型列表' : 'Synced latest models')
          : (zh ? '模型列表已是最新' : 'Model list is up to date'),
      );
      onChanged();
    } catch (reason) {
      toast(errorText(reason), true);
    } finally {
      setSyncing(false);
    }
  };

  const placeholder = provider?.keyState === 'stored'
    ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
    : provider?.keyState === 'environment'
      ? (zh ? '来自环境变量' : 'Using environment variable')
      : provider?.keyState === 'unavailable'
        ? (zh ? '无法解密，请重新输入' : 'Cannot decrypt · enter again')
        : unavailable
          ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable')
          : (zh ? '输入 API 密钥' : 'Enter API key');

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
                icon: <ProviderLogo providerId={item.id} kind="builtin" size={18} />,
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
                      : (zh ? `留空则使用环境变量 ${env}。` : `Leave empty to use ${env}.`))}
              </div>
            </>
          ) : (
            <div className="mp-hint">
              {provider?.oauth
                ? (zh
                  ? '此提供商使用 OAuth 或环境凭据。'
                  : 'This provider uses OAuth or ambient credentials.')
                : (zh ? '此提供商使用环境凭据。' : 'This provider uses ambient credentials.')}
            </div>
          )}
        </div>

        {canSyncTokenPlan ? (
          <div className="mp-field">
            <div className="mp-models-head" style={{ justifyContent: 'flex-end' }}>
              <span className="mp-models-meta">
                <button
                  type="button"
                  name="syncTokenPlanModels"
                  className="mp-add-model-btn"
                  disabled={syncing}
                  onClick={() => void syncTokenPlanModels()}
                >
                  <RefreshCw size={13} className={syncing ? 'mp-spin' : undefined} />
                  {zh ? '刷新模型' : 'Refresh models'}
                </button>
              </span>
            </div>
          </div>
        ) : null}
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
    enabled: model?.enabled !== false,
  });
  const [models, setModels] = useState<ModelDraft[]>(() =>
    existing && existing.models.length > 0
      ? existing.models.map((model) => makeDraft(model))
      : [makeDraft()],
  );
  const [editingModel, setEditingModel] = useState<string | null>(() =>
    existing ? null : (models[0]?.key ?? null));
  const [modelQuery, setModelQuery] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const unavailable = catalog?.encryptedStorage === false;
  const builtinIds = useMemo(
    () => new Set(allProviders.filter((provider) => provider.kind === 'builtin').map((provider) => provider.id)),
    [allProviders],
  );

  const enabledCount = models.filter((model) => model.enabled).length;
  const search = modelQuery.trim().toLowerCase();
  const visibleModels = models.map((model, index) => ({ model, index })).filter(({ model }) =>
    !search || `${model.id} ${model.name}`.toLowerCase().includes(search));

  const updateModel = (key: string, patch: Partial<ModelDraft>) => {
    setModels((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    setErrors((current) => {
      if (!Object.keys(current).some((name) => name.startsWith('model-'))) return current;
      const next = { ...current };
      for (const name of Object.keys(next)) if (name.startsWith('model-')) delete next[name];
      return next;
    });
    if (patch.enabled !== undefined) {
      setErrors((current) => {
        if (!current.models) return current;
        const next = { ...current };
        delete next.models;
        return next;
      });
    }
  };

  const validate = (): CustomProviderInput | undefined => {
    const nextErrors: Record<string, string> = {};
    const id = providerId.trim();
    if (!PROVIDER_ID.test(id)) {
      nextErrors.id = zh ? '使用小写字母、数字、点、横线或下划线，最多 48 个字符' : 'Use lowercase letters, digits, dots, dashes or underscores (max 48).';
    } else if (!existing && builtinIds.has(id)) {
      nextErrors.id = zh ? '不能与内置提供商重名' : 'Conflicts with a built-in provider';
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
    else if (!models.some((model) => model.enabled)) {
      nextErrors.models = zh ? '至少启用一个模型' : 'Enable at least one model';
    }
    const seen = new Set<string>();
    const cleanModels: CustomProviderModel[] = [];
    models.forEach((model, index) => {
      if (!model.enabled) return;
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
          enabled: true,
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

  const fetchModels = async () => {
    if (fetching || pending) return;
    setFetchError('');
    let valid = false;
    try {
      const parsed = new URL(baseUrl.trim());
      valid = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      valid = false;
    }
    if (!valid) {
      setFetchError(zh ? '请输入 http(s) Base URL' : 'Enter an http(s) base URL');
      return;
    }
    setFetching(true);
    try {
      const fetched = await getPi().fetchTextProviderModels?.({
        api, baseUrl: baseUrl.trim(), key: keyValue.trim() || undefined, providerId: existing?.id,
      });
      if (!fetched) throw new Error('Unavailable');
      const known = new Set(models.map((model) => model.id.trim()).filter(Boolean));
      const additions: ModelDraft[] = [];
      for (const model of fetched) {
        if (!model.id || known.has(model.id)) continue;
        if (models.length + additions.length >= 64) break;
        additions.push(makeDraft(model));
        known.add(model.id);
      }
      if (additions.length === 0) {
        toast(zh ? '未发现新的模型' : 'No new models found');
        return;
      }
      setModels([...models, ...additions]);
      setEditingModel(null);
      setModelQuery('');
      setErrors((current) => {
        if (!current.models) return current;
        const next = { ...current };
        delete next.models;
        return next;
      });
      toast(zh ? `已获取 ${additions.length} 个模型` : `Fetched ${additions.length} model${additions.length === 1 ? '' : 's'}`);
    } catch {
      setFetchError(zh ? '无法获取模型列表，请检查 Base URL 和 API 密钥' : 'Could not fetch models. Check the base URL and API key.');
    } finally {
      setFetching(false);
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
      <div className="mp-modal-body mp-custom-body">
        <div className="mp-custom-config">
          <div className="mp-field">
            <div className="mp-custom-name-label">
              <label htmlFor="custom-provider-name" className="mp-label">
                {zh ? '显示名称' : 'Display name'}
              </label>
              <span className={`mp-id-inline${errors.id ? ' is-error' : ''}`}>
                <label htmlFor="custom-provider-id" className="mp-id-prefix">id:</label>
                <input
                  id="custom-provider-id"
                  type="text"
                  value={providerId}
                  disabled={Boolean(existing) || pending}
                  placeholder="custom-gateway"
                  aria-label={zh ? '提供商 ID' : 'Provider ID'}
                  aria-invalid={Boolean(errors.id)}
                  onChange={(event) => {
                    setProviderId(event.target.value.toLowerCase());
                    setErrors((current) => ({ ...current, id: '' }));
                  }}
                />
                {existing ? null : <Pencil size={11} aria-hidden="true" />}
              </span>
            </div>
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
            {errors.id ? <div className="mp-hint is-error" role="alert">{errors.id}</div> : null}
          </div>

          <div className="mp-field">
            <label className="mp-label">{zh ? 'API 类型' : 'API type'}</label>
            <Dropdown
              className="mp-select"
              name="customProviderApi"
              label={zh ? 'API 类型' : 'API type'}
              value={api}
              options={API_OPTIONS}
              onChange={(next) => { setApi(next as CustomProviderApi); setFetchError(''); }}
              disabled={pending}
            />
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
                setFetchError('');
                setErrors((current) => ({ ...current, baseUrl: '' }));
              }}
            />
            {errors.baseUrl ? <div className="mp-hint is-error" role="alert">{errors.baseUrl}</div> : null}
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
                <div className="mp-key-input-wrap">
                  <input
                    id="custom-provider-key"
                    type={showKey ? 'text' : 'password'}
                    autoComplete="new-password"
                    spellCheck={false}
                    maxLength={4096}
                    value={keyValue}
                    disabled={unavailable || pending}
                    placeholder={initialProvider?.keyState === 'stored'
                      ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
                      : initialProvider?.keyState === 'environment'
                        ? (zh ? '来自环境变量' : 'Using environment variable')
                        : unavailable
                          ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable')
                          : (zh ? '输入 API 密钥' : 'Enter API key')}
                    onChange={(event) => { setKeyValue(event.target.value); setFetchError(''); }}
                  />
                  <button
                    type="button"
                    className="icon-btn sm mp-key-toggle"
                    aria-label={showKey ? (zh ? '隐藏密钥' : 'Hide key') : (zh ? '显示密钥' : 'Show key')}
                    title={showKey ? (zh ? '隐藏密钥' : 'Hide key') : (zh ? '显示密钥' : 'Show key')}
                    disabled={unavailable || pending}
                    onClick={() => setShowKey((value) => !value)}
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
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
          </div>

          <div className="mp-custom-fetch">
            <button
              type="button"
              name="fetchCustomModels"
              className="mp-btn mp-custom-fetch-btn"
              disabled={pending || fetching}
              onClick={() => void fetchModels()}
            >
              <RefreshCw size={14} className={fetching ? 'mp-spin' : undefined} />
              {zh ? '获取全部模型' : 'Fetch all models'}
            </button>
            {fetchError ? <div className="mp-hint is-error" role="alert">{fetchError}</div> : null}
          </div>
        </div>

        <div className="mp-custom-models">
          <div className="mp-custom-models-toolbar">
            <label className="mp-custom-model-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="text"
                name="customModelSearch"
                value={modelQuery}
                aria-label={zh ? '搜索模型' : 'Search models'}
                placeholder={zh ? '搜索模型...' : 'Search models...'}
                spellCheck={false}
                onChange={(event) => setModelQuery(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
              />
            </label>
            <span className="mp-selected-count">
              {zh ? `已选 ${enabledCount} / ${models.length}` : `${enabledCount} / ${models.length} selected`}
            </span>
            <button
              type="button"
              className="mp-add-model-btn"
              name="addCustomModel"
              disabled={pending || models.length >= 64}
              onClick={() => {
                const draft = makeDraft();
                setModels([...models, draft]);
                setEditingModel(draft.key);
                setModelQuery('');
                setErrors((current) => ({ ...current, models: '' }));
              }}
            >
              <Plus size={13} />
              <span>{zh ? '手动添加' : 'Add manually'}</span>
            </button>
          </div>

          <div className="mp-custom-model-list">
            {visibleModels.length === 0 ? (
              <div className="mp-empty">{zh ? '没有匹配的模型。' : 'No matching models.'}</div>
            ) : visibleModels.map(({ model, index }) => {
              const expanded = editingModel === model.key;
              const rowError = errors[`model-${index}`];
              return (
                <div
                  key={model.key}
                  className={`mp-custom-model${expanded ? ' is-expanded' : ''}${model.enabled ? '' : ' is-disabled'}${rowError ? ' is-invalid' : ''}`}
                >
                  <div className="mp-custom-model-main">
                    <div className="mp-custom-model-text">
                      <span className="mp-custom-model-id">{model.id.trim() || (zh ? '新模型' : 'New model')}</span>
                      {model.name.trim() && model.name.trim() !== model.id.trim() ? (
                        <span className="mp-custom-model-name">{model.name}</span>
                      ) : null}
                      <span className="mp-custom-model-meta">{tokenCount(model.contextWindow)} / {tokenCount(model.maxTokens)}</span>
                    </div>
                    <div className="mp-custom-model-acts">
                      <button
                        type="button" className="icon-btn sm mp-cap" aria-pressed={model.reasoning}
                        aria-label={zh ? '支持思考' : 'Reasoning'} title={zh ? '支持思考' : 'Reasoning'}
                        disabled={pending} onClick={() => updateModel(model.key, { reasoning: !model.reasoning })}
                      >
                        <Brain size={15} />
                      </button>
                      <button
                        type="button" className="icon-btn sm mp-cap" aria-pressed={model.vision}
                        aria-label={zh ? '图片输入' : 'Image input'} title={zh ? '图片输入' : 'Image input'}
                        disabled={pending} onClick={() => updateModel(model.key, { vision: !model.vision })}
                      >
                        <ImageIcon size={15} />
                      </button>
                      <button
                        type="button" className={`icon-btn sm mp-cap${expanded ? ' is-active' : ''}`}
                        aria-expanded={expanded} aria-controls={`custom-model-edit-${index}`}
                        aria-label={zh ? '编辑模型参数' : 'Edit model parameters'}
                        title={zh ? '编辑模型参数' : 'Edit model parameters'}
                        disabled={pending}
                        onClick={() => setEditingModel(expanded ? null : model.key)}
                      >
                        <SlidersHorizontal size={15} />
                      </button>
                      <button
                        type="button" className="icon-btn sm mp-model-remove"
                        aria-label={zh ? '移除模型' : 'Remove model'} title={zh ? '移除模型' : 'Remove model'}
                        disabled={pending || models.length <= 1}
                        onClick={() => {
                          setModels((list) => list.filter((item) => item.key !== model.key));
                          setEditingModel((current) => (current === model.key ? null : current));
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                      <label className="mp-custom-model-enable" title={zh ? '启用模型' : 'Enable model'}>
                        <input
                          type="checkbox" className="switch-input sm"
                          checked={model.enabled} disabled={pending}
                          aria-label={zh ? `启用 ${model.id || '模型'}` : `Enable ${model.id || 'model'}`}
                          onChange={(event) => updateModel(model.key, { enabled: event.target.checked })}
                        />
                      </label>
                    </div>
                  </div>
                  {expanded ? (
                    <div className="mp-custom-model-edit" id={`custom-model-edit-${index}`}>
                      <div className="mp-model-line">
                        <label>
                          <span>{zh ? '模型 ID' : 'Model ID'}</span>
                          <input
                            id={`custom-model-id-${index}`}
                            aria-label={zh ? `模型 ${index + 1} ID` : `Model ${index + 1} ID`}
                            type="text"
                            value={model.id}
                            disabled={pending}
                            placeholder={zh ? '模型 ID，如 gpt-4o-mini' : 'Model ID, e.g. gpt-4o-mini'}
                            aria-invalid={Boolean(rowError)}
                            onChange={(event) => updateModel(model.key, { id: event.target.value })}
                          />
                        </label>
                        <label>
                          <span>{zh ? '显示名称' : 'Display name'}</span>
                          <input
                            id={`custom-model-name-${index}`}
                            aria-label={zh ? `模型 ${index + 1} 显示名称` : `Model ${index + 1} display name`}
                            type="text"
                            value={model.name}
                            disabled={pending}
                            placeholder={zh ? '显示名称（可选）' : 'Display name (optional)'}
                            onChange={(event) => updateModel(model.key, { name: event.target.value })}
                          />
                        </label>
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
                      </div>
                    </div>
                  ) : null}
                  {rowError ? <div className="mp-hint is-error mp-custom-model-error" role="alert">{rowError}</div> : null}
                </div>
              );
            })}
          </div>
          {errors.models ? <div className="mp-hint is-error" role="alert">{errors.models}</div> : null}
        </div>
      </div>
      <div className="mp-modal-foot">
        <div className="mp-foot-actions">
          <span className="mp-foot-note">
            {zh ? `已启用 ${enabledCount} 个模型` : `${enabledCount} ${enabledCount === 1 ? 'model' : 'models'} enabled`}
          </span>
          {existing ? (confirmDelete ? (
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
          )) : null}
        </div>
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
