import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft, ArrowRight, Captions, Check, CircleCheck, Clapperboard, Download, Film, Image, ImagePlus, Mic,
  Music, Pause, Play, Plus, SkipBack, SkipForward, Volume2, VolumeX, X,
} from 'lucide-react';
import type { Cut, Drama, Episode, RenderRequest, Shot, VideoFile } from '@shared/video';
import { Dropdown } from '../Dropdown';
import { assignTake, blankShot, fileUrl, stillRefs } from './production';
import type { Production } from './useProduction';
import './Timeline.css';

type Props = {
  zh: boolean; project: Drama; episode: Episode; production: Production; visible: boolean;
  pick(kind: VideoFile['kind'], apply: (file: VideoFile) => void): void;
};
type Entry = { shot: Shot; cut: Cut; offset: number; length?: number };
type Cursor = { id: string; at: number; play: boolean };
const frame = 1 / 30;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const digits = (n: number) => String(n).padStart(2, '0');
const seconds = (n: number) => Number(n.toFixed(3));
function time(n: number) {
  const tenths = Math.floor(Math.max(0, n) * 10);
  return digits(Math.floor(tenths / 600)) + ':' + digits(Math.floor(tenths / 10) % 60) + '.' + tenths % 10;
}

// Inspect the timeline, not just the visible shot. Bound decoder use for long
// episodes and release each media element immediately after reading metadata.
function useLengths(shots: Shot[]) {
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const ids = [...new Set(shots.flatMap(s => s.clip ? [s.clip] : []))].sort().join('/');
  useEffect(() => {
    if (!ids) return;
    const queue = ids.split('/').filter(id => !Object.hasOwn(lengths, id));
    const readers = Array.from({ length: Math.min(3, queue.length) }, () => {
      const el = document.createElement('video');
      el.preload = 'metadata';
      let timer: number;
      function release() {
        window.clearTimeout(timer);
        el.onloadedmetadata = el.onerror = null;
        el.removeAttribute('src');
        el.load();
      }
      function next() {
        const id = queue.shift();
        if (!id) return;
        function done() {
          const value = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
          release();
          setLengths(old => ({ ...old, [id!]: value }));
          next();
        }
        el.onloadedmetadata = el.onerror = done;
        timer = window.setTimeout(done, 8000);
        el.src = fileUrl(id);
      }
      next();
      return release;
    });
    return () => readers.forEach(release => release());
  }, [ids]);
  return lengths;
}

function sequence(project: Drama, episode: Episode, lengths: Record<string, number>) {
  let offset = 0;
  const items = episode.shots.map(shot => {
    const length = shot.clip ? lengths[shot.clip] : undefined;
    const start = shot.clip ? clamp(shot.start, 0, length ? length - frame : 86400) : 0;
    const duration = clamp(shot.duration, frame, length ? length - start : 43200);
    const cut: Cut = {
      path: shot.clip || stillRefs(project, shot)[0] || '', start, duration,
      muted: shot.muted, subtitle: shot.subtitle, voice: shot.voice,
    };
    const item = { shot, cut, length, offset };
    offset += duration;
    return item;
  });
  return { items, total: offset };
}

