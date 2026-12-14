import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { MESSAGES, type Dict } from '../i18n';
import type { RenderEntry } from '../transcript';
import './TurnNavigator.css';

type Turn = { seq: number; question: string; reply: string };
type Preview = { index: number; seq: number; top: number };
type Props = {
  entries: RenderEntry[];
  scrollRef: RefObject<HTMLDivElement | null>;
  innerRef: RefObject<HTMLDivElement | null>;
  dict: Dict;
  onNavigate(): void;
};

// Each sent question gets one marker, regardless of the number of tool calls.
function turnsFrom(entries: RenderEntry[], dict: Dict) {
  const turns: Turn[] = [];
  let current: Turn | undefined;
  for (const entry of entries) {
    if (entry.kind === 'reply') {
      if (current) current.reply = entry.text || (entry.streaming ? dict.working : '');
    } else if (entry.item.kind === 'message' && entry.item.role === 'user') {
      const { seq, text, images } = entry.item;
      current = undefined;
      if (!text && !images?.length) continue;
      const question = text.trim().slice(0, 180) || (dict === MESSAGES.zh ? '图片' : 'Image');
      current = { seq, question, reply: '' };
      turns.push(current);
    }
  }
  return turns;
}

// Only shorten the hovered answer. Never render Markdown, request images or evaluate HTML here.
function excerpt(text: string) {
  return text.slice(0, 600)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|[-*>])\s+|\*\*|__|`+/gm, '')
    .replace(/\s+/g, ' ').trim();
}

function reveal(list: HTMLElement, button: HTMLElement) {
  const offset = button.offsetTop - list.scrollTop;
  if (offset < 0 || offset + button.offsetHeight > list.clientHeight) {
    list.scrollTop = button.offsetTop - (list.clientHeight - button.offsetHeight) / 2;
  }
}

const TurnNavigator = memo(function TurnNavigator({ entries, scrollRef, innerRef, dict, onNavigate }: Props) {
  const turns = useMemo(() => turnsFrom(entries, dict), [entries, dict]);
  const count = turns.length;
  const listRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(count - 1);
  const [focus, setFocus] = useState<number>();
  const [peek, setPeek] = useState<Preview>();
  const active = Math.max(0, Math.min(current, count - 1));
  const selected = peek && turns[peek.index]?.seq === peek.seq ? turns[peek.index] : undefined;
  const pinned = useRef<{ node: HTMLElement; top: number } | undefined>(undefined);

  // The message list uses content-visibility. Read only the question boxes
  // needed for binary search, once per frame, even during a long stream.
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    const inner = innerRef.current;
    if (!viewport || !inner || count < 2) return;
    const anchors = inner.getElementsByClassName('turn-anchor');
    let frame = 0;
    const sync = () => {
      frame = 0;
      if (anchors.length !== count) return;
      const top = viewport.getBoundingClientRect().top;
      const pin = pinned.current;
      if (pin && pin.node.isConnected && viewport.scrollTop === pin.top) {
        // Re-align after the browser measures previously skipped content.
        const shift = pin.node.getBoundingClientRect().top - top - 20;
        if (Math.abs(shift) > 1) viewport.scrollTop += shift;
        pin.top = viewport.scrollTop;
        return;
      }
      pinned.current = undefined;
      if (viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 18) {
        setCurrent(count - 1);
        return;
      }
      const line = top + Math.min(88, viewport.clientHeight * 0.18);
      let low = 0;
      let high = count;
      while (low + 1 < high) {
        const mid = (low + high) >>> 1;
        if (anchors[mid].getBoundingClientRect().top <= line) low = mid;
        else high = mid;
      }
      setCurrent(low);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    const observer = new ResizeObserver(schedule);
    observer.observe(inner);
    observer.observe(viewport);
    viewport.addEventListener('scroll', schedule);
    schedule();
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
      pinned.current = undefined;
    };
  }, [scrollRef, innerRef, count]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const tick = list?.children[active];
    if (!list || !(tick instanceof HTMLElement)) return;
    const keepVisible = () => {
      if (!list.querySelector(':focus-visible')) reveal(list, tick);
    };
    keepVisible();
    const observer = new ResizeObserver(keepVisible);
    observer.observe(list);
    return () => observer.disconnect();
  }, [active, count]);

  if (count < 2) return null;

  function preview(index: number, button: HTMLElement) {
    const box = button.getBoundingClientRect();
    const top = box.top + box.height / 2 - scrollRef.current!.getBoundingClientRect().top;
    setPeek({ index, seq: turns[index].seq, top });
  }

  function jump(index: number) {
    const viewport = scrollRef.current;
    const node = document.getElementById('question-' + turns[index].seq);
    if (!viewport || !node) return;
    onNavigate();
    viewport.scrollTop += node.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 20;
    pinned.current = { node, top: viewport.scrollTop };
    setCurrent(index);
    setPeek(undefined);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    switch (event.key) {
      case 'ArrowUp': next = Math.max(0, index - 1); break;
      case 'ArrowDown': next = Math.min(count - 1, index + 1); break;
      case 'Home': next = 0; break;
      case 'End': next = count - 1; break;
      case 'Enter':
      case ' ': jump(index); break;
      case 'Escape': setPeek(undefined); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next === index) return;
    const list = listRef.current!;
    const button = list.children[next] as HTMLButtonElement;
    reveal(list, button);
    button.focus({ preventScroll: true });
    preview(next, button);
  }

  const zh = dict === MESSAGES.zh;
  return (
    <nav className="turn-nav" aria-label={zh ? '对话导航' : 'Conversation navigation'}>
      <div className="turn-rail" ref={listRef}
        onMouseLeave={() => setPeek(undefined)}
        onBlur={() => { setFocus(undefined); setPeek(undefined); }}>
        {turns.map(({ seq, question }, index) => (
          <button type="button" className="turn-tick" key={seq}
            tabIndex={(focus != null && focus < count ? focus : active) === index ? 0 : -1}
            aria-label={(zh ? '第 ' + (index + 1) + ' 轮，' : 'Turn ' + (index + 1) + ', ') + question.slice(0, 100)}
            aria-current={active === index ? 'location' : undefined}
            aria-controls={'question-' + seq}
            aria-describedby={selected?.seq === seq ? 'turn-summary' : undefined}
            onMouseEnter={event => preview(index, event.currentTarget)}
            onFocus={event => {
              if (event.currentTarget.matches(':focus-visible')) {
                setFocus(index);
                preview(index, event.currentTarget);
              }
            }}
            onKeyDown={event => handleKey(event, index)}
            onClick={() => jump(index)}
          />
        ))}
      </div>
      {peek && selected && (
        <div className="turn-preview" role="tooltip" id="turn-summary" style={{ top: `clamp(min(50%, 48px), ${peek.top}px, max(50%, 100% - 48px))` }}>
          <strong>{selected.question}</strong>
          {selected.reply && <p>{excerpt(selected.reply)}</p>}
        </div>
      )}
    </nav>
  );
});

export default TurnNavigator;
