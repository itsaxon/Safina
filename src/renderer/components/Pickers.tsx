import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import {
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderPlus,
  Search,
} from 'lucide-react';
import type { Dict } from '../i18n';
import { thinkingLabel } from '../i18n';
import type { ModelMenuState } from '../ui-types';
import { basename, formatModelName, formatProviderName, modelBrand, modelRef, shortModel } from '../utils';
import type { WorkspaceEntry } from './Sidebar';

function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const node = ref.current;
      if (node && event.target instanceof Node && !node.contains(event.target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (document.querySelector('.modal-backdrop')) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, ref, close]);
}

function ThinkingEffortSlider({
  levels,
  value,
  modelLabel,
  modelTitle,
  dict,
  onChange,
  onOpenModelList,
}: {
  levels: string[];
  value?: string;
  modelLabel: string;
  modelTitle: string;
  dict: Dict;
  onChange(level: string): void;
  onOpenModelList(): void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const safeLevels = levels.length > 0 ? levels : ['off', 'low', 'medium', 'high', 'max'];
  const rawIdx = value
    ? safeLevels.findIndex((l) => l.toLowerCase() === value.toLowerCase())
    : -1;
  const maxIdx = safeLevels.length - 1;
  const activeIdx = Math.min(maxIdx, dragIndex ?? (rawIdx >= 0 ? rawIdx : Math.floor(safeLevels.length / 2)));
  const ratio = maxIdx ? activeIdx / maxIdx : 0.5;
  const currentLevel = safeLevels[activeIdx];
  const currentLabel = thinkingLabel(currentLevel, dict);

  const indexFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || !maxIdx) return 0;
    const rect = el.getBoundingClientRect();
    const pad = 14; // half of 28px thumb so endpoints map flush to pill ends
    const span = Math.max(1, rect.width - pad * 2);
    const nextRatio = Math.max(0, Math.min(1, (clientX - (rect.left + pad)) / span));
    return Math.round(nextRatio * maxIdx);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || !maxIdx) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragIndex(indexFromClientX(e.clientX));
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setDragIndex(indexFromClientX(e.clientX));
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDragIndex(null);
    // Only commit once per drag so slow RPC responses cannot revert the selected level.
    const next = safeLevels[indexFromClientX(e.clientX)];
    if (next && next !== value) onChange(next);
  };

  return (
    <div className="think-slider-box">
      <div className="ts-level-label">{currentLabel}</div>

      <button
        type="button"
        className="ts-model-btn"
        onClick={onOpenModelList}
        title={modelTitle}
      >
        <span className="ts-model-name">{modelLabel}</span>
        <ChevronRight size={13} className="ts-model-chev" />
      </button>

      <div
        ref={trackRef}
        className="ts-pill-track"
        role="slider"
        tabIndex={maxIdx ? 0 : -1}
        aria-disabled={!maxIdx}
        aria-label={dict.thinkingSliderTitle}
        aria-valuemin={0}
        aria-valuemax={maxIdx}
        aria-valuenow={activeIdx}
        aria-valuetext={currentLabel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onLostPointerCapture={() => setDragIndex(null)}
        onKeyDown={(e) => {
          if (!maxIdx || e.altKey || e.ctrlKey || e.metaKey) return;
          const targets: Record<string, number> = {
            ArrowLeft: activeIdx - 1, ArrowDown: activeIdx - 1,
            ArrowRight: activeIdx + 1, ArrowUp: activeIdx + 1,
            Home: 0, End: maxIdx,
          };
          if (!Object.hasOwn(targets, e.key)) return;
          e.preventDefault();
          const next = safeLevels[targets[e.key]];
          if (next && next !== value) onChange(next);
        }}
      >
        <div
          className="ts-pill-fill"
          style={{ width: `calc(28px + (100% - 28px) * ${ratio})` }}
        />
        {safeLevels.map((lvl, idx) => {
          const stopRatio = safeLevels.length > 1 ? idx / maxIdx : 0.5;
          const passed = idx < activeIdx;
          return (
            <span
              key={lvl}
              className={`ts-pill-dot${passed ? ' is-passed' : ''}${idx === activeIdx ? ' is-current' : ''}`}
              style={{ left: `calc(14px + (100% - 28px) * ${stopRatio})` }}
            />
          );
        })}
        <span
          className="ts-pill-thumb"
          style={{ left: `calc(14px + (100% - 28px) * ${ratio})` }}
        />
      </div>
    </div>
  );
}

