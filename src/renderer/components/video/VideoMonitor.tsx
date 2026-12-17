import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AlertCircle, Maximize2, Pause, Play, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { Ratio, VideoTake } from '@shared/video';
import type { VideoCopy } from './copy';
import { mediaUrl } from './model';
import type { ActiveJob, VideoComposer } from './useVideoStudio';

type Props = {
  copy: VideoCopy;
  visible: boolean;
  composer: VideoComposer;
  activeTake: VideoTake | null;
  job: ActiveJob | null;
  onCancel(): void;
  onUseExample(prompt: string): void;
};

function ratioNumber(ratio: Ratio) {
  const [width, height] = ratio.split(':').map(Number);
  return width / height;
}

export function clock(seconds: number) {
  const value = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  return String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(Math.floor(value % 60)).padStart(2, '0');
}

function phaseLabel(job: ActiveJob, copy: VideoCopy) {
  if (job.canceling) return copy.stoppingPhase;
  if (job.percent < 4) return copy.creatingPhase;
  if (job.percent < 35) return copy.queuedPhase;
  if (job.percent < 85) return copy.generatingPhase;
  return copy.fetchingPhase;
}

/**
 * The video canvas, preview and transport. Its surface mirrors the image
 * creation canvas: an empty dotted board, a result framed at the chosen aspect,
 * and in-place progress/failure states instead of a separate monitor chrome.
 */
