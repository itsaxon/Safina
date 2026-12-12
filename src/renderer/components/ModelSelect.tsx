import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Box, Check, ChevronDown, Search } from 'lucide-react';
import type { PiModelInfo } from '@shared/types';
import { MESSAGES, type Dict } from '../i18n';
import { findModel, groupModels, modelLabel } from '../model-catalog';
import { formatTokens, modelRef, shortModel } from '../utils';
import { useAnchoredPopup } from './Dropdown';
import './ModelSelect.css';

type ModelSelectProps = {
  models: PiModelInfo[];
  value: string;
  dict: Dict;
  onChange(value: string): void;
  onOpen?(): void;
  fallback?: string;
  name?: string;
  label?: string;
  className?: string;
  compact?: boolean;
  hideIcon?: boolean;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
};

export function ModelSelect({
  models, value, dict, onChange, onOpen, fallback, name, label = dict.model,
  className = '', compact, hideIcon, disabled, loading, error,
}: ModelSelectProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState<string>();
  const [cursor, setCursor] = useState<number>();
  const zh = dict === MESSAGES.zh;
  const selected = findModel(models, value);
  const selectedRef = selected ? modelRef(selected) : value;
  const display = selected ? modelLabel(selected) : shortModel(value) || fallback || dict.defaultLabel;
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
  const selectedIndex = items.findIndex((model) => modelRef(model) === selectedRef);
  const active = Math.min(items.length - 1, cursor ?? Math.max(0, selectedIndex));
  const listId = id + '-list';

  function show() {
    setQuery('');
    setProvider(undefined);
    setCursor(undefined);
    setOpen(true);
    onOpen?.();
  }

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function choose(next: string) {
    close();
    if (next !== value) onChange(next);
  }

  function browse(next: string) {
    setProvider(next);
    setCursor(undefined);
    search.current?.focus({ preventScroll: true });
  }

  useAnchoredPopup(open, trigger, panel, () => setOpen(false), {
    minWidth: 452, maxHeight: 368, align: compact ? 'right' : 'left',
  });
  useLayoutEffect(() => {
    if (disabled) setOpen(false);
    else if (open) search.current?.focus({ preventScroll: true });
  }, [open, disabled]);
  useLayoutEffect(() => {
    if (!open) return;
    panel.current?.querySelector('.mp-provider[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, group?.provider]);
  useLayoutEffect(() => {
    if (open) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [open, group?.provider, active, listId, query]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key } = event;
    if (key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (key === 'Tab') {
      const buttons = panel.current?.querySelectorAll('button');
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
      if (items[active]) choose(modelRef(items[active]));
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (items.length) setCursor((active + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (groups.length && (!query || event.altKey) && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      event.preventDefault();
      const next = groups.indexOf(group) + (key === 'ArrowRight' ? 1 : -1);
      browse(groups[(next + groups.length) % groups.length].provider);
    }
  }

  return (
    <>
      <button ref={trigger} type="button" className={'ui-select mp-trigger ' + className}
        name={name} value={value} disabled={disabled} title={selectedRef || display}
        aria-label={label + ' · ' + display} aria-haspopup="dialog" aria-controls={open ? id : undefined}
        aria-expanded={open} onClick={() => open ? close() : show()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            show();
          }
        }}>
        {!hideIcon && <Box size={14} aria-hidden="true" />}
        <span className="ui-select-label">{display}</span>
        <ChevronDown className="ui-select-arrow" size={14} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={panel} className="ui-select-pop mp-popover" id={id} role="dialog" aria-label={label}
          data-large={models.length > 8}
          onKeyDown={navigate} onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => { if (event.target !== search.current) event.preventDefault(); }}>
          <div className="mp-search">
            <Search size={15} aria-hidden="true" />
            <input ref={search} placeholder={dict.searchModels} value={query} spellCheck={false}
              autoComplete="off" role="combobox" aria-label={dict.searchModels} aria-expanded={!!group}
              aria-autocomplete="list" aria-controls={group ? listId : undefined}
              aria-activedescendant={active >= 0 ? listId + '-' + active : undefined}
              onChange={(event) => { setQuery(event.target.value); setCursor(undefined); }} />
          </div>
          {error && !loading && models.length > 0 && (
            <div className="mp-refresh" role="status" title={error}>
              <span>{zh ? '刷新失败，显示上次加载的列表' : 'Refresh failed. Showing the last list.'}</span>
              {onOpen && <button type="button" onClick={onOpen}>{dict.retryLoad}</button>}
            </div>
          )}
          {fallback && !query && (
            <button type="button" className="mp-default" aria-pressed={!value} onClick={() => choose('')}>
              {fallback}
              {!value && <Check className="ui-select-check" size={15} aria-hidden="true" />}
            </button>
          )}
          {group ? (
            <div className="mp-browser">
              <div className="mp-providers" role="group" aria-label={zh ? '供应商' : 'Providers'}>
                {groups.map((g) => (
                  <button type="button" key={g.provider} className="mp-provider"
                    data-provider={g.provider} title={g.provider} aria-pressed={group === g}
                    onClick={() => browse(g.provider)}>
                    <span>{g.label}{g.detail && <small>{g.detail}</small>}</span>
                    <span className="mp-count">{g.models.length}</span>
                  </button>
                ))}
              </div>
              <div className="mp-list" id={listId} role="listbox" aria-label={group.label}>
                {items.map((model, index) => {
                  const ref = modelRef(model);
                  const title = modelLabel(model);
                  const ambiguous = (labels.get(title) ?? 0) > 1;
                  return (
                    <div key={ref} id={listId + '-' + index} className="ui-select-option mp-option"
                      role="option" title={ref} data-value={ref} data-active={index === active}
                      aria-selected={ref === selectedRef} onPointerMove={() => setCursor(index)}
                      onClick={() => choose(ref)}>
                      <span className="ui-select-label">
                        {title}
                        {ambiguous && <span className="ui-select-detail">{model.id}</span>}
                      </span>
                      {model.contextWindow && model.contextWindow > 0 ? (
                        <span className="mp-window" title={(zh ? '上下文窗口' : 'Context window') + ' · ' + model.contextWindow}>
                          {formatTokens(model.contextWindow).replace(/\.0+([kM])$/, '$1')}
                        </span>
                      ) : null}
                      {ref === selectedRef && <Check className="ui-select-check" size={15} aria-hidden="true" />}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mp-status" role="status">
              {loading ? dict.loadingModels : models.length ? dict.noMatchingModels : error || dict.noModels}
              {!loading && !models.length && onOpen && (
                <button type="button" onClick={onOpen}>{dict.retryLoad}</button>
              )}
            </div>
          )}
        </div>, trigger.current?.closest('dialog[open]') ?? document.body,
      )}
    </>
  );
}
