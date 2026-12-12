import { useEffect, useRef, useState } from 'react';
import { FolderOpen, ImagePlus, Images, Import, KeyRound, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { MediaKeyState, MediaProvider, ThemeAppearance } from '@shared/types';
import { getPi } from '../api';
import { MESSAGES, type Dict } from '../i18n';
import type { ThemePalette } from '../theme';
import './MediaStudio.css';

const ORIGIN = 'safina-media://studio';
type Props = { galleryRequest: number; palette: ThemePalette; visible: boolean; dict: Dict; theme: ThemeAppearance; onAttach(file: File): void };
type Panel = 'generate' | 'gallery';

export function MediaStudio({ visible, dict, theme, palette, galleryRequest, onAttach }: Props) {
  const zh = dict === MESSAGES.zh;
  const lang = zh ? 'zh' : 'en';
  // A theme or language change must never unload an in-flight generation.
  const initialQuery = useRef('?lang=' + lang + '&theme=' + theme);
  const pending = useRef<Array<{ type: 'studio:apply'; detail: unknown } | { type: 'studio:reference'; file: File }>>([]);
  const generate = useRef<HTMLIFrameElement>(null);
  const gallery = useRef<HTMLIFrameElement>(null);
  const [panel, setPanel] = useState<Panel>('generate');
  const [galleryRoute, setGalleryRoute] = useState({ id: 'prompt', version: 0 });
  const [openedGallery, setOpenedGallery] = useState(false);
  const [generationVersion, setGenerationVersion] = useState(0);
  const [count, setCount] = useState<number>();
  const [keyDialog, setKeyDialog] = useState<MediaProvider | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [timeout, setTimeoutState] = useState(false);
  const [notice, setNotice] = useState('');
  const isGallery = panel === 'gallery';
  const loaded = isGallery ? count !== undefined : ready;

  const refreshGallery = (id = 'prompt') => {
    setCount(undefined);
    setGalleryRoute((prev) => ({ id, version: prev.version + 1 }));
  };
  const showGallery = () => {
    setOpenedGallery(true);
    setPanel('gallery');
  };

  useEffect(() => {
    if (galleryRequest > 0) showGallery();
  }, [galleryRequest]);

  useEffect(() => {
    if (!visible || loaded) return;
    const timer = window.setTimeout(() => setTimeoutState(true), 12000);
    return () => { window.clearTimeout(timer); setTimeoutState(false); };
  }, [visible, loaded, panel, galleryRoute, generationVersion]);

  useEffect(() => {
    for (const frame of [generate.current, gallery.current]) {
      frame?.contentWindow?.postMessage({ type: 'studio:lang', lang, theme, palette }, ORIGIN);
    }
    if (ready && generate.current?.contentWindow) {
      for (const message of pending.current.splice(0)) generate.current.contentWindow.postMessage(message, ORIGIN);
    }
  }, [lang, theme, palette, count, ready]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== ORIGIN || !event.source || !event.data) return;
      const fromGallery = event.source === gallery.current?.contentWindow;
      if (!fromGallery && event.source !== generate.current?.contentWindow) return;
      const { type, id, blob, detail } = event.data;
      if (type === 'studio:ready') {
        if (fromGallery) setCount(Number(event.data.count) || 0);
        else setReady(true);
      } else if (type === 'studio:keys' && !fromGallery && visible) {
        setKeyDialog(event.data.provider === 'openai' ? 'openai' : 'ark');
      } else if (type === 'studio:browse' && !fromGallery && visible) {
        showGallery();
      } else if (type === 'studio:sync' && !fromGallery) {
        refreshGallery();
      } else if (visible && type === 'studio:show' && !fromGallery && /^\d+$/.test(id)) {
        refreshGallery(id);
        showGallery();
      } else if (visible && isGallery && fromGallery && type === 'studio:prefill' && detail) {
        setPanel('generate');
        if (ready) generate.current?.contentWindow?.postMessage({ type: 'studio:apply', detail }, ORIGIN);
        else pending.current.push({ type: 'studio:apply', detail });
      } else if (visible && fromGallery === isGallery && ['studio:attach', 'studio:reference'].includes(type) && blob instanceof Blob
        && /^image\/(jpeg|png|webp)$/.test(blob.type) && blob.size && blob.size <= 15 * 1024 * 1024) {
        const file = new File([blob], 'Safina.' + blob.type.split('/')[1], { type: blob.type });
        if (type === 'studio:attach') onAttach(file);
        else if (fromGallery) {
          setPanel('generate');
          if (ready) generate.current?.contentWindow?.postMessage({ type: 'studio:reference', file }, ORIGIN);
          else pending.current.push({ type: 'studio:reference', file });
        }
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [visible, isGallery, onAttach, ready]);

  const importFiles = async (kind: 'images' | 'gallery') => {
    setBusy(true);
    setNotice('');
    try {
      const api = getPi();
      if (!api.importMedia) throw Error();
      const result = await api.importMedia(kind);
      if (result) {
        const { imported, skipped } = result;
        setNotice(zh ? `已导入 ${imported} 项，跳过 ${skipped} 项重复或不可用的作品。`
          : `Imported ${imported}. Skipped ${skipped} duplicate or unavailable items.`);
        if (imported) refreshGallery();
        showGallery();
      }
    } catch {
      setNotice(zh ? (kind === 'images' ? '添加失败，请检查图片格式和磁盘空间。' : '导入失败，请选择包含 works.js 和图片的图库目录。')
        : (kind === 'images' ? 'Check the image format and available space.' : 'Choose a folder with works.js and its images.'));
    } finally { setBusy(false); }
  };
  const add = zh ? '添加图片' : 'Add images';
  const library = zh ? '导入图库' : 'Import gallery';
  const apiKeys = zh ? 'API 密钥' : 'API keys';
  const folder = zh ? '打开图像创作目录' : 'Open image folder';
  const galleryTitle = zh ? '我的图库' : 'Gallery';
  const createTitle = zh ? '创作' : 'Create';

  return (
    <section className="media-studio" hidden={!visible} aria-label={dict.mediaStudio}>
      <div className="media-header">
        <div className="media-selector">
          <button type="button" aria-pressed={!isGallery} onClick={() => setPanel('generate')}>
            <Sparkles size={15} />{createTitle}
          </button>
          <button type="button" aria-pressed={isGallery} onClick={showGallery}>
            <Images size={15} />{galleryTitle}{count ? <small>{count}</small> : null}
          </button>
        </div>
        <div className="media-tools">
          <button type="button" title={add} aria-label={add} disabled={busy} onClick={() => void importFiles('images')}>
            <ImagePlus size={16} /><span>{add}</span>
          </button>
          <button type="button" title={library} aria-label={library}
            disabled={busy} onClick={() => void importFiles('gallery')}>
            <Import size={16} /><span>{library}</span>
          </button>
          <button type="button" title={apiKeys} className="studio-keys" aria-label={apiKeys} onClick={() => setKeyDialog('ark')}>
            <KeyRound size={16} /><span>{apiKeys}</span>
          </button>
          <button type="button" title={folder} aria-label={folder}
            onClick={() => void getPi().openMediaFolder?.().catch(() => setNotice(zh ? '无法打开目录' : 'Cannot open folder'))}>
            <FolderOpen size={16} />
          </button>
        </div>
      </div>
      {(busy || notice) && <div className="media-notice" role="status">
        {busy ? (zh ? '正在导入本地图片…' : 'Importing images…') : notice}
        {!busy && <button type="button" onClick={() => setNotice('')} aria-label={dict.dismiss}><X size={14} /></button>}
      </div>}
      {visible && keyDialog && <ProviderKeys zh={zh} title={apiKeys} initialProvider={keyDialog}
        onClose={() => setKeyDialog(null)}
        onUpdate={() => generate.current?.contentWindow?.postMessage({ type: 'studio:reload' }, ORIGIN)}
      />}
      <div className="media-panels">
        <iframe ref={generate} title={createTitle} key={'generate-' + generationVersion} hidden={isGallery}
          sandbox="allow-same-origin allow-scripts allow-downloads" allow="clipboard-write"
          src={ORIGIN + '/index.html' + initialQuery.current + '#generate'} />
        {openedGallery && <iframe ref={gallery} title={galleryTitle} key={'gallery-' + galleryRoute.version} hidden={!isGallery}
          sandbox="allow-same-origin allow-scripts allow-downloads" allow="clipboard-write"
          src={ORIGIN + '/gallery.html' + initialQuery.current + '#' + galleryRoute.id} />}
        {!loaded && <div className="media-center" role="status">
          {!timeout ? <><Loader2 className="media-spinner" size={22} />{zh ? '正在打开图像创作…' : 'Opening image tools…'}</> :
            <><p>{zh ? '加载超时，请检查本地图片目录。' : 'Loading timed out. Check the image folder.'}</p>
              <button type="button" onClick={() => isGallery ? refreshGallery() : setGenerationVersion(v => v + 1)}>
                <RefreshCw size={15} />{zh ? '重试' : 'Retry'}</button></>}
        </div>}
        {isGallery && count === 0 && <div className="media-center">
          <Images size={34} strokeWidth={1.3} />
          <h2>{zh ? '我的图库' : 'Your gallery'}</h2>
          <p>{zh ? '可添加本地图片、导入图库，或在创作页将生成结果保存到这里。' :
            'Add images from your computer, import a gallery or save images from Create.'}</p>
          <div className="media-start">
            <button type="button" disabled={busy} onClick={() => void importFiles('images')}><ImagePlus size={16} />{add}</button>
            <button type="button" disabled={busy} onClick={() => void importFiles('gallery')}><Import size={16} />{library}</button>
          </div>
        </div>}
      </div>
    </section>
  );
}

function ProviderKeys({ zh, title, onClose, onUpdate, initialProvider }: {
  initialProvider: MediaProvider;
  zh: boolean; title: string; onClose(): void; onUpdate(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<MediaKeyState>();
  const [id, setId] = useState<MediaProvider>(initialProvider);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const entry = useRef<HTMLInputElement>(null);
  const status = state?.providers[id];
  const env = id === 'ark' ? 'ARK_API_KEY' : 'OPEN_AI_API_KEY';
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    getPi().mediaKeys?.().then(setState).catch(() => setError(true));
    return () => element.close();
  }, []);
  const update = async (key: string | null) => {
    setPending(true);
    setError(false);
    try {
      const { mediaKeys } = getPi();
      if (!mediaKeys) throw Error();
      await mediaKeys(id, key);
      onUpdate();
      onClose();
    } catch {
      setError(true);
      setPending(false);
    }
  };
  return (
    <dialog className="studio-key-dialog" aria-labelledby="studio-key-title" ref={dialog}
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        const key = entry.current?.value.trim();
        if (confirm) void update(null);
        else if (key) void update(key);
      }}>
        <h2 id="studio-key-title"><KeyRound size={18}/>{title}</h2>
        <p>{zh ? '内置生图服务按用量计费。密钥由系统加密后保存在本机，优先于环境变量。' :
          'Built-in providers charge for usage. Keys are encrypted locally using system storage and override environment variables.'}</p>
        <div className="media-selector">
          {(['ark', 'openai'] as const).map(provider => <button type="button" key={provider}
            aria-pressed={provider === id} disabled={pending} onClick={() => {
              setId(provider); setConfirm(false); setError(false);
            }}>{provider === 'ark' ? (zh ? '火山方舟' : 'Volcengine Ark') : 'OpenAI'}</button>)}
        </div>
        <label htmlFor="studio-key-input">{env} · {status === 'stored' ? (zh ? '本机已保存' : 'Saved locally') :
          status === 'environment' ? (zh ? '已从环境变量读取' : 'From environment') :
          status === 'unavailable' ? (zh ? '无法解密' : 'Unavailable') : (zh ? '未配置' : 'Not configured')}</label>
        {!confirm && <input type="password" id="studio-key-input" maxLength={4096} autoComplete="off" ref={entry}
          placeholder={zh ? '输入新的 API 密钥' : 'Enter a new API key'} key={id}
          required disabled={!state?.encryptedStorage || pending} />}
        {state && !state.encryptedStorage && <p>{zh ? '系统加密不可用，请设置上方环境变量后重启 Safina。' :
          'Secure storage is unavailable. Set the environment variable and restart Safina.'}</p>}
        {confirm && <p>{zh ? '移除本机密钥后，将重新读取环境变量。' : 'Removing the saved key restores the environment setting.'}</p>}
        {error && <p role="alert">{zh ? '无法读写密钥，请检查密钥格式和系统加密服务。' : 'Cannot access credentials. Check the key format and system key storage.'}</p>}
        <footer>
          {!confirm && (status === 'stored' || status === 'unavailable') && <button type="button" className="studio-forget"
            disabled={pending} onClick={() => setConfirm(true)}>{zh ? '移除密钥' : 'Remove key'}</button>}
          <button disabled={pending} type="button" onClick={onClose}>{zh ? '取消' : 'Cancel'}</button>
          <button disabled={pending || (!confirm && !state?.encryptedStorage)} type="submit">
            {confirm ? (zh ? '确认移除' : 'Remove') : (zh ? '保存' : 'Save')}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
