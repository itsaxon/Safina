import { useState } from 'react';
import { videoModels, type VideoProvider, type WriterAction } from '@shared/video';
import { Dropdown } from '../Dropdown';
import { KeyEditor } from '../ModelSettings';

const key = 'safine:video-provider';
export function selectedProvider(): VideoProvider {
  const value = localStorage.getItem(key);
  return value && Object.hasOwn(videoModels, value) ? value as VideoProvider : 'ark';
}
export const instruction = (action: WriterAction) => localStorage.getItem('safine:writer:' + action) ?? '';
export const models = (Object.keys(videoModels) as VideoProvider[]).map(value => ({ value, label: videoModels[value].name }));

export function VideoPreferences({ zh, toast }: { zh: boolean; toast(msg: string, error?: boolean): void }) {
  const [model, select] = useState(selectedProvider);
  const [action, choose] = useState<WriterAction>('plan');
  const names = zh ? ['智能规划','剧本改写','素材提取','分镜拆解','优化提示词'] :
    ['Planning','Script','Assets','Storyboard','Prompts'];
  return <div className="st-pane">
    <h2 className="st-title">{zh ? '视频模型' : 'Video models'}</h2>
    <div className="st-card"><div className="st-row" data-setting="video-model">
      <span className="st-row-title">{zh ? '默认模型' : 'Default model'}</span>
      <Dropdown className="st-select st-select-wide" name="defaultVideoModel" align="right" label={zh ? '视频模型' : 'Video model'}
        options={models} value={model} onChange={value => { localStorage.setItem(key, value); select(value); window.dispatchEvent(new Event('safine:video-provider')); }} />
    </div></div>
    <KeyEditor key={model} kind="video" initial={model} zh={zh} toast={toast}
      labels={{ ark: zh ? '火山方舟' : 'Volcengine', wan: zh ? '阿里云百炼' : 'Alibaba Cloud', minimax: 'MiniMax' }} change={() => {}} />
    <div className="st-group-title">{zh ? '创作指令' : 'Writing instructions'}</div>
    <div className="st-card"><div className="st-row" data-setting="writers">
      <span className="st-row-title">{zh ? '步骤' : 'Step'}</span>
      <Dropdown className="st-select" align="right" label={zh ? '步骤' : 'Step'} value={action} onChange={choose}
        options={(['plan','rewrite','extract','storyboard','prompts'] as const).map((value,i) => ({ value,label:names[i] }))} />
    </div>
      <textarea key={action} className="st-instructions-area" rows={5} maxLength={2000} defaultValue={instruction(action)}
        aria-label={names[['plan','rewrite','extract','storyboard','prompts'].indexOf(action)]}
        placeholder={zh ? '附加指令（可选）' : 'Optional instructions'}
        onChange={e => localStorage.setItem('safine:writer:' + action, e.target.value)} />
    </div>
  </div>;
}
