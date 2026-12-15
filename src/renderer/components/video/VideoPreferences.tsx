import { useEffect, useMemo, useState } from 'react';
import type { KeyState } from '@shared/types';
import { videoModels, type VideoProvider } from '@shared/video';
import { getPi } from '../../api';
import { Dropdown } from '../Dropdown';
import { MediaProviderSettings, type MediaProviderOption } from '../MediaProviderSettings';
import { rememberProvider, selectedProvider, providerName, providers, VIDEO_KEYS_EVENT } from './model';

export function VideoPreferences({ zh, toast }: { zh: boolean; toast(msg: string, error?: boolean): void }) {
  const [model, select] = useState<VideoProvider>(selectedProvider);
  const [keys, setKeys] = useState<KeyState<VideoProvider>>();
  const [keysFailed, setKeysFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    setKeysFailed(false);
    const api = getPi();
    if (!api.video?.keys) { setKeysFailed(true); return; }
    void api.video.keys().then(
      result => { if (current) setKeys(result); },
      () => { if (current) setKeysFailed(true); },
    );
    return () => { current = false; };
  }, [revision]);

  const options = useMemo<MediaProviderOption[]>(() => providers.map(provider => ({
    id: provider,
    name: providerName(provider, zh),
    env: videoModels[provider].env,
    models: [{ id: videoModels[provider].id, label: videoModels[provider].name }],
  })), [zh]);

  const saveKey = async (id: string, value: string | null) => {
    const api = getPi();
    if (!api.video?.keys) throw new Error();
    const next = await api.video.keys(id as VideoProvider, value);
    setKeys(next);
    setKeysFailed(false);
    window.dispatchEvent(new Event(VIDEO_KEYS_EVENT));
    return next;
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
      preferred={model}
      inputId="video-key-input"
      saveKey={saveKey}
    />
    <div className="st-group-title">{zh ? '视频创作' : 'Video creation'}</div>
    <div className="st-card"><div className="st-row" data-setting="video-model">
      <span className="st-row-title">{zh ? '默认模型' : 'Default model'}</span>
      <Dropdown className="st-select st-select-wide" name="defaultVideoModel" align="right" label={zh ? '视频模型' : 'Video model'}
        options={providers.map(value => ({ value, label: videoModels[value].name }))} value={model}
        onChange={value => { select(value as VideoProvider); rememberProvider(value as VideoProvider); }} />
    </div></div>
  </div>;
}
