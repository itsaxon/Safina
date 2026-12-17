import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle, Check, ChevronDown, ChevronRight, Download, Film, ImagePlus, Images, LoaderCircle,
  PencilLine, Play, Plus, Search, Settings2, X,
} from 'lucide-react';
import type { KeyState } from '@shared/types';
import { videoModels, type Ratio, type VideoProvider, type VideoTake } from '@shared/video';
import type { Dict } from '../../i18n';
import { modKey } from '../../utils';
import CollapsedSidebarControls from '../CollapsedSidebarControls';
import { useAnchoredPopup } from '../Dropdown';
import { ProviderLogo } from '../ProviderLogo';
import VideoMonitor from './VideoMonitor';
import { videoCopy, type VideoCopy } from './copy';
import { useVideoStudio } from './useVideoStudio';
import {
  durations, formatElapsed, formatTakeTime, mediaUrl, providers, providerName, ratios,
  resolutionLabel, resolutionOptions,
} from './model';
import './VideoStudio.css';

type View = 'create' | 'gallery';
type Filter = 'all' | 'done' | 'failed';
type KeyStates = KeyState<VideoProvider>['providers'];

const ratioShapes: Record<Ratio, [number, number]> = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [12, 12] };

function keyTone(state: KeyStates[VideoProvider] | undefined): 'on' | 'off' | 'idle' {
  if (state === 'stored' || state === 'environment') return 'on';
  if (state === 'none' || state === 'unavailable') return 'off';
  return 'idle';
}

function specLine(provider: VideoProvider, ratio: Ratio, resolution: string, duration: number, audio: boolean, copy: VideoCopy) {
  return `${videoModels[provider].name} · ${ratio} · ${resolutionLabel(resolution)} · ${duration}s · ${audio ? copy.audioOn : copy.audioOff}`;
}

