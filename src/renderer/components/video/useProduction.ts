import { useEffect, useRef, useState } from 'react';
import type { Drama, Episode, JobResult, Library, VideoFile, VideoJob, VideoProgress } from '@shared/video';
import { getPi } from '../../api';
import { uid } from './production';

type Ticket = {
  id: string; label: string; status: 'queued' | 'active' | 'done' | 'error' | 'stopped';
  percent: number; error?: string;
};
type QueueEntry = {
  id: string; job: VideoJob; onResult: (result: JobResult) => void;
  onStart?: (taskId: string) => void; onError?: () => void;
};
const message = (error: unknown) => String(error instanceof Error ? error.message : error)
  .replace(/^Error invoking remote method .*?: (?:Error: )?/, '').slice(0, 420);

export function useProduction() {
  const api = getPi().video;
  const [library, setLibrary] = useState<Library>();
  const current = useRef<Library | undefined>(undefined);
  const [issue, warn] = useState('');
  const [saveIssue, setSaveIssue] = useState(false);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const queue = useRef<QueueEntry[]>([]);
  const running = useRef<QueueEntry | undefined>(undefined);
  const stopped = useRef(false);
  const revision = useRef(0);
  const report = (error: unknown) => warn(message(error));
  function update(id: string, patch: Partial<Ticket>) {
    setTickets(items => items.map(t => t.id === id ? { ...t, ...patch } : t));
  }
  useEffect(() => {
    if (!api) { warn('Video service unavailable'); return; }
    let disposed = false;
    api.load().then(data => {
      if (!disposed) { current.current = data; setLibrary(data); }
    }, e => { if (!disposed) report(e); });
    const unsubscribe = api.onProgress(({ id, percent, taskId }: VideoProgress) => {
      if (running.current?.id !== id) return;
      if (taskId) running.current.onStart?.(taskId);
      update(id, { percent });
    });
    return () => { disposed = true; unsubscribe(); };
  }, [api]);

  function persist(data: Library) {
    const seq = ++revision.current;
    api!.save(data).then(() => {
      if (seq === revision.current) setSaveIssue(false);
    }, () => { if (seq === revision.current) setSaveIssue(true); });
  }
  function edit(apply: (lib: Library) => void) {
    if (!current.current) return;
    const copy = structuredClone(current.current);
    apply(copy);
    current.current = copy;
    setLibrary(copy);
    persist(copy);
  }
  // Capture IDs at submission. A queued result must never land in a newly selected episode.
  function bind(project: Drama, episode: Episode) {
    return (apply: (p: Drama, e: Episode) => void) => edit(lib => {
      const p = lib.projects.find(item => item.id === project.id);
      const e = p?.episodes.find(item => item.id === episode.id);
      if (!p || !e) return;
      apply(p,e);
      p.updated = Date.now();
    });
  }
  async function importMedia(kind: VideoFile['kind'] | 'all', use?: (file: VideoFile) => void) {
    try {
      const files = await api!.importMedia(kind);
      if (files.length) {
        edit(lib => { lib.files.unshift(...files); });
        use?.(files[0]);
      }
    } catch (error) { report(error); }
  }
  async function importText(use: (text: string) => void) {
    try {
      const text = await api!.importText();
      if (text) use(text);
    } catch (error) { report(error); }
  }
  async function pump() {
    if (running.current) return;
    const entry = queue.current.shift();
    if (!entry) return;
    const { id, job } = entry;
    running.current = entry;
    stopped.current = false;
    update(id, { status: 'active' });
    try {
      const result = await api!.run(id, job);
      if (result.file) edit(lib => lib.files.unshift(result.file!));
      const canceled = job.kind === 'render' && !result.saved;
      if (!canceled) entry.onResult(result);
      update(id, canceled ? { status: 'stopped' } : { status: 'done', percent: 100 });
    } catch (error) {
      update(id, stopped.current ? { status: 'stopped' } : { status: 'error', error: message(error) });
      if (!stopped.current) {
        report(error);
        entry.onError?.();
        // Pause the rest of a batch on failure. Retrying is always a user action.
        for (const item of queue.current.splice(0)) update(item.id, { status: 'stopped' });
      }
    } finally {
      running.current = undefined;
      void pump();
    }
  }
  function enqueue(label: string, job: VideoJob, onResult: QueueEntry['onResult'] = () => {}, onStart?: QueueEntry['onStart'], onError?: QueueEntry['onError']) {
    const id = uid();
    warn('');
    queue.current.push({ id, job, onResult, onStart, onError });
    setTickets(items => [{ id, label, status: 'queued' as const, percent: 0 }, ...items].slice(0, 300));
    void pump();
  }
  function stop(id?: string) {
    queue.current = queue.current.filter(task => {
      if (id && task.id !== id) return true;
      update(task.id, { status: 'stopped' });
      return false;
    });
    const task = running.current;
    if (task && (!id || id === task.id)) {
      stopped.current = true;
      void api!.cancel(task.id).catch(report);
    }
  }
  return { library, edit, bind, enqueue, stop, tickets, issue, warn, importText, importMedia, saveIssue,
    retrySave: () => current.current && persist(current.current),
    reveal: (id: string) => api!.reveal(id).catch(report),
    busy: tickets.some(t => t.status === 'queued' || t.status === 'active'),
    clear: () => setTickets(items => items.filter(t => t.status === 'active' || t.status === 'queued')),
  };
}
export type Production = ReturnType<typeof useProduction>;
