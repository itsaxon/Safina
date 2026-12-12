import { memo, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Eye,
  FileText,
  Globe,
  Pin,
  PinOff,
  Presentation,
  Shapes,
  X,
} from 'lucide-react';
import type { GeneratedContentItem, ThemeAppearance } from '@shared/types';
import type { Dict } from '../i18n';
import Markdown from './Markdown';

type ContentViewerDrawerProps = {
  item: GeneratedContentItem | null;
  theme: ThemeAppearance;
  pinned: boolean;
  dict: Dict;
  onTogglePin(): void;
  onClose(): void;
};

function kindIcon(kind: GeneratedContentItem['kind']) {
  switch (kind) {
    case 'page':
      return <Globe size={13.5} />;
    case 'slides':
      return <Presentation size={13.5} />;
    case 'diagram':
      return <Shapes size={13.5} />;
    default:
      return <FileText size={13.5} />;
  }
}

function kindLabel(kind: GeneratedContentItem['kind'], dict: Dict): string {
  switch (kind) {
    case 'page':
      return dict.contentKindPage;
    case 'slides':
      return dict.contentKindSlides;
    case 'diagram':
      return dict.contentKindDiagram;
    default:
      return dict.contentKindDoc;
  }
}

const ContentViewerDrawer = memo(function ContentViewerDrawer({
  item,
  theme,
  pinned,
  dict,
  onTogglePin,
  onClose,
}: ContentViewerDrawerProps) {
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const [slideIdx, setSlideIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMode('preview');
    setSlideIdx(0);
    setCopied(false);
  }, [item?.id]);

  const markdownSlides = useMemo(() => {
    if (!item || item.kind !== 'slides' || item.language === 'html' || !item.content) return [];
    return item.content
      .split(/\r?\n---\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [item]);

  useEffect(() => {
    setSlideIdx((i) => Math.min(i, Math.max(0, markdownSlides.length - 1)));
  }, [markdownSlides.length]);

  useEffect(() => {
    if (!item || markdownSlides.length <= 1 || mode !== 'preview') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (document.querySelector('.modal-backdrop, .img-lightbox, .ui-select-pop, dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      if (target?.matches('textarea, input, select, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight') {
        setSlideIdx((i) => Math.min(markdownSlides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setSlideIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, markdownSlides.length, mode]);

  if (!item) return null;

  const content = item.content ?? '';
  const isHtmlRender =
    item.language === 'html' ||
    (item.kind === 'page' && /<\s*(?:!doctype|html|body|div|style|main|section)/i.test(content));

  const onCopy = () => {
    if (!content) return;
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <aside className="content-drawer" aria-label={item.title}>
      <div className="content-drawer-head">
        <div className="content-drawer-title-wrap">
          <span className={`content-kind-pill kind-${item.kind}`}>
            {kindIcon(item.kind)}
            <span>{kindLabel(item.kind, dict)}</span>
          </span>
          <span className="content-drawer-title" title={item.title}>
            {item.title}
          </span>
        </div>

        <div className="content-drawer-acts">
          {content ? (
            <div className="seg-ctrl compact">
              <button
                type="button"
                className={`seg-opt${mode === 'preview' ? ' active' : ''}`}
                onClick={() => setMode('preview')}
              >
                <Eye size={12} />
                <span>{dict.viewerPreview}</span>
              </button>
              <button
                type="button"
                className={`seg-opt${mode === 'source' ? ' active' : ''}`}
                onClick={() => setMode('source')}
              >
                <Code2 size={12} />
                <span>{dict.viewerSource}</span>
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className="icon-btn sm"
            onClick={onTogglePin}
            title={pinned ? dict.unpinItem : dict.pinItem}
            aria-label={pinned ? dict.unpinItem : dict.pinItem}
          >
            {pinned ? <PinOff size={13.5} /> : <Pin size={13.5} />}
          </button>

          {content ? (
            <button
              type="button"
              className={`icon-btn sm${copied ? ' is-copied' : ''}`}
              onClick={onCopy}
              title={copied ? dict.copied : dict.copy}
              aria-label={copied ? dict.copied : dict.copy}
            >
              {copied ? <Check size={13.5} /> : <Copy size={13.5} />}
            </button>
          ) : null}

          <button
            type="button"
            className="icon-btn sm"
            onClick={onClose}
            title={dict.close}
            aria-label={dict.close}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="content-drawer-body">
        {!content ? (
          <div className="content-drawer-empty">
            <p>{dict.viewerLoadingOrFile}</p>
            {item.filePath ? <code className="mono">{item.filePath}</code> : null}
          </div>
        ) : mode === 'source' ? (
          <pre className="content-source mono">
            <code>{content}</code>
          </pre>
        ) : isHtmlRender ? (
          <iframe
            className="content-iframe"
            title={item.title}
            sandbox="allow-scripts"
            srcDoc={content}
          />
        ) : item.kind === 'diagram' && content.includes('<svg') ? (
          <div className="content-svg-stage">
            <iframe
              className="content-iframe is-svg"
              title={item.title}
              sandbox=""
              srcDoc={`<!doctype html><html><head><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:${theme === 'dark' ? '#17171a' : '#ffffff'};}svg{max-width:94%;max-height:94%;height:auto;}</style></head><body>${content}</body></html>`}
            />
          </div>
        ) : item.kind === 'slides' && markdownSlides.length > 0 ? (
          <div className="slides-stage">
            <div className="slide-card">
              <Markdown
                text={markdownSlides[Math.min(slideIdx, markdownSlides.length - 1)]}
                theme={theme}
                dict={dict}
              />
            </div>
            <div className="slides-nav">
              <button
                type="button"
                className="icon-btn sm"
                disabled={slideIdx <= 0}
                onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                aria-label={dict.viewerPrevSlide}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="slides-counter num">
                {slideIdx + 1} / {markdownSlides.length}
              </span>
              <button
                type="button"
                className="icon-btn sm"
                disabled={slideIdx >= markdownSlides.length - 1}
                onClick={() => setSlideIdx((i) => Math.min(markdownSlides.length - 1, i + 1))}
                aria-label={dict.viewerNextSlide}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        ) : (
          <div className="content-doc-scroll">
            <Markdown text={content} theme={theme} dict={dict} />
          </div>
        )}
      </div>
    </aside>
  );
});

export default ContentViewerDrawer;