function Preview({ zh, items, index, total, cursor, seek, ratio, music, captions }: {
  zh: boolean; items: Entry[]; index: number; total: number; cursor: Cursor;
  seek(next: Cursor): void; ratio: Drama['ratio']; music?: string; captions: boolean;
}) {
  const { cut, shot, offset } = items[index];
  const { start, duration, voice } = cut;
  const video = useRef<HTMLVideoElement>(null);
  const speech = useRef<HTMLAudioElement>(null);
  const score = useRef<HTMLAudioElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState('');
  const next = items[index + 1]?.shot.id;
  const previous = items[index - 1]?.shot.id;
  const current = Math.min(position, duration);
  const toggle = () => {
    if (!cursor.play && current >= duration) {
      seek({ id: next || items[0].shot.id, at: 0, play: true });
    } else seek({ id: shot.id, at: current, play: !cursor.play });
  };
  useEffect(() => {
    if (video.current) video.current.volume = voice ? .32 : 1;
    if (score.current) score.current.volume = (shot.clip && !cut.muted) || voice ? .22 : 1;
  }, [voice, shot.clip, cut.muted, music]);

  // For video the media clock is authoritative, including decoder stalls.
  // A still uses a monotonic clock. Voice starts at the cut, music at episode zero.
  useEffect(() => {
    const picture = video.current;
    const narration = speech.current;
    const soundtrack = score.current;
    const media = [picture, narration, soundtrack];
    let disposed = false;
    let at = clamp(cursor.at, 0, duration);
    let raf = 0;
    let last = 0;
    const origin = performance.now() - at * 1000;
    setPosition(at);
    setError('');
    function pause() {
      if (!disposed && cursor.play) seek({ id: shot.id, at, play: false });
    }
    function failed() {
      if (disposed) return;
      setError(zh ? '此素材无法预览' : 'Unable to preview media');
      pause();
    }
    function sync(el: HTMLAudioElement | null, target: number, force = false) {
      if (!el || !Number.isFinite(el.duration) || !el.duration) return;
      const value = el.loop ? target % el.duration : Math.min(target, el.duration);
      if (force || Math.abs(el.currentTime - value) > .15) el.currentTime = value;
    }
    function positionMedia() {
      if (picture && picture.readyState) picture.currentTime = start + at;
      sync(narration, at, true);
      sync(soundtrack, offset + at, true);
    }
    function tick(now: number) {
      if (disposed) return;
      at = picture ? Math.max(0, picture.currentTime - start) : (now - origin) / 1000;
      if (at >= duration || picture?.ended) {
        seek(next ? { id: next, at: 0, play: true } : { id: shot.id, at: duration, play: false });
        return;
      }
      if (now - last > 50) {
        setPosition(at);
        sync(narration, at);
        sync(soundtrack, offset + at);
        last = now;
      }
      raf = requestAnimationFrame(tick);
    }
    positionMedia();
    for (const el of media) {
      if (!el) continue;
      el.addEventListener('loadedmetadata', positionMedia);
      el.addEventListener('error', failed);
      if (el.error) failed();
      else if (cursor.play) void el.play().catch(failed);
    }
    const visible = new IntersectionObserver(([view]) => { if (!view.isIntersecting) pause(); });
    visible.observe(surface.current!);
    if (cursor.play) raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      visible.disconnect();
      for (const el of media) {
        el?.removeEventListener('loadedmetadata', positionMedia);
        el?.removeEventListener('error', failed);
        el?.pause();
      }
    };
  }, [cursor, shot.id, shot.clip, cut.path, start, duration, offset, voice, music, next, zh, seek]);

  function scrub(value: number) {
    const entry = items.find(({ offset, cut }) => value < offset + cut.duration) ?? items[items.length - 1];
    seek({ id: entry.shot.id, at: value - entry.offset, play: false });
  }
  const label = cursor.play ? zh ? '暂停' : 'Pause' : zh ? '播放' : 'Play';
  return <div className="tl-preview" ref={surface}>
    <div className="tl-monitor" onClick={toggle}>
      <div className="tl-frame" style={{ '--ratio': ratio.replace(':', ' / ') } as CSSProperties}>
        {shot.clip ? <video ref={video} key={shot.clip} src={fileUrl(shot.clip)} playsInline muted={cut.muted}
          preload="auto" disablePictureInPicture/> : cut.path ?
          <img key={cut.path} src={fileUrl(cut.path)} alt="" draggable={false}
            onError={() => setError(zh ? '无法读取图片' : 'Image unavailable')}/> :
          <div className="tl-missing"><Clapperboard/>{zh ? '镜头缺少画面' : 'No visual for this shot'}</div>}
        {captions && cut.subtitle && <div className="tl-caption">{cut.subtitle}</div>}
        {error && <div className="tl-error" role="status">{error}</div>}
      </div>
      {voice && <audio key={voice} ref={speech} src={fileUrl(voice)} preload="auto"/>}
      {music && <audio key={'music-' + music} ref={score} src={fileUrl(music)} loop preload="auto"/>}
    </div>
    <div className="tl-transport vs-row">
      <button disabled={!previous} aria-label={zh ? '上一镜头' : 'Previous shot'}
        onClick={() => seek({ id: previous, at: 0, play: cursor.play })}><SkipBack/></button>
      <button className="tl-play" data-drama="play" aria-label={label} title={label} onClick={toggle}>
        {cursor.play ? <Pause/> : <Play/>}</button>
      <button disabled={!next} aria-label={zh ? '下一镜头' : 'Next shot'}
        onClick={() => seek({ id: next, at: 0, play: cursor.play })}><SkipForward/></button>
      <time>{time(offset + current)}</time>
      <input type="range" min={0} max={total} step="any" value={offset + current} aria-label={zh ? '播放进度' : 'Playback position'}
        onChange={e => scrub(e.target.valueAsNumber)}/>
      <time>{time(total)}</time>
    </div>
  </div>;
}

