import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './Dropdown.css';

type Placement = { minWidth?: number; maxHeight?: number; align?: 'left' | 'right' };

// Portals escape scroll containers. A native modal must keep its popups inside
// the dialog, since the rest of document.body becomes inert while it is open.
export function useAnchoredPopup(
  open: boolean, trigger: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, onClose: () => void,
  { minWidth = 170, maxHeight = 320, align = 'left' }: Placement = {},
) {
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const anchor = trigger.current;
    const pop = panel.current;
    if (!open || !anchor || !pop) return;

    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const gap = 6;
      const edge = 12;
      const width = Math.min(Math.max(minWidth, rect.width), window.innerWidth - 2 * edge);
      const fitsLeft = rect.left + width <= window.innerWidth - edge;
      const fitsRight = rect.right - width >= edge;
      const right = align === 'right' ? fitsRight || !fitsLeft : !fitsLeft && fitsRight;
      const x = right ? rect.right - width : rect.left;
      const below = window.innerHeight - rect.bottom - edge - gap;
      const above = rect.top - edge - gap;
      // Flex children may scroll internally as asynchronous results arrive.
      // A panel that has hit the available height can grow on the other side.
      const up = above > below && below < maxHeight && pop.getBoundingClientRect().height >= below - 1;
      Object.assign(pop.style, {
        position: 'fixed', width: `${width}px`,
        left: `${Math.max(edge, Math.min(x, window.innerWidth - edge - width))}px`,
        top: up ? 'auto' : `${rect.bottom + gap}px`,
        bottom: up ? `${window.innerHeight - rect.top + gap}px` : 'auto',
        maxHeight: `${Math.max(0, Math.min(maxHeight, up ? above : below))}px`,
      });
    };
    const outside = (event: PointerEvent) => {
      if (!anchor.contains(event.target as Node) && !pop.contains(event.target as Node)) close.current();
    };
    const scroll = (event: Event) => {
      if (!pop.contains(event.target as Node)) place();
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(anchor);
    resize.observe(pop);
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) close.current();
    });
    visibility.observe(anchor);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', scroll, true);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      resize.disconnect();
      visibility.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [open, trigger, panel, minWidth, maxHeight, align]);
}

type Choice<T> = {
  value: T;
  label: string;
  title?: string;
  icon?: ReactNode;
  detail?: string;
};

type Props<T> = Placement & {
  options: readonly Choice<T>[];
  label: string;
  value: string;
  onChange(value: NoInfer<T>): void;
  name?: string;
  className?: string;
  disabled?: boolean;
  icon?: ReactNode;
  iconOnly?: boolean;
  placeholder?: string;
  showDetail?: boolean;
};

export function Dropdown<const T extends string>({
  options, label, value, onChange, name, className = '', disabled, icon, iconOnly, placeholder, showDetail = false, ...placement
}: Props<T>) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef({ text: '', time: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const current = options.find(option => option.value === value);
  const open = cursor !== null && !disabled && options.length > 0;
  const active = Math.max(0, options.findIndex(option => option.value === cursor));
  const close = () => {
    setCursor(null);
    search.current.text = '';
  };
  const choose = (option: Choice<T>) => {
    close();
    if (option.value !== value) onChange(option.value);
  };
  useAnchoredPopup(open, trigger, panel, close, placement);
  useLayoutEffect(() => {
    if (open) panel.current?.children[active]?.scrollIntoView({ block: 'nearest' });
    else if (cursor !== null) close();
  }, [active, open, cursor]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    const { key } = event;
    if (key === 'Tab') return close();
    if (key === 'Escape' && open) close();
    else if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : -1;
      const index = (active + step + options.length) % options.length;
      setCursor(open ? options[index].value : current?.value ?? options[0].value);
    } else if (key === 'Home' || key === 'End') {
      setCursor(options[key === 'Home' ? 0 : options.length - 1].value);
    } else if (key === 'Enter' || key === ' ') {
      if (!event.repeat) {
        if (open) choose(options[active]);
        else setCursor(current?.value ?? options[0].value);
      }
    } else if (!event.altKey && key.length === 1) {
      const now = performance.now();
      const text = (now - search.current.time < 650 ? search.current.text : '') + key.toLowerCase();
      search.current = { time: now, text };
      const match = options.find(item => item.label.toLowerCase().startsWith(text));
      if (match) setCursor(match.value);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <button type="button" ref={trigger} name={name} value={value} className={`ui-select ${className}`}
        role="combobox" aria-haspopup="listbox" aria-label={label} aria-expanded={open}
        aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${active}` : undefined}
        title={iconOnly ? label : current?.title ?? current?.label ?? placeholder ?? value}
        disabled={disabled || !options.length} onBlur={close} onKeyDown={onKeyDown}
        onClick={() => {
          if (open) return close();
          trigger.current?.focus({ preventScroll: true });
          setCursor(current?.value ?? options[0].value);
        }}>
        {icon ?? current?.icon}
        {!iconOnly && (showDetail && current?.detail ? (
          <span className="ui-select-value">
            <span className="ui-select-label">{current.label}</span>
            <span className="ui-select-detail">{current.detail}</span>
          </span>
        ) : <span className="ui-select-label">{current?.label ?? placeholder ?? value}</span>)}
        <ChevronDown className="ui-select-arrow" size={14} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={panel} id={id} className="ui-select-pop" role="listbox" aria-label={label}
          onMouseDown={e => e.preventDefault()}>
          {options.map((item, index) => (
            <div key={item.value} id={`${id}-${index}`} role="option" data-value={item.value}
              className="ui-select-option" data-active={index === active} aria-selected={item.value === value}
              title={item.title ?? item.detail ?? item.label}
              onPointerMove={() => setCursor(item.value)} onClick={() => choose(item)}>
              {item.icon}
              <span className="ui-select-label">{item.label}
                {item.detail && <span className="ui-select-detail">{item.detail}</span>}
              </span>
              {item.value === value && <Check className="ui-select-check" size={15} aria-hidden="true" />}
            </div>
          ))}
        </div>,
        trigger.current?.closest('dialog[open]') ?? document.body,
      )}
    </>
  );
}