export default function VideoMonitor({ copy, visible, composer, activeTake, job, onCancel, onUseExample }: Props) {
  const monitorRef = useRef<HTMLDivElement>(null);
  const monitorMainRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubRef = useRef<HTMLDivElement>(null);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [muted, setMuted] = useState(false);
  const [videoError, setVideoError] = useState(false);

  const hasVideo = activeTake?.status === 'done' && Boolean(activeTake.file) && !job;
  const showTransport = hasVideo && activeTake?.status === 'done';
  const showFailed = !job && activeTake?.status === 'failed';
  const reference = job?.reference ?? activeTake?.reference ?? composer.reference;
  const showDraft = !job && !hasVideo && !reference && !showFailed;
  const showFrame = !showFailed && (Boolean(job) || hasVideo || Boolean(reference));
  const targetRatio: Ratio = job ? job.ratio : activeTake ? activeTake.ratio : composer.ratio;
  const mode = job ? 'generating' : activeTake?.status === 'failed' ? 'failed' : activeTake ? 'result' : 'draft';

  useLayoutEffect(() => {
    const main = monitorMainRef.current;
    if (!main || !visible || !showFrame) {
      setFrameSize(current => current === null ? current : null);
      return;
    }
    const measure = () => {
      const width = main.clientWidth;
      const height = main.clientHeight;
      if (!width || !height) return;
      const ratio = ratioNumber(targetRatio);
      let nextWidth = width;
      let nextHeight = width / ratio;
      if (nextHeight > height) {
        nextHeight = height;
        nextWidth = height * ratio;
      }
      const rounded = { width: Math.max(80, Math.floor(nextWidth)), height: Math.max(80, Math.floor(nextHeight)) };
      setFrameSize(current => current && current.width === rounded.width && current.height === rounded.height ? current : rounded);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    return () => observer.disconnect();
  }, [targetRatio, visible, showFrame, activeTake?.id]);

  useEffect(() => {
    setPlaying(false);
    setVideoError(false);
    setCurrentTime(0);
    setDuration(activeTake?.duration ?? 0);
  }, [activeTake?.id, activeTake?.duration]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && (job || !visible || activeTake?.status !== 'done')) {
      video.pause();
      setPlaying(false);
    }
  }, [job, visible, activeTake?.status]);

  useEffect(() => () => { videoRef.current?.pause(); }, []);

  function updateDuration(video: HTMLVideoElement) {
    if (Number.isFinite(video.duration) && video.duration > 0) setDuration(video.duration);
  }

  function togglePlayback() {
    const video = videoRef.current;
    if (!video || videoError) return;
    if (video.paused) {
      void video.play().catch(() => {
        setPlaying(false);
        setVideoError(true);
      });
    } else {
      video.pause();
    }
  }

  function seekTo(seconds: number) {
    const video = videoRef.current;
    if (!video) return;
    const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
    if (!total) return;
    const next = Math.min(total, Math.max(0, seconds));
    video.currentTime = next;
    setCurrentTime(next);
  }

  function scrubToPointer(clientX: number) {
    const bar = scrubRef.current;
    const video = videoRef.current;
    if (!bar || !video) return;
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return;
    const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
    if (!total) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    video.currentTime = ratio * total;
    setCurrentTime(ratio * total);
  }

  function scrubPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!showTransport) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setScrubbing(true);
    scrubToPointer(event.clientX);
  }

  function scrubPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!scrubbing) return;
    scrubToPointer(event.clientX);
  }

  function scrubPointerEnd() {
    setScrubbing(false);
  }

  function scrubKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') { event.preventDefault(); seekTo(currentTime - 1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); seekTo(currentTime + 1); }
    else if (event.key === 'Home') { event.preventDefault(); seekTo(0); }
    else if (event.key === 'End') { event.preventDefault(); seekTo(duration); }
  }

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await monitorRef.current?.requestFullscreen();
    } catch { /* the host may reject fullscreen; keep playback available */ }
  }

  const progress = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const generatingPercent = Math.max(0, Math.min(100, Math.round(job?.percent ?? 0)));
  const frameStyle = frameSize
    ? { width: frameSize.width + 'px', height: frameSize.height + 'px' }
    : { aspectRatio: targetRatio.replace(':', ' / '), width: '100%', height: 'auto' };

  return <div ref={monitorRef} className="vc-monitor" data-mode={mode}>
    <div className={'vc-canvas' + (showDraft || showFailed ? ' is-empty' : '')} aria-busy={Boolean(job)}>
      {showFrame && (
        <div className="vc-monitor-main" ref={monitorMainRef}>
          <div className="vc-frame" style={frameStyle} role="group" aria-label={activeTake?.title ?? copy.newTakeTitle}>
            {hasVideo && activeTake?.file ? (
              <video
                key={activeTake.file.id}
                ref={videoRef}
                className="vc-video"
                src={mediaUrl(activeTake.file.id)}
                playsInline
                preload="metadata"
                muted={muted}
                onClick={togglePlayback}
                onLoadedMetadata={event => updateDuration(event.currentTarget)}
                onDurationChange={event => updateDuration(event.currentTarget)}
                onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onError={() => { setPlaying(false); setVideoError(true); }}
              />
            ) : reference ? (
              <img className="vc-reference-image" src={mediaUrl(reference.id)} alt="" />
            ) : (
              <div className="vc-frame-blank" aria-hidden="true" />
            )}

            {!job && !hasVideo && reference && (
              <span className="vc-frame-tag">{copy.reference}</span>
            )}

            {videoError && hasVideo && !job && (
              <div className="vc-video-error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />{copy.videoError}
              </div>
            )}

            {job && (
              <div className="vc-generating-layer" aria-label={copy.generating}>
                <span className="vc-generating-sheen" aria-hidden="true" />
                <div className="vc-generating-center">
                  <span className="vc-generating-label" role="status" aria-live="polite">{phaseLabel(job, copy)}</span>
                  <strong className="vc-generating-percent num">{generatingPercent}%</strong>
                </div>
                <div className="vc-generating-controls">
                  <div className="vc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100}
                    aria-valuenow={generatingPercent} aria-label={copy.generating}>
                    <span style={{ width: generatingPercent + '%' }} />
                  </div>
                  <button type="button" className="vc-cancel" data-vc="cancel" disabled={job.canceling} onClick={onCancel}>
                    {job.canceling ? copy.stopping : copy.cancel}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showDraft && (
        <div className="vc-draft-layer">
          <div className="vc-draft-inner">
            <span className="vc-draft-icon" aria-hidden="true"><Sparkles size={17} /></span>
            <strong className="vc-draft-title">{copy.newTakeTitle}</strong>
            <span className="vc-draft-note">{copy.draftNote}</span>
            <div className="vc-draft-samples" role="group" aria-label={copy.examplesAria}>
              {copy.examples.map(example => (
                <button key={example.label} type="button" className="vc-draft-sample" onClick={() => onUseExample(example.prompt)}>
                  {example.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showFailed && activeTake && (
        <div className="vc-failed-layer" role="alert">
          <span className="vc-failed-icon" aria-hidden="true"><AlertCircle size={20} /></span>
          <strong className="vc-failed-title">{copy.failedTitle}</strong>
          <p>{activeTake.error}</p>
          <span className="vc-failed-note">{copy.failedNote}</span>
        </div>
      )}
    </div>

    {showTransport && activeTake && (
      <div className="vc-transport">
        <button type="button" className="vc-play" data-vc="play" onClick={togglePlayback} disabled={videoError}
          title={playing ? copy.pause : copy.play} aria-label={playing ? copy.pause : copy.play}>
          {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
        </button>
        <span className="vc-timecode num">
          <span>{clock(currentTime)}</span><span className="vc-time-total"> / {clock(duration || activeTake.duration)}</span>
        </span>
        <div ref={scrubRef} className="vc-scrub" role="slider" tabIndex={0} aria-label={copy.playback}
          aria-valuemin={0} aria-valuemax={Math.round(duration || activeTake.duration)} aria-valuenow={Math.round(currentTime)}
          onPointerDown={scrubPointerDown} onPointerMove={scrubPointerMove} onPointerUp={scrubPointerEnd}
          onPointerCancel={scrubPointerEnd} onKeyDown={scrubKeyDown}>
          <span className="vc-scrub-base" aria-hidden="true" />
          <span className="vc-scrub-fill" style={{ width: progress + '%' }} aria-hidden="true" />
          <span className="vc-scrub-head" style={{ left: progress + '%' }} aria-hidden="true" />
        </div>
        <button type="button" className="vc-tool" data-vc="mute" onClick={() => setMuted(value => !value)}
          title={muted ? copy.unmute : copy.mute} aria-label={muted ? copy.unmute : copy.mute}>
          {muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
        </button>
        <button type="button" className="vc-tool" data-vc="fullscreen" onClick={() => void fullscreen()}
          title={copy.fullscreen} aria-label={copy.fullscreen}>
          <Maximize2 size={15} aria-hidden="true" />
        </button>
      </div>
    )}
  </div>;
}
