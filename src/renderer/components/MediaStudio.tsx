import { useEffect, useRef, useState } from 'react';
import { Images, Loader2, PencilLine, RefreshCw } from 'lucide-react';
import type { ThemeAppearance } from '@shared/types';
import { getPi } from '../api';
import { MESSAGES, type Dict } from '../i18n';
import type { ThemePalette } from '../theme';
import CollapsedSidebarControls from './CollapsedSidebarControls';
import './MediaStudio.css';

const ORIGIN = 'safina-media://studio';
type Props = {
  galleryRequest: number;
  historyAction?: { id: number; action: 'restore' | 'clear' };
  palette: ThemePalette;
  visible: boolean;
  railOpen: boolean;
  dict: Dict;
  theme: ThemeAppearance;
  onAttach(file: File): void;
  onToggleRail(): void;
  onNewChat(): void;
};
type Panel = 'generate' | 'gallery';
type HistoryRequest = { id: number; status: 'waiting' | 'sent' | 'done' };

function finishHistory(request: HistoryRequest, ok: boolean) {
  request.status = 'done';
  window.dispatchEvent(new CustomEvent('safina:media-history-result', { detail: { id: request.id, ok } }));
}

export function MediaStudio({
  visible,
  railOpen,
  dict,
  theme,
  palette,
  galleryRequest,
  historyAction,
  onAttach,
  onToggleRail,
  onNewChat,
}: Props) {
  const zh = dict === MESSAGES.zh;
  const lang = zh ? 'zh' : 'en';
  // A theme or language change must never unload an in-flight generation.
  const initialQuery = useRef('?lang=' + lang + '&theme=' + theme);
  const pending = useRef<Array<{ type: 'studio:apply'; detail: unknown }>>([]);
  const generate = useRef<HTMLIFrameElement>(null);
  const gallery = useRef<HTMLIFrameElement>(null);
  const [panel, setPanel] = useState<Panel>('generate');
  const [galleryRoute, setGalleryRoute] = useState({ id: 'prompt', version: 0 });
  const [openedGallery, setOpenedGallery] = useState(false);
  const [generationVersion, setGenerationVersion] = useState(0);
  const [count, setCount] = useState<number>();
  const history = useRef<HistoryRequest | undefined>(undefined);
  const needsReload = useRef(false);
  const [ready, setReady] = useState(false);
  const [timeout, setTimeoutState] = useState(false);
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
      } else if (type === 'studio:settings' && !fromGallery && visible) {
        const provider = typeof event.data.provider === 'string' ? event.data.provider : undefined;
        window.dispatchEvent(new CustomEvent('safina:media-settings', { detail: { provider } }));
      } else if (type === 'studio:history-result' && !fromGallery) {
        const request = history.current;
        if (request?.status === 'sent' && id === request.id) finishHistory(request, event.data.ok === true);
      } else if (type === 'studio:sync' && !fromGallery) {
        refreshGallery();
      } else if (type === 'studio:gallery' && fromGallery) {
        setCount(Number(event.data.count) || 0);
        const ids = Array.isArray(event.data.ids) ? event.data.ids.map(String) : [];
        generate.current?.contentWindow?.postMessage({ type: 'studio:unlinked', ids }, ORIGIN);
      } else if (type === 'studio:copy-image' && !fromGallery && blob instanceof Blob
        && blob.type === 'image/png' && blob.size && blob.size <= 15 * 1024 * 1024) {
        // Frames without clipboard activation (offscreen, unfocused) delegate the write.
        void (async () => {
          const ok = await getPi().writeClipboardImage?.(await blob.arrayBuffer()).catch(() => false);
          generate.current?.contentWindow?.postMessage({ type: 'studio:copy-result', ok: ok === true }, ORIGIN);
        })();
      } else if (visible && type === 'studio:show' && !fromGallery && /^\d+$/.test(id)) {
        refreshGallery(id);
        showGallery();
      } else if (visible && isGallery && fromGallery && type === 'studio:prefill' && detail) {
        setPanel('generate');
        if (ready) generate.current?.contentWindow?.postMessage({ type: 'studio:apply', detail }, ORIGIN);
        else pending.current.push({ type: 'studio:apply', detail });
      } else if (visible && isGallery && fromGallery && type === 'studio:reveal' && typeof event.data.file === 'string'
        && /^\/?media\/prompt\/(?:thumbs\/(?:sm\/)?|images\/)[\w-]+\.(?:webp|jpg|jpeg|png)$/i.test(event.data.file)) {
        const file = event.data.file;
        void (async () => {
          const ok = await getPi().revealMediaFile?.(file).then(() => true, () => false);
          gallery.current?.contentWindow?.postMessage({ type: 'studio:reveal-result', ok: ok === true }, ORIGIN);
        })();
      } else if (visible && fromGallery === isGallery && type === 'studio:attach' && blob instanceof Blob
        && /^image\/(jpeg|png|webp)$/.test(blob.type) && blob.size && blob.size <= 15 * 1024 * 1024) {
        const file = new File([blob], 'Safina.' + blob.type.split('/')[1], { type: blob.type });
        onAttach(file);
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [visible, isGallery, onAttach, ready]);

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

  const galleryTitle = zh ? '作品库' : 'Library';
  const createTitle = zh ? '创作台' : 'Create';

  return (
    <section className="media-studio" hidden={!visible} aria-label={dict.mediaStudio}>
      <div className="media-header">
        {!railOpen ? (
          <CollapsedSidebarControls
            dict={dict}
            onToggleRail={onToggleRail}
            onNewChat={onNewChat}
          />
        ) : null}
        <div className="media-selector">
          <button type="button" aria-pressed={!isGallery} onClick={() => setPanel('generate')}>
            <PencilLine size={14} />{createTitle}
          </button>
          <button type="button" aria-pressed={isGallery} onClick={showGallery}>
            <Images size={14} />{galleryTitle}
          </button>
        </div>
      </div>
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
        </div>}
      </div>
    </section>
  );
}
