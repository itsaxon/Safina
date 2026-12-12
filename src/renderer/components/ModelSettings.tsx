import { useEffect, useRef, useState } from 'react';
import type { KeyState, MediaProvider, MediaSettings, MediaSettingsPatch, TextProvider } from '@shared/types';
import { getPi } from '../api';
import { Dropdown } from './Dropdown';
import './ModelSettings.css';

type Common = { zh: boolean; toast(message: string, error?: boolean): void };
type HistoryAction = 'restore' | 'clear';

function KeyEditor<P extends string>({ zh, toast, labels, initial, kind, change, known = [] }: Common & {
  kind: 'image' | 'text';
  labels: Record<P, string>;
  initial: P;
  known?: string[];
  change(): void;
}) {
  const [provider, select] = useState(initial);
  const [state, setState] = useState<KeyState<P>>();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const image = kind === 'image';
  const id = image ? 'studio-key-input' : 'text-key-input';
  const status = state?.providers[provider];
  const available = state?.encryptedStorage;
  const placeholder = status === 'stored' ? (zh ? '已保存 · 输入新密钥替换' : 'Saved · enter a new key to replace')
    : status === 'environment' ? (zh ? '来自环境变量' : 'Using environment variable')
    : status === 'unavailable' ? (zh ? '无法解密，请重新输入' : 'Cannot decrypt · replace key')
    : known.includes(provider) ? (zh ? '已由 pi 提供' : 'Provided by pi')
    : (zh ? '输入 API 密钥' : 'Enter API key');

  useEffect(() => {
    let current = true;
    const api = getPi();
    const read = image ? api.mediaKeys : api.textKeys;
    if (!read) { setFailed(true); return; }
    void read().then(
      result => { if (current) setState(result as KeyState<P>); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [image]);

  const save = async (remove: boolean) => {
    const value = remove ? null : input.current?.value.trim();
    if (pending || (!remove && !value)) return;
    setPending(true);
    try {
      const api = getPi();
      const result = image ? await api.mediaKeys?.(provider as MediaProvider, value)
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
      <div className="st-row">
        <span className="st-row-title">{zh ? '供应商' : 'Provider'}</span>
        <Dropdown className="st-select st-select-wide" align="right" minWidth={252}
          label={zh ? '供应商' : 'Provider'} name={kind + 'Provider'} value={provider} disabled={pending}
          options={(Object.keys(labels) as P[]).map(value => ({ value, label: labels[value] }))}
          onChange={next => { select(next); setConfirm(false); }} />
      </div>
      <form className={'st-row key-editor ' + kind + '-key-editor'} onSubmit={event => {
        event.preventDefault();
        if (!confirm) void save(false);
      }}>
        <label htmlFor={id} className="st-row-title">{zh ? '密钥' : 'Key'}</label>
        <div className="model-controls">
          {confirm ? <>
            <span>{zh ? '移除本机保存的密钥？' : 'Remove this saved key?'}</span>
            <button type="button" onClick={() => setConfirm(false)}>{zh ? '取消' : 'Cancel'}</button>
            <button type="button" className="danger" name="confirm-remove" disabled={pending}
              onClick={() => void save(true)}>{zh ? '确认移除' : 'Remove key'}</button>
          </> : <>
            <input key={provider} id={id} ref={input} type="password" autoComplete="new-password" spellCheck={false}
              required maxLength={4096} disabled={!available || pending} placeholder={failed || available === false
                ? (zh ? '系统加密存储不可用' : 'Encrypted storage unavailable') : placeholder} />
            <button type="submit" disabled={!available || pending}>{zh ? '保存' : 'Save'}</button>
            {(status === 'stored' || status === 'unavailable') &&
              <button type="button" name="remove" disabled={pending} onClick={() => setConfirm(true)}>
                {zh ? '移除' : 'Remove'}
              </button>}
          </>}
        </div>
      </form>
    </div>
  </>;
}

export function TextCredentials({ zh, toast, onChange, providers }: Common & { onChange(): void; providers: string[] }) {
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
  return <KeyEditor kind="text" zh={zh} toast={toast} initial="openai" labels={labels} known={providers} change={onChange} />;
}

const reload = () => window.dispatchEvent(new CustomEvent('safina:media-reload'));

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
  return <div className="st-pane">
    <h2 className="st-title">{zh ? '图像模型' : 'Image models'}</h2>
    <div className="st-group-title">{zh ? '图像创作' : 'Image creation'}</div>
    {failed ? <div className="model-controls" role="alert">
      {zh ? '无法读取图像设置' : 'Could not load settings'}
      <button type="button" onClick={() => setRevision(n => n + 1)}>{zh ? '重试' : 'Retry'}</button>
    </div> : <div className="st-card">
      <div className="st-row">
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
      <form className="st-row key-editor" onSubmit={event => { event.preventDefault(); void save({ limitCny: Number(budget) }); }}>
        <label className="st-row-title" htmlFor="image-limit">{zh ? '单次运行费用上限' : 'Spend limit per launch'}</label>
        <div className="model-controls">
          {settings && <span className="num">{zh ? '已用' : 'Used'} ¥{settings.spend.cny.toFixed(2)}</span>}
          <label className="model-budget"><span>¥</span><input type="number" id="image-limit" value={budget} min="0" max="100000"
            step="0.01" required disabled={!settings || pending} onChange={e => setBudget(e.target.value)} /></label>
          <button type="submit" disabled={pending || !settings || Number(budget) === settings.spend.limitCny}>
            {zh ? '保存' : 'Save'}
          </button>
        </div>
      </form>
    </div>}
    <KeyEditor<MediaProvider> kind="image" zh={zh} toast={toast} initial={initialProvider ?? 'ark'}
      labels={{ ark: zh ? '火山方舟' : 'Volcengine Ark', openai: 'OpenAI' }} change={reload} />
    <div className="st-group-title">{zh ? '本地数据' : 'Local data'}</div>
    <div className="st-card">
      <div className="st-row key-editor">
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
