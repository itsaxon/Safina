import { useState } from 'react';
import { ArrowRight, FileUp, Sparkles } from 'lucide-react';
import type { Drama, Ratio } from '@shared/video';
import { Dropdown } from '../Dropdown';
import { blankEpisode, uid } from './production';
import type { Production } from './useProduction';

export function FilmPoster() {
  // A local, resolution-independent cover until the project has its own still.
  return <div className="vs-poster" aria-hidden="true">
    <svg viewBox="0 0 480 540" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="vs-sky" x2="0" y2="1">
          <stop stopColor="#10213a" /><stop offset=".48" stopColor="#456384"/>
          <stop offset=".65" stopColor="#c89682"/><stop offset=".78" stopColor="#f6b985"/>
        </linearGradient>
        <linearGradient id="vs-sea" x2=".1" y2="1">
          <stop stopColor="#54758c"/><stop offset=".8" stopColor="#1b354b"/>
        </linearGradient>
        <linearGradient id="vs-beam"><stop stopColor="#ffe1a5" stopOpacity="0"/><stop offset="1" stopColor="#fff0bc" stopOpacity=".82"/></linearGradient>
        <radialGradient id="vs-glow"><stop stopColor="#ffebad"/><stop offset="1" stopColor="#ffc68d" stopOpacity="0"/></radialGradient>
        <pattern id="vs-stars" width="193" height="145" patternUnits="userSpaceOnUse">
          <path d="M27 34h1m31 60h1m82 13h1m-52-85h1m-68 95h1m138-53h1" stroke="#fffbec" strokeOpacity=".65" strokeWidth="1.2"/>
        </pattern>
      </defs>
      <path fill="url(#vs-sky)" d="M0 0h480v540H0Z"/>
      <path fill="url(#vs-stars)" d="M0 0h480v240H0Z"/>
      <circle cx="144" cy="145" r="76" fill="url(#vs-glow)" opacity=".18"/>
      <circle cx="144" cy="145" r="33" fill="#ffe9bf"/>
      <path fill="#fbe1d6" opacity=".28" d="M-30 179l261-12-81-3-24-3-40 3-27-1-32 7zm316-39 218-12-49-4-27 4-15-1zm-248 80 177-9-57-4-22 3-7-1z"/>
      <path fill="#405477" opacity=".64" d="M0 290l61 22 52-4 58 22 27-3 59 21 93-50 130 7v82H0Z"/>
      <path fill="#2a435e" d="M0 320l39 14 48-5 61 19 30 3 35 13 109-10 158-16v42H0Z"/>
      <path fill="url(#vs-sea)" d="M0 366h480v180H0Z"/>
      <path stroke="#ffe0b1" opacity=".65" d="M31 367h214m-174 5h109m-51 6h87m-101 3h29m-101 7h132m-74 6h24m20 5h56m-140 9h109m-59 6h23m-6 8h50m-134 15h53m11 0h31m0 6h65m-129 17h57"/>
      <path d="M186 393l28-18 31-4 23-24 42-11 8-17 31 4 45-12 26 9 60-25v245H0v-37l71-25 62 10 127-62 92-12 10-13-79 7z" fill="#14273b"/>
      <path d="M310 347l22-7 6-75h20l10 69 25-5 5-12 21-2 61-33v258H90l130-47 103-21 49-41 108-5v-50l-183 9Z" fill="#0c1a29"/>
      <path d="M338 268h14l-1 68-20 5z" fill="#edb985"/>
      <path d="M335 269h27v-6h-27zm3-11h21v-9h3l-13-10v-7h-2v7l-13 10h4zM300 338v-23l12-9 18 9v20z" fill="#101b2b"/>
      <path d="M340 251h16v10h-16zm4 28h3v8h-3zm-4 29h3v7h-3zm-34 12h6v8h-6z" fill="#ffedac"/>
      <path d="M346 254L0 198v87l346-26z" fill="url(#vs-beam)" opacity=".76"/>
      <circle cx="347" cy="255" r="30" fill="url(#vs-glow)" opacity=".78"/>
      <path stroke="#233653" fill="none" strokeWidth="2.2" d="M193 232q11-1 16 5 3-8 14-9m-5-11q8 0 11 4 4-6 10-7m-83 39q6-1 10 3 3-6 10-7"/>
    </svg>
  </div>;
}

