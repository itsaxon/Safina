import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import './BubbleWrap.css';

const columns = 8;
const pitch = 0.88;
const height = 1 + 7 * pitch;
const cells = Array.from({ length: 8 }, (_, row) =>
  Array.from({ length: columns - row % 2 }, (_, col) => {
    const x = .5 + col + (row % 2) * .5;
    const y = .5 + row * pitch;
    const seed = (row * 97 + col * 71) % 53;
    const style = {
      left: (x / columns * 100) + '%', top: (y / height * 100) + '%', width: (100 / columns) + '%',
      '--glint': (seed - 26) * .68 + 'deg', '--fold': seed * 31 + 'deg',
    } as CSSProperties;
    return { row, col, x, y, style };
  }),
).flat();

// A short, falling pressure pulse under a dry crackle and a much quieter
// secondary snap. Reuse the PCM buffer and vary the pitch for each bubble.
function makeSound() {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * .082), rate);
  const samples = buffer.getChannelData(0);
  let phase = 0;
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    const crackle = .4 * Math.exp(-440 * t) + .12 * Math.exp(-850 * Math.abs(t - .009));
    phase += Math.PI * 2 * (280 + 830 * Math.exp(-t * 230)) / rate;
    samples[i] = Math.min(1, t * 6000) * (
      .37 * Math.sin(phase) * Math.exp(-95 * t) + (noise - .45 * previous) * crackle
    );
    previous = noise;
  }
  let next = 0;
  return {
    pop() {
      if (context.state === 'suspended') void context.resume().catch(() => {});
      const now = context.currentTime;
      // Space out hits in a single fast swipe without building up a sound queue.
      if (next > now + .12) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = .87 + Math.random() * .28;
      source.connect(context.destination);
      source.onended = () => source.disconnect();
      const start = Math.max(now, next);
      source.start(start);
      next = start + .014;
    },
    dispose() { void context.close().catch(() => {}); },
  };
}

type Point = { x: number; y: number };

// Check the entire segment, including bubbles skipped between pointer events.
function crossed(from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const hits: { index: number; at: number }[] = [];
  cells.forEach(({ x, y }, index) => {
    const u = x - from.x;
    const v = y - from.y;
    const at = lengthSquared ? Math.max(0, Math.min(1, (u * dx + v * dy) / lengthSquared)) : 0;
    if ((u - at * dx) ** 2 + (v - at * dy) ** 2 <= .25) hits.push({ index, at });
  });
  return hits.sort((a, b) => a.at - b.at).map(hit => hit.index);
}

function position(event: PointerEvent<HTMLDivElement>): Point {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: (event.clientX - box.left) * columns / box.width, y: (event.clientY - box.top) * height / box.height };
}