type ModelThinkingPickerProps = {
  modelValue?: string;
  modelState?: ModelMenuState;
  thinkingValue?: string;
  thinkingLevels: string[];
  disabled?: boolean;
  variant?: 'pill' | 'inline';
  hideIcon?: boolean;
  dict: Dict;
  onOpenModels(): void;
  onSelectModel(value: string): void;
  onSelectThinking(level: string): void;
};

export function ModelThinkingPicker({
  modelValue,
  modelState,
  thinkingValue,
  thinkingLevels,
  disabled,
  variant = 'pill',
  hideIcon = false,
  dict,
  onOpenModels,
  onSelectModel,
  onSelectThinking,
}: ModelThinkingPickerProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'slider' | 'models'>('slider');
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const close = () => {
    setOpen(false);
    setView('slider');
    setQuery('');
  };
  useDismiss(open, wrapRef, close);
  useEffect(() => {
    if (!disabled) return;
    setOpen(false);
    setView('slider');
    setQuery('');
  }, [disabled]);

  const items = modelState?.items ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q),
    );
  }, [items, query]);

  const modelGroups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; items: typeof filtered }>();
    for (const m of filtered) {
      const brand = modelBrand(m.id || m.name);
      const key = brand ?? (m.provider || 'other');
      const label = brand ?? (formatProviderName(m.provider) || m.provider || dict.model);
      const g = map.get(key) ?? { key, label, items: [] };
      g.items.push(m);
      map.set(key, g);
    }
    return [...map.values()];
  }, [filtered, dict.model]);

  const modelLabel = shortModel(modelValue) || dict.defaultLabel;
  const thinkText = thinkingValue ? thinkingLabel(thinkingValue, dict) : '';

  const toggle = () => {
    if (disabled) return;
    if (!open) {
      setView('slider');
      onOpenModels();
    }
    setOpen((v) => !v);
  };

  const isInline = variant === 'inline';

  return (
    <div className={`picker-wrap${open ? ' open' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className={isInline ? 'inline-model-pick' : 'pill-pick'}
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        title={modelValue || dict.defaultLabel}
      >
        {isInline ? (
          <>
            <span className="inline-model-name">{modelLabel}</span>
            {thinkText ? <span className="inline-model-think">{thinkText}</span> : null}
          </>
        ) : (
          <>
            {!hideIcon ? <Box size={13} /> : null}
            <span className="pill-pick-val">{modelLabel}</span>
            {thinkText ? (
              <>
                <span className="pill-pick-sep">·</span>
                <span className="pill-pick-sub">{thinkText}</span>
              </>
            ) : null}
            <ChevronDown size={12} className="chev" />
          </>
        )}
      </button>

      {open ? (
        <div
          className={`menu menu-up menu-model-picker${view === 'slider' ? ' is-slider-card' : ' is-models-list'}`}
          role="menu"
        >
          {view === 'slider' ? (
            <ThinkingEffortSlider
              levels={thinkingLevels}
              value={thinkingValue}
              modelLabel={modelLabel}
              modelTitle={modelValue || dict.defaultLabel}
              dict={dict}
              onChange={onSelectThinking}
              onOpenModelList={() => {
                if (!modelState || modelState.status === 'idle' || modelState.status === 'error') {
                  onOpenModels();
                }
                setView('models');
              }}
            />
          ) : (
            <div className="ts-models-pane">
              <div className="ts-models-head">
                <button
                  type="button"
                  className="ts-back-btn"
                  onClick={() => {
                    setView('slider');
                    setQuery('');
                  }}
                >
                  <ChevronLeft size={13.5} />
                  <span>{dict.model}</span>
                </button>
              </div>

              {items.length > 6 ? (
                <div className="menu-search">
                  <Search size={12} />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={dict.searchModels}
                    autoFocus
                  />
                </div>
              ) : null}

              <div className="ts-models-scroll">
                {!modelState || modelState.status === 'idle' || modelState.status === 'loading' ? (
                  <div className="menu-empty">{dict.loadingModels}</div>
                ) : null}
                {modelState?.status === 'error' ? (
                  <div className="menu-empty menu-error">{modelState.message}</div>
                ) : null}
                {modelState?.status === 'ready' && filtered.length === 0 ? (
                  <div className="menu-empty">{items.length ? dict.noMatchingModels : dict.noModels}</div>
                ) : null}

                {modelGroups.map((group) => (
                  <div key={group.key}>
                    <div className="menu-heading">{group.label}</div>
                    {group.items.map((model, index) => {
                      const ref = modelRef(model);
                      const isCurrent = Boolean(
                        modelValue &&
                          (modelValue === ref || modelValue === model.id || modelValue === model.name),
                      );
                      return (
                        <button
                          key={`${ref}:${index}`}
                          type="button"
                          className={`menu-item${isCurrent ? ' active' : ''}`}
                          role="menuitemradio"
                          aria-checked={isCurrent}
                          onClick={() => {
                            onSelectModel(ref);
                            setView('slider');
                            setQuery('');
                          }}
                          title={ref}
                        >
                          <span className="menu-item-text">
                            <span className="menu-item-label">
                              {formatModelName(model.id || model.name)}
                            </span>
                              {model.provider ? <span className="menu-item-sub">{model.provider}</span> : null}
                          </span>
                          {isCurrent ? <Check size={13} /> : null}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

type FolderPickerProps = {
  selectedCwd: string | null;
  workspaces: WorkspaceEntry[];
  dict: Dict;
  onSelectCwd(cwd: string): void;
  onBrowseFolder(): void;
};

export function FolderPicker({
  selectedCwd,
  workspaces,
  dict,
  onSelectCwd,
  onBrowseFolder,
}: FolderPickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const close = () => setOpen(false);
  useDismiss(open, wrapRef, close);

  const label = selectedCwd ? basename(selectedCwd) : dict.chooseFolder;

  return (
    <div className={`picker-wrap${open ? ' open' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className="pill-pick"
        onClick={() => {
          if (workspaces.length === 0 && !selectedCwd) {
            onBrowseFolder();
          } else {
            setOpen((v) => !v);
          }
        }}
        title={selectedCwd || dict.chooseFolder}
      >
        <Folder size={13} />
        <span className="pill-pick-val">{label}</span>
        <ChevronDown size={12} className="chev" />
      </button>

      {open ? (
        <div className="menu menu-up" role="menu">
          {workspaces.length > 0 ? <div className="menu-heading">{dict.recentFolders}</div> : null}
          {workspaces.map((ws) => {
            const active = selectedCwd === ws.cwd;
            return (
              <button
                key={ws.key}
                type="button"
                className={`menu-item${active ? ' active' : ''}`}
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onSelectCwd(ws.cwd);
                  close();
                }}
                title={ws.cwd}
              >
                <Folder size={13} />
                <span className="menu-item-text">
                  <span className="menu-item-label">{ws.label}</span>
                  <span className="menu-item-sub mono">{ws.cwd}</span>
                </span>
                {active ? <Check size={13} /> : null}
              </button>
            );
          })}
          {workspaces.length > 0 ? <div className="menu-sep" /> : null}
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            onClick={() => {
              close();
              onBrowseFolder();
            }}
          >
            <FolderPlus size={13} />
            <span>{dict.chooseAnotherFolder}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