function CutTime({ label, value, name, change, disabled }: {
  label: string; value: number; name: string; change(v: number): void; disabled?: boolean;
}) {
  const text = String(seconds(value));
  return <label className="tl-time">{label}<span>
    <input type="number" key={text} name={name} min="0" step="0.1" disabled={disabled} defaultValue={text}
      onKeyDown={e => {
        if (e.key === 'Escape') e.currentTarget.value = text;
        if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); }
      }}
      onBlur={e => {
        const n = e.currentTarget.valueAsNumber;
        e.currentTarget.value = text;
        if (Number.isFinite(n) && n !== Number(text)) change(n);
      }}/><i>s</i>
  </span></label>;
}

function Tile({ entry, rank, active, select, drop, zh }: {
  entry: Entry; rank: number; active: boolean; select(): void; drop(id: string): void; zh: boolean;
}) {
  const { cut, shot } = entry;
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, show] = useState(false);
  const [target, mark] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([item]) => show(item.isIntersecting));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, rank]);
  const label = (zh ? '镜头 ' : 'Shot ') + digits(rank + 1);
  const dragType = 'application/x-safina-shot';
  return <button ref={ref} className="tl-tile" aria-pressed={active} data-target={target} data-drama="cut"
    title={shot.description || label} aria-label={label} onClick={select} draggable
    onDragStart={e => { e.dataTransfer.setData(dragType, shot.id); e.dataTransfer.effectAllowed = 'move'; }}
    onDragOver={e => {
      if (e.dataTransfer.types.includes(dragType)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; mark(true); }
    }}
    onDragLeave={() => mark(false)}
    onDrop={e => {
      const id = e.dataTransfer.getData(dragType);
      if (id) { e.preventDefault(); e.stopPropagation(); drop(id); }
      mark(false);
    }}>
    <div className="tl-thumb">
      {cut.path && visible ? shot.clip ?
        <video muted src={fileUrl(shot.clip) + '#t=' + seconds(cut.start)} preload="metadata"/> :
        <img src={fileUrl(cut.path)} alt="" draggable={false}/> : <Film/>}
      <span>{digits(rank + 1)}</span>
      <div>{shot.voice && <Mic/>}{shot.muted && shot.clip && <VolumeX/>}{seconds(cut.duration)}s</div>
    </div>
    <span>{cut.subtitle || shot.description || (cut.path ? label : zh ? '缺少画面' : 'Missing visual')}</span>
  </button>;
}

