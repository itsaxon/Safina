import type { Asset, Drama, Episode, MovieRequest, Shot, VideoFile, VideoProvider, WriterAction, WriterResult } from '@shared/video';

export const uid = () => crypto.randomUUID();
export const fileUrl = (id: string) => 'safina-video://library/' + encodeURIComponent(id);
export function blankEpisode(title: string, source = ''): Episode {
  return { title, source, id: uid(), script: '', history: [], shots: [] };
}
export function blankShot(): Shot {
  return { id: uid(), description: '', prompt: '', subtitle: '', duration: 5, start: 0, muted: false,
    mode: 'text', assets: [], frames: [], versions: [] };
}
export function snapshot(e: Episode) {
  if (!e.script && !e.shots.length) return;
  e.history = [{ at: Date.now(), script: e.script, shots: structuredClone(e.shots) }, ...e.history].slice(0, 15);
}
export function applyWriting(project: Drama, episode: Episode, action: WriterAction, result: WriterResult) {
  if (result.script || result.shots) snapshot(episode);
  if (result.script) episode.script = result.script;
  const key = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  for (const item of result.assets ?? []) {
    const existing = project.assets.find(a => key(a.name) === key(item.name));
    if (existing && existing.kind !== item.kind) throw Error('不同类型的素材重名，请检查「' + item.name + '」');
    if (existing) continue;
    project.assets.push({ ...item, id: uid(), versions: [] });
  }
  if (!result.shots) return;
  if (action === 'prompts') {
    if (result.shots.length !== episode.shots.length) throw Error('分镜数量不一致');
    result.shots.forEach((s,i) => { episode.shots[i].prompt = s.prompt; });
    return;
  }
  episode.shots = result.shots.map(s => {
    const assets = project.assets.filter(a => s.assets.some(n => key(n) === key(a.name))).map(a => a.id);
    return { ...blankShot(), ...s, assets, mode: assets.length ? 'reference' : 'text' };
  });
}
export function assignStill(asset: Asset, id: string) {
  asset.image = id;
  asset.versions = [id, ...asset.versions.filter(old => old !== id)];
}
export function assignTake(shot: Shot, file: VideoFile) {
  shot.clip = file.id;
  delete shot.failed;
  shot.start = 0;
  shot.versions = [file.id, ...shot.versions.filter(old => old !== file.id)];
}
export function depicted(project: Drama, shot: Shot) {
  return project.assets.filter(a => shot.assets.includes(a.id) || (a.name && shot.prompt.includes('@' + a.name)));
}
export function stillRefs(project: Drama, shot: Shot) {
  return Array.from(new Set([...shot.frames, ...depicted(project, shot).flatMap(a => a.image ? [a.image] : [])]));
}
export function movieInput(project: Drama, shot: Shot, provider: VideoProvider, audio: boolean): MovieRequest {
  const duration = Math.min(provider === 'wan' ? 30 : 15, Math.max(provider === 'wan' ? 2 : 4, Math.ceil(shot.duration)));
  const refs = stillRefs(project, shot);
  const prompt = [project.style, shot.prompt || shot.description, audio && shot.subtitle].filter(Boolean).join('\n');
  const references = shot.mode === 'text' ? [] : refs.slice(0, shot.mode === 'reference' ? (provider === 'wan' ? 10 : 9) : shot.mode === 'first' ? 1 : 2);
  if (shot.mode === 'reference' && !references.length && depicted(project, shot).length) {
    // No reference image yet. Use the selected visual descriptions in text mode.
    return { provider, audio, ratio: project.ratio, duration, mode: 'text', references,
      prompt: [prompt, ...depicted(project, shot).map(a => a.name + ' ' + a.prompt)].join('\n') };
  }
  return { provider, audio, ratio: project.ratio, duration, mode: shot.mode, prompt, references };
}
