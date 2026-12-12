import { useEffect, useRef, useState } from 'react';
import { FolderOpen, ImagePlus, Images, Import, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { ThemeAppearance } from '@shared/types';
import { getPi } from '../api';
import { MESSAGES, type Dict } from '../i18n';
import type { ThemePalette } from '../theme';
import './MediaStudio.css';

const ORIGIN = 'safina-media://studio';
type Props = {
  mediaRequest?: { panel: Panel };
  historyAction?: { id: number; action: 'restore' | 'clear' };
  palette: ThemePalette;
  visible: boolean;
  dict: Dict;
  theme: ThemeAppearance;
  onSearch(): void;
  onOpenSettings(): void;
  onAttach(file: File): void;
};
type Panel = 'generate' | 'gallery';
type HistoryRequest = { id: number; status: 'waiting' | 'sent' | 'done' };

function finishHistory(request: HistoryRequest, ok: boolean) {
  request.status = 'done';
  window.dispatchEvent(new CustomEvent('safina:media-history-result', { detail: { id: request.id, ok } }));
}

export function MediaStudio({ visible, dict, theme, palette, mediaRequest, historyAction, onSearch, onOpenSettings, onAttach }: Props) {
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
  const history = useRef<HistoryRequest>();
  const needsReload = useRef(false);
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

  const showCreate = () => {
    setPanel('generate');
    setNotice('');
    generate.current?.contentWindow?.postMessage({ type: 'studio:home' }, ORIGIN);
  };

  useEffect(() => {
    if (mediaRequest?.panel === 'gallery') showGallery();
    else if (mediaRequest?.panel === 'generate') showCreate();
  }, [mediaRequest]);

  useEffect(() => {
    if (!visible || loaded) return;
    const timer = window.setTimeout(() => setTimeoutState(true), 12000);
    return () => { window.clearTimeout(timer); setTimeoutState(false); };
  }, [visible, loaded, panel, galleryRoute, generationVersion]);

  useEffect(() => {
    const fontFamily = getComputedStyle(document.body).fontFamily;
    for (const frame of [generate.current, gallery.current]) {
      frame?.contentWindow?.postMessage({ type: 'studio:lang', lang, theme, palette, fontFamily }, ORIGIN);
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
      } else if (type === 'studio:shortcut' && visible && fromGallery === isGallery) {
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        if (event.data.action === 'settings') onOpenSettings();
        if (event.data.action === 'search') onSearch();
      } else if (type === 'studio:settings' && !fromGallery && visible) {
        const provider = event.data.provider === 'openai' ? 'openai' : 'ark';
        window.dispatchEvent(new CustomEvent('safina:media-settings', { detail: { provider } }));
      } else if (type === 'studio:history-result' && !fromGallery) {
        const request = history.current;
        if (request?.status === 'sent' && id === request.id) finishHistory(request, event.data.ok === true);
      } else if (type === 'studio:sync' && !fromGallery) {
        // Add completed work without closing the gallery's active viewer or filters.
        const frame = gallery.current?.contentWindow;
        if (frame && count !== undefined) frame.postMessage({ type: 'studio:refresh' }, ORIGIN);
        else {
          setOpenedGallery(true);
          refreshGallery();
        }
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
  }, [visible, isGallery, onSearch, onOpenSettings, onAttach, ready, count]);

  useEffect(() => {
    const reload = () => {
      needsReload.current = !ready;
      if (ready) generate.current?.contentWindow?.postMessage({ type: 'studio:reload' }, ORIGIN);
    };
    if (ready && needsReload.current) reload();
    window.addEventListener('safina:media-reload', reload);
    return () => window.removeEventListener('safina:media-reload', reload);
  }, [ready]);

  // Settings can request history maintenance without opening the image workspace.
  const requestId = historyAction?.id;
  const action = historyAction?.action;
  useEffect(() => {
    if (requestId === undefined || !action) return;
    if (history.current?.id !== requestId) history.current = { id: requestId, status: 'waiting' };
    const request = history.current;
    const timer = window.setTimeout(() => {
      if (request.status !== 'done') finishHistory(request, false);
    }, 30000);
    return () => window.clearTimeout(timer);
  }, [requestId, action]);

  useEffect(() => {
    const frame = generate.current?.contentWindow;
    const request = history.current;
    if (!ready || !frame || !action || request?.status !== 'waiting' || request.id !== requestId) return;
    request.status = 'sent';
    frame.postMessage({ type: 'studio:history', id: requestId, action }, ORIGIN);
  }, [requestId, action, ready]);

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
  const folder = zh ? '打开图像创作目录' : 'Open image folder';
  const galleryTitle = zh ? '我的图库' : 'Gallery';
  const createTitle = zh ? '创作' : 'Create';

  return (
    <section className="media-studio" hidden={!visible} aria-label={dict.mediaStudio}>
      <div className="media-header">
        <div className="media-selector">
          <button type="button" aria-pressed={!isGallery} onClick={showCreate}>
            <Sparkles size={15} />{createTitle}
          </button>
          <button type="button" aria-pressed={isGallery} onClick={showGallery}>
            <Images size={15} />{galleryTitle}{count ? <small>{count}</small> : null}
          </button>
        </div>
        {isGallery && <div className="media-tools">
          <button type="button" title={add} aria-label={add} disabled={busy} onClick={() => void importFiles('images')}>
            <ImagePlus size={16} /><span>{add}</span>
          </button>
          <button type="button" title={library} aria-label={library}
            disabled={busy} onClick={() => void importFiles('gallery')}>
            <Import size={16} /><span>{library}</span>
          </button>
          <button type="button" title={folder} aria-label={folder}
            onClick={() => void getPi().openMediaFolder?.().catch(() => setNotice(zh ? '无法打开目录' : 'Cannot open folder'))}>
            <FolderOpen size={16} />
          </button>
        </div>}
      </div>
      {isGallery && (busy || notice) && <div className="media-notice" role="status">
        {busy ? (zh ? '正在导入本地图片…' : 'Importing images…') : notice}
        {!busy && <button type="button" onClick={() => setNotice('')} aria-label={dict.dismiss}><X size={14} /></button>}
      </div>}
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
          <div className="media-start">
            <button type="button" disabled={busy} onClick={() => void importFiles('images')}><ImagePlus size={16} />{add}</button>
            <button type="button" disabled={busy} onClick={() => void importFiles('gallery')}><Import size={16} />{library}</button>
          </div>
        </div>}
      </div>
    </section>
  );
}