export default function Timeline({ zh, project, episode, production, pick, visible }: Props) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const edit = production.bind(project, episode);
  const files = useMemo(() => new Map(production.library!.files.map(f => [f.id, f])), [production.library]);
  const lengths = useLengths(episode.shots);
  const { items, total } = useMemo(() => sequence(project, episode, lengths), [project, episode, lengths]);
  const [cursor, seek] = useState<Cursor>({ id: episode.shots[0]?.id ?? '', at: 0, play: false });
  useEffect(() => {
    if (!visible) seek(prev => prev.play ? { ...prev, play: false } : prev);
  }, [visible]);
  const [scope, setScope] = useState<'episode' | 'shot' | 'selected'>('episode');
  const [checked, setChecked] = useState(new Set<string>());
  const [format, setFormat] = useState<RenderRequest['format']>('mp4');
  const [captions, setCaptions] = useState(true);
  const index = Math.max(0, items.findIndex(item => item.shot.id === cursor.id));
  const active = items[index];
  const select = (id: string) => seek({ id, at: 0, play: false });
  const shotLabel = (i: number) => t('镜头 ', 'Shot ') + digits(i + 1);
  function update(change: (s: Shot) => void) {
    edit((_, e) => {
      const current = e.shots.find(s => s.id === active.shot.id);
      if (current) change(current);
    });
  }
  function move(id: string, to: number) {
    edit((_, e) => {
      const from = e.shots.findIndex(s => s.id === id);
      if (from < 0 || from === to || to < 0 || to >= e.shots.length) return;
      e.shots.splice(to, 0, e.shots.splice(from, 1)[0]);
    });
    select(id);
  }
  function visual(kind: 'video' | 'image', append = false) {
    if (active) select(active.shot.id);
    pick(kind, file => {
      function apply(shot: Shot) {
        if (kind === 'video') assignTake(shot, file);
        else {
          shot.clip = undefined;
          shot.start = 0;
          shot.frames = [file.id, ...shot.frames.slice(1)];
        }
      }
      if (append) {
        const s = blankShot();
        s.description = file.name;
        apply(s);
        edit((_, e) => e.shots.push(s));
        select(s.id);
      } else update(apply);
    });
  }
  const add = <>
    <button data-drama="add-video" onClick={() => visual('video', true)}><Plus/>{t('添加视频', 'Add video')}</button>
    <button data-drama="add-still" onClick={() => visual('image', true)}><ImagePlus/>{t('添加定帧', 'Add still')}</button>
  </>;
  if (!active) return <div className="vs-timeline"><div className="tl-blank">
    <Clapperboard/><strong>{t('还没有镜头', 'No shots yet')}</strong><div className="vs-row">{add}</div>
  </div></div>;

  const { shot, cut, length } = active;
  function trim(start: number, duration: number) {
    select(shot.id);
    const point = clamp(start, 0, length ? length - frame : 86400);
    update(s => {
      s.start = point;
      s.duration = clamp(duration, frame, length ? length - point : 43200);
    });
  }
  function audio(music: boolean) {
    const id = music ? episode.music : shot.voice;
    const label = music ? t('背景音乐', 'Music') : t('配音', 'Voice-over');
    const name = id && files.get(id)?.name;
    function change(value?: string) {
      if (music) edit((_, e) => { e.music = value; });
      else update(s => { s.voice = value; });
    }
    return <div className="tl-audio">
      <button title={name || label} aria-label={label} data-drama={music ? 'music' : 'voice'} onClick={() => {
        select(shot.id);
        pick('audio', file => change(file.id));
      }}>
        {music ? <Music/> : <Mic/>}<span>{name || label}</span>{!id && <Plus/>}
      </button>
      {id && <button aria-label={t('移除', 'Remove ') + label} title={t('移除', 'Remove ') + label}
        onClick={() => change()}><X/></button>}
    </div>;
  }

  const formats = [
    { value: 'mp4', label: 'MP4' }, { value: 'jianying', label: t('剪映草稿', 'Jianying draft') },
    { value: 'srt', label: 'SRT' }, { value: 'ass', label: 'ASS' },
  ] as const;
  const subset = items.filter(item => checked.has(item.shot.id));
  const selected = scope === 'shot' ? [active] : scope === 'selected' ? subset : items;
  const textOnly = format === 'srt' || format === 'ass';
  const measuring = selected.some(x => x.shot.clip && x.length === undefined);
  function render() {
    if (textOnly) {
      if (!selected.some(x => x.cut.subtitle.trim())) return production.warn(t('请先填写字幕', 'Add captions first'));
    } else {
      const missing = selected.find(x => !x.cut.path);
      if (missing) {
        select(missing.shot.id);
        return production.warn(shotLabel(items.indexOf(missing)) + t(' 缺少画面，请添加视频或定帧', ' needs a video or still'));
      }
    }
    if (cursor.play) select(shot.id);
    const range = scope === 'shot' ? shotLabel(index) : scope === 'selected' ? t('已选镜头', 'Selection') : '';
    const title = [project.title, episode.title, range].filter(Boolean).join(' · ');
    production.enqueue(t('导出 ', 'Export ') + formats.find(f => f.value === format)!.label + ' · ' + title, {
      kind: 'render', input: {
        title, ratio: project.ratio, format, clips: selected.map(x => x.cut),
        subtitles: textOnly || captions, music: episode.music,
      },
    }, result => {
      // Only a successfully saved full cut unlocks the manual completion marker.
      if (result.saved && scope === 'episode' && !textOnly) edit((_, e) => { e.completed ??= false; });
    });
  }
  const filename = files.get(cut.path)?.name;
  const muteLabel = shot.muted ? t('恢复原声', 'Unmute original') : t('原声静音', 'Mute original');
  const completeLabel = episode.completed ? t('取消完成', 'Mark incomplete') : t('标记完成', 'Mark complete');
  return <div className="vs-timeline">
    <header className="tl-toolbar vs-row">
      <strong>{t('成片', 'Final cut')}</strong><span>{project.ratio}</span>
      {episode.completed !== undefined && <button className="tl-complete" data-drama="complete"
        title={completeLabel} aria-label={completeLabel} aria-pressed={episode.completed}
        onClick={() => edit((_, e) => { e.completed = !e.completed; })}>
        <CircleCheck/><span>{episode.completed ? t('已完成', 'Completed') : completeLabel}</span>
      </button>}
      <div className="vs-actions">
        <Dropdown label={t('导出范围', 'Export range')} name="renderScope" value={scope} onChange={setScope}
          options={[{ value: 'episode', label: t('整集', 'Episode') }, { value: 'shot', label: t('当前镜头', 'Current shot') },
            { value: 'selected', label: t('勾选镜头', 'Selection') + (subset.length ? ' (' + subset.length + ')' : '') }]}/>
        <Dropdown align="right" label={t('导出格式', 'Export format')} name="renderFormat" value={format}
          onChange={setFormat} options={formats}/>
        <button className="vs-primary" data-drama="export" onClick={render} disabled={measuring || !selected.length}
          title={measuring ? t('正在读取视频时长', 'Reading durations') : !selected.length ? t('请先勾选镜头', 'Select shots first') : undefined}>
          <Download/>{t('导出', 'Export')}</button>
      </div>
    </header>
    <div className="tl-station">
      <Preview {...{ zh, items, index, total, cursor, seek, captions }} ratio={project.ratio} music={episode.music}/>
      <aside className="tl-inspector" key={shot.id}>
        <div className="tl-head vs-row"><strong>{shotLabel(index)}</strong>
          <button disabled={!index} aria-label={t('前移', 'Move earlier')} title={t('前移', 'Move earlier')}
            onClick={() => move(shot.id, index - 1)}><ArrowLeft/></button>
          <button disabled={index === items.length - 1} aria-label={t('后移', 'Move later')} title={t('后移', 'Move later')}
            onClick={() => move(shot.id, index + 1)}><ArrowRight/></button>
        </div>
        {filename && <button className="tl-file" title={filename} onClick={() => void production.reveal(cut.path)}>
          {shot.clip ? <Film/> : <Image/>}<span>{filename}</span></button>}
        <div className="tl-pair">
          <button className="vs-alt" onClick={() => visual('video')}><Film/>{t('换视频', 'Video')}</button>
          <button className="vs-alt" onClick={() => visual('image')}><Image/>{t('换定帧', 'Still')}</button>
        </div>
        <div className="tl-group">
          <div className="tl-pair">
            <CutTime label={t('入点', 'In point')} name="cutStart" value={cut.start} disabled={!shot.clip}
              change={v => trim(v, cut.duration)}/>
            <CutTime label={t('时长', 'Duration')} name="cutDuration" value={cut.duration}
              change={v => trim(cut.start, v)}/>
          </div>
          {shot.clip && <div className="tl-source vs-row">
            <span>{length ? t('原片 ', 'Source ') + seconds(length) + 's' :
              length === 0 ? t('时长未知', 'Unknown length') : t('读取中…', 'Reading…')}</span>
            {!!length && <button onClick={() => trim(0, length)}>{t('使用全长', 'Full length')}</button>}
          </div>}
        </div>
        <div className="tl-sound">
          {audio(false)}
          {shot.clip && <button aria-label={muteLabel} title={muteLabel} aria-pressed={shot.muted}
            onClick={() => update(s => { s.muted = !s.muted; })}>{shot.muted ? <VolumeX/> : <Volume2/>}</button>}
        </div>
        <div className="tl-group">
          <label htmlFor="tl-dialogue">{t('台词与字幕', 'Dialogue & captions')}</label>
          <textarea name="cutSubtitle" id="tl-dialogue" rows={3} maxLength={10000} placeholder={t('输入这段台词…', 'Add dialogue…')}
            value={shot.subtitle} onChange={e => update(s => { s.subtitle = e.target.value; })}/>
        </div>
      </aside>
    </div>
    <section className="tl-sequence">
      <div className="tl-track-head vs-row">
        <strong>{t('时间线', 'Timeline')}</strong><span>{items.length}</span>
        <button className="tl-cc" aria-pressed={captions} title={t('预览和导出时显示字幕', 'Show captions in preview and export')}
          onClick={() => setCaptions(v => !v)}><Captions/><span>{t('字幕', 'Captions')}</span>{captions && <Check/>}</button>
        {audio(true)}
        <div className="vs-actions">{add}</div>
      </div>
      <div className="tl-strip">
        {items.map((entry, rank) => <div key={entry.shot.id} className="tl-slot">
          <Tile {...{ entry, rank, zh }} active={entry.shot.id === shot.id}
            select={() => select(entry.shot.id)} drop={id => move(id, rank)}/>
          {scope === 'selected' && <input type="checkbox" data-drama="select-cut" checked={checked.has(entry.shot.id)}
            aria-label={t('选择', 'Select ') + shotLabel(rank)} onChange={e => {
              const copy = new Set(checked);
              if (e.target.checked) copy.add(entry.shot.id);
              else copy.delete(entry.shot.id);
              setChecked(copy);
            }}/>}
        </div>)}
      </div>
    </section>
  </div>;
}
