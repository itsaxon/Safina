import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from 'react';
import {
  ArrowUp,
  ClipboardPaste,
  CornerDownLeft,
  FileCode2,
  Bot,
  Folder,
  FolderPlus,
  ImagePlus,
  ListPlus,
  Plus,
  Slash,
  Sparkles,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type { PiCommandInfo, SessionQueue, ThemeAppearance, WorkspaceFileEntry } from '@shared/types';
import type { Dict } from '../i18n';
import type { DraftImage, ModelMenuState, RimSpeed, RunningSubmitMode, SendKeyMode } from '../ui-types';
import { ModelThinkingPicker } from './Pickers';

const MAX_TEXTAREA_HEIGHT = 220;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT_RE.test(file.name);
}

type ActiveTrigger =
  | { kind: 'slash'; start: number; end: number; query: string }
  | { kind: 'file'; start: number; end: number; query: string }
  | null;

function detectTrigger(value: string, caret: number): ActiveTrigger {
  const before = value.slice(0, caret);
  // Slash command only at the very beginning of input (single token, no whitespace yet)
  const slashMatch = /^\/([^\s]*)$/.exec(before);
  if (slashMatch) {
    return { kind: 'slash', start: 0, end: caret, query: slashMatch[1].toLowerCase() };
  }
  // @file mention anywhere after start-of-string or whitespace
  const atMatch = /(?:^|\s)@([^\s@]*)$/.exec(before);
  if (atMatch) {
    const query = atMatch[1];
    const start = caret - query.length - 1;
    return { kind: 'file', start, end: caret, query: query.toLowerCase() };
  }
  return null;
}

type ComposerProps = {
  value: string;
  images?: DraftImage[];
  onChange(value: string): void;
  onAddImages?(files: File[]): void;
  onPasteNativeClipboard?(): void;
  onRemoveImage?(id: string): void;
  onSend(text: string): void;
  onRunBash?(command: string): void;
  onSteer?(text: string): void;
  onFollowUp?(text: string): void;
  onClearQueue?(): void;
  onAbort?(): void;
  queue?: SessionQueue;
  extensionStatus?: string[];
  extensionWidgets?: string[];
  disabled?: boolean;
  running?: boolean;
  placeholder: string;
  dict: Dict;
  leftSlot?: ReactNode;
  bottomSlot?: ReactNode;
  showModelPicker?: boolean;
  modelValue?: string;
  modelState?: ModelMenuState;
  onOpenModels?(): void;
  onSelectModel?(value: string): void;
  thinkingValue?: string;
  thinkingLevels?: string[];
  onSelectThinking?(level: string): void;
  commands?: PiCommandInfo[];
  workspaceFiles?: WorkspaceFileEntry[];
  mentionBot?: boolean;
  onRequestFiles?(): void;
  onRequestCommands?(): void;
  onStudioCommand?(name: string): void;
  theme?: ThemeAppearance;
  rimGlowEnabled?: boolean;
  rimSpeed?: RimSpeed;
  sendKeyMode?: SendKeyMode;
  runningSubmitMode?: RunningSubmitMode;
  variant?: 'standard' | 'pill' | 'home-card';
  selectedCwd?: string | null;
  workspaces?: Array<{ key: string; cwd: string; label: string; count: number }>;
  onSelectCwd?(cwd: string): void;
  onBrowseFolder?(): void;
  suggestion?: string | null;
  onAcceptSuggestion?(text: string): void;
  onDismissSuggestion?(): void;
};

export type ComposerHandle = {
  focus(): void;
  focusAtEnd(): void;
};

