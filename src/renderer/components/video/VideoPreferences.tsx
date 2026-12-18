import { useEffect, useMemo, useState } from 'react';
import type { KeyState } from '@shared/types';
import { videoModels, type VideoProvider, type VideoWorkspaceState } from '@shared/video';
import { getPi } from '../../api';
import { Dropdown } from '../Dropdown';
import { MediaProviderSettings, type MediaProviderOption } from '../MediaProviderSettings';
import {
  rememberProvider, selectedProvider, providerName, providers, VIDEO_KEYS_EVENT, VIDEO_PROVIDER_EVENT,
} from './model';

export function VideoPreferences({ zh, toast }: { zh: boolean; toast(msg: string, error?: boolean): void }) {
  const [model, select] = useState<VideoProvider>(selectedProvider);
  const [keys, setKeys] = useState<KeyState<VideoProvider>>();
  const [keysFailed, setKeysFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [workspace, setWorkspace] = useState<VideoWorkspaceState>({ stored: '', env: '', effective: '' });
  const [workspaceDraft, setWorkspaceDraft] = useState('');
  const [workspaceSaving, setWorkspaceSaving] = useState(false);

  useEffect(() => {
    let current = true;
    setKeysFailed(false);
    const api = getPi();
    if (!api.video?.keys) { setKeysFailed(true); return; }
    void api.video.keys().then(
      result => { if (current) setKeys(result); },
      () => { if (current) setKeysFailed(true); },
    );
    void api.video.workspace?.().then(
      result => {
        if (!current) return;
        setWorkspace(result);
        setWorkspaceDraft(result.stored);
      },
      () => undefined,
    );
    return () => { current = false; };
  }, [revision]);

  const options = useMemo<MediaProviderOption[]>(() => providers.map(provider => ({
    id: provider,
    name: providerName(provider, zh),
    env: videoModels[provider].env,
    models: [{ id: videoModels[provider].id, label: videoModels[provider].name }],
  })), [zh]);

  // Only a stored/environment key makes a provider usable. The preferred
  // default is never evidence of a credential: an unconfigured preference is
  // not shown as the default and the dropdown only offers configured models.
  const usable = (provider: VideoProvider) => {
    const state = keys?.providers[provider];
    return state === 'stored' || state === 'environment';
  };
  const configured = providers.filter(usable);
  const selectedDefault = configured.includes(model) ? model : undefined;

  // The Studio can restore a configured provider after keys change; keep this
  // view in sync with the same remembered selection.
  useEffect(() => {
    const sync = () => select(selectedProvider());
    window.addEventListener(VIDEO_PROVIDER_EVENT, sync);
    return () => window.removeEventListener(VIDEO_PROVIDER_EVENT, sync);
  }, []);

  const saveKey = async (id: string, value: string | null) => {
    const api = getPi();
    if (!api.video?.keys) throw new Error();
    const next = await api.video.keys(id as VideoProvider, value);
    setKeys(next);
    setKeysFailed(false);
    window.dispatchEvent(new Event(VIDEO_KEYS_EVENT));
    return next;
  };

  const saveWorkspace = async (nextValue: string | null) => {
    const api = getPi();
    if (!api.video?.workspace || workspaceSaving) return;
    setWorkspaceSaving(true);
    try {
      const next = await api.video.workspace(nextValue);
      setWorkspace(next);
      setWorkspaceDraft(next.stored);
      toast(next.stored ? (zh ? '已保存百炼业务空间' : 'Workspace saved') : (zh ? '已清除手动配置' : 'Workspace cleared'));
    } catch (error) {
      const msg = error instanceof Error ? error.message.replace(/^Error invoking remote method .*?: (?:Error: )?/, '') : '';
      toast(msg || (zh ? '保存失败' : 'Save failed'), true);
    } finally {
      setWorkspaceSaving(false);
    }
  };

  return <div className="st-pane">
    <MediaProviderSettings
      zh={zh}
      toast={toast}
      kind="video"
      title={zh ? '视频模型' : 'Video models'}
      lead={zh
        ? '填入各服务的 API 密钥即可在视频创作中使用其模型。'
        : 'Add an API key for each service to use its models in Video Studio.'}
      searchPlaceholder={zh ? '搜索视频服务...' : 'Search video providers...'}
      loadingLabel={zh ? '正在读取密钥状态…' : 'Reading key status…'}
      providers={options}
      keys={keys}
      keysFailed={keysFailed}
      onRetry={() => setRevision(n => n + 1)}
      preferred={selectedDefault}
      inputId="video-key-input"
      saveKey={saveKey}
    />
    <div className="st-group-title">{zh ? '视频创作' : 'Video creation'}</div>
    <div className="st-card"><div className="st-row" data-setting="video-model">
      <span className="st-row-title">{zh ? '默认模型' : 'Default model'}</span>
      <Dropdown className="st-select st-select-wide" name="defaultVideoModel" align="right" label={zh ? '视频模型' : 'Video model'}
        disabled={!configured.length}
        options={configured.map(value => ({
          value,
          label: `${videoModels[value].name} · ${providerName(value, zh)}`,
        }))}
        value={selectedDefault ?? ''}
        placeholder={configured.length ? (zh ? '请选择' : 'Select') : (zh ? '未配置' : 'Not configured')}
        onChange={value => { select(value as VideoProvider); rememberProvider(value as VideoProvider); }} />
    </div>
    <div className="st-row" data-setting="bailian-workspace">
      <div className="st-row-copy">
        <span className="st-row-title">{zh ? '百炼业务空间' : 'Bailian Workspace'}</span>
        <span className="st-row-sub">
          {workspace.effective
            ? `${workspace.effective}.cn-beijing.maas.aliyuncs.com`
            : (zh ? '按量付费需填写业务空间 ID 或专属域名（可识别 DASHSCOPE_WORKSPACE_ID）' : 'Workspace ID or host (reads DASHSCOPE_WORKSPACE_ID)')}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input
          type="text"
          name="bailianWorkspace"
          className="st-input"
          style={{ width: 210 }}
          value={workspaceDraft}
          disabled={workspaceSaving}
          placeholder={workspace.env || (zh ? '例如 llm-xxxx' : 'e.g. llm-xxxx')}
          aria-label={zh ? '百炼业务空间 ID' : 'Bailian Workspace ID'}
          onChange={event => setWorkspaceDraft(event.target.value)}
        />
        <button
          type="button"
          className="st-btn"
          disabled={workspaceSaving || workspaceDraft.trim() === workspace.stored}
          onClick={() => void saveWorkspace(workspaceDraft.trim() || null)}
        >
          {zh ? '保存' : 'Save'}
        </button>
      </div>
    </div></div>
  </div>;
}
