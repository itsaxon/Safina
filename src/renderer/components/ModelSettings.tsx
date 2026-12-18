import { useEffect, useMemo, useState } from 'react';
import type { MediaKeyState, MediaProvider, MediaSettings, MediaSettingsPatch } from '@shared/types';
import { getPi } from '../api';
import { Dropdown } from './Dropdown';
import { MediaProviderSettings, type MediaProviderOption } from './MediaProviderSettings';
import './ModelSettings.css';

type Common = { zh: boolean; toast(message: string, error?: boolean): void };
type HistoryAction = 'restore' | 'clear';

const reload = () => window.dispatchEvent(new CustomEvent('safina:media-reload'));

const IMAGE_PROVIDERS: Array<{ id: MediaProvider; zh: string; en: string; env: string }> = [
  { id: 'ark', zh: '火山方舟', en: 'Volcengine Ark', env: 'ARK_API_KEY' },
  { id: 'openai', zh: 'OpenAI', en: 'OpenAI', env: 'OPENAI_API_KEY' },
  { id: 'bailian', zh: '阿里云百炼', en: 'Alibaba Cloud Bailian', env: 'DASHSCOPE_API_KEY' },
  { id: 'bailian-token-plan', zh: '阿里云百炼 Token Plan', en: 'Bailian Token Plan', env: 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY' },
];

export function ImagePreferences({ zh, toast, initialProvider, onInitialProviderConsumed, onHistory }: Common & {
  initialProvider?: MediaProvider;
  onInitialProviderConsumed?(): void;
  onHistory(action: HistoryAction): Promise<boolean>;
}) {
  const [settings, setSettings] = useState<MediaSettings>();
  const [keys, setKeys] = useState<MediaKeyState>();
  const [keysFailed, setKeysFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [budget, setBudget] = useState('');

  useEffect(() => {
    let current = true;
    setFailed(false);
    const read = getPi().mediaSettings;
    if (!read) { setFailed(true); return; }
    void read().then(result => {
      if (current) {
        setSettings(result);
        setBudget(result.spend.openaiBalanceUsd == null ? '' : String(result.spend.openaiBalanceUsd));
      }
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [revision]);

  useEffect(() => {
    let current = true;
    setKeysFailed(false);
    const read = getPi().mediaKeys;
    if (!read) { setKeysFailed(true); return; }
    void read().then(
      result => { if (current) setKeys(result); },
      () => { if (current) setKeysFailed(true); },
    );
    return () => { current = false; };
  }, [revision]);

  const save = async (patch: MediaSettingsPatch) => {
    if (pending) return;
    setPending(true);
    try {
      const next = await getPi().mediaSettings?.(patch);
      if (!next) throw new Error();
      if ('openaiBalanceUsd' in patch) {
        setBudget(next.spend.openaiBalanceUsd == null ? '' : String(next.spend.openaiBalanceUsd));
      }
      setSettings(next);
      reload();
      toast(zh ? '已保存' : 'Saved');
    } catch { toast(zh ? '保存失败' : 'Could not save', true); }
    finally { setPending(false); }
  };
  const history = async (action: HistoryAction) => {
    if (pending) return;
    setPending(true);
    try {
      const ok = await onHistory(action);
      if (!ok) throw new Error();
      toast(action === 'clear' ? (zh ? '已清空生成记录' : 'History cleared')
        : (zh ? '已恢复生成记录' : 'History restored'));
    } catch { toast(zh ? '未能更新生成记录' : 'Could not update history', true); }
    finally { setPending(false); setConfirm(false); }
  };
  const providers = useMemo<MediaProviderOption[]>(() => IMAGE_PROVIDERS.map(provider => ({
    id: provider.id,
    name: zh ? provider.zh : provider.en,
    env: provider.env,
    models: (settings?.providers.find(item => item.id === provider.id)?.models ?? [])
      .map(model => ({ id: model.id, label: model.label })),
  })), [settings, zh]);
  const saveKey = async (id: string, value: string | null) => {
    const read = getPi().mediaKeys;
    if (!read) throw new Error();
    const next = await read(id as MediaProvider, value);
    setKeys(next);
    setKeysFailed(false);
    reload();
    return next;
  };

  const options = settings?.providers.flatMap(provider => provider.models.map(model => ({
    value: JSON.stringify([provider.id, model.id]), label: model.label, detail: provider.label,
    defaultProvider: provider.id, defaultModel: model.id,
  }))) ?? [];
  // Only providers with a stored/environment key can back the default model.
  // A saved default on an unconfigured provider falls back to Automatic.
  const usable = (providerId?: string) => {
    if (!providerId) return false;
    const state = keys?.providers[providerId as MediaProvider];
    return state === 'stored' || state === 'environment';
  };
  const configuredOptions = options.filter(option => usable(option.defaultProvider));
  const defaultDefault = settings?.defaultProvider && settings?.defaultModel
    && usable(settings.defaultProvider)
    ? JSON.stringify([settings.defaultProvider, settings.defaultModel])
    : '';
  const auto = zh ? '自动' : 'Automatic';
  const trimmedBudget = budget.trim();
  const parsedBalance = trimmedBudget === '' ? null : Number(trimmedBudget);
  const invalid = !!settings && parsedBalance !== null
    && (!Number.isFinite(parsedBalance) || parsedBalance < 0 || parsedBalance > 1_000_000
      || Math.abs(parsedBalance * 1000 - Math.round(parsedBalance * 1000)) > 1e-8);
  const changed = !!settings && !invalid && parsedBalance !== settings.spend.openaiBalanceUsd;
  const limitNote = invalid ? (zh ? '请输入 0–1000000 的美元金额' : 'Use 0–1,000,000 USD') : '';

  return <div className="st-pane">
    <MediaProviderSettings
      zh={zh}
      toast={toast}
      kind="image"
      title={zh ? '图像模型' : 'Image models'}
      searchPlaceholder={zh ? '搜索图像服务...' : 'Search image providers...'}
      loadingLabel={zh ? '正在读取密钥状态…' : 'Reading key status…'}
      providers={providers}
      keys={keys}
      keysFailed={keysFailed}
      onRetry={() => setRevision(n => n + 1)}
      preferred={settings?.defaultProvider}
      initialProvider={initialProvider}
      onInitialConsumed={onInitialProviderConsumed}
      inputId="studio-key-input"
      saveKey={saveKey}
      renderProviderExtra={provider => provider.id === 'openai'
        && (keys?.providers.openai === 'stored' || keys?.providers.openai === 'environment')
        ? (
          <div className="mp-field" data-setting="openai-balance">
            <label className="mp-label" htmlFor="openai-balance">{zh ? 'OpenAI 美元余额' : 'OpenAI USD balance'}</label>
            <div className="mp-balance-row">
              <label className="mp-balance-input">
                <span>$</span>
                <input
                  type="number"
                  id="openai-balance"
                  value={budget}
                  min="0"
                  max="1000000"
                  step="0.01"
                  placeholder={zh ? '未设置' : 'Not set'}
                  disabled={!settings || pending}
                  aria-invalid={invalid}
                  aria-describedby={limitNote ? 'balance-note' : undefined}
                  onChange={e => setBudget(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Escape' && settings && (invalid || changed)) {
                      e.preventDefault();
                      e.stopPropagation();
                      setBudget(settings.spend.openaiBalanceUsd == null ? '' : String(settings.spend.openaiBalanceUsd));
                    }
                  }}
                />
              </label>
              {settings && <span className="mp-muted num">{zh ? '已用' : 'Used'} ${settings.spend.openaiUsedUsd.toFixed(2)}</span>}
              <button type="button" className="mp-btn" disabled={pending || !changed}
                onClick={() => { if (changed) void save({ openaiBalanceUsd: parsedBalance }); }}>
                {zh ? '保存' : 'Save'}
              </button>
            </div>
            {limitNote ? <div className="mp-hint is-error" id="balance-note" role="alert">{limitNote}</div> : null}
          </div>
        )
        : null}
    />
    <div className="st-group-title">{zh ? '图像创作' : 'Image creation'}</div>
    {failed ? <div className="model-controls" role="alert">
      {zh ? '无法读取图像设置' : 'Could not load settings'}
      <button type="button" onClick={() => setRevision(n => n + 1)}>{zh ? '重试' : 'Retry'}</button>
    </div> : <div className="st-card">
      <div className="st-row" data-setting="image-model">
        <span className="st-row-title">{zh ? '默认模型' : 'Default model'}</span>
        <Dropdown className="st-select st-select-wide" name="defaultImageModel" align="right" minWidth={320}
          label={zh ? '默认模型' : 'Default model'} disabled={pending || !settings || !keys}
          value={defaultDefault}
          options={[{ value: '', label: auto }, ...configuredOptions]}
          onChange={value => {
            const model = configuredOptions.find(option => option.value === value);
            void save({ defaultProvider: model?.defaultProvider ?? '', defaultModel: model?.defaultModel ?? '' });
          }} />
      </div>
    </div>}
    <div className="st-group-title">{zh ? '本地数据' : 'Local data'}</div>
    <div className="st-card">
      <div className="st-row key-editor" data-setting="history" onKeyDown={e => {
        if (confirm && !pending && e.key === 'Escape') { e.preventDefault(); setConfirm(false); }
      }}>
        <span className="st-row-title">{zh ? '生成历史' : 'Generation history'}</span>
        <div className="model-controls">
          {confirm ? <>
            <span>{zh ? '清空记录并保留原图？' : 'Clear history and keep original files?'}</span>
            <button type="button" disabled={pending} onClick={() => setConfirm(false)}>{zh ? '取消' : 'Cancel'}</button>
            <button type="button" className="danger" name="confirmClearHistory" disabled={pending}
              onClick={() => void history('clear')}>{zh ? '确认清空' : 'Confirm'}</button>
          </> : <>
            <button type="button" name="restoreHistory" disabled={pending} onClick={() => void history('restore')}>
              {zh ? '从本机恢复' : 'Restore from disk'}
            </button>
            <button type="button" name="clearHistory" disabled={pending} onClick={() => setConfirm(true)}>
              {zh ? '清空' : 'Clear'}
            </button>
          </>}
        </div>
      </div>
    </div>
  </div>;
}