export function ProjectForm({ zh, existing, production, accept, cancel }: {
  zh: boolean; existing?: Drama; production: Production; accept(p: Drama, plan: boolean): void; cancel?: () => void;
}) {
  const [title, setTitle] = useState(existing?.title ?? '');
  const [source, setSource] = useState('');
  const [ratio, setRatio] = useState<Ratio>(existing?.ratio ?? '16:9');
  const [style, setStyle] = useState(existing?.style ?? (zh ? '电影写实' : 'Cinematic'));
  const [language, setLanguage] = useState(existing?.language ?? (zh ? '中文' : 'English'));
  const styles = zh ? ['电影写实','国风水墨','日系动画','3D 动画','黏土定格','复古胶片'] :
    ['Cinematic','Ink wash','Anime','3D animation','Claymation','Vintage film'];
  function submit(plan: boolean) {
    const name = title.trim() || source.trim().split('\n')[0].slice(0,24);
    if (!name || (plan && !source.trim())) return;
    const project = existing || {
      id: uid(), episodes: [blankEpisode(zh ? '第 1 集' : 'Episode 1', source)], assets: [],
    };
    accept({ ...project, title: name, ratio, style, language, updated: Date.now() },plan);
  }
  return <div className="vs-form">
    <div className="vs-cover"><FilmPoster/><span>{title || 'Safine'}</span></div>
    <div className="vs-fields">
      <h2>{existing ? zh ? '项目设置' : 'Project settings' : zh ? '新建视频项目' : 'New video project'}</h2>
      <input aria-label={zh ? '项目名称' : 'Project title'} name="dramaTitle" placeholder={zh ? '项目名称' : 'Project title'} value={title}
        maxLength={90} onChange={e => setTitle(e.target.value)} />
      {!existing && <div className="vs-script-box">
        <textarea name="dramaIdea" aria-label={zh ? '创意或剧本' : 'Story idea or script'} placeholder={zh ? '写下一句话创意，或粘贴剧本…' : 'Start with an idea or paste a script…'}
          value={source} onChange={e => setSource(e.target.value)} />
        <button onClick={() => void production.importText(setSource)}><FileUp/>{zh ? '导入文本' : 'Import text'}</button>
      </div>}
      <div className="vs-row"><label>{zh ? '画幅' : 'Aspect'}</label><div className="vs-segments">{(['16:9','9:16','1:1'] as const).map(r =>
        <button key={r} aria-pressed={ratio === r} onClick={() => setRatio(r)}><i style={{ aspectRatio: r.replace(':','/'), height: r === '16:9' ? 9 : 14 }}/>{r}</button>)}</div></div>
      <div className="vs-row"><label htmlFor="vs-style">{zh ? '视觉风格' : 'Art style'}</label>
        <input id="vs-style" list="vs-styles" maxLength={120} value={style} onChange={e=>setStyle(e.target.value)}/>
        <datalist id="vs-styles">{styles.map(s=><option key={s} value={s}/>)}</datalist>
      </div>
      <div className="vs-row"><label>{zh ? '创作语言' : 'Language'}</label>
        <Dropdown align="right" label="Language" value={language} onChange={setLanguage} options={['中文','English','日本語','한국어','Français','Español'].map(value=>({ value,label:value }))}/>
      </div>
      <div className="vs-actions">
        {cancel && <button onClick={cancel}>{zh ? '取消' : 'Cancel'}</button>}
        {!existing && <button className="vs-alt" data-drama="plan" disabled={!source.trim() || production.busy} onClick={() => submit(true)}><Sparkles/>{zh ? 'AI 规划' : 'AI plan'}</button>}
        <button className="vs-primary" data-drama="create" disabled={!title.trim() && !source.trim()} onClick={() => submit(false)}>
          {existing ? zh ? '保存' : 'Save' : zh ? '创建项目' : 'Create project'}<ArrowRight/></button>
      </div>
    </div>
  </div>;
}
