import { useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Upload, X } from 'lucide-react';
import type { BotConfig } from '@shared/bot';
import { getPi } from '../api';
import { errorText } from '../utils';

export function BotAvatar({ avatar }: { avatar: string }) {
  return <span className="bot-avatar" aria-hidden="true">
    {avatar.startsWith('data:image/') ? <img alt="" src={avatar} /> : avatar}
  </span>;
}

export function BotProfile({ config, zh, close, save }: {
  config: BotConfig;
  zh: boolean;
  close(): void;
  save(next: BotConfig): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(config);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [original, setOriginal] = useState(config);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let valid = true;
    const el = ref.current!;
    el.showModal();
    // Read MEMORY.md afresh. A running job may have updated it outside the window.
    void getPi().bot?.get().then(next => {
      if (valid) { setDraft(next); setOriginal(next); setLoading(false); }
    }).catch(err => { if (valid) setError(errorText(err)); });
    return () => { valid = false; el.close(); };
  }, []);
  const update = (next: Partial<BotConfig>) => setDraft(prev => ({ ...prev, ...next }));
  const browse = async () => {
    try {
      const cwd = await getPi().pickFolder?.();
      if (cwd) update({ cwd });
    } catch (err) { setError(errorText(err)); }
  };
  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) throw Error();
      const image = await createImageBitmap(file, { resizeWidth: 192 });
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 192;
      const size = Math.min(image.width, image.height);
      canvas.getContext('2d')!.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 192, 192);
      image.close();
      update({ avatar: canvas.toDataURL('image/png') });
    } catch {
      setError(zh ? '请选择不超过 8 MB 的 PNG、JPEG 或 WebP 图片。' : 'Choose a PNG, JPEG or WebP up to 8 MB.');
    } finally { setBusy(false); }
  };
  const submit = async () => {
    const api = getPi().bot;
    if (!api || busy) return;
    setBusy(true);
    setError('');
    try {
      const patch = Object.fromEntries(Object.entries(draft).filter(([k,v]) => original[k as keyof BotConfig] !== v));
      if (patch.memory !== undefined && (await api.get()).memory !== original.memory) {
        throw Error(zh ? 'Pi 刚更新了记忆，请先复制你的修改，再重新打开此页。' : 'Memory changed. Copy your edits and reopen the profile.');
      }
      save(await api.save(patch));
      close();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  const presets = zh ? [
    ['代码审查', '审查代码变更，按影响程度列出风险、复现步骤和验证建议。在我确认前不修改文件。'],
    ['项目助理', '跟踪当前项目的进展、阻塞点和下一步行动。总结时附上相关文件和可核对的依据。'],
    ['研究助手', '整理资料，按主题归纳证据与不同观点，保留原始来源，标记尚未确认的信息。'],
  ] : [
    ['Code review', 'Review changes and prioritize risks, reproduction steps and tests. Ask me before editing files.'],
    ['Project assistant', 'Track progress, blockers and next steps. Link to supporting files and evidence.'],
    ['Research', 'Organize sources by topic, contrast findings, preserve citations and flag uncertainties.'],
  ];
  return <dialog ref={ref} className="bot-profile" aria-labelledby="bot-profile-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      <header><h2 id="bot-profile-title">{zh ? '智能体设置' : 'Bot settings'}</h2>
        <button type="button" className="icon-btn" disabled={busy} onClick={close} aria-label={zh ? '关闭' : 'Close'}><X size={16}/></button>
      </header>
      <fieldset disabled={busy || loading}>
        <div className="bot-profile-row">
          <label className="bot-upload" title={zh ? '上传头像' : 'Upload picture'}>
            <BotAvatar avatar={draft.avatar} /><Upload size={12}/>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => void upload(e.target.files?.[0])}/>
          </label>
          <label className="bot-field grow">{zh ? '名称' : 'Name'}
            <input value={draft.name} required maxLength={48} onChange={e => update({ name: e.target.value })}/>
          </label>
          <label className="bot-switch"><input type="checkbox" checked={draft.enabled}
            onChange={e => update({ enabled: e.target.checked })}/>{zh ? '启用' : 'Enabled'}</label>
        </div>
        <div className="bot-chips">{['π','🌊','🌱','🌙','🪐'].map(avatar =>
          <button type="button" key={avatar} aria-pressed={draft.avatar === avatar} onClick={() => update({ avatar })}>{avatar}</button>)}
        </div>
        {!draft.enabled && <small>{zh ? '停用后暂停新请求和自动化，已有对话与记忆会保留。' : 'New jobs and automations pause. Chats and memory remain available.'}</small>}
        <label className="bot-field">{zh ? '默认工作目录' : 'Default folder'}
          <button type="button" className="bot-folder" title={draft.cwd} onClick={() => void browse()}>
            <FolderOpen size={15}/><span dir="rtl"><bdi>{draft.cwd}</bdi></span>
          </button>
        </label>
        <label className="bot-field">{zh ? '职责与工作方式' : 'Purpose and instructions'}
          <textarea rows={3} value={draft.purpose} maxLength={8000} placeholder={zh ? '告诉 Pi 主要负责什么、如何交付结果…' : 'What should Pi do and how?'}
            onChange={e => update({ purpose: e.target.value })}/>
        </label>
        <div className="bot-chips">{presets.map(([label,text]) => <button type="button" key={label}
          onClick={() => update({ purpose: [draft.purpose.trim(), text].filter(Boolean).join('\n').slice(0,8000) })}>+ {label}</button>)}</div>
        <label className="bot-field">{zh ? '长期记忆' : 'Long-term memory'}
          <textarea rows={5} value={draft.memory} maxLength={32000} onChange={e => update({ memory: e.target.value })}/>
          <small>{zh ? '这些内容会用于所有 Pi 智能体对话和自动化。请勿存放密码或密钥。' : 'Shared by Pi Bot chats and automations. Leave out passwords and keys.'}</small>
        </label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <footer><span>pi · {zh ? '本机' : 'Local'} · @pi</span>
        <button className="bot-primary" type="submit" disabled={!draft.name.trim() || busy || loading}><Check size={15}/>{zh ? '保存' : 'Save'}</button>
      </footer>
    </form>
  </dialog>;
}
