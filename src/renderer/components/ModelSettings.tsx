import { useEffect, useRef, useState } from 'react';
import type { KeyState, MediaProvider, MediaSettings, MediaSettingsPatch, TextProvider } from '@shared/types';
import type { VideoProvider } from '@shared/video';
import { getPi } from '../api';
import { Dropdown } from './Dropdown';
import './ModelSettings.css';

type Common = { zh: boolean; toast(message: string, error?: boolean): void };
type HistoryAction = 'restore' | 'clear';

export function KeyEditor<P extends string>({ zh, toast, labels, initial, kind, change, known = [] }: Common & {
  kind: 'image' | 'text' | 'video';
  labels: Record<P, string>;
  initial: P;
  known?: string[];
  change(): void;
}) {
  // Follow the configured model until the user explicitly picks a provider
  // or begins editing. A late model response must not retarget entered keys.
  const [chosen, select] = useState<P>();
  const provider = chosen ?? initial;
  const [state, setState] = useState<KeyState<P>>();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const image = kind === 'image';
  const id = image ? 'studio-key-input' : kind + '-key-input';
  const status = state?.providers[provider];
  const available = state?.encryptedStorage;
  const detail = (id: P) => {
    switch (state?.providers[id]) {
      case 'stored': return zh ? '已保存' : 'Saved';
      case 'environment': return zh ? '环境变量' : 'Environment';
      case 'unavailable': return zh ? '需更新' : 'Replace key';
      default: return known.includes(id) ? 'pi' : undefined;
    }
  };
  const placeholder = status === 'stored' ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
    : status === 'environment' ? (zh ? '来自环境变量' : 'Using environment variable')
    : status === 'unavailable' ? (zh ? '无法解密，请重新输入' : 'Cannot decrypt · replace key')
    : known.includes(provider) ? (zh ? '已由 pi 提供' : 'Provided by pi')
    : (zh ? '输入 API 密钥' : 'Enter API key');

  useEffect(() => {
    let current = true;
    setFailed(false);
    const api = getPi();
    const read = image ? api.mediaKeys : kind === 'video' ? api.video?.keys : api.textKeys;
    if (!read) { setFailed(true); return; }
    void read().then(
      result => { if (current) setState(result as KeyState<P>); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [image, kind, revision]);

  const save = async (remove: boolean) => {
    const value = remove ? null : input.current?.value.trim();
    if (pending || !state) return;
    if (!remove && !value) {
      input.current?.focus();
      toast(zh ? '请输入有效的 API 密钥' : 'Enter an API key', true);
      return;
    }
    select(provider);
    setPending(true);
    try {
      const api = getPi();
      const result = image ? await api.mediaKeys?.(provider as MediaProvider, value)
        : kind === 'video' ? await api.video?.keys(provider as VideoProvider, value)
        : await api.textKeys?.(provider as TextProvider, value);
      if (!result) throw new Error();
      setState(result as KeyState<P>);
      if (input.current) input.current.value = '';
      setConfirm(false);
      change();
      toast(remove ? (zh ? '密钥已移除' : 'Key removed') : (zh ? '密钥已保存' : 'Key saved'));
    } catch {
      toast(zh ? '无法更新密钥' : 'Could not update key', true);
    } finally { setPending(false); }
  };
  return <>
    <div className="st-group-title">{zh ? 'API 密钥' : 'API keys'}</div>
    <div className="st-card">
      <div data-setting="provider" className="st-row">
        <span className="st-row-title">{zh ? '供应商' : 'Provider'}</span>
        <Dropdown className="st-select st-select-wide" align="right" minWidth={252}
          label={zh ? '供应商' : 'Provider'} name={kind + 'Provider'} value={provider} disabled={pending}
          options={(Object.keys(labels) as P[]).map(value => ({ value, label: labels[value], detail: detail(value) }))}
          onChange={next => { select(next); setConfirm(false); }} />
      </div>
      <form data-setting="key" className={'st-row key-editor ' + kind + '-key-editor'} noValidate onKeyDown={event => {
        if (confirm && event.key === 'Escape' && !pending) { event.preventDefault(); setConfirm(false); }
      }} onSubmit={event => {
        event.preventDefault();
        if (!confirm) void save(false);
      }}>
        <label htmlFor={id} className="st-row-title">{zh ? '密钥' : 'Key'}</label>
        <div className="model-controls">
          {failed ? <>
            <span role="alert">{zh ? '无法读取密钥状态' : 'Could not load key status'}</span>
            <button type="button" onClick={() => setRevision(n => n + 1)}>{zh ? '重试' : 'Retry'}</button>
          </> : confirm ? <>
            <span>{zh ? '移除本机保存的密钥？' : 'Remove this saved key?'}</span>
            <button type="button" disabled={pending} onClick={() => setConfirm(false)}>{zh ? '取消' : 'Cancel'}</button>
            <button type="button" className="danger" name="confirm-remove" disabled={pending}
              onClick={() => void save(true)}>{zh ? '确认移除' : 'Remove key'}</button>
          </> : <>
            <input key={provider} id={id} ref={input} type="password" autoComplete="new-password" spellCheck={false}
              onFocus={() => select(provider)}
              required maxLength={4096} disabled={!available || pending} placeholder={available === false
                ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable') : placeholder} />
            <button type="submit" disabled={!available || pending}>{zh ? '保存' : 'Save'}</button>
            {(status === 'stored' || status === 'unavailable') &&
              <button type="button" name="remove" disabled={pending} onClick={() => { select(provider); setConfirm(true); }}>
                {zh ? '移除' : 'Remove'}
              </button>}
          </>}
        </div>
      </form>
    </div>
  </>;
}

export function TextCredentials({ zh, toast, onChange, providers, preferred }: Common & {
  onChange(): void; providers: string[]; preferred?: string;
}) {
  const labels: Record<TextProvider, string> = {
    openai: 'OpenAI',
    'qwen-token-plan-individual-cn': zh ? '千问个人版 · 中国内地' : 'Qwen Individual · China',
    'qwen-token-plan-cn': zh ? '千问团队版 · 中国内地' : 'Qwen Team · China',
    'qwen-token-plan-individual': zh ? '千问个人版 · 国际' : 'Qwen Individual · Global',
    'qwen-token-plan': zh ? '千问团队版 · 国际' : 'Qwen Team · Global',
    deepseek: 'DeepSeek', anthropic: 'Anthropic', google: 'Google Gemini',
    'zai-coding-cn': zh ? '智谱 · Coding Plan' : 'Z.ai Coding · China',
    zai: 'Z.ai', 'moonshotai-cn': zh ? '月之暗面' : 'Moonshot AI', openrouter: 'OpenRouter',
  };
  const initial = preferred && Object.hasOwn(labels, preferred) ? preferred as TextProvider : 'openai';
  return <KeyEditor kind="text" zh={zh} toast={toast} initial={initial} labels={labels} known={providers} change={onChange} />;
}

const reload = () => window.dispatchEvent(new CustomEvent('safine:media-reload'));

export function ImagePreferences({ zh, toast, initialProvider, onHistory }: Common & {
  initialProvider?: MediaProvider;
  onHistory(action: HistoryAction): Promise<boolean>;
}) {
  const [settings, setSettings] = useState<MediaSettings>();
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
        setBudget(String(result.spend.limitCny));
      }
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [revision]);
  const save = async (patch: MediaSettingsPatch) => {
    if (pending) return;
    setPending(true);
    try {
      const next = await getPi().mediaSettings?.(patch);
      if (!next) throw new Error();
      if ('limitCny' in patch) setBudget(String(next.spend.limitCny));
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
  const options = settings?.providers.flatMap(provider => provider.models.map(model => ({
    value: JSON.stringify([provider.id, model.id]), label: model.label, detail: provider.label,
    defaultProvider: provider.id, defaultModel: model.id,
  }))) ?? [];
  const auto = zh ? '自动' : 'Automatic';
  const amount = Number(budget);
  const invalid = !!settings && (!budget.trim() || !Number.isFinite(amount) || amount < 0 || amount > 100000
    || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8);
  const changed = !!settings && !invalid && amount !== settings.spend.limitCny;
  const limitNote = invalid ? (zh ? '请输入 0–100000 的金额，最多两位小数' : 'Use 0–100,000, with up to two decimal places')
    : settings && amount <= settings.spend.cny
      ? (zh ? '达到上限后暂停生成' : 'Generation pauses at the limit') : '';
  return <div className="st-pane">
    <h2 className="st-title">{zh ? '图像模型' : 'Image models'}</h2>
    <div className="st-group-title">{zh ? '图像创作' : 'Image creation'}</div>
    {failed ? <div className="model-controls" role="alert">
      {zh ? '无法读取图像设置' : 'Could not load settings'}
      <button type="button" onClick={() => setRevision(n => n + 1)}>{zh ? '重试' : 'Retry'}</button>
    </div> : <div className="st-card">
      <div className="st-row" data-setting="image-model">
        <span className="st-row-title">{zh ? '默认模型' : 'Default model'}</span>
        <Dropdown className="st-select st-select-wide" name="defaultImageModel" align="right" minWidth={320}
          label={zh ? '默认模型' : 'Default model'} disabled={pending || !settings}
          value={settings?.defaultModel ? JSON.stringify([settings.defaultProvider, settings.defaultModel]) : ''}
          options={[{ value: '', label: auto }, ...options]}
          onChange={value => {
            const model = options.find(option => option.value === value);
            void save({ defaultProvider: model?.defaultProvider ?? '', defaultModel: model?.defaultModel ?? '' });
          }} />
      </div>
      <form className="st-row key-editor" data-setting="budget" noValidate onSubmit={event => {
        event.preventDefault();
        if (changed) void save({ limitCny: amount });
      }}>
        <div className="st-row-text">
          <label className="st-row-title" htmlFor="image-limit">{zh ? '单次运行费用上限' : 'Spend limit per launch'}</label>
          {limitNote && <div className="st-row-desc" id="budget-note" role={invalid ? 'alert' : 'status'}>{limitNote}</div>}
        </div>
        <div className="model-controls">
          {settings && <span className="num">{zh ? '已用' : 'Used'} ¥{settings.spend.cny.toFixed(2)}</span>}
          <label className="model-budget"><span>¥</span><input type="number" id="image-limit" value={budget} min="0" max="100000"
            step="0.01" required disabled={!settings || pending} onChange={e => setBudget(e.target.value)}
            aria-invalid={invalid} aria-describedby={limitNote ? 'budget-note' : undefined}
            onKeyDown={e => {
              if (e.key === 'Escape' && settings && (invalid || changed)) {
                e.preventDefault();
                setBudget(String(settings.spend.limitCny));
              }
            }} /></label>
          <button type="submit" disabled={pending || !changed}>
            {zh ? '保存' : 'Save'}
          </button>
        </div>
      </form>
    </div>}
    <KeyEditor<MediaProvider> kind="image" zh={zh} toast={toast}
      initial={initialProvider ?? (settings?.defaultProvider === 'openai' ? 'openai' : 'ark')}
      labels={{ ark: zh ? '火山方舟' : 'Volcengine Ark', openai: 'OpenAI' }} change={reload} />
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
