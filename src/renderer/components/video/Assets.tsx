import { useEffect, useRef, useState } from 'react';
import {
  AudioLines, Box, Check, Columns3, ImagePlus, Images, LoaderCircle, Mountain, Plus,
  Search, Shirt, Sparkles, Trash2, UserRound, WandSparkles, X,
} from 'lucide-react';
import type { Asset, AssetKind, Drama } from '@shared/video';
import { assignStill, depicted, fileUrl, uid } from './production';
import type { PanelProps } from './VideoStudio';
import './Assets.css';

const icons = { character: UserRound, scene: Mountain, prop: Box };
const kinds: AssetKind[] = ['character', 'scene', 'prop'];
const normalize = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

function removeAsset(project: Drama, id: string) {
  project.assets = project.assets.filter(asset => asset.id !== id);
  // Snapshots can be restored later. Never reintroduce a dangling link.
  for (const episode of project.episodes) {
    for (const { shots } of [episode, ...episode.history]) {
      for (const shot of shots) {
        if (!shot.assets.includes(id)) continue;
        shot.assets = shot.assets.filter(value => value !== id);
        if (shot.mode === 'reference' && !shot.frames.length && !depicted(project, shot).length) shot.mode = 'text';
      }
    }
  }
}

export default function Assets({ zh, project, episode, production, write, pick, confirm }: PanelProps) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const labels = { character: t('角色', 'Characters'), scene: t('场景', 'Scenes'), prop: t('道具', 'Props') };
  const add = { character: t('新增角色', 'New character'), scene: t('新增场景', 'New scene'), prop: t('新增道具', 'New prop') };
  const placeholders = {
    character: t('描述外貌、服装、神态与标志性细节…', 'Describe features, clothing, expression and signature details…'),
    scene: t('描述环境、时间、光线与空间关系…', 'Describe the setting, time of day, lighting and layout…'),
    prop: t('描述形状、材质、颜色与使用痕迹…', 'Describe shape, material, color and signs of wear…'),
  };
  const edit = production.bind(project, episode);
  const [category, setKind] = useState<AssetKind>();
  const kind = category ?? project.assets[0]?.kind ?? 'character';
  const [selected, select] = useState('');
  const [search, filter] = useState('');
  const [draftName, rename] = useState<string>();
  const [look, setLook] = useState<string>();
  const [reference, setReference] = useState(true);
  const [pending, setPending] = useState<string[]>([]);
  const locked = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const index = useRef<HTMLDivElement>(null);
  const list = project.assets.filter(a => a.kind === kind);
  const matches = search ? list.filter(a => normalize(a.name).includes(normalize(search))) : list;
  const asset = matches.find(a => a.id === selected) ?? matches[0];
  const versions = asset ? asset.versions : [];
  const voice = asset?.voice && production.library?.files.find(f => f.id === asset.voice);
  const missing = project.assets.filter(a => !a.image && a.prompt.trim());
  const busy = production.busy || pending.length > 0;
  const Icon = icons[kind];
  const canExtract = !!(episode.script.trim() || episode.source.trim());
  const nameTaken = (name: string) => project.assets.some(a => a.id !== asset?.id && normalize(a.name) === normalize(name));
  const invalid = draftName !== undefined && (!draftName.trim() || nameTaken(draftName));

  useEffect(() => {
    if (!production.busy && pending.length) setPending([]);
  }, [production.busy, pending.length]);
  useEffect(() => {
    rename(undefined);
    setLook(undefined);
    setReference(true);
    index.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [asset?.id]);

  function change(apply: (target: Asset) => void) {
    edit(p => {
      const target = p.assets.find(a => a.id === asset.id);
      if (target) apply(target);
    });
  }
  function create() {
    const base = zh ? labels[kind] : { character: 'Character', scene: 'Scene', prop: 'Prop' }[kind];
    let n = list.length + 1;
    while (project.assets.some(a => normalize(a.name) === normalize(base + ' ' + n))) n++;
    const id = uid();
    edit(p => { p.assets.push({ id, name: base + ' ' + n, kind, prompt: '', versions: [] }); });
    filter('');
    select(id);
    requestAnimationFrame(() => {
      nameField.current?.focus();
      nameField.current?.select();
    });
  }
  function generate(items: Asset[], mode: 'still' | 'turnaround' | 'look' = 'still') {
    if (busy || locked.current || !items.length) return;
    const extra = mode === 'turnaround'
      ? t('角色三视图。正面、侧面、背面从左至右并排，完整全身，姿势自然，统一比例、五官、服装和光线，纯色背景，无文字。',
        'Full-body character turnaround. Front, side and back views side by side, same scale, face, clothing and lighting, neutral pose, plain background, no text.')
      : mode === 'look' ? t('保持参考图中的人物身份与五官，造型改为', 'Keep the identity and facial features. Change the styling to') + ' ' + look?.trim() : '';
    const jobs = items.map(item => ({ item, prompt: [project.style, item.name, item.prompt.trim(), extra].filter(Boolean).join('\n') }));
    const tooLong = jobs.find(job => job.prompt.length > 8000);
    if (tooLong) {
      production.warn(t('「' + tooLong.item.name + '」的图片提示词超过 8,000 字，请精简描述。',
        'The image prompt for “' + tooLong.item.name + '” exceeds 8,000 characters. Shorten the description.'));
      return;
    }
    locked.current = true;
    queueMicrotask(() => { locked.current = false; });
    setPending(items.map(item => item.id));
    for (const { item, prompt } of jobs) {
      const references = item.image && (mode === 'look' || reference) ? [item.image] : [];
      production.enqueue(item.name + ' · ' + t('生成图片', 'Generate image'), {
        kind: 'image', prompt, references, ratio: mode === 'turnaround' ? '16:9' : project.ratio,
      }, ({ file }) => {
        if (!file) return;
        edit(p => {
          const target = p.assets.find(a => a.id === item.id);
          if (!target) return;
          // Preserve a different selection made while the job was running.
          const current = target.image;
          assignStill(target, file.id);
          if (current && current !== item.image) target.image = current;
        });
        setPending(ids => ids.filter(id => id !== item.id));
      });
    }
    setLook(undefined);
  }

  const newButton = <button className="vs-primary" data-drama="new-asset" onClick={create}><Plus/>{add[kind]}</button>;
  const chooseImage = () => pick('image', file => change(target => assignStill(target, file.id)));
  return <section className="vs-assets">
    <div className="vs-assets-toolbar">
      <div className="vs-assets-tabs" role="group" aria-label={t('资产类型', 'Asset type')}>
        {kinds.map(k => <button key={k} data-asset-kind={k} aria-pressed={kind === k}
          onClick={() => { setKind(k); select(''); filter(''); }}>
          {labels[k]}<span>{project.assets.filter(a => a.kind === k).length}</span>
        </button>)}
      </div>
      <div className="vs-actions">
        <button data-drama="extract" disabled={busy || !canExtract} onClick={() => write('extract')}
          title={canExtract ? t('从当前分集提取角色、场景和道具', 'Extract assets from this episode') : t('请先填写剧本或原文', 'Add a script or source first')}>
          <Sparkles/>{t('从剧本提取', 'Extract from script')}
        </button>
        {!!missing.length && <button className="vs-alt" data-drama="missing-stills" disabled={busy}
          onClick={() => confirm(t('为本项目中有描述、无图片的 ' + missing.length + ' 项资产生成图片？将使用默认图像模型及当前预算。',
            'Generate ' + missing.length + ' missing images across this project using your default image model and budget?'), () => generate(missing))}>
          <Images/>{t('补齐缺图', 'Fill missing')} · {missing.length}
        </button>}
        {!!list.length && newButton}
      </div>
    </div>
    {!list.length ? <div className="vs-assets-empty">
      <div className="vs-asset-symbol"><Icon/></div>
      <h3>{t('还没有' + labels[kind], 'No ' + labels[kind].toLowerCase() + ' yet')}</h3>
      {newButton}
    </div> : <div className="vs-assets-main">
      <div className="vs-assets-index">
        {(list.length > 6 || search) && <label className="vs-asset-search">
          <Search/><input type="search" value={search} onChange={event => filter(event.target.value)}
            aria-label={t('搜索名称', 'Search by name')} placeholder={t('搜索名称', 'Search by name')}/>
        </label>}
        <div className="vs-assets-list" ref={index}>
          {matches.map(item => <button key={item.id} className="vs-asset-card" data-id={item.id}
            title={item.name} aria-pressed={asset?.id === item.id} onClick={() => select(item.id)}>
            <span className="vs-asset-avatar">{item.image ? <img loading="lazy" src={fileUrl(item.image)} alt=""/> : <Icon/>}</span>
            <span>{item.name}</span>
            {pending.includes(item.id) ? <LoaderCircle className="vs-asset-spinner"/> : item.voice && <AudioLines/>}
          </button>)}
        </div>
      </div>
      {!asset ? <div className="vs-assets-empty">{t('没有匹配的资产', 'No matching assets')}</div> :
      <div className="vs-asset-work" key={asset.id}>
        <div className="vs-asset-visuals">
          <div className="vs-asset-preview">
            {asset.image ? <img src={fileUrl(asset.image)} alt={asset.name}/> : <div className="vs-asset-symbol"><Icon/></div>}
            {!asset.image && <button data-drama="asset-image" onClick={chooseImage}>
              <ImagePlus/>{t('导入或选择图片', 'Import or select image')}
            </button>}
          </div>
          {asset.image && <div className="vs-asset-versions">
            <div className="vs-asset-caption">
              {kind === 'character' ? t('造型', 'Looks') : t('版本', 'Versions')} · {versions.length}
              <div className="vs-actions">
                {kind === 'character' && <button data-drama="asset-look" aria-expanded={look !== undefined}
                  onClick={() => setLook(look === undefined ? '' : undefined)}><Shirt/>{t('新造型', 'New look')}</button>}
                <button data-drama="asset-image" onClick={chooseImage}><ImagePlus/>{t('更换图片', 'Change image')}</button>
              </div>
            </div>
            <div className="vs-asset-strip">{versions.map((id, i) => <button key={id}
              title={t('版本 ', 'Version ') + (versions.length - i)} aria-pressed={id === asset.image}
              onClick={() => change(target => { target.image = id; })}>
              <img loading="lazy" src={fileUrl(id)} alt={t('版本 ', 'Version ') + (versions.length - i)}/>
              {id === asset.image && <Check/>}
            </button>)}</div>
            {look !== undefined && <form className="vs-row" onSubmit={e => { e.preventDefault(); if (look.trim()) generate([asset], 'look'); }}>
              <input autoFocus value={look} maxLength={600} onChange={e => setLook(e.target.value)}
                aria-label={t('新造型', 'New look')} placeholder={t('服装、发型、配饰…', 'Outfit, hair, accessories…')}/>
              <button className="vs-alt" disabled={busy || !look.trim()}><Sparkles/>{t('生成', 'Generate')}</button>
            </form>}
          </div>}
        </div>
        <div className="vs-asset-editor">
          <div className="vs-asset-caption">
            <label htmlFor="vs-asset-name">{t('名称', 'Name')}</label>
            <button data-drama="remove-asset" title={t('删除资产', 'Delete asset')} aria-label={t('删除资产', 'Delete asset')}
              onClick={() => confirm(t('删除「' + asset.name + '」及其分镜关联？素材库中的文件会保留。',
                'Delete “' + asset.name + '” and its shot links? Files will stay in your library.'), () => edit(p => removeAsset(p, asset.id)))}>
              <Trash2/>
            </button>
          </div>
          <input id="vs-asset-name" ref={nameField} data-drama="asset-name" value={draftName ?? asset.name} maxLength={100}
            aria-invalid={invalid} onChange={e => rename(e.target.value)}
            onBlur={() => {
              if (!invalid && draftName && draftName.trim() !== asset.name) {
                const next = draftName.trim();
                change(target => { target.name = next; });
                if (search) { filter(''); select(asset.id); }
              }
              rename(undefined);
            }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && !invalid) e.currentTarget.blur();
              if (e.key === 'Escape') { e.stopPropagation(); rename(undefined); }
            }}/>
          {invalid && <span role="alert">{t('请填写不重复的名称', 'Choose a unique name')}</span>}
          <label htmlFor="vs-asset-prompt">{t('画面描述', 'Visual description')}</label>
          <textarea data-drama="asset-prompt" id="vs-asset-prompt" value={asset.prompt} maxLength={7600} rows={6}
            placeholder={placeholders[kind]} onChange={e => change(target => { target.prompt = e.target.value; })}/>
          {asset.image && <label className="vs-asset-check"><input type="checkbox" checked={reference}
            onChange={e => setReference(e.target.checked)}/>{t('以当前图为参考', 'Use current image as reference')}</label>}
          <div className="vs-asset-render">
            <button className="vs-primary" data-drama="still" disabled={busy || !asset.prompt.trim()} onClick={() => generate([asset])}>
              <WandSparkles/>{t('生成图片', 'Generate image')}
            </button>
            {kind === 'character' && <button className="vs-alt" data-drama="asset-turnaround" disabled={busy || !(asset.prompt.trim() || (asset.image && reference))}
              onClick={() => generate([asset], 'turnaround')}><Columns3/>{t('三视图', 'Turnaround')}</button>}
          </div>
          {kind === 'character' && <div className="vs-asset-sample">
            <div className="vs-asset-caption">
              <span><AudioLines/>{t('音色样本', 'Voice sample')}</span>
              <button data-drama="asset-voice" onClick={() => pick('audio', file => change(target => { target.voice = file.id; }))}>
                {voice ? t('更换', 'Change') : t('导入或选择', 'Import or select')}
              </button>
            </div>
            {voice && <>
              <div className="vs-asset-caption">
                <span title={voice.name}>{voice.name}</span>
                <button title={t('移除样本', 'Remove sample')} aria-label={t('移除样本', 'Remove sample')}
                  onClick={() => change(target => { delete target.voice; })}><X/></button>
              </div>
              <audio controls preload="none" src={fileUrl(voice.id)} aria-label={voice.name}/>
            </>}
          </div>}
        </div>
      </div>}
    </div>}
  </section>;
}
