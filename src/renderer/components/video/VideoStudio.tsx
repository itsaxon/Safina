import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle, Check, ChevronDown, ChevronRight, Download, ImagePlus, LoaderCircle, Plus, Search,
  Settings2, Sparkles, Waves, X,
} from 'lucide-react';
import type { KeyState } from '@shared/types';
import { videoModels, type Ratio, type VideoProvider, type VideoTake } from '@shared/video';
import { useAnchoredPopup } from '../Dropdown';
import { modKey } from '../../utils';
import VideoMonitor from './VideoMonitor';
import { videoCopy, type VideoCopy } from './copy';
import { useVideoStudio } from './useVideoStudio';
import {
  durations, formatElapsed, formatTakeTime, mediaUrl, providers, providerName, ratios,
  resolutionLabel, resolutionOptions,
} from './model';
import './VideoStudio.css';

type ParamKey = 'ratio' | 'resolution' | 'duration' | 'audio';
type ProviderKeyStatus = KeyState<VideoProvider>['providers'][VideoProvider] | undefined;
type View = 'create' | 'records';
type Filter = 'all' | 'done' | 'failed';

const ratioShapes: Record<Ratio, [number, number]> = { '16:9': [18, 10], '9:16': [10, 18], '1:1': [14, 14] };

function ProviderBadge({ provider }: { provider: VideoProvider }) {
  if (provider === 'ark') {
    return <span className="vc-badge ark" aria-hidden="true"><Sparkles size={14} /></span>;
  }
  if (provider === 'wan') {
    return <span className="vc-badge wan" aria-hidden="true"><Waves size={14} /></span>;
  }
  return <span className="vc-badge minimax" aria-hidden="true"><span>M</span></span>;
}

function specLine(provider: VideoProvider, ratio: Ratio, resolution: string, duration: number) {
  return `${videoModels[provider].name} · ${ratio} · ${resolutionLabel(resolution)} · ${duration}s`;
}

