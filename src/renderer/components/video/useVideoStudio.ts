import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyState } from '@shared/types';
import {
  MAX_VIDEO_TAKES, type MovieRequest, type Ratio, type VideoFile, type VideoLibrary, type VideoProgress,
  type VideoProvider, type VideoTake, type VideoResult,
} from '@shared/video';
import { getPi } from '../../api';
import { videoCopy } from './copy';
import {
  VIDEO_KEYS_EVENT, VIDEO_PROVIDER_EVENT, deriveTitle, promptLimit,
  providers, rememberProvider, resolutionOptions, selectedProvider,
} from './model';

export type VideoComposer = {
  provider: VideoProvider;
  prompt: string;
  ratio: Ratio;
  resolution: string;
  duration: number;
  audio: boolean;
  reference: VideoFile | null;
};

export type ActiveJob = {
  id: string;
  startedAt: number;
  percent: number;
  canceling: boolean;
  taskId?: string;
  prompt: string;
  provider: VideoProvider;
  ratio: Ratio;
  resolution: string;
  duration: number;
  audio: boolean;
  reference: VideoFile | null;
};

const emptyKeys: KeyState<VideoProvider> = {
  encryptedStorage: false,
  providers: { ark: 'none', wan: 'none', 'bailian-token-plan': 'none' },
};

type ProviderKeyStatus = KeyState<VideoProvider>['providers'][VideoProvider];
const isKeyReady = (state: ProviderKeyStatus | undefined) => state === 'stored' || state === 'environment';
const sameKeys = (a: KeyState<VideoProvider>, b: KeyState<VideoProvider>) =>
  a.encryptedStorage === b.encryptedStorage
  && providers.every(provider => a.providers[provider] === b.providers[provider]);

function message(error: unknown) {
  return String(error instanceof Error ? error.message : error)
    .replace(/^Error invoking remote method .*?: (?:Error: )?/, '').slice(0, 420);
}

function resolver(provider: VideoProvider, current: string) {
  const options = resolutionOptions(provider);
  return options.includes(current) ? current : options[0];
}

function blankComposer(provider: VideoProvider = selectedProvider()): VideoComposer {
  return { provider, prompt: '', ratio: '16:9', resolution: resolutionOptions(provider)[0], duration: 5, audio: true, reference: null };
}

function fromTake(take: VideoTake): VideoComposer {
  return {
    provider: take.provider,
    prompt: take.prompt,
    ratio: take.ratio,
    resolution: take.resolution,
    duration: take.duration,
    audio: take.audio,
    reference: take.reference ?? null,
  };
}

function snapshotJob(composer: VideoComposer, id: string): ActiveJob {
  return {
    id, startedAt: Date.now(), percent: 0, canceling: false, prompt: composer.prompt.trim(),
    provider: composer.provider, ratio: composer.ratio, resolution: composer.resolution,
    duration: composer.duration, audio: composer.audio, reference: composer.reference,
  };
}