export default function BubbleWrap({ zh, onClose }: { zh: boolean; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const sound = useRef<ReturnType<typeof makeSound>>();
  const drag = useRef<{ id: number; last: Point }>();
  const [muted, setMuted] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [popped, setPopped] = useState(() => new Set<number>());
  const current = useRef(popped);
  const done = popped.size === cells.length;

  function silence() {
    sound.current?.dispose();
    sound.current = undefined;
  }

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    sheet.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => { silence(); modal.close(); };
  }, []);

  function pop(indices: number[]) {
    const fresh = indices.filter(index => !current.current.has(index));
    if (!fresh.length) return;
    current.current = new Set([...current.current, ...fresh]);
    setPopped(current.current);
    if (!muted && typeof AudioContext !== 'undefined') {
      try {
        sound.current ??= makeSound();
        for (let n = 0; n < fresh.length; n++) sound.current.pop();
      } catch {
        // A disabled audio device should not stop the game.
        silence();
        setMuted(true);
      }
    }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    const point = position(event);
    pop(crossed(active.last, point));
    active.last = point;
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === drag.current?.id) drag.current = undefined;
  }

  function focus(index: number) {
    sheet.current?.querySelectorAll('button')[index]?.focus({ preventScroll: true });
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const { row, col } = cells[index];
    let target: number;
    switch (event.key) {
      case 'ArrowRight': target = index + 1; break;
      case 'ArrowLeft': target = index - 1; break;
      case 'ArrowUp':
      case 'ArrowDown': {
        const nextRow = row + (event.key === 'ArrowDown' ? 1 : -1);
        target = cells.findIndex(c => c.row === nextRow && c.col === Math.min(col, columns - 1 - nextRow % 2));
        break;
      }
      case 'Home': target = 0; break;
      case 'End': target = cells.length - 1; break;
      case ' ':
      case 'Enter': {
        pop([index]);
        const next = cells.findIndex((_, i) => i > index && !current.current.has(i));
        target = next >= 0 ? next : cells.findIndex((_, i) => !current.current.has(i));
        break;
      }
      default: return;
    }
    event.preventDefault();
    if (target >= 0 && target < cells.length) focus(target);
  }

  function reset() {
    drag.current = undefined;
    current.current = new Set();
    setPopped(current.current);
    focus(0);
  }

  const label = zh ? '捏泡泡' : 'Bubble wrap';
  const close = zh ? '关闭' : 'Close';
  const volume = zh ? (muted ? '开启声音' : '静音') : (muted ? 'Unmute' : 'Mute');
  return (
    <dialog className="bubble-wrap" ref={dialog} aria-labelledby="bubble-title" aria-describedby="bubble-help"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bubble-content">
        <header>
          <h2 id="bubble-title">{label}</h2>
          <span className="bubble-count" data-count={popped.size} data-total={cells.length} data-complete={done}>
            {popped.size} / {cells.length}
          </span>
          <button type="button" className="bubble-mute" aria-label={volume} aria-pressed={muted} title={volume}
            onClick={() => { if (!muted) silence(); setMuted(!muted); }}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button type="button" className="bubble-close" aria-label={close} title={close} onClick={onClose}><X size={19} /></button>
        </header>
        <div className="bubble-film">
          <div className="bubble-surface" ref={sheet} role="group" aria-label={label}
            style={{ aspectRatio: columns + ' / ' + height }}
            onPointerDown={e => {
              if (e.button !== 0 || drag.current) return;
              e.preventDefault();
              if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
              const last = position(e);
              drag.current = { id: e.pointerId, last };
              pop(crossed(last, last));
            }}
            onPointerMove={move} onPointerUp={e => { move(e); release(e); }}
            onLostPointerCapture={release} onPointerCancel={release}>
            {cells.map(({ style }, index) => {
              const spent = popped.has(index);
              return (
                <button key={index} className="bubble-cell" type="button" style={style} data-index={index}
                  data-popped={spent} aria-disabled={spent} tabIndex={cursor === index ? 0 : -1}
                  aria-label={zh ? `第 ${index + 1} 个气泡${spent ? '，已捏破' : ''}` : `Bubble ${index + 1}${spent ? ', popped' : ''}`}
                  onFocus={() => setCursor(index)} onKeyDown={e => navigate(e, index)} onClick={() => pop([index])}>
                  <span className="bubble-dent" aria-hidden="true" />
                  <span className="bubble-dome" aria-hidden="true">
                    <svg viewBox="0 0 100 100" focusable="false">
                      <path d="M10 39Q19 9 49 10Q58 10 60 14Q46 13 40 20Q25 19 10 39Z" />
                      <path d="M23 34Q27 25 36 24Q33 33 23 34Z M68 85Q89 73 91 49Q92 75 68 85Z" />
                      <path d="M14 32Q28 8 50 8 M16 51L18 56 M77 24Q82 28 83 33 M43 87Q52 90 63 86"
                        fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <footer>
          <span id="bubble-help" role="status">
            {done ? (zh ? '全部捏破了！' : 'All popped!') : (zh ? '按住滑动，连续捏泡泡' : 'Hold and drag to pop more')}
          </span>
          <button type="button" className="bubble-reset" onClick={reset}>
            <RotateCcw size={15} />{zh ? '换一张' : 'New sheet'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