function ModelPicker({ provider, disabled, zh, copy, open, onOpenChange, onSelect, keyState }: {
  provider: VideoProvider; disabled: boolean; zh: boolean; copy: VideoCopy; open: boolean;
  onOpenChange(open: boolean): void; onSelect(provider: VideoProvider): void; keyState: ProviderKeyStatus;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<VideoProvider | null>(null);
  const active = Math.max(0, providers.indexOf(cursor ?? provider));
  useAnchoredPopup(open, trigger, panel, () => onOpenChange(false), { minWidth: 300, maxHeight: 320 });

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

  const dotStatus = keyState === 'stored' || keyState === 'environment' ? 'on' : keyState === 'unavailable' ? 'off' : keyState === 'none' ? 'off' : 'idle';

  return <>
    <button
      ref={trigger}
      type="button"
      className="vc-model-trigger"
      data-vc="model"
      disabled={disabled}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      aria-activedescendant={open ? `${id}-${providers[active]}` : undefined}
      title={copy.modelPickerTitle}
      onBlur={() => { if (open) onOpenChange(false); }}
      onClick={() => {
        if (open) { onOpenChange(false); return; }
        setCursor(provider);
        onOpenChange(true);
      }}
      onKeyDown={onKeyDown}
    >
      <ProviderBadge provider={provider} />
      <span className="vc-model-trigger-copy">
        <span className="vc-model-name">{videoModels[provider].name}</span>
        <span className="vc-model-provider">
          <i data-status={dotStatus} aria-hidden="true" />
          <span>{providerName(provider, zh)}</span>
        </span>
      </span>
      <ChevronDown className="vc-chevron" size={14} aria-hidden="true" />
    </button>
    {open && createPortal(
      <div ref={panel} id={id} className="vc-model-menu" role="listbox" aria-label={copy.modelPickerLabel}>
        {providers.map(item => (
          <div
            key={item}
            id={`${id}-${item}`}
            role="option"
            aria-selected={item === provider}
            data-vc-model={item}
            data-active={item === providers[active]}
            className="vc-model-option"
            onPointerMove={() => setCursor(item)}
            onMouseDown={event => event.preventDefault()}
            onClick={() => choose(item)}
          >
            <ProviderBadge provider={item} />
            <span className="vc-model-option-copy">
              <span className="vc-model-option-name">{videoModels[item].name}</span>
              <span className="vc-model-option-meta">{providerName(item, zh)} · {videoModels[item].id}</span>
            </span>
            {item === provider && <Check className="vc-model-check" size={14} aria-hidden="true" />}
          </div>
        ))}
      </div>,
      document.body,
    )}
  </>;
}

function SettingsPanel({ copy, provider, ratio, resolution, duration, audio, onRatio, onResolution, onDuration, onAudio, onClose }: {
  copy: VideoCopy; provider: VideoProvider; ratio: Ratio; resolution: string; duration: number; audio: boolean;
  onRatio(value: Ratio): void; onResolution(value: string): void;
  onDuration(value: number): void; onAudio(value: boolean): void; onClose(): void;
}) {
  return <div className="vc-settings" id="vc-settings-panel" data-vc="settings-panel" role="region" aria-label={copy.settingsTitle}>
    <div className="vc-settings-head">
      <span className="vc-settings-title">{copy.settingsTitle}</span>
      <button type="button" className="vc-icon-btn small" data-vc="settings-close" onClick={onClose}
        title={copy.settingsClose} aria-label={copy.settingsClose}><X size={13} aria-hidden="true" /></button>
    </div>
    <div className="vc-setting-group">
      <span className="vc-setting-label">{copy.ratio}</span>
      <div className="vc-ratio-row">
        {ratios.map(value => {
          const [width, height] = ratioShapes[value];
          return <button type="button" key={value} className="vc-ratio-opt" data-vc-ratio={value}
            aria-pressed={value === ratio} onClick={() => onRatio(value)}>
            <i className="vc-ratio-shape" style={{ width, height }} aria-hidden="true" />
            <span>{value}</span>
          </button>;
        })}
      </div>
    </div>
    <div className="vc-settings-two">
      <div className="vc-setting-group">
        <span className="vc-setting-label">{copy.resolution}</span>
        <div className="vc-seg-row">
          {resolutionOptions(provider).map(value =>
            <button type="button" key={value} className="vc-seg-opt" data-vc-resolution={value}
              aria-pressed={value === resolution} onClick={() => onResolution(value)}>{resolutionLabel(value)}</button>)}
        </div>
      </div>
      <div className="vc-setting-group">
        <span className="vc-setting-label">{copy.duration}</span>
        <div className="vc-seg-row">
          {durations.map(value =>
            <button type="button" key={value} className="vc-seg-opt" data-vc-duration={value}
              aria-pressed={value === duration} onClick={() => onDuration(value)}>{value}s</button>)}
        </div>
      </div>
    </div>
    <div className="vc-setting-group">
      <span className="vc-setting-label">{copy.audio}</span>
      <div className="vc-seg-row">
        <button type="button" className="vc-seg-opt" data-vc-audio="on" aria-pressed={audio} onClick={() => onAudio(true)}>{copy.audioOn}</button>
        <button type="button" className="vc-seg-opt" data-vc-audio="off" aria-pressed={!audio} onClick={() => onAudio(false)}>{copy.audioOff}</button>
      </div>
    </div>
  </div>;
}

function VideoThumb({ take }: { take: VideoTake }) {
  if (take.status !== 'done' || !take.file) {
    return <span className="vc-thumb vc-thumb-missing"><AlertCircle size={16} aria-hidden="true" /></span>;
  }
  return <span className="vc-thumb">
    <video src={mediaUrl(take.file.id)} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />
  </span>;
}

function RecordsView({ zh, copy, takes, busy, onOpen }: {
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

  return <div className="vc-records">
    <header className="vc-records-head">
      <div>
        <h2>{copy.recordsTitle}</h2>
        <p>{copy.recordsSummary(counts.done, counts.failed)}</p>
      </div>
      <label className="vc-search">
        <Search size={14} aria-hidden="true" />
        <span className="vc-sr">{copy.searchPlaceholder}</span>
        <input name="videoSearch" type="search" value={query} placeholder={copy.searchPlaceholder}
          autoComplete="off" spellCheck={false} onChange={event => setQuery(event.target.value)} />
      </label>
    </header>
    <div className="vc-filters" role="group" aria-label={copy.recordsTitle}>
      {([
        ['all', copy.filterAll, counts.all],
        ['done', copy.filterDone, counts.done],
        ['failed', copy.filterFailed, counts.failed],
      ] as const).map(([value, label, count]) =>
        <button key={value} type="button" className="vc-filter" data-vc-filter={value}
          aria-pressed={filter === value} onClick={() => setFilter(value)}>
          {label}<span>{count}</span>
        </button>)}
    </div>
    <div className="vc-record-table">
      <div className="vc-record-header" aria-hidden="true">
        <span>{copy.columnTask}</span><span>{copy.columnModel}</span><span>{copy.columnSpec}</span>
        <span>{copy.columnStatus}</span><span>{copy.columnElapsed}</span><span>{copy.columnTime}</span>
      </div>
      <div className="vc-record-rows">
        {filtered.map(take => {
          const done = take.status === 'done';
          const meta = done ? (take.taskId ?? take.id.slice(0, 13)) : (take.error ?? copy.failedTitle);
          return <button key={take.id} type="button" className={'vc-record-row' + (done ? '' : ' is-failed')}
            data-vc-record={take.id} disabled={busy} title={take.prompt}
            onClick={() => { if (!busy) onOpen(take.id); }}>
            <span className="vc-record-task">
              <VideoThumb take={take} />
              <span className="vc-record-copy">
                <span className="vc-record-title">{take.title}</span>
                <span className="vc-record-sub">{meta}</span>
              </span>
            </span>
            <span className="vc-record-model">
              <strong>{videoModels[take.provider].name}</strong><span>{providerName(take.provider, zh)}</span>
            </span>
            <span className="vc-record-spec">{`${take.ratio} · ${resolutionLabel(take.resolution)} · ${take.duration}s · ${take.audio ? copy.audioOn : copy.audioOff}`}</span>
            <span className={'vc-record-status ' + (done ? 'done' : 'failed')}>
              <i aria-hidden="true" />{done ? copy.done : copy.failed}
            </span>
            <span className="vc-record-mono">{formatElapsed(take.elapsedMs)}</span>
            <span className="vc-record-time">{formatTakeTime(take.createdAt, zh)}</span>
          </button>;
        })}
      </div>
      {!filtered.length && <p className="vc-records-empty">{takes.length ? copy.emptySearch : copy.emptyRecords}</p>}
    </div>
  </div>;
}

function RecentTakes({ copy, takes, activeId, busy, onOpen, onAll }: {
  copy: VideoCopy; takes: VideoTake[]; activeId: string | null; busy: boolean;
  onOpen(id: string): void; onAll(): void;
}) {
  if (!takes.length) return null;
  return <section className="vc-recent" aria-labelledby="vc-recent-title">
    <div className="vc-recent-head">
      <h2 id="vc-recent-title">{copy.recent}</h2>
      <button type="button" className="vc-link" data-vc="all-records" onClick={onAll}>
        {copy.allRecords}<ChevronRight size={13} aria-hidden="true" />
      </button>
    </div>
    <div className="vc-filmstrip">
      {takes.slice(0, 8).map(take => (
        <button key={take.id} type="button" className={'vc-take' + (take.id === activeId ? ' is-active' : '')}
          data-vc-take={take.id} disabled={busy} onClick={() => { if (!busy) onOpen(take.id); }}>
          <span className="vc-take-thumb">
            <VideoThumb take={take} />
            <span className="vc-take-duration">{take.duration}s</span>
          </span>
          <span className="vc-take-copy">
            <span className="vc-take-title">{take.title}</span>
            <span className="vc-take-meta">{take.ratio} · {resolutionLabel(take.resolution)} · {take.audio ? copy.audioOn : copy.audioOff}</span>
          </span>
        </button>
      ))}
    </div>
  </section>;
}

export default function VideoStudio({ visible, zh, openSettings }: {
  visible: boolean; zh: boolean; openSettings(): void;
}) {
  const studio = useRef<HTMLElement>(null);
  const copy = useMemo(() => videoCopy(zh), [zh]);
  const s = useVideoStudio(zh, visible);
  const [view, setView] = useState<View>('create');
  const [modelOpen, setModelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSource, setSettingsSource] = useState<ParamKey | null>(null);

  const activeTake = s.activeTake;
  const takes = s.library?.takes ?? [];
  const doneTakes = takes.filter(take => take.status === 'done');
  const providerLabel = providerName(s.composer.provider, zh);
  const keyReady = s.providerKeys === 'stored' || s.providerKeys === 'environment';
  const status = s.job
    ? { className: 'busy', label: copy.generating, title: copy.generatingTitle,
      spec: specLine(s.composer.provider, s.composer.ratio, s.composer.resolution, s.composer.duration) }
    : activeTake
      ? { className: activeTake.status, label: activeTake.status === 'done' ? copy.done : copy.failed,
        title: activeTake.title,
        spec: specLine(activeTake.provider, activeTake.ratio, activeTake.resolution, activeTake.duration) }
      : { className: 'draft', label: copy.draft, title: copy.newTakeTitle,
        spec: specLine(s.composer.provider, s.composer.ratio, s.composer.resolution, s.composer.duration) };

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
    if (!visible) {
      setModelOpen(false);
      setSettingsOpen(false);
    }
  }, [visible]);

  function closeMenus() {
    setModelOpen(false);
    setSettingsOpen(false);
    setSettingsSource(null);
  }

  function switchView(next: View) {
    closeMenus();
    setView(next);
  }

  function handleModelOpen(next: boolean) {
    setModelOpen(next);
    if (next) { setSettingsOpen(false); setSettingsSource(null); }
  }

  function selectModel(next: VideoProvider) {
    setModelOpen(false);
    s.chooseProvider(next);
  }

  function toggleSettings(key: ParamKey) {
    if (s.job) return;
    setModelOpen(false);
    if (settingsOpen && settingsSource === key) {
      setSettingsOpen(false);
      setSettingsSource(null);
      return;
    }
    setSettingsSource(key);
    setSettingsOpen(true);
  }

  function handleNewTake() {
    if (s.job) return;
    closeMenus();
    s.newTake();
    requestAnimationFrame(() => studio.current?.querySelector<HTMLTextAreaElement>('.vc-prompt-input')?.focus());
  }

  function handleExample(prompt: string) {
    s.setPrompt(prompt);
    requestAnimationFrame(() => studio.current?.querySelector<HTMLTextAreaElement>('.vc-prompt-input')?.focus());
  }

  function handleOpenTake(id: string) {
    if (s.job) return;
    closeMenus();
    s.openTake(id);
    setView('create');
  }

  function handleOpenSettings() {
    closeMenus();
    openSettings();
  }

  function handleGenerate() {
    if (!s.canGenerate) return;
    closeMenus();
    void s.startGeneration();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && settingsOpen) {
      setSettingsOpen(false);
      setSettingsSource(null);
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

  return <section ref={studio} className="video-studio" hidden={!visible} aria-label={copy.ariaLabel}
    data-video-studio onKeyDown={handleKeyDown}>
    <header className="vc-topbar">
      <div className="vc-tabs" role="tablist" aria-label={copy.ariaLabel}>
        <button type="button" id="vc-tab-create" role="tab" data-vc="tab-create"
          aria-selected={view === 'create'} aria-controls="vc-panel-create"
          disabled={!s.library} onClick={() => switchView('create')}>{copy.createTab}</button>
        <button type="button" id="vc-tab-records" role="tab" data-vc="tab-records"
          aria-selected={view === 'records'} aria-controls="vc-panel-records"
          disabled={!s.library} onClick={() => switchView('records')}>
          {copy.recordsTab}{s.library ? <span className="vc-tab-count">{takes.length}</span> : null}
        </button>
      </div>
      <div className="vc-top-actions">
        <button type="button" className="vc-connection" data-vc="connection" data-status={connection.tone}
          title={copy.settingsHint} aria-label={connection.text} onClick={handleOpenSettings}>
          <i aria-hidden="true" /><span>{connection.text}</span>
        </button>
        <button type="button" className="vc-icon-btn" data-vc="settings" onClick={handleOpenSettings}
          title={copy.settingsButton} aria-label={copy.settingsButton}>
          <Settings2 size={16} aria-hidden="true" />
        </button>
      </div>
    </header>

    {showBanner && <div className="vc-banner is-error" role="alert">
      <span>{s.issue}</span>
      <button type="button" className="vc-banner-close" onClick={s.dismissIssue} title={copy.dismiss} aria-label={copy.dismiss}>
        <X size={13} aria-hidden="true" />
      </button>
    </div>}
    {s.saveIssue && s.library && <button type="button" className="vc-banner is-save" onClick={s.retrySave}>
      {copy.saveFailed}
    </button>}

    <div className="vc-content">
      {s.loading ? <div className="vc-state" role="status">
        <LoaderCircle size={18} className="vc-spin" aria-hidden="true" /><span>{copy.loading}</span>
      </div> : unavailable ? <div className="vc-state" role="alert">
        <AlertCircle size={18} aria-hidden="true" /><span>{s.issue || copy.videoUnavailable}</span>
      </div> : view === 'create' ? (
        <div className="vc-panel" id="vc-panel-create" role="tabpanel" aria-labelledby="vc-tab-create">
          <div className="vc-create">
            <div className="vc-stage-col">
              <header className="vc-stage-head">
                <div className="vc-stage-heading">
                  <span className={'vc-stage-status ' + status.className}><i aria-hidden="true" />{status.label}</span>
                  <h2 className="vc-stage-title">{status.title}</h2>
                  <span className="vc-stage-sub">{status.spec}</span>
                </div>
                {activeTake && !s.job && <div className="vc-stage-actions">
                  <button type="button" className="vc-ghost" data-vc="new" onClick={handleNewTake}>
                    <Plus size={14} aria-hidden="true" />{copy.newAction}
                  </button>
                  {activeTake.status === 'done' && activeTake.file && <button type="button" className="vc-ghost" data-vc="download"
                    onClick={() => void s.saveCopy(activeTake.file!.id, activeTake.title)}>
                    <Download size={14} aria-hidden="true" />{copy.download}
                  </button>}
                </div>}
              </header>
              <VideoMonitor copy={copy} visible={visible} composer={s.composer} activeTake={activeTake} job={s.job}
                onCancel={() => void s.stopGeneration()} onUseExample={handleExample} />
              <RecentTakes copy={copy} takes={doneTakes} activeId={activeTake?.id ?? null} busy={Boolean(s.job)}
                onOpen={handleOpenTake} onAll={() => switchView('records')} />
            </div>

            <aside className="vc-inspector">
              <div className="vc-inspector-body">
                <ModelPicker provider={s.composer.provider} disabled={Boolean(s.job)} zh={zh} copy={copy}
                  keyState={s.providerKeys} open={modelOpen} onOpenChange={handleModelOpen} onSelect={selectModel} />
                {s.keys && !keyReady && <button type="button" className="vc-key-warning" data-vc="missing-key" onClick={handleOpenSettings}>
                  <AlertCircle size={13} aria-hidden="true" />
                  <span>{copy.keyMissing(providerLabel)}</span>
                  <strong>{copy.goSettings}</strong>
                </button>}

                <div className="vc-prompt-field">
                  <div className="vc-field-head">
                    <label htmlFor="vc-prompt">{copy.prompt}</label>
                    <span className={'vc-count' + (s.promptLength > s.limit ? ' is-over' : '')}>
                      {s.promptLength} / {s.limit}
                    </span>
                  </div>
                  <textarea id="vc-prompt" name="videoPrompt" className="vc-prompt-input"
                    value={s.composer.prompt} readOnly={Boolean(s.job)} spellCheck={false}
                    placeholder={copy.promptPlaceholder} onChange={event => s.setPrompt(event.target.value)} />
                </div>

                <div className="vc-ref-field">
                  <div className="vc-ref-box">
                    <button type="button" className="vc-ref-tile" data-vc="reference" disabled={Boolean(s.job)}
                      title={s.composer.reference ? copy.replaceReference : copy.addReference}
                      aria-label={s.composer.reference ? copy.replaceReference : copy.addReference}
                      onClick={() => void s.pickReference()}>
                      {s.composer.reference ? <img src={mediaUrl(s.composer.reference.id)} alt="" /> : <ImagePlus size={15} aria-hidden="true" />}
                    </button>
                    {s.composer.reference && <button type="button" className="vc-ref-remove" data-vc="reference-remove"
                      disabled={Boolean(s.job)} title={copy.removeReference} aria-label={copy.removeReference}
                      onClick={s.removeReference}><X size={9} aria-hidden="true" /></button>}
                  </div>
                  <div className="vc-ref-copy">
                    <span className="vc-ref-title">{copy.reference}<em>{s.composer.reference ? copy.referenceAdded : copy.referenceOptional}</em></span>
                    <span className="vc-ref-hint" title={s.composer.reference?.name}>
                      {s.composer.reference?.name ?? copy.referenceHint}
                    </span>
                  </div>
                </div>

                <div className="vc-param-grid" role="group">
                  {([
                    ['ratio', copy.ratio, s.composer.ratio],
                    ['resolution', copy.resolution, resolutionLabel(s.composer.resolution)],
                    ['duration', copy.duration, s.composer.duration + 's'],
                    ['audio', copy.audio, s.composer.audio ? copy.audioOn : copy.audioOff],
                  ] as const).map(([key, label, value]) => (
                    <button type="button" key={key} className="vc-param" data-vc-param={key}
                      disabled={Boolean(s.job)} aria-expanded={settingsOpen && settingsSource === key}
                      aria-controls="vc-settings-panel" onClick={() => toggleSettings(key)}>
                      <span>{label}</span><strong>{value}</strong>
                    </button>
                  ))}
                </div>

                {settingsOpen && <SettingsPanel copy={copy} provider={s.composer.provider} ratio={s.composer.ratio}
                  resolution={s.composer.resolution} duration={s.composer.duration} audio={s.composer.audio}
                  onRatio={s.setRatio} onResolution={s.setResolution} onDuration={s.setDuration} onAudio={s.setAudio}
                  onClose={() => { setSettingsOpen(false); setSettingsSource(null); }} />}
              </div>

              <footer className="vc-inspector-foot">
                <div className="vc-output">
                  <span>{copy.output}</span>
                  <strong>{resolutionLabel(s.composer.resolution)} · {s.composer.duration}s · {s.composer.audio ? copy.outputAudioOn : copy.outputAudioOff}</strong>
                </div>
                <button type="button" className="vc-generate" data-vc="generate" disabled={!s.canGenerate}
                  title={generateTitle} onClick={handleGenerate}>
                  {s.job && <LoaderCircle size={14} className="vc-spin" aria-hidden="true" />}
                  <span>{s.job ? copy.generateBusy : copy.generate}</span>
                  {!s.job && <kbd>{modKey('↵')}</kbd>}
                </button>
              </footer>
            </aside>
          </div>
        </div>
      ) : (
        <div className="vc-panel is-records" id="vc-panel-records" role="tabpanel" aria-labelledby="vc-tab-records">
          <RecordsView zh={zh} copy={copy} takes={takes} busy={Boolean(s.job)} onOpen={handleOpenTake} />
        </div>
      )}
    </div>
  </section>;
}