const Composer = memo(
  forwardRef<ComposerHandle, ComposerProps>(function Composer(props, ref) {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const attachStripRef = useRef<HTMLDivElement | null>(null);
    const plusMenuRef = useRef<HTMLDivElement | null>(null);
    const [dragging, setDragging] = useState(false);
    const [focused, setFocused] = useState(false);
    const [plusOpen, setPlusOpen] = useState(false);
    const [cursorPos, setCursorPos] = useState(0);
    const [paletteIdx, setPaletteIdx] = useState(0);
    const [paletteDismissed, setPaletteDismissed] = useState(false);

    const rimGlowEnabled = props.rimGlowEnabled === true;
    const rimSpeed: RimSpeed = props.rimSpeed ?? 'gentle';
    const sendKeyMode: SendKeyMode = props.sendKeyMode ?? 'enter';
    const runningSubmitMode: RunningSubmitMode = props.runningSubmitMode ?? 'steer';
    const isPillMode = props.variant === 'pill';
    const isHomeCard = props.variant === 'home-card';

    useEffect(() => {
      if (props.disabled || document.querySelector('[aria-modal="true"]')) return;
      if (document.activeElement === document.body || document.activeElement?.matches('.thread')) {
        textareaRef.current?.focus({ preventScroll: true });
      }
    }, [props.disabled]);

    useEffect(() => {
      if (!plusOpen) return;
      const onDown = (event: MouseEvent) => {
        if (
          plusMenuRef.current &&
          event.target instanceof Node &&
          !plusMenuRef.current.contains(event.target)
        ) {
          setPlusOpen(false);
        }
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          event.stopPropagation();
          setPlusOpen(false);
        }
      };
      document.addEventListener('mousedown', onDown, true);
      document.addEventListener('keydown', onKey, true);
      return () => {
        document.removeEventListener('mousedown', onDown, true);
        document.removeEventListener('keydown', onKey, true);
      };
    }, [plusOpen]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          textareaRef.current?.focus();
        },
        focusAtEnd: () => {
          const el = textareaRef.current;
          if (!el) return;
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        },
      }),
      [],
    );

    // Only track cursor offset when / or @ trigger syntax is actually present — 0ms overhead during normal typing.
    const maybeSyncCursor = useCallback((el?: HTMLTextAreaElement | null) => {
      const target = el ?? textareaRef.current;
      if (!target) return;
      const val = target.value;
      if (val.startsWith('/') || val.includes('@')) {
        const nextPos = target.selectionStart ?? val.length;
        setCursorPos((prev) => (prev === nextPos ? prev : nextPos));
      } else {
        setCursorPos((prev) => (prev === 0 ? prev : 0));
      }
    }, []);

    const resizeInput = useCallback(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.style.height = '';
      element.style.overflowY = 'hidden';
      if (!element.value) return;
      const limit = Math.min(MAX_TEXTAREA_HEIGHT, window.innerHeight * 0.32);
      const height = element.scrollHeight;
      element.style.height = `${Math.min(height, limit)}px`;
      element.style.overflowY = height > limit ? 'auto' : 'hidden';
    }, []);
    useLayoutEffect(resizeInput, [props.value, props.disabled, resizeInput]);
    useLayoutEffect(() => {
      const element = textareaRef.current;
      if (!element) return;
      let width = element.clientWidth;
      let frame = 0;
      const observer = new ResizeObserver(() => {
        if (width === element.clientWidth) return;
        width = element.clientWidth;
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(resizeInput);
      });
      observer.observe(element);
      window.addEventListener('resize', resizeInput);
      return () => {
        observer.disconnect();
        window.cancelAnimationFrame(frame);
        window.removeEventListener('resize', resizeInput);
      };
    }, [resizeInput]);

    // Detect active /slash or @file trigger
    const trigger = useMemo(() => {
      if (paletteDismissed || !focused || props.disabled) return null;
      if (!props.value.startsWith('/') && !props.value.includes('@')) return null;
      return detectTrigger(props.value, cursorPos);
    }, [props.value, cursorPos, paletteDismissed, focused, props.disabled]);

    useEffect(() => {
      if (!trigger) return;
      setPaletteIdx(0);
      if (trigger.kind === 'slash') props.onRequestCommands?.();
      if (trigger.kind === 'file') props.onRequestFiles?.();
    }, [trigger?.kind, props.onRequestCommands, props.onRequestFiles]);

    const studioCommands = useMemo<PiCommandInfo[]>(() => {
      const commands: PiCommandInfo[] = [
        { name: 'packages', description: props.dict.packagesSubtitle, source: 'studio' },
        { name: 'diff', description: props.dict.diffTitle, source: 'studio' },
        { name: 'tree', description: props.dict.branchTreeTitle, source: 'studio' },
        { name: 'compact', description: props.dict.compactContext, source: 'studio' },
        { name: 'export', description: props.dict.exportMarkdown, source: 'studio' },
        { name: 'new', description: props.dict.newSession, source: 'studio' },
      ];
      if (isHomeCard) return commands.filter((c) => c.name === 'packages');
      return commands.filter((c) => !(c.name === 'compact' && props.running));
    }, [props.dict, props.running, isHomeCard]);

    const slashMatches = useMemo(() => {
      if (trigger?.kind !== 'slash') return [];
      const q = trigger.query;
      const merged = new Map<string, PiCommandInfo>();
      for (const c of studioCommands) merged.set(c.name, c);
      for (const c of props.commands ?? []) merged.set(c.name, c);
      return [...merged.values()]
        .filter(
          (c) =>
            !q ||
            c.name.toLowerCase().includes(q) ||
            (c.description && c.description.toLowerCase().includes(q)),
        )
        .slice(0, 10);
    }, [trigger, studioCommands, props.commands]);

    const matchingFiles = useMemo(() => {
      if (trigger?.kind !== 'file') return [];
      const q = trigger.query;
      const all = props.workspaceFiles ?? [];
      if (!q) return all.slice(0, 12);
      const scored: Array<{ file: WorkspaceFileEntry; score: number }> = [];
      for (const f of all) {
        const lowerPath = f.path.toLowerCase();
        const lowerName = f.name.toLowerCase();
        if (lowerName.startsWith(q)) scored.push({ file: f, score: 0 });
        else if (lowerName.includes(q)) scored.push({ file: f, score: 1 });
        else if (lowerPath.includes(q)) scored.push({ file: f, score: 2 });
      }
      scored.sort((a, b) => a.score - b.score || a.file.path.length - b.file.path.length);
      return scored.slice(0, 12).map((s) => s.file);
    }, [trigger, props.workspaceFiles]);

    const botOption = trigger?.kind === 'file' && props.mentionBot && !props.running &&
      trigger.start === 0 && 'pi'.startsWith(trigger.query)
      ? {name: '@pi', dir: props.dict.bot, path: 'pi'} : null;
    const fileMatches = botOption ? [botOption, ...matchingFiles] : matchingFiles;
    const paletteOpen =
      (trigger?.kind === 'slash' && slashMatches.length > 0) ||
      (trigger?.kind === 'file' && fileMatches.length > 0);
    const paletteLen = trigger?.kind === 'slash' ? slashMatches.length : fileMatches.length;

    const paletteRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      if (paletteOpen) paletteRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }, [paletteIdx, paletteOpen]);
    useEffect(() => setPaletteIdx(0), [trigger?.query]);

    const applySlashCommand = (cmd: PiCommandInfo) => {
      if (cmd.source === 'studio' && props.onStudioCommand) {
        props.onChange('');
        props.onStudioCommand(cmd.name);
        return;
      }
      const next = `/${cmd.name} `;
      props.onChange(next);
      setCursorPos(next.length);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(next.length, next.length);
        }
      });
    };

    const applyFileMention = (file: WorkspaceFileEntry) => {
      if (!trigger || trigger.kind !== 'file') return;
      const before = props.value.slice(0, trigger.start);
      const after = props.value.slice(trigger.end);
      const inserted = `@${file.path} `;
      const next = `${before}${inserted}${after}`;
      const nextPos = before.length + inserted.length;
      props.onChange(next);
      setCursorPos(nextPos);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextPos, nextPos);
        }
      });
    };

    const images = props.images ?? [];
    const activeSuggestion =
      !props.disabled && !props.running && !props.value && !images.length && props.suggestion?.trim()
        ? props.suggestion.trim()
        : '';

    const acceptSuggestion = useCallback(() => {
      if (!activeSuggestion) return;
      if (props.onAcceptSuggestion) {
        props.onAcceptSuggestion(activeSuggestion);
      } else {
        props.onChange(activeSuggestion);
      }
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(activeSuggestion.length, activeSuggestion.length);
        }
      });
    }, [activeSuggestion, props.onAcceptSuggestion, props.onChange]);

    const isBashMode =
      Boolean(props.onRunBash) && images.length === 0 &&
      !props.running &&
      props.value.trimStart().startsWith('!') &&
      props.value.trimStart().length > 1;
    const hasPayload = props.value.trim().length > 0 || images.length > 0;
    const canSendIdle = !props.disabled && !props.running && hasPayload;
    const canSteer =
      !props.disabled && Boolean(props.running) && hasPayload && Boolean(props.onSteer);
    const canFollowUp =
      !props.disabled && Boolean(props.running) && hasPayload && Boolean(props.onFollowUp);

    const primaryKey = sendKeyMode === 'ctrl-enter' ? 'Ctrl+Enter' : 'Enter';
    const secondaryKey = sendKeyMode === 'ctrl-enter' ? 'Ctrl+Alt+Enter' : 'Alt+Enter';
    const queueFirst = runningSubmitMode === 'follow-up';
    const submitPrimary = () => {
      if (props.disabled) return;
      if (isBashMode && props.onRunBash) {
        const cmd = props.value.trimStart().slice(1).trim();
        if (cmd) {
          props.onChange('');
          props.onRunBash(cmd);
          return;
        }
      }
      if (canSendIdle) {
        props.onSend(props.value);
      } else if (props.running) {
        if (runningSubmitMode === 'follow-up' && canFollowUp) props.onFollowUp?.(props.value);
        else if (canSteer) props.onSteer?.(props.value);
      }
    };

    const submitSecondary = () => {
      if (runningSubmitMode === 'follow-up') {
        if (canSteer) props.onSteer?.(props.value);
      } else if (canFollowUp) {
        props.onFollowUp?.(props.value);
      }
    };

    const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      const native = event.nativeEvent as KeyboardEvent & { keyCode?: number };
      if (native.isComposing || native.keyCode === 229) return;

      if (paletteOpen && paletteLen > 0) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setPaletteIdx((i) => (i + 1) % paletteLen);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setPaletteIdx((i) => (i - 1 + paletteLen) % paletteLen);
          return;
        }
        if (!event.shiftKey && (event.key === 'Tab' || event.key === 'Enter')) {
          event.preventDefault();
          const safeIdx = Math.min(paletteIdx, paletteLen - 1);
          if (trigger?.kind === 'slash') {
            const cmd = slashMatches[safeIdx];
            if (cmd) applySlashCommand(cmd);
          } else if (trigger?.kind === 'file') {
            const file = fileMatches[safeIdx];
            if (file) applyFileMention(file);
          }
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setPaletteDismissed(true);
          return;
        }
      }

      if (
        event.key === 'Tab' &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !paletteOpen &&
        activeSuggestion
      ) {
        event.preventDefault();
        acceptSuggestion();
        return;
      }

      if (event.key === 'Escape' && !paletteOpen && activeSuggestion && props.onDismissSuggestion) {
        event.preventDefault();
        props.onDismissSuggestion();
        return;
      }

      if (event.key !== 'Enter') return;
      if (sendKeyMode === 'ctrl-enter') {
        if (!(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        if (event.altKey) submitSecondary();
        else submitPrimary();
        return;
      }
      if (event.shiftKey || (event.altKey && !props.running)) return;
      event.preventDefault();
      if (event.altKey) {
        submitSecondary();
      } else {
        submitPrimary();
      }
    };

    const onPaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
      if (!props.onAddImages || !event.clipboardData) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(event.clipboardData.items)) {
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file && (item.type.startsWith('image/') || isImageFile(file))) {
            imageFiles.push(file);
          }
        }
      }
      if (imageFiles.length === 0 && event.clipboardData.files.length > 0) {
        for (const file of Array.from(event.clipboardData.files)) {
          if (isImageFile(file)) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        event.preventDefault();
        props.onAddImages(imageFiles);
        return;
      }
      const hasPlainText = Boolean(event.clipboardData.getData('text/plain'));
      if (!hasPlainText && props.onPasteNativeClipboard) {
        props.onPasteNativeClipboard();
      }
    };

    const onDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
      if (!props.onAddImages || props.disabled) return;
      if (Array.from(event.dataTransfer.types).includes('Files')) {
        event.preventDefault();
        if (!dragging) setDragging(true);
      }
    };

    const onDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setDragging(false);
      }
    };

    const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
      setDragging(false);
      if (event.dataTransfer.files.length > 0) event.preventDefault();
      if (!props.onAddImages || props.disabled) return;
      const files = Array.from(event.dataTransfer.files).filter(isImageFile);
      if (files.length > 0) {
        event.preventDefault();
        props.onAddImages(files);
      }
    };

    const steeringList = props.queue?.steering ?? [];
    const followUpList = props.queue?.followUp ?? [];
    const hasQueue = steeringList.length > 0 || followUpList.length > 0;
    const extLines = [...(props.extensionStatus ?? []), ...(props.extensionWidgets ?? [])];

    const isCompactPill =
      isPillMode &&
      images.length === 0 &&
      !isBashMode &&
      !props.value.includes('\n') &&
      props.value.length < 72;

    const input = (
      <div className={isPillMode ? 'comp-input-wrap pill-input-wrap' : 'comp-input-wrap'}>
        <textarea
          ref={textareaRef}
          rows={1}
          value={props.value}
          onChange={(event) => {
            if (paletteDismissed) setPaletteDismissed(false);
            props.onChange(event.target.value);
            maybeSyncCursor(event.target);
          }}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => maybeSyncCursor(e.currentTarget)}
          onClick={(e) => maybeSyncCursor(e.currentTarget)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onPaste={onPaste}
          disabled={props.disabled}
          placeholder={props.placeholder}
          aria-label={props.placeholder}
          spellCheck={false}
        />
      </div>
    );

    const composerInner = isHomeCard ? (
      <div
        className={`composer composer-home-card${props.disabled ? ' is-disabled' : ''}${dragging ? ' is-dragging' : ''}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {props.onAddImages ? (
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const files = event.target.files ? Array.from(event.target.files) : [];
              if (files.length > 0) props.onAddImages?.(files);
              event.target.value = '';
            }}
          />
        ) : null}

        {images.length > 0 ? (
          <div
            ref={attachStripRef}
            className="attach-strip"
            onWheel={(e) => {
              const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
              if (delta && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
                e.preventDefault();
                e.currentTarget.scrollBy({ left: delta, behavior: 'smooth' });
              }
            }}
          >
            {images.map((img) => (
              <div className="attach-item" key={img.id}>
                <img src={img.previewUrl} alt={img.name || 'image'} />
                {props.onRemoveImage ? (
                  <button
                    type="button"
                    className="attach-remove"
                    onClick={() => props.onRemoveImage?.(img.id)}
                    title={props.dict.removeImage}
                    aria-label={props.dict.removeImage}
                  >
                    <X size={11} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {input}

        <div className="comp-bar home-card-bar">
          {props.onAddImages ? (
            <button
              type="button"
              className="pill-plus-btn"
              disabled={props.disabled}
              onClick={() => fileInputRef.current?.click()}
              title={props.dict.attachImage}
              aria-label={props.dict.attachImage}
            >
              <Plus size={16} strokeWidth={2} />
            </button>
          ) : null}

          <span className="comp-sp" />

          <div className="pill-right">
            {props.showModelPicker &&
            props.onOpenModels &&
            props.onSelectModel &&
            props.onSelectThinking &&
            props.thinkingLevels ? (
              <ModelThinkingPicker
                variant="inline"
                modelValue={props.modelValue}
                modelState={props.modelState}
                thinkingValue={props.thinkingValue}
                thinkingLevels={props.thinkingLevels}
                disabled={props.disabled}
                dict={props.dict}
                onOpenModels={props.onOpenModels}
                onSelectModel={props.onSelectModel}
                onSelectThinking={props.onSelectThinking}
              />
            ) : null}

            <button
              type="button"
              className="send-btn"
              onClick={submitPrimary}
              disabled={!canSendIdle}
              title={`${props.dict.send} (${primaryKey})`}
              aria-label={props.dict.send}
            >
              <ArrowUp size={15} strokeWidth={2.1} />
            </button>
          </div>
        </div>
      </div>
    ) : isPillMode ? (
      <div
        className={`composer composer-pill${isCompactPill ? ' is-single-line' : ' is-expanded'}${props.disabled ? ' is-disabled' : ''}${dragging ? ' is-dragging' : ''}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {props.onAddImages ? (
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const files = event.target.files ? Array.from(event.target.files) : [];
              if (files.length > 0) props.onAddImages?.(files);
              event.target.value = '';
            }}
          />
        ) : null}

        {images.length > 0 ? (
          <div
            ref={attachStripRef}
            className="attach-strip"
            onWheel={(e) => {
              const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
              if (delta && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
                e.preventDefault();
                e.currentTarget.scrollBy({ left: delta, behavior: 'smooth' });
              }
            }}
          >
            {images.map((img) => (
              <div className="attach-item" key={img.id}>
                <img src={img.previewUrl} alt={img.name || 'image'} />
                {props.onRemoveImage ? (
                  <button
                    type="button"
                    className="attach-remove"
                    onClick={() => props.onRemoveImage?.(img.id)}
                    title={props.dict.removeImage}
                    aria-label={props.dict.removeImage}
                  >
                    <X size={11} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        <div className="pill-row">
          <div className="pill-plus-wrap" ref={plusMenuRef}>
            <button
              type="button"
              className={`pill-plus-btn${plusOpen ? ' is-open' : ''}`}
              disabled={props.disabled}
              onClick={() => setPlusOpen((v) => !v)}
              title={props.selectedCwd ? `${props.dict.plusPickFolder}: ${props.selectedCwd}` : props.dict.plusAddImage}
              aria-label={props.dict.plusAddImage}
              aria-haspopup="menu"
              aria-expanded={plusOpen}
            >
              <Plus size={16} strokeWidth={2} />
            </button>

            {plusOpen ? (
              <div className="menu menu-up pill-plus-menu" role="menu">
                {props.onAddImages ? (
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      setPlusOpen(false);
                      fileInputRef.current?.click();
                    }}
                  >
                    <ImagePlus size={13.5} />
                    <span>{props.dict.plusAddImage}</span>
                  </button>
                ) : null}
                {props.onBrowseFolder ? (
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      setPlusOpen(false);
                      props.onBrowseFolder?.();
                    }}
                  >
                    <FolderPlus size={13.5} />
                    <span>{props.dict.chooseAnotherFolder}</span>
                  </button>
                ) : null}
                {props.workspaces && props.workspaces.length > 0 && props.onSelectCwd ? (
                  <>
                    <div className="menu-sep" />
                    <div className="menu-heading">{props.dict.recentFolders}</div>
                    {props.workspaces.slice(0, 6).map((ws) => (
                      <button
                        key={ws.key}
                        type="button"
                        className={`menu-item${props.selectedCwd === ws.cwd ? ' active' : ''}`}
                        role="menuitemradio"
                        aria-checked={props.selectedCwd === ws.cwd}
                        onClick={() => {
                          props.onSelectCwd?.(ws.cwd);
                          setPlusOpen(false);
                        }}
                        title={ws.cwd}
                      >
                        <Folder size={13} />
                        <span className="menu-item-text">
                          <span className="menu-item-label">{ws.label}</span>
                        </span>
                      </button>
                    ))}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          {input}

          <div className="pill-right">
            {props.showModelPicker &&
            props.onOpenModels &&
            props.onSelectModel &&
            props.onSelectThinking &&
            props.thinkingLevels ? (
              <ModelThinkingPicker
                variant="inline"
                modelValue={props.modelValue}
                modelState={props.modelState}
                thinkingValue={props.thinkingValue}
                thinkingLevels={props.thinkingLevels}
                disabled={props.disabled}
                dict={props.dict}
                onOpenModels={props.onOpenModels}
                onSelectModel={props.onSelectModel}
                onSelectThinking={props.onSelectThinking}
              />
            ) : null}

            <button
              type="button"
              className="send-btn"
              onClick={submitPrimary}
              disabled={!canSendIdle}
              title={`${props.dict.send} (${primaryKey})`}
              aria-label={props.dict.send}
            >
              <ArrowUp size={15} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </div>
    ) : (
      <div
        className={`composer${props.disabled ? ' is-disabled' : ''}${dragging ? ' is-dragging' : ''}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {images.length > 0 ? (
          <div
            ref={attachStripRef}
            className="attach-strip"
            onWheel={(e) => {
              const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
              if (delta && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
                e.preventDefault();
                e.currentTarget.scrollBy({ left: delta, behavior: 'smooth' });
              }
            }}
          >
            {images.map((img) => (
              <div className="attach-item" key={img.id}>
                <img src={img.previewUrl} alt={img.name || 'image'} />
                {props.onRemoveImage ? (
                  <button
                    type="button"
                    className="attach-remove"
                    onClick={() => props.onRemoveImage?.(img.id)}
                    title={props.dict.removeImage}
                    aria-label={props.dict.removeImage}
                  >
                    <X size={11} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {isBashMode ? (
          <div className="bash-mode-chip">
            <Terminal size={12} />
            <span>{props.dict.bashHint}</span>
          </div>
        ) : null}

        {input}

        <div className="comp-bar">
          {props.onAddImages ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(event) => {
                  const files = event.target.files ? Array.from(event.target.files) : [];
                  if (files.length > 0) props.onAddImages?.(files);
                  event.target.value = '';
                }}
              />
              <div className="pill-plus-wrap" ref={plusMenuRef}>
                <button
                  type="button"
                  className={`pill-plus-btn${plusOpen ? ' is-open' : ''}`}
                  disabled={props.disabled}
                  onClick={() => setPlusOpen((v) => !v)}
                  title={props.dict.plusAddImage}
                  aria-label={props.dict.plusAddImage}
                  aria-haspopup="menu"
                  aria-expanded={plusOpen}
                >
                  <Plus size={16} strokeWidth={2} />
                </button>
                {plusOpen ? (
                  <div className="menu menu-up pill-plus-menu" role="menu">
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitem"
                      onClick={() => {
                        setPlusOpen(false);
                        fileInputRef.current?.click();
                      }}
                    >
                      <ImagePlus size={13.5} />
                      <span>{props.dict.plusAddImage}</span>
                    </button>
                    {props.onPasteNativeClipboard ? (
                      <button
                        type="button"
                        className="menu-item"
                        role="menuitem"
                        onClick={() => {
                          setPlusOpen(false);
                          props.onPasteNativeClipboard?.();
                        }}
                      >
                        <ClipboardPaste size={13.5} />
                        <span>{props.dict.plusPasteImage}</span>
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {props.leftSlot}

          <span className="comp-sp" />

          {props.showModelPicker &&
          props.onOpenModels &&
          props.onSelectModel &&
          props.onSelectThinking &&
          props.thinkingLevels ? (
            <ModelThinkingPicker
              hideIcon
              modelValue={props.modelValue}
              modelState={props.modelState}
              thinkingValue={props.thinkingValue}
              thinkingLevels={props.thinkingLevels}
              disabled={props.disabled}
              dict={props.dict}
              onOpenModels={props.onOpenModels}
              onSelectModel={props.onSelectModel}
              onSelectThinking={props.onSelectThinking}
            />
          ) : null}

          {props.running ? (
            <>
              {canFollowUp ? (
                <button
                  type="button"
                  className={queueFirst ? 'steer-btn' : 'queue-btn'}
                  onClick={() => props.onFollowUp?.(props.value)}
                  title={`${props.dict.followUpTitle} (${queueFirst ? primaryKey : secondaryKey})`}
                >
                  {queueFirst ? <CornerDownLeft size={12} /> : <ListPlus size={12.5} />}
                  <span>{props.dict.followUp}</span>
                </button>
              ) : null}
              {canSteer ? (
                <button
                  type="button"
                  className={queueFirst ? 'queue-btn' : 'steer-btn'}
                  onClick={() => props.onSteer?.(props.value)}
                  title={`${props.dict.steerTitle} (${queueFirst ? secondaryKey : primaryKey})`}
                >
                  {queueFirst ? <ListPlus size={12.5} /> : <CornerDownLeft size={12} />}
                  <span>{props.dict.steer}</span>
                </button>
              ) : (
                <span className="comp-hint">{props.dict.stopHint}</span>
              )}
              <button
                type="button"
                className="send-btn is-stop"
                onClick={props.onAbort}
                title={props.dict.stop}
                aria-label={props.dict.stop}
              >
                <Square size={11} fill="currentColor" />
              </button>
            </>
          ) : (
            <button
              type="button"
              className={`send-btn${isBashMode ? ' is-bash' : ''}`}
              onClick={submitPrimary}
              disabled={!canSendIdle}
              title={`${isBashMode ? props.dict.bashHint : props.dict.send} (${primaryKey})`}
              aria-label={isBashMode ? props.dict.bashHint : props.dict.send}
            >
              {isBashMode ? <Terminal size={13.5} /> : <ArrowUp size={15} />}
            </button>
          )}
        </div>
      </div>
    );

    const shellClasses = [
      'composer-shell',
      isCompactPill ? 'is-pill-single' : '',
      rimGlowEnabled ? `is-beam rim-${rimSpeed}` : '',
      focused ? 'is-focused' : '',
      props.running ? 'is-running' : '',
      dragging ? 'is-dragging' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div className="composer-anchor">
        {paletteOpen ? (
          <div className="cmd-palette" ref={paletteRef} role="listbox">
            <div className="cmd-palette-head">
              {trigger?.kind === 'slash' ? (
                <>
                  <Slash size={11.5} />
                  <span>{props.dict.slashHeader}</span>
                </>
              ) : (
                <>
                  <FileCode2 size={11.5} />
                  <span>{botOption ? props.dict.bot + ' · ' : ''}{props.dict.fileMentionHeader}</span>
                </>
              )}
              <span className="cmd-palette-hint mono">↑↓ · Tab / Enter</span>
            </div>
            <div className="cmd-palette-list">
              {trigger?.kind === 'slash'
                ? slashMatches.map((cmd, idx) => (
                    <button
                      key={`${cmd.source}:${cmd.name}`}
                      type="button"
                      role="option"
                      aria-selected={idx === paletteIdx}
                      className={`cmd-item${idx === paletteIdx ? ' active' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySlashCommand(cmd);
                      }}
                      onMouseEnter={() => setPaletteIdx(idx)}
                    >
                      <span className="cmd-name mono">/{cmd.name}</span>
                      {cmd.description ? <span className="cmd-desc">{cmd.description}</span> : null}
                      <span className={`cmd-tag tag-${cmd.source}`}>{cmd.source === 'studio' ? props.dict.appName : cmd.source}</span>
                    </button>
                  ))
                : fileMatches.map((file, idx) => (
                    <button
                      key={file === botOption ? 'bot:pi' : 'file:' + file.path}
                      type="button"
                      role="option"
                      aria-selected={idx === paletteIdx}
                      className={`cmd-item${idx === paletteIdx ? ' active' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyFileMention(file);
                      }}
                      onMouseEnter={() => setPaletteIdx(idx)}
                    >
                      {file === botOption ? <Bot size={14} /> : <FileCode2 size={13} className="cmd-file-ico" />}
                      <span className="cmd-name mono">{file.name}</span>
                      {file.dir ? <span className="cmd-desc mono">{file.dir}</span> : null}
                    </button>
                  ))}
            </div>
          </div>
        ) : null}

        {activeSuggestion ? (
          <div className="suggestion-row">
            <button className="suggestion-fill" type="button"
              title={`${props.dict.suggestionAcceptHint} · ${activeSuggestion}`} onClick={acceptSuggestion}>
              <Sparkles size={13} />
              <span>{props.dict.suggestionLabel}</span>
              <span className="suggestion-text">{activeSuggestion}</span>
              <kbd>Tab</kbd>
            </button>
            {props.onDismissSuggestion ? (
              <button className="icon-btn sm" type="button"
                title={props.dict.dismiss} aria-label={props.dict.dismiss} onClick={props.onDismissSuggestion}>
                <X size={13} />
              </button>
            ) : null}
          </div>
        ) : null}
        {extLines.length > 0 ? (
          <div className="ext-status-strip">
            <Sparkles size={11.5} />
            <span>{extLines.join(' · ')}</span>
          </div>
        ) : null}

        {hasQueue ? (
          <div className="queue-strip" role="status">
            {steeringList.map((msg, idx) => (
              <div className="queue-row" key={`steer-${idx}`}>
                <span className="queue-tag steer">{props.dict.queueSteerTag}</span>
                <span className="queue-text">{msg}</span>
                {idx === 0 && props.onClearQueue ? (
                  <button type="button" className="queue-clear" onClick={props.onClearQueue}>
                    {props.dict.clearQueue}
                  </button>
                ) : null}
              </div>
            ))}
            {followUpList.map((msg, idx) => (
              <div className="queue-row" key={`follow-${idx}`}>
                <span className="queue-tag">{props.dict.queueFollowTag}</span>
                <span className="queue-text">{msg}</span>
                {steeringList.length === 0 && idx === 0 && props.onClearQueue ? (
                  <button type="button" className="queue-clear" onClick={props.onClearQueue}>
                    {props.dict.clearQueue}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        <div className={shellClasses}>
          {rimGlowEnabled ? <span className="composer-rim-track" aria-hidden="true" /> : null}
          {composerInner}
        </div>
        {props.bottomSlot}
      </div>
    );
  }),
);

export default Composer;
