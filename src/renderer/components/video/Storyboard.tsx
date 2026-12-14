import { useEffect, useState } from 'react';
import { ChevronLeft, Clapperboard, Film, ImagePlus, Images, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { resolutions, type Shot, type VideoMode, type VideoProvider } from '@shared/video';
import { Dropdown } from '../Dropdown';
import type { PanelProps } from './VideoStudio';
import { assignTake, blankShot, depicted, fileUrl, movieInput, snapshot, stillRefs } from './production';
import { models, selectedProvider } from './VideoPreferences';
import './Storyboard.css';

const number = (index: number) => String(index + 1).padStart(2, '0');

export default function Storyboard({ project, episode, production, pick, write, confirm, zh }: PanelProps) {
  const [current, select] = useState('');
  const [provider, setProvider] = useState(selectedProvider);
  const [quality, setQuality] = useState<Partial<Record<VideoProvider,string>>>({});
  const resolution = quality[provider] ?? resolutions[provider][0];
  const [audio, setAudio] = useState(true);
  const [compare, setCompare] = useState('');
  useEffect(() => {
    const reload = () => setProvider(selectedProvider());
    window.addEventListener('safine:video-provider', reload);
    return () => window.removeEventListener('safine:video-provider', reload);
  }, []);
  const t = (a: string,b: string) => zh ? a : b;
  const { shots } = episode;
  const { busy, enqueue, warn } = production;
  const index = Math.max(0,shots.findIndex(s => s.id === current));
  const shot = shots[index];
  const save = production.bind(project,episode);
  function edit(item: Shot, apply: (s: Shot) => void) {
    save((_,e) => {
      const row = e.shots.find(v => v.id === item.id);
      if (row) apply(row);
    });
  }
  function patch(fields: Partial<Shot>) { edit(shot,s => Object.assign(s,fields)); }
  function add() {
    const item = blankShot();
    save((_,e) => e.shots.push(item));
    select(item.id);
  }
  function remove() {
    confirm(t('删除当前镜头并保留素材？','Remove this shot and keep its media?'), () => {
      save((_,e) => { snapshot(e); e.shots = e.shots.filter(s => s.id !== shot.id); });
      select(shots[index + 1]?.id || shots[index - 1]?.id || '');
    });
  }
  function frame(item: Shot, id: string) {
    edit(item,s => {
      s.frames = [...new Set([...s.frames, id])];
      if (s.mode === 'text') s.mode = 'first';
    });
  }
  function still(item: Shot) {
    const prompt = [project.style,item.description,item.prompt,...depicted(project,item).map(a=>a.name + ' ' + a.prompt)]
      .filter(Boolean).join('\n');
    enqueue(t('画面 ','Still ') + number(shots.indexOf(item)), {
      kind:'image', prompt, ratio:project.ratio, references:stillRefs(project,item).slice(0,4),
    }, ({file}) => { if (file) frame(item,file.id); });
  }
  const described = (item: Shot) => Boolean(item.prompt.trim() || item.description.trim());
  function movies(items: Shot[], resume = false) {
    const jobs = items.map(s => ({
      shot:s, input:resume && s.pending ? s.pending.request : { ...movieInput(project,s,provider,audio), resolution },
      taskId:resume ? s.pending?.taskId : undefined,
    }));
    const missing = jobs.find(({input}) => input.mode !== 'text' && input.references.length < (input.mode === 'frames' ? 2 : 1));
    if (missing) {
      warn(t('请补充参考图或更换模式 · 镜头 ','Add reference images or change the mode · Shot ') + number(shots.indexOf(missing.shot)));
      return;
    }
    for (const { shot:item, input, taskId } of jobs) {
      enqueue(t('视频 ','Video ') + number(shots.indexOf(item)), { kind:'movie', input, taskId }, ({file}) => {
        if (file) edit(item,s => { assignTake(s,file); s.duration = input.duration; delete s.pending; });
      }, id => edit(item,s => { s.pending = {taskId:id, request:input}; }),
        () => edit(item,s => { s.failed = true; }));
    }
  }
  const batch = shots.filter(s => !s.clip && !s.pending && described(s));
  const failed = shots.filter(s => s.failed && described(s));
  const stills = shots.filter(s => !s.frames.length && described(s));
  const refs = shot ? stillRefs(project,shot) : [];
  const versions = shot?.versions ?? [];
  const comparing = versions.includes(compare) && compare !== shot?.clip;
  const input = shot && movieInput(project,shot,provider,audio);
  const modeLabels = zh ? ['文生视频','首帧','首尾帧','多图参考'] : ['Text','First frame','First & last','References'];
  const modes = (['text','first','frames','reference'] as VideoMode[]).map((value,i) => ({value,label:modeLabels[i]}));
  return <div className="vs-board">
    <div className="vs-row vs-board-tools">
      <button className="vs-alt" data-drama="add-shot" disabled={busy} onClick={add}><Plus/>{t('镜头','Shot')}</button>
      <button data-drama="storyboard" disabled={busy || !(episode.script || episode.source).trim()}
        onClick={() => write('storyboard')}><Clapperboard/>{t('拆解分镜','Storyboard')}</button>
      <button data-drama="prompts" disabled={busy || !shot} onClick={()=>write('prompts')}><Sparkles/>{t('优化提示词','Improve prompts')}</button>
      <span/>
      {!!failed.length && <button disabled={busy} onClick={()=>confirm(
        t('重新提交 ' + failed.length + ' 个失败的视频任务？可能再次计费。','Resubmit ' + failed.length + ' failed videos? New charges may apply.'),
        ()=>movies(failed))}><RefreshCw/>{t('重试失败','Retry failed')}</button>}
      <button disabled={busy || !stills.length} onClick={()=>confirm(
        t('生成 ' + stills.length + ' 张分镜图？','Generate ' + stills.length + ' stills?'),()=>stills.forEach(still))}>
        <Images/>{t('批量生图','Batch stills')}</button>
      <button className="vs-alt" disabled={busy || !batch.length} onClick={()=>confirm(
        t('生成 ' + batch.length + ' 个视频？','Generate ' + batch.length + ' videos?'),()=>movies(batch))}>
        <Film/>{t('批量生成','Batch videos')}</button>
    </div>
    {!shot ? <div className="vs-empty"><Clapperboard/>{t('暂无分镜','No shots')}</div> :
      <div className="vs-shots">
        <nav aria-label={t('镜头','Shots')}>{shots.map((s,i) => {
          const cover = stillRefs(project,s)[0];
          return <button key={s.id} aria-pressed={s.id === shot.id} onClick={()=>{ select(s.id); setCompare(''); }}>
            <small>{number(i)}</small>
            {cover ? <img src={fileUrl(cover)} alt="" loading="lazy"/> : s.clip ? <Film/> : <Clapperboard/>}
            <span>{s.description || s.prompt || t('新镜头','New shot')}</span><small>{s.duration}s</small>
          </button>;
        })}</nav>
        <div className="vs-screen">
          <div className="vs-player">
            {shot.clip ? <video key={shot.clip} controls src={fileUrl(shot.clip)}/> : refs[0] ?
              <img src={fileUrl(refs[0])} alt={shot.description}/> : <Clapperboard/>}
            {comparing && <video src={fileUrl(compare)} controls/>}
          </div>
          <div className="vs-row vs-takes">
            <button onClick={()=>pick('video',file=>edit(shot,s=>assignTake(s,file)))} disabled={busy}>
              <Plus/>{t('使用视频','Use video')}</button>
            {versions.map((id,i)=><button key={id} aria-pressed={id === shot.clip}
              onClick={()=>patch({clip:id,start:0})}>V{versions.length-i}</button>)}
            {versions.length>1 && <Dropdown label={t('对比','Compare')} align="right"
              value={comparing ? compare : ''} onChange={setCompare}
              options={[{value:'',label:t('对比','Compare')},...versions.map((value,i)=>({value,label:t('对比 ','Compare ')+'V'+(versions.length-i)}))
                .filter(v=>v.value!==shot.clip)]}/>}
          </div>
          <div className="vs-row vs-frames">
            {refs.map((id,i) => <div key={id} className="vs-frame" data-active={input.references.includes(id)}>
              <img alt={String(i+1)} src={fileUrl(id)}/>
              {shot.frames.includes(id) && <button disabled={busy} aria-label={t('移除','Remove')}
                onClick={()=>patch({ frames:shot.frames.filter(x=>x!==id) })}><X/></button>}
              {i>0 && <button className="vs-first" disabled={busy} aria-label={t('设为首帧','Move to front')}
                onClick={()=>patch({frames:[id,...shot.frames.filter(x=>x!==id)]})}><ChevronLeft/></button>}
            </div>)}
            <button disabled={busy} onClick={()=>pick('image',f=>frame(shot,f.id))}><ImagePlus/>{t('参考图','Image')}</button>
            <button disabled={busy || !described(shot)} className="vs-alt" onClick={()=>still(shot)}><Sparkles/>{t('生成分镜图','Generate still')}</button>
          </div>
        </div>
        <div className="vs-shot-edit">
          <div className="vs-row"><h3>{t('镜头 ','Shot ')+number(index)}</h3>
            <button disabled={busy} aria-label={t('删除镜头','Remove shot')} onClick={remove}><Trash2/></button></div>
          <label>{t('画面','Description')}<textarea rows={2} value={shot.description} readOnly={busy}
            onChange={e=>patch({description:e.target.value})}/></label>
          <label>{t('视频提示词','Video prompt')}<textarea rows={4} name="shotPrompt" value={shot.prompt} readOnly={busy}
            placeholder={t('镜头运动、动作、@资产','Camera, action, @asset')} onChange={e=>{
              const prompt = e.target.value;
              const link = shot.mode === 'text' && project.assets.some(a=>a.name && prompt.includes('@'+a.name) && !shot.prompt.includes('@'+a.name));
              patch({prompt, ...(link && {mode:'reference'})});
            }}/></label>
          {!!project.assets.length && <div className="vs-row vs-chips">{project.assets.map(a=>{
            const linked = shot.assets.includes(a.id);
            const mentioned = Boolean(a.name && shot.prompt.includes('@'+a.name));
            return <button key={a.id} disabled={busy || mentioned} aria-pressed={linked || mentioned}
              onClick={()=>patch({assets:linked ? shot.assets.filter(x=>x!==a.id) : [...shot.assets,a.id],
                ...(!linked && shot.mode === 'text' && {mode:'reference'})})}>
              {a.image && <img src={fileUrl(a.image)} alt=""/>}{a.name}</button>;
          })}</div>}
          <label>{t('对白 / 字幕','Dialogue / subtitles')}<input value={shot.subtitle} readOnly={busy} onChange={e=>patch({subtitle:e.target.value})}/></label>
          <div className="vs-row"><Dropdown label={t('视频模型','Video model')} value={provider} options={models} onChange={setProvider}/>
            <Dropdown label={t('模式','Mode')} align="right" value={shot.mode} options={modes} onChange={mode=>patch({mode})}/></div>
          <div className="vs-row">
            <label><input type="checkbox" checked={audio} onChange={e=>setAudio(e.target.checked)}/>{t('生成声音','Audio')}</label>
            <Dropdown label={t('分辨率','Resolution')} value={resolution}
              options={resolutions[provider].map(value=>({value,label:value.toUpperCase()}))}
              onChange={value=>setQuality(prev=>({...prev,[provider]:value}))}/>
            <Dropdown label={t('生成时长','Duration')} align="right" value={String(input.duration)}
              options={Array.from({length:provider==='wan'?29:12},(_,i)=>{const v=i+(provider==='wan'?2:4);return {value:String(v),label:v+' s'};})}
              onChange={v=>patch({duration:Number(v)})}/>
          </div>
          <div className="vs-actions">
            {shot.pending && <button data-drama="resume" disabled={busy} className="vs-alt" onClick={()=>movies([shot],true)}><RefreshCw/>{t('恢复查询','Resume')}</button>}
            <button disabled={busy || !described(shot)} className="vs-primary" data-drama="movie" onClick={()=>
              shot.pending ? confirm(t('重新提交会替换原任务，并可能再次计费。继续？','Submitting again can incur a new charge. Replace task?'),()=>movies([shot])) :
                movies([shot])}><Film/>{shot.pending ? t('重新提交','Resubmit') : t('生成视频','Generate video')}</button>
          </div>
        </div>
      </div>}
  </div>;
}
