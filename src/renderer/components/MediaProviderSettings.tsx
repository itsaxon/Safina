import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react';
import type { KeyState } from '@shared/types';
import { ProviderLogo } from './ProviderLogo';
import './ModelSettings.css';

export type MediaProviderOption = {
  id: string;
  name: string;
  env?: string;
  models: Array<{ id: string; label: string }>;
};

type KeySnapshot = {
  encryptedStorage: boolean;
  providers: Record<string, KeyState<string>['providers'][string] | undefined>;
};

type Props = {
  zh: boolean;
  toast(message: string, error?: boolean): void;
  kind: 'image' | 'video';
  title: string;
  lead: string;
  searchPlaceholder: string;
  loadingLabel: string;
  providers: MediaProviderOption[];
  keys?: KeySnapshot;
  keysFailed: boolean;
  onRetry(): void;
  preferred?: string;
  initialProvider?: string;
  onInitialConsumed?(): void;
  inputId: string;
  saveKey(providerId: string, value: string | null): Promise<KeySnapshot>;
};

export function MediaProviderSettings({
  zh,
  toast,
  kind,
  title,
  lead,
  searchPlaceholder,
  loadingLabel,
  providers,
  keys,
  keysFailed,
  onRetry,
  preferred,
  initialProvider,
  onInitialConsumed,
  inputId,
  saveKey,
}: Props) {
  const [filter, setFilter] = useState('');
  const [dialogId, setDialogId] = useState<string | null>(null);
  const handledInitial = useRef<string | null>(null);
  const loading = !keys && !keysFailed;

  useEffect(() => {
    if (!initialProvider) { handledInitial.current = null; return; }
    if (loading || keysFailed || handledInitial.current === initialProvider) return;
    if (!providers.some((provider) => provider.id === initialProvider)) return;
    handledInitial.current = initialProvider;
    setDialogId(initialProvider);
    onInitialConsumed?.();
  }, [initialProvider, loading, keysFailed, providers, onInitialConsumed]);

  const statusOf = (id: string) => keys?.providers[id] ?? 'none';
  const usable = (provider: MediaProviderOption) => {
    const state = statusOf(provider.id);
    return state === 'stored' || state === 'environment';
  };
  // A default/preferred model is only a preference. It never makes a provider
  // configured: only a stored or environment credential does.
  const configured = providers.filter(usable);
  const builtins = providers.filter((provider) => !usable(provider));
  const query = filter.trim().toLowerCase();
  const matches = (provider: MediaProviderOption) =>
    `${provider.name} ${provider.id} ${provider.env ?? ''} ${provider.models
      .map((model) => `${model.id} ${model.label}`)
      .join(' ')}`.toLowerCase().includes(query);
  const filteredConfigured = query ? configured.filter(matches) : configured;
  const filteredBuiltins = query ? builtins.filter(matches) : builtins;
  const dialogProvider = dialogId ? providers.find((provider) => provider.id === dialogId) : undefined;

  return (
    <section className="mp-pane" data-setting="provider" data-media-kind={kind}>
      <div className="mp-header">
        <div className="mp-header-text">
          <h2 className="st-title">{title}</h2>
          <p className="mp-lead">{lead}</p>
        </div>
        <label className="mp-search">
          <Search size={14} />
          <input
            type="text"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder.replace(/\.\.\.$/, '')}
          />
        </label>
      </div>

      {keysFailed ? (
        <div className="mp-error" role="alert">
          <span>{zh ? '无法读取密钥状态' : 'Could not load key status'}</span>
          <button type="button" onClick={onRetry}>
            <RefreshCw size={13} />
            {zh ? '重试' : 'Retry'}
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="mp-loading">
          <Loader2 size={15} className="mp-spin" />
          <span>{loadingLabel}</span>
        </div>
      ) : (
        <div data-setting="key">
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
              const state = statusOf(provider.id);
              return (
                <div className="mp-card" key={provider.id} data-provider={provider.id} data-kind="builtin">
                  <div className="mp-card-main">
                    <ProviderLogo providerId={provider.id} kind="builtin" size={28} />
                    <div className="mp-card-title">
                      <span className="mp-card-name">{provider.name}</span>
                      {preferred === provider.id ? (
                        <span className="mp-badge mp-badge--default">{zh ? '默认' : 'Default'}</span>
                      ) : state === 'stored' || state === 'environment' ? (
                        <span className="mp-badge mp-badge--enabled">
                          <Check size={11} strokeWidth={2.4} />
                          {zh ? '已启用' : 'Enabled'}
                        </span>
                      ) : (
                        <span className="mp-badge">{zh ? '未启用' : 'Disabled'}</span>
                      )}
                    </div>
                  </div>
                  <button type="button" className="mp-edit-btn" onClick={() => setDialogId(provider.id)}>
                    {zh ? '管理' : 'Manage'}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="mp-section-head mp-section-head--builtin">
            <div className="st-group-title">{zh ? '内置提供商' : 'Built-in providers'}</div>
          </div>
          <div className="mp-builtin-grid">
            {filteredBuiltins.map((provider) => {
              const summary = provider.models.length === 1
                ? provider.models[0].label
                : zh ? `${provider.models.length} 个模型` : `${provider.models.length} models`;
              return (
                <div className="mp-card mp-card--builtin" key={provider.id} data-provider={provider.id} data-kind="builtin">
                  <div className="mp-card-main">
                    <ProviderLogo providerId={provider.id} kind="builtin" size={28} />
                    <div className="mp-card-title">
                      <span className="mp-card-name">{provider.name}</span>
                      {provider.models.length > 0 ? (
                        <span className="mp-badge mp-badge--muted">{summary}</span>
                      ) : null}
                    </div>
                  </div>
                  <button type="button" className="mp-edit-btn" onClick={() => setDialogId(provider.id)}>
                    <Plus size={13} />
                    {zh ? '配置' : 'Configure'}
                  </button>
                </div>
              );
            })}
            {filteredBuiltins.length === 0 ? (
              <div className="mp-empty mp-empty--full">
                {builtins.length === 0
                  ? (zh ? '全部内置提供商均已配置。' : 'All built-in providers are configured.')
                  : (zh ? '没有匹配的内置提供商。' : 'No matching built-in providers.')}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {dialogProvider ? (
        <MediaProviderDialog
          zh={zh}
          toast={toast}
          kind={kind}
          provider={dialogProvider}
          keys={keys}
          inputId={inputId}
          saveKey={saveKey}
          onClose={() => setDialogId(null)}
        />
      ) : null}
    </section>
  );
}

function MediaProviderDialog({
  zh,
  toast,
  kind,
  provider,
  keys,
  inputId,
  saveKey,
  onClose,
}: {
  zh: boolean;
  toast(message: string, error?: boolean): void;
  kind: 'image' | 'video';
  provider: MediaProviderOption;
  keys?: KeySnapshot;
  inputId: string;
  saveKey(providerId: string, value: string | null): Promise<KeySnapshot>;
  onClose(): void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [keyValue, setKeyValue] = useState('');
  const [keyError, setKeyError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => {
    modalRef.current?.focus({ preventScroll: true });
  }, []);

  const status = keys?.providers[provider.id] ?? 'none';
  const unavailable = keys?.encryptedStorage === false;
  const env = provider.env ?? '';
  const placeholder = status === 'stored'
    ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
    : status === 'environment'
      ? (env ? (zh ? `来自环境变量 ${env}` : `Using ${env}`) : (zh ? '来自环境变量' : 'Using environment variable'))
      : status === 'unavailable'
        ? (zh ? '无法解密，请重新输入' : 'Cannot decrypt · enter again')
        : unavailable
          ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable')
          : env
            ? (zh ? `输入 ${env}` : `Enter ${env}`)
            : (zh ? '输入 API 密钥' : 'Enter API key');
  const hint = status === 'stored'
    ? (zh ? '密钥已保存在系统加密存储中；输入新密钥可替换。' : 'Stored with system encryption. Enter a new key to replace it.')
    : status === 'environment'
      ? (env
        ? (zh ? `已检测到环境变量 ${env}；填写后将优先使用本机保存的密钥。` : `Environment variable ${env} detected; a saved key takes priority.`)
        : (zh ? '已检测到环境变量；填写后将优先使用本机保存的密钥。' : 'Environment credentials detected; a saved key takes priority.'))
      : status === 'unavailable'
        ? (zh ? '无法解密已保存的密钥，请重新输入。' : 'Cannot decrypt the saved key. Enter it again.')
        : env
          ? (zh ? `留空使用环境变量 ${env}。` : `Leave empty to use ${env}.`)
          : (zh ? '留空则使用环境变量。' : 'Leave empty to use environment credentials.');

  const removeKey = async () => {
    if (pending) return;
    setPending(true);
    try {
      await saveKey(provider.id, null);
      toast(zh ? '密钥已移除' : 'Key removed');
      setConfirmRemove(false);
      onClose();
    } catch {
      toast(zh ? '无法更新密钥' : 'Could not update key', true);
    } finally {
      setPending(false);
    }
  };

  const submit = async () => {
    if (pending) return;
    const trimmed = keyValue.trim();
    if (keyValue && !trimmed) {
      const message = zh ? '请输入有效的 API 密钥' : 'Enter a valid API key';
      setKeyError(message);
      toast(message, true);
      return;
    }
    if (!trimmed) {
      onClose();
      return;
    }
    setPending(true);
    try {
      await saveKey(provider.id, trimmed);
      toast(zh ? '密钥已保存' : 'Key saved');
      onClose();
    } catch {
      toast(zh ? '无法更新密钥' : 'Could not update key', true);
    } finally {
      setPending(false);
    }
  };

  const title = zh ? '编辑模型提供商' : 'Edit model provider';
  const desc = kind === 'image'
    ? (zh
      ? '填入 API 密钥即可在图像创作中使用此服务的模型。密钥只保存在本机加密存储中，并仅提供给 Safina 的图像服务进程。'
      : 'Add an API key to use this service’s models in Image Studio. The key stays in encrypted local storage and is only provided to Safina’s image service.')
    : (zh
      ? '填入 API 密钥即可在视频创作中使用此服务的模型。密钥只保存在本机加密存储中，并仅注入 Safina 的视频生成进程。'
      : 'Add an API key to use this service’s models in Video Studio. The key stays in encrypted local storage and is only injected into Safina’s video generation process.');
  const modelCount = provider.models.length;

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
        <form
          className={`mp-form ${kind}-key-editor`}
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
            <p className="mp-desc">{desc}</p>
            <div className="mp-field">
              <label className="mp-label">{zh ? '提供商' : 'Provider'}</label>
              <div className="mp-static-value">
                <ProviderLogo providerId={provider.id} kind="builtin" size={22} />
                <strong>{provider.name}</strong>
                <span className="mp-mono">{provider.id}</span>
              </div>
            </div>
            <div className="mp-field">
              <label htmlFor={inputId} className="mp-label">{zh ? 'API 密钥' : 'API key'}</label>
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
                    id={inputId}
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
                  {(status === 'stored' || status === 'unavailable') ? (
                    <button type="button" name="remove" className="mp-btn mp-btn--ghost" disabled={pending} onClick={() => setConfirmRemove(true)}>
                      {zh ? '移除' : 'Remove'}
                    </button>
                  ) : null}
                </div>
              )}
              <div className={`mp-hint${keyError ? ' is-error' : ''}`} role={keyError ? 'alert' : undefined}>
                {keyError || hint}
              </div>
            </div>
            <div className="mp-field">
              <div className="mp-models-head">
                <span className="mp-label">{zh ? '模型' : 'Models'}</span>
                <span className="mp-muted">
                  {zh ? `${modelCount} 个模型` : `${modelCount} model${modelCount === 1 ? '' : 's'}`}
                </span>
              </div>
              {modelCount > 0 ? (
                <div className="mp-model-note mp-model-note--list">
                  {provider.models.map((model) => (
                    <div className="mp-model-item" key={model.id}>
                      <span className="mp-model-item-name">{model.label}</span>
                      <span className="mp-mono">{model.id}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mp-hint">
                  {zh ? '暂时无法读取该服务的模型列表。' : 'The model list is unavailable.'}
                </div>
              )}
            </div>
          </div>
          <div className="mp-modal-foot">
            <span className="mp-foot-note">
              {status === 'stored' ? <><Check size={13} /> {zh ? '已在本机保存' : 'Saved locally'}</> : null}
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
      </div>
    </div>
  );
}
