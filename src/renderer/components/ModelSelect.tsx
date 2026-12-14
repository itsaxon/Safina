import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, RefreshCw, Search } from 'lucide-react';
import type { PiModelInfo } from '@shared/types';
import { MESSAGES, thinkingDescription, thinkingLabel, type Dict } from '../i18n';
import { findModel, groupModels, modelLabel, selectedThinking } from '../model-catalog';
import { formatTokens, modelRef, shortModel } from '../utils';
import { useAnchoredPopup } from './Dropdown';
import { ModelIcon } from './ModelIcon';
import './ModelSelect.css';

type Thinking = {
  value?: string;
  levels: string[];
  onSelect(level: string): void;
};

type ModelSelectProps = {
  models: PiModelInfo[];
  value: string;
  dict: Dict;
  onChange(value: string, effort?: string): void;
  onOpen?(): void;
  thinking?: Thinking;
  fallback?: string;
  name?: string;
  label?: string;
  className?: string;
  disabled?: boolean;
  switching?: boolean;
  loading?: boolean;
  error?: string;
};

function effortFor(model: PiModelInfo | undefined, isSelected: boolean, thinking?: Thinking): {
  levels: string[];
  value?: string;
} {
  if (!thinking) return { levels: [] };
  const levels = model ? model.thinkingLevels ?? [] : isSelected ? thinking.levels : [];
  const fixed = levels.length === 1 ? levels[0] : undefined;
  const value = fixed ?? (isSelected && thinking.value
    ? model ? selectedThinking(model, thinking.value) : levels.find(level => level === thinking.value)
    : undefined);
  return { levels, value: fixed === 'off' ? undefined : value };
}

function flyoutSide(bounds: DOMRect) {
  if (window.innerWidth - bounds.right >= 202) return 'right';
  if (bounds.left >= 202) return 'left';
  return 'inside';
}

type Point = { x: number; y: number };

// Only defer a row change if the pointer is cutting diagonally toward the open
// effort menu. Moving vertically through models always updates immediately.
function headingToSubmenu(from: Point, to: Point, flyout: HTMLElement) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) < 2 || Math.abs(dx) < Math.abs(dy)) return false;
  const left = flyout.dataset.side === 'left';
  if (left !== (dx < 0)) return false;
  const bounds = flyout.getBoundingClientRect();
  const projectedY = from.y + dy * ((left ? bounds.right : bounds.left) - from.x) / dx;
  return projectedY >= bounds.top - 12 && projectedY <= bounds.bottom + 12;
}

