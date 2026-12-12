import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft, ArrowRight, Check, ChevronRight, Clapperboard, FileText, Film, FolderOpen, History, ImagePlus, Images,
  ListChecks, LoaderCircle, Music, Pencil, Plus, Settings2, Sparkles, Trash2, Upload, X,
} from 'lucide-react';
import type { Drama, Episode, VideoFile, WriterAction } from '@shared/video';
import { Dropdown } from '../Dropdown';
import { applyWriting, blankEpisode, fileUrl, snapshot } from './production';
import { useProduction, type Production } from './useProduction';
import { instruction } from './VideoPreferences';
import { FilmPoster, ProjectForm } from './ProjectForm';
import Assets from './Assets';
import Storyboard from './Storyboard';
import Timeline from './Timeline';
import './VideoStudio.css';

type Step = 'script' | 'assets' | 'shots' | 'edit';
type Picker = { kind: VideoFile['kind']; apply: (file: VideoFile) => void };
type Dialog = 'tasks' | 'library' | 'history' | 'episode' | 'settings';
export type PanelProps = {
  zh: boolean; project: Drama; episode: Episode; production: Production;
  pick: (kind: VideoFile['kind'], apply: (file: VideoFile) => void) => void;
  write: (action: WriterAction) => void;
  confirm: (label: string, action: () => void) => void;
};
function Sheet({ title, close, children, wide }: {
  title:string; close():void; children: ReactNode; wide?:boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog className={'vs-dialog' + (wide ? ' wide' : '')} aria-label={title} ref={ref}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === ref.current) close(); }}>
    <div><header className="vs-row"><h3>{title}</h3><button aria-label="Close" onClick={close}><X/></button></header>{children}</div>
  </dialog>;
}

function LibraryView({ production, picker, zh, close }: {
  production: Production; picker?: Picker; zh: boolean; close(): void;
}) {
  const [filter, setFilter] = useState<VideoFile['kind'] | 'all'>(picker?.kind ?? 'all');
  const [query, search] = useState('');
  const files = production.library!.files.filter(f => (filter === 'all' || filter === f.kind) &&
    f.name.toLowerCase().includes(query.trim().toLowerCase()));
  function useFile(file: VideoFile) { if (picker) { picker.apply(file); close(); } }
  return <>
    <div className="vs-row vs-library-head">
      <input type="search" placeholder={zh ? '搜索素材' : 'Find media'} value={query} onChange={e => search(e.target.value)} />
      {!picker && <Dropdown label="Filter" value={filter} onChange={setFilter}
        options={(['all','image','video','audio'] as const).map((value,i) => ({value,label:zh ? ['全部','图片','视频','音频'][i] : value}))}/>}
      <button className="vs-alt" onClick={() => void production.importMedia(filter,useFile)}><Upload/>{zh ? '导入' : 'Import'}</button>
    </div>
    {!files.length && <div className="vs-empty"><Images/>{zh ? '暂无素材' : 'No media'}</div>}
    <div className="vs-grid">{files.map(f => <div className="vs-tile" key={f.id}>
      {f.kind === 'image' ? <button className="vs-thumb" onClick={() => picker ? useFile(f) : void production.reveal(f.id)}>
        <img alt={f.name} src={fileUrl(f.id)} loading="lazy"/></button> : f.kind === 'audio' ?
        <div className="vs-sound"><Music/><audio controls preload="none" src={fileUrl(f.id)} /></div> :
        <video controls preload="metadata" src={fileUrl(f.id)}/>}
      <div className="vs-row"><span title={f.name}>{f.name}</span>
        <button title={zh ? '显示文件' : 'Show file'} onClick={() => void production.reveal(f.id)}><FolderOpen/></button>
        {picker && <button className="vs-alt" onClick={() => useFile(f)}>{zh ? '使用' : 'Use'}</button>}
      </div>
    </div>)}</div>
  </>;
}