export function useVideoStudio(zh: boolean, visible: boolean) {
  const [library, setLibrary] = useState<VideoLibrary | null>(null);
  const [loading, setLoading] = useState(true);
  const [keys, setKeys] = useState<KeyState<VideoProvider> | null>(null);
  const [composer, setComposer] = useState<VideoComposer>(() => blankComposer());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [job, setJob] = useState<ActiveJob | null>(null);
  const [issue, setIssue] = useState('');
  const [saveIssue, setSaveIssue] = useState(false);

  const libraryRef = useRef<VideoLibrary | null>(null);
  const composerRef = useRef(composer);
  const jobRef = useRef<ActiveJob | null>(null);
  const keysRef = useRef<KeyState<VideoProvider> | null>(null);
  const zhRef = useRef(zh);
  const aliveRef = useRef(true);
  const revisionRef = useRef(0);
  zhRef.current = zh;

  const applyComposer = useCallback((next: VideoComposer) => {
    composerRef.current = next;
    setComposer(next);
  }, []);

  const commitComposer = useCallback((change: (current: VideoComposer) => VideoComposer) => {
    applyComposer(change(composerRef.current));
  }, [applyComposer]);

  // If the selected provider no longer has a key while another provider does,
  // fall back to the first usable one instead of leaving a stale selection.
  const reconcileProvider = useCallback((state: KeyState<VideoProvider>) => {
    if (jobRef.current) return;
    const current = composerRef.current;
    if (isKeyReady(state.providers[current.provider])) return;
    const fallback = providers.find(provider => isKeyReady(state.providers[provider]));
    if (!fallback) return;
    applyComposer({ ...current, provider: fallback, resolution: resolver(fallback, current.resolution) });
    rememberProvider(fallback);
  }, [applyComposer]);

  const applyKeys = useCallback((next: KeyState<VideoProvider>) => {
    const previous = keysRef.current;
    keysRef.current = next;
    setKeys(next);
    if (previous && sameKeys(previous, next)) return;
    reconcileProvider(next);
  }, [reconcileProvider]);

  const applyJob = useCallback((next: ActiveJob | null) => {
    jobRef.current = next;
    setJob(next);
  }, []);

  const applyActive = useCallback((id: string | null) => {
    setActiveId(id);
  }, []);

  const applyLibrary = useCallback((next: VideoLibrary) => {
    libraryRef.current = next;
    setLibrary(next);
  }, []);

  const readJob = () => jobRef.current;

  const persist = useCallback((next: VideoLibrary) => {
    const client = getPi().video;
    if (!client) return;
    const seq = ++revisionRef.current;
    client.save(next).then(() => {
      if (aliveRef.current && seq === revisionRef.current) setSaveIssue(false);
    }, () => {
      if (aliveRef.current && seq === revisionRef.current) setSaveIssue(true);
    });
  }, []);

  const addTake = useCallback((take: VideoTake) => {
    const current = libraryRef.current;
    if (!current) return;
    const next = { takes: [take, ...current.takes].slice(0, MAX_VIDEO_TAKES) };
    applyLibrary(next);
    persist(next);
  }, [applyLibrary, persist]);

  const refreshKeys = useCallback(async () => {
    const client = getPi().video;
    if (!client) return;
    try {
      const next = await client.keys();
      if (aliveRef.current) applyKeys(next);
    } catch (error) {
      if (aliveRef.current) setIssue(current => current || message(error));
    }
  }, [applyKeys]);

  useEffect(() => {
    const client = getPi().video;
    let disposed = false;
    aliveRef.current = true;
    if (!client) {
      const copy = videoCopy(zhRef.current);
      setLoading(false);
      setIssue(copy.videoUnavailable);
      applyLibrary({ takes: [] });
      applyKeys(emptyKeys);
      return () => { disposed = true; aliveRef.current = false; };
    }
    client.load().then(next => {
      if (disposed) return;
      applyLibrary(next);
      const initial = next.takes.find(take => take.status === 'done') ?? next.takes[0];
      if (initial) {
        applyActive(initial.id);
        applyComposer(fromTake(initial));
      } else {
        applyComposer(blankComposer());
      }
      if (keysRef.current) reconcileProvider(keysRef.current);
      setLoading(false);
    }, error => {
      if (disposed) return;
      setLoading(false);
      setIssue(message(error));
    });
    client.keys().then(next => { if (!disposed) applyKeys(next); }, error => {
      if (!disposed) setIssue(current => current || message(error));
    });
    const unsubscribe = client.onProgress((event: VideoProgress) => {
      const current = jobRef.current;
      if (!current || current.id !== event.id) return;
      const next: ActiveJob = {
        ...current,
        percent: Math.max(current.percent, Math.round(event.percent)),
        ...(event.taskId ? { taskId: event.taskId } : {}),
      };
      applyJob(next);
    });
    return () => {
      disposed = true;
      aliveRef.current = false;
      unsubscribe();
    };
  }, [applyActive, applyComposer, applyJob, applyKeys, applyLibrary, reconcileProvider]);

  useEffect(() => {
    if (!visible) return;
    void refreshKeys();
  }, [visible, refreshKeys]);

  useEffect(() => {
    const onKeys = () => { void refreshKeys(); };
    const onProvider = () => {
      if (jobRef.current) return;
      const next = selectedProvider();
      const current = composerRef.current;
      if (current.provider === next) return;
      applyComposer({ ...current, provider: next, resolution: resolver(next, current.resolution) });
    };
    window.addEventListener(VIDEO_KEYS_EVENT, onKeys);
    window.addEventListener(VIDEO_PROVIDER_EVENT, onProvider);
    return () => {
      window.removeEventListener(VIDEO_KEYS_EVENT, onKeys);
      window.removeEventListener(VIDEO_PROVIDER_EVENT, onProvider);
    };
  }, [applyComposer, refreshKeys]);

  const chooseProvider = useCallback((provider: VideoProvider) => {
    if (jobRef.current) return;
    const current = composerRef.current;
    if (current.provider !== provider) {
      applyComposer({ ...current, provider, resolution: resolver(provider, current.resolution) });
    }
    rememberProvider(provider);
  }, [applyComposer]);

  const setPrompt = useCallback((prompt: string) => {
    commitComposer(current => ({ ...current, prompt }));
  }, [commitComposer]);

  const setRatio = useCallback((ratio: Ratio) => {
    commitComposer(current => ({ ...current, ratio }));
  }, [commitComposer]);

  const setResolution = useCallback((resolution: string) => {
    commitComposer(current => resolutionOptions(current.provider).includes(resolution) ? { ...current, resolution } : current);
  }, [commitComposer]);

  const setDuration = useCallback((duration: number) => {
    commitComposer(current => ({ ...current, duration }));
  }, [commitComposer]);

  const setAudio = useCallback((audio: boolean) => {
    commitComposer(current => ({ ...current, audio }));
  }, [commitComposer]);

  const pickReference = useCallback(async () => {
    if (jobRef.current) return;
    const client = getPi().video;
    if (!client) { setIssue(videoCopy(zhRef.current).videoUnavailable); return; }
    try {
      const file = await client.pickImage();
      if (file) commitComposer(current => ({ ...current, reference: file }));
    } catch (error) {
      setIssue(message(error));
    }
  }, [commitComposer]);

  const removeReference = useCallback(() => {
    if (jobRef.current) return;
    commitComposer(current => ({ ...current, reference: null }));
  }, [commitComposer]);

  const newTake = useCallback(() => {
    if (jobRef.current) return;
    const provider = composerRef.current.provider;
    applyActive(null);
    applyComposer(blankComposer(provider));
  }, [applyActive, applyComposer]);

  const openTake = useCallback((id: string) => {
    if (jobRef.current) return;
    const take = libraryRef.current?.takes.find(item => item.id === id);
    if (!take) return;
    applyActive(take.id);
    applyComposer(fromTake(take));
    setIssue('');
  }, [applyActive, applyComposer]);

  const startGeneration = useCallback(async () => {
    if (readJob()) return;
    const client = getPi().video;
    const copy = videoCopy(zhRef.current);
    if (!client) { setIssue(copy.videoUnavailable); return; }
    if (!libraryRef.current) return;
    const current = composerRef.current;
    const prompt = current.prompt.trim();
    if (!prompt) return;
    const limit = promptLimit(current.provider);
    if ([...prompt].length > limit) { setIssue(copy.promptTooLong); return; }
    const id = crypto.randomUUID();
    const activeJob = snapshotJob(current, id);
    applyJob(activeJob);
    setIssue('');
    const input: MovieRequest = {
      provider: current.provider, prompt, ratio: current.ratio, duration: current.duration, audio: current.audio,
      references: current.reference ? [current.reference.id] : [],
      mode: current.reference ? 'first' : 'text',
      resolution: current.resolution,
    };
    try {
      const result: VideoResult = await client.generate(id, input);
      if (!aliveRef.current || readJob()?.id !== id) return;
      const finishedJob = readJob() ?? activeJob;
      const take: VideoTake = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        status: 'done',
        title: deriveTitle(finishedJob.prompt, zhRef.current),
        prompt: finishedJob.prompt,
        provider: finishedJob.provider,
        ratio: finishedJob.ratio,
        resolution: finishedJob.resolution,
        duration: finishedJob.duration,
        audio: finishedJob.audio,
        elapsedMs: Date.now() - finishedJob.startedAt,
        ...(finishedJob.reference ? { reference: finishedJob.reference } : {}),
        file: result.file,
        ...(result.taskId ? { taskId: result.taskId } : {}),
      };
      applyJob(null);
      addTake(take);
      applyActive(take.id);
    } catch (error) {
      if (!aliveRef.current) return;
      const liveJob = readJob();
      if (!liveJob || liveJob.id !== id) return;
      applyJob(null);
      if (liveJob.canceling) return;
      const take: VideoTake = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        status: 'failed',
        title: deriveTitle(liveJob.prompt, zhRef.current),
        prompt: liveJob.prompt,
        provider: liveJob.provider,
        ratio: liveJob.ratio,
        resolution: liveJob.resolution,
        duration: liveJob.duration,
        audio: liveJob.audio,
        elapsedMs: Date.now() - liveJob.startedAt,
        ...(liveJob.reference ? { reference: liveJob.reference } : {}),
        ...(liveJob.taskId ? { taskId: liveJob.taskId } : {}),
        error: message(error).slice(0, 1000),
      };
      addTake(take);
      applyActive(take.id);
    }
  }, [addTake, applyActive, applyJob]);

  const stopGeneration = useCallback(async () => {
    const current = jobRef.current;
    if (!current || current.canceling) return;
    const next = { ...current, canceling: true };
    applyJob(next);
    const client = getPi().video;
    if (!client) return;
    try {
      await client.cancel(current.id);
    } catch (error) {
      if (!aliveRef.current || jobRef.current?.id !== current.id) return;
      applyJob({ ...jobRef.current, canceling: false });
      setIssue(message(error));
    }
  }, [applyJob]);

  const saveCopy = useCallback(async (id: string, name?: string) => {
    const client = getPi().video;
    if (!client) { setIssue(videoCopy(zhRef.current).videoUnavailable); return null; }
    try {
      setIssue('');
      return await client.saveCopy(id, name);
    } catch (error) {
      setIssue(message(error));
      return null;
    }
  }, []);

  const retrySave = useCallback(() => {
    const current = libraryRef.current;
    if (current) persist(current);
  }, [persist]);

  const activeTake = library?.takes.find(take => take.id === activeId) ?? null;
  const limit = promptLimit(composer.provider);
  const providerKeys = keys?.providers[composer.provider];
  const keyReady = isKeyReady(providerKeys);
  const promptLength = [...composer.prompt].length;
  const canGenerate = Boolean(library) && !job && keyReady && promptLength > 0 && promptLength <= limit;

  return {
    library, loading, keys, composer, activeTake, job, issue, saveIssue, canGenerate, promptLength, limit,
    providerKeys,
    chooseProvider, setPrompt, setRatio, setResolution, setDuration, setAudio,
    pickReference, removeReference, newTake, openTake, startGeneration, stopGeneration, saveCopy,
    retrySave, dismissIssue: () => setIssue(''), refreshKeys,
  };
}

export type VideoStudioModel = ReturnType<typeof useVideoStudio>;