export function ModelSelect({
  models, value, dict, onChange, onOpen, fallback, name, label = dict.model,
  className = '', thinking, disabled, switching, loading, error,
}: ModelSelectProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const activeNode = useRef<HTMLElement | null>(null);
  const hover = useRef<number | undefined>(undefined);
  const pointedRow = useRef<number | undefined>(undefined);
  const pointer = useRef<Point | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState<string>();
  const [cursor, setCursor] = useState<number>();
  const [sub, setSub] = useState<{ model: string; level: string }>();
  const zh = dict === MESSAGES.zh;
  const selected = useMemo(() => findModel(models, value), [models, value]);
  const selectedRef = selected ? modelRef(selected) : value;
  const display = selected ? modelLabel(selected) : shortModel(value) || fallback || dict.defaultLabel;
  const selection = effortFor(selected, true, thinking);
  const effort = value ? selection.value : undefined;
  const effortLabel = value && (effort || selection.levels.length > 1) ? thinkingLabel(effort, dict, selected) : undefined;
  const groups = useMemo(() => open ? groupModels(models, query, zh) : [], [open, models, query, zh]);
  const group = groups.find((g) => g.provider === (provider ?? selected?.provider)) ?? groups[0];
  const items = group?.models ?? [];
  const labels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const model of items) {
      const label = modelLabel(model);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return counts;
  }, [items]);
  const selectedIndex = useMemo(() => items.findIndex((model) => modelRef(model) === selectedRef), [items, selectedRef]);
  const active = Math.min(items.length - 1, cursor ?? Math.max(0, selectedIndex));
  const current = items[active];
  const currentRef = current && modelRef(current);
  const { levels, value: currentEffort } = effortFor(current, currentRef === selectedRef, thinking);
  const expanded = !!sub && sub.model === currentRef && levels.length > 1;
  const subIndex = expanded ? Math.max(0, levels.indexOf(sub.level)) : -1;
  const listId = id + '-list';
  const subId = id + '-effort';

  function cancelHover() {
    window.clearTimeout(hover.current);
    hover.current = undefined;
  }

  function resetSelection() {
    cancelHover();
    pointedRow.current = undefined;
    pointer.current = undefined;
    setSub(undefined);
    setCursor(undefined);
  }

  function show() {
    resetSelection();
    setQuery('');
    setProvider(undefined);
    setOpen(true);
    onOpen?.();
  }

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function choose(next: string, level?: string) {
    close();
    if (next !== selectedRef) onChange(next, level);
    else if (level && level !== effort) thinking?.onSelect(level);
  }

  function browse(next: string) {
    resetSelection();
    setProvider(next);
    search.current?.focus({ preventScroll: true });
  }

  function openEffort(index: number, byHover = false) {
    cancelHover();
    const ref = modelRef(items[index]);
    const effort = effortFor(items[index], ref === selectedRef, thinking);
    setCursor(index);
    if (effort.levels.length < 2 || (byHover && panel.current && flyoutSide(panel.current.getBoundingClientRect()) === 'inside')) {
      setSub(undefined);
      return;
    }
    if (!byHover) search.current?.focus({ preventScroll: true });
    setSub({ model: ref, level: effort.value ?? effort.levels[0] });
  }

  function hoverItem(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch' || event.buttons || !(event.target instanceof Element)) return;
    const row = event.target.closest<HTMLElement>('.mp-option');
    if (!row) {
      cancelHover();
      pointedRow.current = undefined;
      return;
    }
    const index = Number(row.dataset.index);
    const next = { x: event.clientX, y: event.clientY };
    const last = pointer.current;
    pointer.current = next;
    if (pointedRow.current === index && hover.current === undefined) return;
    cancelHover();
    pointedRow.current = index;
    if (expanded && index === active) return;
    if (last && submenu.current && headingToSubmenu(last, next, submenu.current)) {
      hover.current = window.setTimeout(() => openEffort(index, true), 110);
    } else {
      openEffort(index, true);
    }
  }

  function leaveRows() {
    cancelHover();
    pointer.current = undefined;
    pointedRow.current = undefined;
    setSub(undefined);
  }

  useAnchoredPopup(open, trigger, panel, () => setOpen(false), {
    minWidth: 354, maxHeight: 404, align: thinking ? 'right' : 'left',
  });
  useLayoutEffect(() => {
    if (disabled) setOpen(false);
    else if (open) search.current?.focus({ preventScroll: true });
    return cancelHover;
  }, [open, disabled, group]);
  useLayoutEffect(() => {
    if (!open) return;
    panel.current?.querySelector('.mp-provider[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open, group?.provider]);
  // Keep the rows and their icons stable while a user moves the cursor.
  // Only the previously active row and the next one change visually.
  useLayoutEffect(() => {
    const row = open ? document.getElementById(listId + '-' + active) : null;
    activeNode.current = row;
    if (!row) return;
    row.dataset.active = 'true';
    const arrow = row.querySelector('.mp-open-effort');
    if (expanded) {
      arrow?.setAttribute('aria-expanded', 'true');
      arrow?.setAttribute('aria-controls', subId);
    }
    return () => {
      delete row.dataset.active;
      arrow?.setAttribute('aria-expanded', 'false');
      arrow?.removeAttribute('aria-controls');
      activeNode.current = null;
    };
  }, [open, group, active, listId, expanded, subId]);
  useLayoutEffect(() => {
    if (open && pointedRow.current === undefined) activeNode.current?.scrollIntoView({ block: 'nearest' });
  }, [open, group?.provider, active, query]);

  const placeSubmenu = useCallback(() => {
    const menu = panel.current;
    const flyout = submenu.current;
    const row = activeNode.current;
    if (!menu || !flyout || !row) return;
    const bounds = menu.getBoundingClientRect();
    const side = flyoutSide(bounds);
    if (flyout.dataset.side !== side) flyout.dataset.side = side;
    if (side === 'inside') {
      flyout.style.removeProperty('top');
      return;
    }
    const y = Math.min(row.getBoundingClientRect().top - 34, window.innerHeight - flyout.offsetHeight - 10);
    flyout.style.top = (Math.max(10, y) - bounds.top) + 'px';
  }, []);

  useLayoutEffect(() => {
    if (expanded) placeSubmenu();
  }, [expanded, active, placeSubmenu]);
  useLayoutEffect(() => {
    if (!expanded || !panel.current || !submenu.current) return;
    const observer = new ResizeObserver(placeSubmenu);
    observer.observe(panel.current);
    observer.observe(submenu.current);
    window.addEventListener('resize', placeSubmenu);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', placeSubmenu);
    };
  }, [expanded, placeSubmenu]);
  useLayoutEffect(() => {
    if (expanded && pointedRow.current === undefined) {
      document.getElementById(subId + '-' + subIndex)?.scrollIntoView({ block: 'nearest' });
    }
  }, [expanded, subIndex, subId]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    cancelHover();
    pointedRow.current = undefined;
    pointer.current = undefined;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key } = event;
    if (key === 'Escape' || (expanded && key === 'ArrowLeft')) {
      event.preventDefault();
      if (expanded) setSub(undefined);
      else close();
      return;
    }
    if (key === 'Tab') {
      setSub(undefined);
      const buttons = panel.current?.querySelectorAll('button:not([tabindex="-1"]):not(:disabled)');
      const last = buttons?.[buttons.length - 1] ?? search.current;
      if (event.target === (event.shiftKey ? search.current : last)) {
        event.preventDefault();
        close();
      }
      return;
    }
    if (event.target !== search.current || event.metaKey || event.ctrlKey) return;
    if (key === 'Enter') {
      event.preventDefault();
      if (current) choose(currentRef, expanded ? levels[subIndex] : undefined);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      if (expanded) {
        setSub({ model: currentRef, level: levels[(subIndex + step + levels.length) % levels.length] });
      } else if (items.length) setCursor((active + step + items.length) % items.length);
    } else if (key === 'ArrowRight' && !event.altKey && levels.length > 1 &&
        search.current?.selectionStart === query.length) {
      event.preventDefault();
      if (!expanded) openEffort(active);
    } else if (groups.length && (!query || event.altKey) && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      event.preventDefault();
      const next = groups.indexOf(group) + (key === 'ArrowRight' ? 1 : -1);
      browse(groups[(next + groups.length) % groups.length].provider);
    }
  }

  // Keep the option cache independent of callbacks recreated as the conversation streams.
  const withEffort = !!thinking;
  const selectedLevels = selection.levels.length;
  const options = useMemo(() => items.map((model, index) => {
    const ref = modelRef(model);
    const title = modelLabel(model);
    const chosen = ref === selectedRef;
    const fixed = withEffort && model.thinkingLevels?.length === 1 && model.thinkingLevels[0];
    const rowLabel = chosen ? effortLabel : fixed && fixed !== 'off' && thinkingLabel(fixed, dict, model);
    const canChoose = withEffort && (chosen ? selectedLevels : model.thinkingLevels?.length ?? 0) > 1;
    const context = model.contextWindow && model.contextWindow > 0
      ? formatTokens(model.contextWindow).replace(/\.0+([kM])$/, '$1') : undefined;
    return (
      <div key={ref} id={listId + '-' + index} className="ui-select-option mp-option"
        role="option" title={ref} data-value={ref} data-index={index}
        aria-selected={chosen} aria-haspopup={canChoose ? 'listbox' : undefined}>
        <span className="mp-logo" aria-hidden="true">
          <ModelIcon provider={model.provider} id={model.id} name={model.name} size={16} />
        </span>
        <span className="ui-select-label">
          {title}
          {(labels.get(title) ?? 0) > 1 && <span className="ui-select-detail">{model.id}</span>}
        </span>
        {rowLabel && <span className="mp-current-effort">{rowLabel}</span>}
        <span className="mp-spacer" />
        {context && !rowLabel && <span className="mp-window"
          title={(zh ? '上下文窗口' : 'Context window') + ' · ' + model.contextWindow}>{context}</span>}
        {chosen && <Check className="ui-select-check" size={15} aria-hidden="true" />}
        {canChoose && <button type="button" tabIndex={-1} className="mp-open-effort"
          aria-label={title + ' · ' + dict.thinkingSliderTitle}
          title={dict.thinkingSliderTitle} aria-haspopup="listbox"
          aria-expanded="false">
          <ChevronRight size={14} />
        </button>}
      </div>
    );
  }), [items, listId, labels, selectedRef, selectedLevels, withEffort, dict, zh, effortLabel]);

  return (
    <>
      <button ref={trigger} type="button" className={'ui-select mp-trigger ' + className}
        name={name} value={value} disabled={disabled} aria-busy={switching} title={switching ? dict.loadingModels : selectedRef || display}
        aria-label={[label, display, effortLabel].filter(Boolean).join(' · ')}
        aria-haspopup="dialog" aria-controls={open ? id : undefined}
        aria-expanded={open} onClick={() => open ? close() : show()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            show();
          }
        }}>
        <span className="mp-logo" aria-hidden="true">
          <ModelIcon provider={selected?.provider} id={selected?.id || value} name={display} size={15} />
        </span>
        <span className="ui-select-label">{display}</span>
        {effortLabel && <span className="mp-current-effort" data-value={effort}>{effortLabel}</span>}
        {switching ? <Loader2 className="spin" size={14} aria-hidden="true" />
          : <ChevronDown className="ui-select-arrow" size={14} aria-hidden="true" />}
      </button>
      {open && createPortal(
        <div ref={panel} className="ui-select-pop mp-popover" id={id} role="dialog" aria-label={label}
          data-large={models.length > 8}
          onKeyDown={navigate} onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => { if (event.target !== search.current) event.preventDefault(); }}
          onPointerLeave={leaveRows}>
          <div className="mp-search" onPointerEnter={leaveRows}>
            <Search size={15} aria-hidden="true" />
            <input ref={search} placeholder={dict.searchModels} value={query} spellCheck={false}
              autoComplete="off" role="combobox" aria-label={dict.searchModels} aria-expanded={!!group}
              aria-autocomplete="list" aria-controls={expanded ? subId : group ? listId : undefined}
              aria-activedescendant={expanded ? subId + '-' + subIndex : active >= 0 ? listId + '-' + active : undefined}
              onChange={(event) => { setQuery(event.target.value); resetSelection(); }} />
            {onOpen && <button type="button" aria-label={dict.retryLoad} title={dict.retryLoad}
              className="mp-reload" disabled={loading} onClick={() => { resetSelection(); onOpen(); }}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>}
          </div>
          {error && !loading && models.length > 0 && (
            <div className="mp-refresh" role="status" title={error}>
              {zh ? '刷新失败，显示上次加载的列表' : 'Refresh failed. Showing the last list.'}
            </div>
          )}
          {fallback && !query && (
            <button type="button" className="mp-default" aria-pressed={!value} onClick={() => choose('')}>
              {fallback}
              {!value && <Check className="ui-select-check" size={15} aria-hidden="true" />}
            </button>
          )}
          {group ? (
            <>
              <div className="mp-providers" role="group" aria-label={zh ? '供应商' : 'Providers'}
                onPointerEnter={leaveRows}
                onWheel={(event) => { if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY; }}>
                {groups.map((g) => (
                  <button type="button" key={g.provider} className="mp-provider"
                    data-provider={g.provider} title={g.provider} aria-pressed={group === g}
                    onClick={() => browse(g.provider)}>
                    <span>{g.label}{g.detail && groups.some(other => other !== g && other.label === g.label)
                      ? ' · ' + g.detail : ''}</span>
                    <span className="mp-count">{g.models.length}</span>
                  </button>
                ))}
              </div>
              <div className="mp-list" id={listId} role="listbox" aria-label={group.label}
                onPointerMove={hoverItem} onWheel={leaveRows}
                onScroll={(event) => {
                  if (pointedRow.current !== undefined) return leaveRows();
                  if (!expanded || !activeNode.current) return;
                  // A keyboard move may have brought its row into view just before opening.
                  const box = event.currentTarget.getBoundingClientRect();
                  const row = activeNode.current.getBoundingClientRect();
                  if (row.bottom <= box.top || row.top >= box.bottom) leaveRows();
                  else placeSubmenu();
                }}
                onClick={(event) => {
                  if (!(event.target instanceof Element)) return;
                  const row = event.target.closest<HTMLElement>('.mp-option');
                  if (!row) return;
                  const index = Number(row.dataset.index);
                  const ref = modelRef(items[index]);
                  if (event.target.closest('.mp-open-effort') ||
                      (ref === selectedRef && row.hasAttribute('aria-haspopup'))) {
                    openEffort(index);
                  } else choose(ref);
                }}>
                {options}
              </div>
              {expanded && (
                <div ref={submenu} className="ui-select-pop mp-submenu" onPointerEnter={() => {
                  cancelHover();
                  pointedRow.current = active;
                  pointer.current = undefined;
                }}>
                  <button type="button" tabIndex={-1} className="mp-back"
                    aria-label={zh ? '返回模型列表' : 'Back to models'}
                    onClick={() => setSub(undefined)}>
                    <ChevronLeft size={14} />
                    <span className="ui-select-label">{modelLabel(current)}</span>
                  </button>
                  <div className="mp-subtitle">{dict.thinkingSliderTitle}</div>
                  <div id={subId} role="listbox" aria-label={dict.thinkingSliderTitle}>
                    {levels.map((level, index) => (
                      <div key={level} id={subId + '-' + index} role="option" data-value={level}
                        className="ui-select-option mp-effort-option" title={thinkingDescription(level, dict, current)}
                        data-active={index === subIndex} aria-selected={level === currentEffort}
                        onPointerEnter={() => setSub({ model: currentRef, level })}
                        onClick={() => choose(currentRef, level)}>
                        <span className="ui-select-label">
                          {thinkingLabel(level, dict, current)}
                          {zh && (level === 'xhigh' || level === 'max') && ` (${level})`}
                        </span>
                        {level === currentEffort && <Check className="ui-select-check" size={15} aria-hidden="true" />}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="mp-status" role="status">
              {loading ? dict.loadingModels : models.length ? dict.noMatchingModels : error || dict.noModels}
            </div>
          )}
        </div>, trigger.current?.closest('dialog[open]') ?? document.body,
      )}
    </>
  );
}