export default function VideoStudio({ visible, zh, model, openSettings }: {
  visible: boolean; zh: boolean; model?: string; openSettings(): void;
}) {
  const production = useProduction();
  const studio = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!visible) studio.current?.querySelectorAll<HTMLMediaElement>('audio,video').forEach(media => media.pause());
  }, [visible]);
  const { library, edit, issue, warn, busy, tickets, stop, enqueue } = production;
  const [view, setView] = useState<'list'|'new'|'open'>('list');
  const [projectId, choose] = useState('');
  const [episodeId, selectEpisode] = useState('');
  const [step, go] = useState<Step>('script');
  const [dialog, setDialog] = useState<Dialog>();
  const [picker, setPicker] = useState<Picker>();
  const [question, ask] = useState<{ label:string; action:()=>void }>();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const project = library?.projects.find(p => p.id === projectId);
  const ep = project?.episodes.find(e => e.id === episodeId) ?? project?.episodes[0];
  const tasks = tickets.filter(t => t.status === 'active' || t.status === 'queued');
  const active = tasks.find(t => t.status === 'active');
  const t = (a:string,b:string) => zh ? a : b;
  const steps = [
    ['script',t('剧本','Script'),FileText], ['assets',t('资产','Assets'),Images],
    ['shots',t('分镜','Shots'),Clapperboard], ['edit',t('成片','Edit'),Film],
  ] as const;
  const actions = {
    rewrite:t('改写剧本','Rewrite'), extract:t('提取资产','Extract assets'), plan:t('AI 规划','AI plan'),
    storyboard:t('拆解分镜','Break into shots'), prompts:t('优化提示词','Improve prompts'),
  };
  function close() { setDialog(undefined); setPicker(undefined); }
  function confirm(label: string, action: () => void) { ask({ label, action }); }
  function pick(kind: VideoFile['kind'], apply: Picker['apply']) { setPicker({ kind, apply }); setDialog('library'); }
  function open(p: Drama) {
    choose(p.id); selectEpisode(p.episodes[0].id); setView('open'); go('script');
  }
  function runWriter(p: Drama, e: Episode, action: WriterAction) {
    const update = production.bind(p,e);
    const text = action === 'rewrite' || action === 'plan' ? e.source || e.script : e.script || e.source;
    if (!text.trim() && action !== 'prompts') { warn(t('请先填写剧本或原文','Add a script or source first')); return; }
    const run = () => enqueue(actions[action], { kind: 'write', input: {
      action, text, model, style:p.style, language:p.language, instruction:instruction(action),
      assets:p.assets.map(({kind,name,prompt})=>({kind,name,prompt})),
      shots:e.shots.map(({duration,description,prompt,subtitle})=>({ duration,description,prompt,subtitle })),
    } }, ({ text: result }) => {
      if (result) update((draft,episode)=>applyWriting(draft,episode,action,result));
    });
    if ((action === 'plan' || action === 'storyboard') && e.shots.length)
      confirm(t('替换现有分镜并保留历史版本？','Replace these shots and keep a snapshot?'),run);
    else run();
  }

  function workspace(p: Drama, e: Episode) {
    const update = production.bind(p,e);
    const write = (action: WriterAction) => runWriter(p,e,action);
    const props = { zh, project:p, episode:e, production, write, pick, confirm };
    const canWrite = Boolean(e.script.trim() || e.source.trim()) && !busy;
    return <>
      <div className="vs-stagebar">
        <div className="vs-row">
          <button className="vs-project" title={p.title} onClick={() => setDialog('settings')}><span>{p.title}</span><Pencil/></button>
          <ChevronRight/>
          <Dropdown name="episode" label={t('分集','Episode')} value={e.id} onChange={selectEpisode}
            options={p.episodes.map(item => ({ value:item.id, label:item.title + ' · ' + (
              item.completed ? t('完成','Done') : item.shots.length ? item.shots.filter(s=>s.clip).length + '/' + item.shots.length
                : item.script ? t('剧本','Script') : t('草稿','Draft')
            ) }))} />
          <button title={t('管理分集','Edit episode')} onClick={() => {setAdding(false);setName(e.title); setDialog('episode');}}><Pencil/></button>
          <button title={t('新增分集','Add episode')} data-drama="episode" onClick={() => {
            setAdding(true); setName(t('第 ' + (p.episodes.length + 1) + ' 集', 'Episode ' + (p.episodes.length + 1)));setDialog('episode');
          }}><Plus/></button>
        </div>
        <nav className="vs-row">{steps.map(([key,label,Icon]) =>
          <button key={key} data-step={key} aria-pressed={step === key} onClick={() => go(key)}><Icon/>{label}</button>)}</nav>
      </div>
      <div className="vs-body" key={p.id+e.id+step}>
        {step === 'script' && <div className="vs-scripts">
          <div className="vs-editor">
            <header className="vs-row"><h3>{t('原文','Source')}</h3>
              <button disabled={busy} onClick={() => void production.importText(source => {
                const apply = () => update((_,d) => {d.source = source;});
                if (e.source) confirm(t('用导入文本替换原文？','Replace the source?'),apply); else apply();
              })}><Upload/>{t('导入','Import')}</button></header>
            <textarea name="source" placeholder={t('创意、小说或剧本…','Idea, novel or screenplay…')} value={e.source} readOnly={busy}
              onChange={event => update((_,d) => { d.source = event.target.value; })} />
            <div className="vs-actions">
              <button className="vs-alt" data-drama="rewrite" disabled={!canWrite} onClick={() => write('rewrite')}><Sparkles/>{actions.rewrite}</button>
              <button className="vs-primary" data-drama="plan" disabled={!canWrite} onClick={() => write('plan')}>{actions.plan}<ArrowRight/></button>
            </div>
          </div>
          <div className="vs-editor">
            <header className="vs-row"><h3>{t('剧本','Script')}</h3>
              <button onClick={() => setDialog('history')}><History/>{t('版本','Versions')} · {e.history.length}</button></header>
            <textarea name="script" placeholder={t('在此编写剧本…','Write your script…')} value={e.script} readOnly={busy}
              onChange={event => update((_,d) => { d.script = event.target.value; })} />
            <div className="vs-actions">
              <button disabled={busy || (!e.script && !e.shots.length)} onClick={() => update((_,d) => snapshot(d))}>{t('保存版本','Snapshot')}</button>
              <button className="vs-alt" disabled={!canWrite} data-drama="extract" onClick={() => write('extract')}>{actions.extract}</button>
              <button className="vs-primary" disabled={!canWrite} data-drama="storyboard" onClick={() => write('storyboard')}>{actions.storyboard}</button>
            </div>
          </div>
        </div>}
        {step === 'assets' && <Assets {...props}/>}
        {step === 'shots' && <Storyboard {...props}/>}
        {step === 'edit' && <Timeline {...props} visible={visible}/>}
      </div>
      {visible && dialog === 'history' && <Sheet title={t('剧本与分镜版本','Script & storyboard history')} close={close}>
        {!e.history.length && <div className="vs-empty">{t('暂无版本','No versions')}</div>}
        {e.history.map((item,i)=><div className="vs-version" key={i}>
          <div className="vs-row"><time>{new Date(item.at).toLocaleString()}</time>
            <button disabled={busy} onClick={() => { update((_,d) => {
              snapshot(d); d.script = item.script; d.shots = structuredClone(item.shots);
            }); close(); }}>{t('恢复','Restore')}</button></div>
          <p>{item.script.slice(0,180)} · {item.shots.length} {t('镜头','shots')}</p>
        </div>)}
      </Sheet>}
      {visible && dialog === 'episode' && <Sheet title={adding ? t('新增分集','Add episode') : t('编辑分集','Edit episode')} close={close}>
        <input name="episodeTitle" autoFocus value={name} maxLength={80} onChange={event => setName(event.target.value)}/>
        <div className="vs-actions">
          {!adding && p.episodes.length>1 && <button className="vs-danger" disabled={busy} onClick={() =>
            confirm(t('删除当前分集及其分镜？','Delete this episode and its shots?'), () => {
              update(d=>{ d.episodes = d.episodes.filter(item=>item.id!==e.id); });close();
            })}><Trash2/>{t('删除','Delete')}</button>}
          <button className="vs-primary" disabled={!name.trim()} onClick={() => {
            const created = blankEpisode(name.trim());
            update((draft,d) => { if (adding) draft.episodes.push(created); else d.title = name.trim(); });
            if (adding) { selectEpisode(created.id); go('script'); }
            close();
          }}>{t('保存','Save')}</button>
        </div>
      </Sheet>}
      {visible && dialog === 'settings' && <Sheet title={p.title} close={close} wide>
        <ProjectForm zh={zh} production={production} existing={p} cancel={close} accept={next => {
          update(d => {d.title=next.title; d.style=next.style; d.language=next.language; d.ratio=next.ratio;});close();
        }}/>
      </Sheet>}
    </>;
  }
  const inProject = view === 'open' && project && ep;
  return <section ref={studio} className="video-studio" hidden={!visible} aria-label={t('视频创作','Create videos')}>
    <header className="vs-toolbar">
      <div className="vs-row">
        {view !== 'list' && !!library?.projects.length && <button data-drama="back" onClick={() => setView('list')}><ArrowLeft/>{t('项目','Projects')}</button>}
        {view === 'list' && !!library?.projects.length && <button className="vs-alt" data-drama="new" onClick={() => setView('new')}><Plus/>{t('新建项目','New project')}</button>}
        {inProject && <span className="vs-meta">{project.ratio}　{project.style}</span>}
      </div>
      <div className="vs-row">
        <button onClick={() => setDialog('library')} data-drama="library"><ImagePlus/>{t('素材库','Library')}</button>
        <button data-drama="tasks" onClick={() => setDialog('tasks')}>{busy ? <LoaderCircle className="vs-spin"/> : <ListChecks/>}
          {t('任务','Tasks')}{tasks.length ? ' · ' + tasks.length : ''}</button>
        <button title={t('视频模型设置','Video settings')} aria-label={t('视频模型设置','Video settings')} data-drama="settings" onClick={openSettings}><Settings2/></button>
      </div>
    </header>
    {production.saveIssue && <button className="vs-danger" onClick={production.retrySave}>{t('保存失败，点击重试','Save failed. Retry')}</button>}
    {issue && <div className="vs-row vs-alert" role="alert">{issue}<button aria-label="Close" onClick={()=>warn('')}><X/></button></div>}
    {active && <div className="vs-row vs-now" role="status"><span>{active.label}</span><progress max={100} value={active.percent || undefined}/>
      <button onClick={() => stop(active.id)}>{t('停止','Stop')}</button></div>}
    {!library ? !issue && <div className="vs-empty"><LoaderCircle className="vs-spin"/></div> :
      inProject ? workspace(project, ep) :
      <div className="vs-body vs-home">{view === 'new' || !library.projects.length ?
        <ProjectForm zh={zh} production={production} accept={(p,plan) => {
          edit(lib=>lib.projects.unshift(p));open(p); if (plan) runWriter(p,p.episodes[0],'plan');
        }}/> : <div className="vs-projects">{[...library.projects].sort((a,b)=>b.updated-a.updated).map(p => {
          const cover = p.assets.find(a=>a.image)?.image || p.episodes.flatMap(e=>e.shots).find(s=>s.frames.length)?.frames[0];
          return <article key={p.id}><button className="vs-project-open" data-drama="open" onClick={()=>open(p)}>
            {cover ? <img alt="" src={fileUrl(cover)}/> : <FilmPoster/>}
            <strong>{p.title}</strong><span>{p.episodes.length} {t('集','episodes')} · {p.ratio} · {p.style}{p.episodes.some(e=>e.completed) && ' · ✓ ' + p.episodes.filter(e=>e.completed).length}</span>
          </button><button className="vs-delete" title={t('删除项目','Delete project')} disabled={busy}
            onClick={()=>confirm(t('删除「'+p.title+'」并保留素材？','Delete “'+p.title+'” and keep its media?'), () =>
              edit(lib => {lib.projects = lib.projects.filter(x=>x.id!==p.id);} ))}><Trash2/></button></article>;
        })}</div>}
      </div>}
    {visible && dialog === 'library' && library && <Sheet title={t('素材库','Media library')} close={close} wide>
      <LibraryView production={production} picker={picker} zh={zh} close={close}/>
    </Sheet>}
    {visible && dialog === 'tasks' && <Sheet title={t('视频任务','Tasks')} close={close}>
      {!tickets.length && <div className="vs-empty">{t('暂无任务','No tasks')}</div>}
      {tickets.map(item => <div key={item.id} className="vs-version">
        <div className="vs-row"><span>{item.label}</span>
          <span>{({ queued:t('排队中','Queued'), active:t('进行中','Running'), done:t('已完成','Done'),
            error:t('失败','Failed'), stopped:t('已停止','Stopped') })[item.status]}</span>
          {item.status === 'done' && <Check/>}
          {['queued','active'].includes(item.status) && <button onClick={()=>stop(item.id)}>{t('停止','Stop')}</button>}
        </div>
        {item.status === 'active' && <progress max={100} value={item.percent || undefined}/>}
        {item.error && <p>{item.error}</p>}
      </div>)}
      {!!tickets.length && <div className="vs-actions">
        <button onClick={production.clear}>{t('清除已结束','Clear finished')}</button>
        {busy && <button onClick={()=>stop()}>{t('停止全部','Stop all')}</button>}
      </div>}
    </Sheet>}
    {visible && question && <Sheet title={question.label} close={()=>ask(undefined)}>
      <div className="vs-actions"><button onClick={()=>ask(undefined)}>{t('取消','Cancel')}</button>
        <button className="vs-primary" data-drama="confirm" onClick={()=>{ask(undefined); question.action();}}>{t('确认','Confirm')}</button>
      </div>
    </Sheet>}
  </section>;
}