function ModelPicker({ provider, disabled, zh, copy, keys, open, onOpenChange, onSelect }: {
  provider: VideoProvider; disabled: boolean; zh: boolean; copy: VideoCopy; keys: KeyStates | null;
  open: boolean; onOpenChange(open: boolean): void; onSelect(provider: VideoProvider): void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<VideoProvider | null>(null);
  const active = Math.max(0, providers.indexOf(cursor ?? provider));
  useAnchoredPopup(open, trigger, panel, () => onOpenChange(false), { minWidth: 280, maxHeight: 340, align: 'right' });

  useEffect(() => {
    if (!open) setCursor(null);
  }, [open]);

  function choose(next: VideoProvider) {
    onOpenChange(false);
    if (next !== provider) onSelect(next);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    const { key } = event;
    if (key === 'Tab') { onOpenChange(false); return; }
    if (key === 'Escape' && open) {
      onOpenChange(false);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : -1;
      const index = open
        ? (active + step + providers.length) % providers.length
        : Math.max(0, providers.indexOf(provider));
      setCursor(providers[index]);
      if (!open) onOpenChange(true);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      if (event.repeat) return;
      if (open) {
        const next = providers[active];
        onOpenChange(false);
        if (next !== provider) onSelect(next);
      } else {
        setCursor(provider);
        onOpenChange(true);
      }
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const triggerTone = keyTone(keys?.[provider]);
  const triggerStatus = triggerTone === 'on' ? copy.connected : triggerTone === 'off' ? copy.noKey : copy.loadingKeys;

  return <>
    <button
      ref={trigger}
      type="button"
      className="vc-model-trigger"
      data-vc="model"
      data-provider={provider}
      data-key={triggerTone}
      disabled={disabled}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      aria-activedescendant={open ? `${id}-${providers[active]}` : undefined}
      title={`${copy.modelPickerTitle} · ${providerName(provider, zh)} · ${triggerStatus}`}
      onBlur={() => { if (open) onOpenChange(false); }}
      onClick={() => {
        if (open) { onOpenChange(false); return; }
        setCursor(provider);
        onOpenChange(true);
      }}
      onKeyDown={onKeyDown}
    >
      <ProviderLogo providerId={provider} size={16} />
      <span className="vc-model-name">{videoModels[provider].name}</span>
      <i className="vc-key-dot" data-status={triggerTone} aria-hidden="true" />
      <ChevronDown className="vc-chevron" size={14} aria-hidden="true" />
    </button>
    {open && createPortal(
      <div ref={panel} id={id} className="vc-model-menu" role="listbox" aria-label={copy.modelPickerLabel}>
        {providers.map(item => {
          const tone = keyTone(keys?.[item]);
          return <div
            key={item}
            id={`${id}-${item}`}
            role="option"
            aria-selected={item === provider}
            data-vc-model={item}
            data-key={tone}
            data-active={item === providers[active]}
            className="vc-model-option"
            onPointerMove={() => setCursor(item)}
            onMouseDown={event => event.preventDefault()}
            onClick={() => choose(item)}
          >
            <ProviderLogo providerId={item} size={18} />
            <span className="vc-model-option-copy">
              <span className="vc-model-option-name">{videoModels[item].name}</span>
              <span className="vc-model-option-meta">{providerName(item, zh)} · {videoModels[item].id}</span>
            </span>
            <span className="vc-model-option-key" data-status={tone} aria-hidden="true" />
            {item === provider && <Check className="vc-model-check" size={14} aria-hidden="true" />}
            <span className="vc-sr">{tone === 'on' ? copy.connected : tone === 'off' ? copy.noKey : copy.loadingKeys}</span>
          </div>;
        })}
      </div>,
      document.body,
    )}
  </>;
}

function FilmStrip({ copy, takes, activeId, busy, onOpen }: {
  copy: VideoCopy; takes: VideoTake[]; activeId: string | null; busy: boolean; onOpen(id: string): void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeId) return;
    const active = listRef.current?.querySelector<HTMLElement>('.vc-film-thumb[aria-pressed="true"]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return <aside className="vc-film" aria-label={copy.filmAria}>
    {takes.length === 0 ? <p className="vc-film-empty">{copy.filmEmpty}</p> : (
      <div ref={listRef} className="vc-film-list">
        {takes.map(take => {
          const done = take.status === 'done' && Boolean(take.file);
          return <button
            key={take.id}
            type="button"
            className={'vc-film-thumb' + (done ? '' : ' is-failed')}
            data-vc-take={take.id}
            aria-pressed={take.id === activeId}
            aria-label={`${take.title} · ${take.ratio} · ${take.duration}s${done ? '' : ' · ' + copy.failed}`}
            title={take.title}
            disabled={busy}
            onClick={() => { if (!busy) onOpen(take.id); }}
          >
            {done ? (
              <video src={mediaUrl(take.file!.id)} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />
            ) : (
              <span className="vc-film-fallback" aria-hidden="true"><AlertCircle size={16} /></span>
            )}
            <span className="vc-film-tag num">{take.duration}s</span>
          </button>;
        })}
      </div>
    )}
  </aside>;
}

function GalleryCard({ take, zh, copy, busy, onOpen }: {
  take: VideoTake; zh: boolean; copy: VideoCopy; busy: boolean; onOpen(id: string): void;
}) {
  const done = take.status === 'done' && Boolean(take.file);
  return <button
    type="button"
    className={'vc-card' + (done ? '' : ' is-failed')}
    data-vc-record={take.id}
    disabled={busy}
    title={take.prompt}
    aria-label={`${take.title} · ${done ? copy.done : copy.failed}`}
    onClick={() => { if (!busy) onOpen(take.id); }}
  >
    <span className="vc-card-thumb">
      {done ? (
        <video src={mediaUrl(take.file!.id)} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />
      ) : (
        <span className="vc-card-fallback" aria-hidden="true"><AlertCircle size={22} /></span>
      )}
      <span className="vc-card-duration num">{take.duration}s</span>
      {done && <span className="vc-card-play" aria-hidden="true"><Play size={15} /></span>}
    </span>
    <span className="vc-card-body">
      <span className="vc-card-headline">
        <span className="vc-card-title">{take.title}</span>
        {!done && <span className="vc-card-badge">{copy.failed}</span>}
      </span>
      {done ? (
        <span className="vc-card-spec">
          {videoModels[take.provider].name} · {take.ratio} · {resolutionLabel(take.resolution)} · {take.duration}s · {take.audio ? copy.audioOn : copy.audioOff}
        </span>
      ) : (
        <span className="vc-card-error" title={take.error}>{take.error || copy.failedTitle}</span>
      )}
      <span className="vc-card-foot">
        <span className={'vc-card-status ' + (done ? 'done' : 'failed')}><i aria-hidden="true" />{done ? copy.done : copy.failed}</span>
        <span>{formatTakeTime(take.createdAt, zh)}</span>
        <span className="num">{formatElapsed(take.elapsedMs)}</span>
        {done && <span className="vc-card-open">{copy.openTake}<ChevronRight size={13} aria-hidden="true" /></span>}
      </span>
    </span>
  </button>;
}

function GalleryView({ zh, copy, takes, busy, onOpen }: {
  zh: boolean; copy: VideoCopy; takes: VideoTake[]; busy: boolean; onOpen(id: string): void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const counts = {
    all: takes.length,
    done: takes.filter(take => take.status === 'done').length,
    failed: takes.filter(take => take.status === 'failed').length,
  };
  const search = query.trim().toLowerCase();
  const filtered = useMemo(() => takes.filter(take => {
    if (filter !== 'all' && take.status !== filter) return false;
    if (!search) return true;
    return [
      take.title, take.prompt, take.taskId ?? '', take.id, videoModels[take.provider].id,
      providerName(take.provider, true), providerName(take.provider, false),
    ].join('\n').toLowerCase().includes(search);
  }), [takes, filter, search]);
  const narrowed = Boolean(search) || filter !== 'all';

  function reset() {
    setQuery('');
    setFilter('all');
  }

  return <div className="vc-gallery">
    <header className="vc-gallery-toolbar">
      <label className="vc-search">
        <Search size={15} aria-hidden="true" />
        <span className="vc-sr">{copy.searchPlaceholder}</span>
        <input name="videoSearch" type="search" value={query} placeholder={copy.searchPlaceholder}
          aria-label={copy.searchPlaceholder} autoComplete="off" spellCheck={false}
          onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="vc-filters" role="group" aria-label={copy.galleryFiltersAria}>
        {([
          ['all', copy.filterAll, counts.all],
          ['done', copy.filterDone, counts.done],
          ['failed', copy.filterFailed, counts.failed],
        ] as const).map(([value, label, count]) =>
          <button key={value} type="button" className="vc-filter" data-vc-filter={value}
            aria-pressed={filter === value} onClick={() => setFilter(value)}>
            {label}<span className="num">{count}</span>
          </button>)}
      </div>
    </header>
    <div className="vc-gallery-meta">
      {narrowed ? <>
        <span role="status">{copy.resultCount(filtered.length)}</span>
        <button type="button" className="vc-gallery-reset" onClick={reset}>{copy.resetFilters}</button>
      </> : <span>{copy.recordsSummary(counts.done, counts.failed)}</span>}
    </div>
    {filtered.length > 0 ? (
      <div className="vc-grid">
        {filtered.map(take => <GalleryCard key={take.id} take={take} zh={zh} copy={copy} busy={busy} onOpen={onOpen} />)}
      </div>
    ) : (
      <div className="vc-gallery-empty">
        <Film size={30} strokeWidth={1.4} aria-hidden="true" />
        <h2>{takes.length ? copy.emptySearch : copy.recordsTitle}</h2>
        {!takes.length && <p>{copy.emptyRecords}</p>}
        {takes.length > 0 && <button type="button" className="vc-gallery-reset" onClick={reset}>{copy.resetFilters}</button>}
      </div>
    )}
  </div>;
}

export default function VideoStudio({ visible, zh, openSettings, railOpen, dict, onToggleRail, onNewChat }: {
  visible: boolean; zh: boolean; openSettings(): void;
  railOpen?: boolean; dict?: Dict; onToggleRail?(): void; onNewChat?(): void;
}) {
  const studio = useRef<HTMLElement>(null);
  const copy = useMemo(() => videoCopy(zh), [zh]);
  const s = useVideoStudio(zh, visible);
  const [view, setView] = useState<View>('create');
  const [modelOpen, setModelOpen] = useState(false);

  const activeTake = s.activeTake;
  const takes = s.library?.takes ?? [];
  const providerLabel = providerName(s.composer.provider, zh);
  const keyReady = s.providerKeys === 'stored' || s.providerKeys === 'environment';
  const busy = Boolean(s.job);
  const meta = s.job
    ? { provider: s.job.provider, ratio: s.job.ratio, resolution: s.job.resolution, duration: s.job.duration, audio: s.job.audio }
    : activeTake
      ? { provider: activeTake.provider, ratio: activeTake.ratio, resolution: activeTake.resolution, duration: activeTake.duration, audio: activeTake.audio }
      : { provider: s.composer.provider, ratio: s.composer.ratio, resolution: s.composer.resolution, duration: s.composer.duration, audio: s.composer.audio };
  const status = s.job
    ? { className: 'busy', label: copy.generating }
    : activeTake
      ? { className: activeTake.status, label: activeTake.status === 'done' ? copy.done : copy.failed }
      : { className: 'draft', label: copy.draft };

  let connection: { text: string; tone: 'on' | 'off' | 'idle' };
  if (!s.keys) {
    connection = { text: copy.loadingKeys, tone: 'idle' };
  } else if (s.providerKeys === 'stored') {
    connection = { text: `${copy.storedKey} · ${providerLabel} ${copy.connected}`, tone: 'on' };
  } else if (s.providerKeys === 'environment') {
    connection = { text: `${copy.environmentKey} · ${providerLabel} ${copy.connected}`, tone: 'on' };
  } else if (s.providerKeys === 'unavailable') {
    connection = { text: `${providerLabel} ${copy.unavailableKey}`, tone: 'off' };
  } else {
    connection = { text: `${copy.noKey} · ${providerLabel} · ${copy.clickToSetup}`, tone: 'off' };
  }

  let generateTitle: string | undefined;
  if (!s.job) {
    if (s.providerKeys === 'none' || s.providerKeys === 'unavailable') generateTitle = copy.keyMissing(providerLabel);
    else if (s.promptLength === 0) generateTitle = copy.promptEmptyHint;
    else if (s.promptLength > s.limit) generateTitle = copy.promptTooLong;
  }

  useEffect(() => {
    if (!visible) setModelOpen(false);
  }, [visible]);

  function switchView(next: View) {
    setModelOpen(false);
    setView(next);
  }

  function handleTabsKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next: View = event.key === 'Home' ? 'create'
      : event.key === 'End' ? 'gallery'
        : view === 'create' ? 'gallery' : 'create';
    switchView(next);
    requestAnimationFrame(() => {
      studio.current?.querySelector<HTMLButtonElement>(next === 'create' ? '[data-vc=tab-create]' : '[data-vc=tab-records]')?.focus();
    });
  }

  function selectModel(next: VideoProvider) {
    setModelOpen(false);
    s.chooseProvider(next);
  }

  function handleNewTake() {
    if (s.job) return;
    setModelOpen(false);
    s.newTake();
    requestAnimationFrame(() => studio.current?.querySelector<HTMLTextAreaElement>('.vc-prompt-input')?.focus());
  }

  function handleExample(prompt: string) {
    s.setPrompt(prompt);
    requestAnimationFrame(() => studio.current?.querySelector<HTMLTextAreaElement>('.vc-prompt-input')?.focus());
  }

  function handleOpenTake(id: string) {
    if (s.job) return;
    setModelOpen(false);
    s.openTake(id);
    setView('create');
  }

  function handleOpenSettings() {
    setModelOpen(false);
    openSettings();
  }

  function handleGenerate() {
    if (!s.canGenerate) return;
    setModelOpen(false);
    void s.startGeneration();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && modelOpen) {
      setModelOpen(false);
      event.stopPropagation();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      if (view !== 'create' || !s.canGenerate) return;
      event.preventDefault();
      handleGenerate();
    }
  }

  const showBanner = Boolean(s.issue) && Boolean(s.library);
  const unavailable = !s.loading && !s.library;
  const showCollapsedControls = railOpen === false && Boolean(dict) && Boolean(onToggleRail) && Boolean(onNewChat);

  return <section ref={studio} className="video-studio" hidden={!visible} aria-label={copy.ariaLabel}
    data-video-studio onKeyDown={handleKeyDown}>
    <header className="media-header vc-header">
      {showCollapsedControls && (
        <CollapsedSidebarControls dict={dict!} onToggleRail={onToggleRail!} onNewChat={onNewChat!} />
      )}
      <div className="media-selector" role="tablist" aria-label={copy.ariaLabel} onKeyDown={handleTabsKeyDown}>
        <button type="button" role="tab" id="vc-tab-create" data-vc="tab-create"
          aria-selected={view === 'create'} aria-controls="vc-panel-create"
          tabIndex={view === 'create' ? 0 : -1} onClick={() => switchView('create')}>
          <PencilLine size={14} aria-hidden="true" />{copy.createTab}
        </button>
        <button type="button" role="tab" id="vc-tab-records" data-vc="tab-records"
          aria-selected={view === 'gallery'} aria-controls="vc-panel-records"
          tabIndex={view === 'gallery' ? 0 : -1} onClick={() => switchView('gallery')}>
          <Images size={14} aria-hidden="true" />{copy.recordsTab}
        </button>
      </div>
    </header>

    {(showBanner || s.saveIssue) && (
      <div className="vc-banners">
        {showBanner && <div className="vc-banner is-error" role="alert">
          <span>{s.issue}</span>
          <button type="button" className="vc-banner-close" onClick={s.dismissIssue} title={copy.dismiss} aria-label={copy.dismiss}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>}
        {s.saveIssue && s.library && <button type="button" className="vc-banner is-save" onClick={s.retrySave}>
          {copy.saveFailed}
        </button>}
      </div>
    )}

    <div className="vc-content">
      {s.loading ? <div className="vc-state" role="status">
        <LoaderCircle size={18} className="vc-spin" aria-hidden="true" /><span>{copy.loading}</span>
      </div> : unavailable ? <div className="vc-state is-error" role="alert">
        <AlertCircle size={20} aria-hidden="true" /><span>{s.issue || copy.videoUnavailable}</span>
      </div> : view === 'create' ? (
        <div className="vc-panel" id="vc-panel-create" role="tabpanel" aria-labelledby="vc-tab-create">
          <div className="vc-create">
            <FilmStrip copy={copy} takes={takes} activeId={activeTake?.id ?? null} busy={busy} onOpen={handleOpenTake} />

            <section className="vc-center">
              <header className="vc-center-bar">
                <div className="vc-meta-pill" title={specLine(meta.provider, meta.ratio, meta.resolution, meta.duration, meta.audio, copy)}>
                  <span className="vc-meta-status" data-status={status.className}><i aria-hidden="true" />{status.label}</span>
                  <span className="vc-meta-sep" aria-hidden="true">·</span>
                  <ProviderLogo providerId={meta.provider} size={14} />
                  <span className="vc-meta-model">{videoModels[meta.provider].name}</span>
                  <span className="vc-meta-sep" aria-hidden="true">·</span>
                  <span>{meta.ratio}</span>
                  <span className="vc-meta-sep" aria-hidden="true">·</span>
                  <span>{resolutionLabel(meta.resolution)}</span>
                  <span className="vc-meta-sep" aria-hidden="true">·</span>
                  <span>{meta.duration}s</span>
                  <span className="vc-meta-sep" aria-hidden="true">·</span>
                  <span>{meta.audio ? copy.audioOn : copy.audioOff}</span>
                </div>
              </header>
              <VideoMonitor copy={copy} visible={visible} composer={s.composer} activeTake={activeTake} job={s.job}
                onCancel={() => void s.stopGeneration()} onUseExample={handleExample} />
              {activeTake?.status === 'done' && activeTake.file && !s.job && (
                <div className="vc-canvas-actions">
                  <button type="button" data-vc="download" onClick={() => void s.saveCopy(activeTake.file!.id, activeTake.title)}>
                    <Download size={15} aria-hidden="true" /><span>{copy.download}</span>
                  </button>
                </div>
              )}
            </section>

            <aside className="vc-composer" aria-label={copy.composerAria}>
              <div className="vc-bench-scroll">
                <section className="vc-bench-card vc-prompt-card">
                  <header className="vc-prompt-head">
                    <label htmlFor="vc-prompt" className="vc-card-title">{copy.prompt}</label>
                    <div className="vc-prompt-tools">
                      <span className={'vc-count num' + (s.promptLength > s.limit ? ' is-over' : '')}>{s.promptLength} / {s.limit}</span>
                      <button type="button" className="vc-text-btn" data-vc="new" disabled={busy} onClick={handleNewTake}>
                        <Plus size={13} aria-hidden="true" />{copy.newAction}
                      </button>
                    </div>
                  </header>
                  <textarea id="vc-prompt" name="videoPrompt" className="vc-prompt-input"
                    value={s.composer.prompt} readOnly={busy} spellCheck={false}
                    placeholder={copy.promptPlaceholder} onChange={event => s.setPrompt(event.target.value)} />
                  <div className="vc-ref-bar">
                    <div className="vc-ref-item">
                      <button type="button" className={'vc-ref-tile' + (s.composer.reference ? '' : ' is-empty')}
                        data-vc="reference" disabled={busy}
                        title={s.composer.reference ? copy.replaceReference : copy.addReference}
                        aria-label={s.composer.reference ? copy.replaceReference : copy.addReference}
                        onClick={() => void s.pickReference()}>
                        {s.composer.reference ? <img src={mediaUrl(s.composer.reference.id)} alt="" /> : <ImagePlus size={16} aria-hidden="true" />}
                      </button>
                      {s.composer.reference && <button type="button" className="vc-ref-remove" data-vc="reference-remove"
                        disabled={busy} title={copy.removeReference} aria-label={copy.removeReference}
                        onClick={s.removeReference}><X size={10} aria-hidden="true" /></button>}
                    </div>
                    <span className="vc-ref-copy">
                      <span className="vc-ref-label">{copy.reference}<em>{s.composer.reference ? copy.referenceAdded : copy.referenceOptional}</em></span>
                      <span className="vc-ref-hint" title={s.composer.reference?.name}>
                        {s.composer.reference?.name ?? copy.referenceHint}
                      </span>
                    </span>
                    <span className="vc-ref-count num" aria-hidden="true">{s.composer.reference ? '1' : '0'}/1</span>
                  </div>
                </section>

                <section className="vc-bench-card">
                  <div className="vc-setting-row">
                    <span className="vc-row-label">{copy.model}</span>
                    <ModelPicker provider={s.composer.provider} disabled={busy} zh={zh} copy={copy}
                      keys={s.keys?.providers ?? null} open={modelOpen} onOpenChange={setModelOpen} onSelect={selectModel} />
                    <button type="button" className="vc-icon-btn" data-vc="settings" onClick={handleOpenSettings}
                      title={copy.settingsButton} aria-label={copy.settingsButton}>
                      <Settings2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                  {s.keys && !keyReady && (
                    <button type="button" className="vc-key-warning" data-vc="missing-key" onClick={handleOpenSettings}>
                      <AlertCircle size={13} aria-hidden="true" />
                      <span>{copy.keyMissing(providerLabel)}</span>
                      <strong>{copy.goSettings}</strong>
                    </button>
                  )}
                </section>

                <section className="vc-bench-card">
                  <header className="vc-card-head"><span className="vc-card-title">{copy.ratio}</span></header>
                  <div className="vc-ratio-grid" role="group" aria-label={copy.ratio}>
                    {ratios.map(value => {
                      const [width, height] = ratioShapes[value];
                      return <button type="button" key={value} className="vc-ratio-opt" data-vc-ratio={value}
                        aria-pressed={value === s.composer.ratio} disabled={busy} onClick={() => s.setRatio(value)}>
                        <i className="vc-ratio-shape" style={{ width, height }} aria-hidden="true" />
                        <span>{value}</span>
                      </button>;
                    })}
                  </div>
                </section>

                <section className="vc-bench-card">
                  <header className="vc-card-head"><span className="vc-card-title">{copy.specsTitle}</span></header>
                  <div className="vc-setting-row">
                    <span className="vc-row-label">{copy.resolution}</span>
                    <div className="vc-segment" role="group" aria-label={copy.resolution}>
                      {resolutionOptions(s.composer.provider).map(value =>
                        <button type="button" key={value} data-vc-resolution={value}
                          aria-pressed={value === s.composer.resolution} disabled={busy}
                          onClick={() => s.setResolution(value)}>{resolutionLabel(value)}</button>)}
                    </div>
                  </div>
                  <div className="vc-setting-row">
                    <span className="vc-row-label">{copy.duration}</span>
                    <div className="vc-segment" role="group" aria-label={copy.duration}>
                      {durations.map(value =>
                        <button type="button" key={value} data-vc-duration={value}
                          aria-pressed={value === s.composer.duration} disabled={busy}
                          onClick={() => s.setDuration(value)}>{value}s</button>)}
                    </div>
                  </div>
                  <div className="vc-setting-row">
                    <span className="vc-row-label">{copy.audio}</span>
                    <div className="vc-segment" role="group" aria-label={copy.audio}>
                      <button type="button" data-vc-audio="on" aria-pressed={s.composer.audio} disabled={busy}
                        onClick={() => s.setAudio(true)}>{copy.audioOn}</button>
                      <button type="button" data-vc-audio="off" aria-pressed={!s.composer.audio} disabled={busy}
                        onClick={() => s.setAudio(false)}>{copy.audioOff}</button>
                    </div>
                  </div>
                </section>
              </div>

              <footer className="vc-bench-footer">
                <div className="vc-bench-info">
                  <button type="button" className="vc-connection" data-vc="connection" data-status={connection.tone}
                    title={copy.settingsHint} aria-label={connection.text} onClick={handleOpenSettings}>
                    <i aria-hidden="true" /><span>{connection.text}</span>
                  </button>
                  <div className="vc-output">
                    <span>{copy.output}</span>
                    <strong>{resolutionLabel(s.composer.resolution)} · {s.composer.duration}s · {s.composer.audio ? copy.outputAudioOn : copy.outputAudioOff}</strong>
                  </div>
                </div>
                <button type="button" className="vc-generate" data-vc="generate" disabled={!s.canGenerate}
                  title={generateTitle} aria-keyshortcuts="Meta+Enter Control+Enter" onClick={handleGenerate}>
                  {s.job && <LoaderCircle size={14} className="vc-spin" aria-hidden="true" />}
                  <span>{s.job ? copy.generateBusy : copy.generate}</span>
                  {!s.job && <kbd className="vc-shortcut">{modKey('↵')}</kbd>}
                </button>
              </footer>
            </aside>
          </div>
        </div>
      ) : (
        <div className="vc-panel is-records" id="vc-panel-records" role="tabpanel" aria-labelledby="vc-tab-records">
          <GalleryView zh={zh} copy={copy} takes={takes} busy={busy} onOpen={handleOpenTake} />
        </div>
      )}
    </div>
  </section>;
}
