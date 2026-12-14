import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  GitBranch,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  ImageAttachment,
  SessionMeta,
  ThemeAppearance,
  TranscriptItem,
  TurnStats,
} from '@shared/types';
import { localizeNotice, type Dict } from '../i18n';
import type { PendingMessage, SendKeyMode } from '../ui-types';
import { shortModel } from '../utils';
import Markdown from './Markdown';
import type { PreviewSnippetPayload } from './Markdown';
import SafinaLogo from './SafinaLogo';
import WorkTimeline from './WorkTimeline';
import TurnNavigator from './TurnNavigator';
import { createTranscriptSelector, turnSpeed } from '../transcript';

export type EditResendPayload = {
  entryId?: string;
  userIndex: number;
  text: string;
  images?: ImageAttachment[];
};

const InlineUserEditor = memo(function InlineUserEditor({
  seq,
  initialText,
  initialImages,
  sendKeyMode,
  dict,
  onCancel,
  onSubmit,
}: {
  seq: number;
  initialText: string;
  initialImages?: ImageAttachment[];
  sendKeyMode: SendKeyMode;
  dict: Dict;
  onCancel(): void;
  onSubmit(text: string, images?: ImageAttachment[]): void;
}) {
  const [draft, setDraft] = useState(initialText);
  const [images, setImages] = useState<ImageAttachment[]>(initialImages ?? []);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [draft]);

  const canSubmit = draft.trim().length > 0 || images.length > 0;

  const submit = () => {
    if (!canSubmit) return;
    onSubmit(draft.trim(), images.length > 0 ? images : undefined);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent as KeyboardEvent & { keyCode?: number };
    if (native.isComposing || native.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== 'Enter') return;
    if (sendKeyMode === 'ctrl-enter') {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      submit();
      return;
    }
    if (event.shiftKey) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className="msg msg-user turn-anchor" id={`question-${seq}`}>
      <div className="user-edit-card">
        {images.length > 0 ? (
          <div className="user-edit-images">
            {images.map((img, idx) => (
              <div className="attach-item" key={idx}>
                <img src={`data:${img.mimeType};base64,${img.data}`} alt={`attachment-${idx + 1}`} />
                <button
                  type="button"
                  className="attach-remove"
                  onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                  title={dict.removeImage}
                  aria-label={dict.removeImage}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <textarea
          ref={areaRef}
          className="user-edit-area"
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
          aria-label={dict.editMessage}
        />
        <div className="user-edit-actions">
          <button type="button" className="btn-ghost sm" onClick={onCancel}>
            {dict.cancelBtn}
          </button>
          <button
            type="button"
            className="btn-primary sm"
            onClick={submit}
            disabled={!canSubmit}
          >
            {dict.saveAndSend}
          </button>
        </div>
      </div>
    </div>
  );
});

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
const UserBubble = memo(function UserBubble({
  seq,
  text,
  images,
  timestamp,
  pending,
  canEdit,
  dict,
  onEdit,
  onPreviewImage,
}: {
  seq?: number;
  text: string;
  images?: ImageAttachment[];
  timestamp?: number;
  pending?: boolean;
  canEdit?: boolean;
  dict: Dict;
  onEdit?(seq: number): void;
  onPreviewImage?(src: string): void;
}) {
  const [copied, setCopied] = useState(false);
  if (!text && (!images || images.length === 0)) return null;

  const onCopy = () => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className={`msg msg-user ${pending ? 'msg-pending' : 'turn-anchor'}`}
      id={seq != null ? `question-${seq}` : undefined}>
      <div className="user-bubble-wrap">
        <div className="bubble">
          {images && images.length > 0 ? (
            <div className="bubble-images">
              {images.map((img, i) => {
                const src = `data:${img.mimeType};base64,${img.data}`;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onPreviewImage?.(src)}
                    aria-label={`${dict.previewContent} ${i + 1}`}
                  >
                    <img className="bubble-img" src={src} alt="" />
                  </button>
                );
              })}
            </div>
          ) : null}
          {text ? <div className="bubble-text">{text}</div> : null}
        </div>
        {!pending ? (
          <div className="user-bubble-acts">
            {timestamp ? (
              <span className="user-bubble-time num">{formatClock(timestamp)}</span>
            ) : null}
            {text ? (
              <button
                type="button"
                className={`icon-btn sm user-act-btn${copied ? ' is-copied' : ''}`}
                onClick={onCopy}
                title={copied ? dict.copied : dict.copy}
                aria-label={copied ? dict.copied : dict.copy}
              >
                {copied ? <Check size={12.5} /> : <Copy size={12.5} />}
              </button>
            ) : null}
            {canEdit && onEdit && seq !== undefined ? (
              <button
                type="button"
                className="icon-btn sm user-act-btn"
                onClick={() => onEdit(seq)}
                title={dict.editMessage}
                aria-label={dict.editMessage}
              >
                <Pencil size={12.5} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});
const AssistantMessage = memo(function AssistantMessage({
  text,
  timestamp,
  turnStats,
  forkEntryId,
  streaming,
  theme,
  dict,
  onFork,
  onPreviewSnippet,
}: {
  text: string;
  timestamp?: number;
  turnStats?: TurnStats;
  forkEntryId?: string;
  streaming?: boolean;
  theme: ThemeAppearance;
  dict: Dict;
  onFork?(entryId: string): void;
  onPreviewSnippet?(payload: PreviewSnippetPayload): void;
}) {
  const [copied, setCopied] = useState(false);

  const onCopy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  const clock = timestamp && timestamp > 0 && Number.isFinite(new Date(timestamp).getTime())
    ? formatClock(timestamp) : '';
  const model = shortModel(turnStats?.model?.trim());
  const speed = turnSpeed(turnStats);

  return (
    <div className="msg msg-assistant">
      {text ? (
        <Markdown
          text={text}
          theme={theme}
          streaming={streaming}
          dict={dict}
          onPreviewSnippet={onPreviewSnippet}
        />
      ) : null}
      {streaming && !text ? (
        <span className="thinking-dots" aria-label={dict.working}>
          <i />
          <i />
          <i />
        </span>
      ) : null}
      {!streaming && text ? (
        <div className="msg-actions">
          <div className="msg-action-btns"
            onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}>
            <button
              type="button"
              className={`icon-btn sm${copied ? ' is-copied' : ''}`}
              onClick={onCopy}
              title={copied ? dict.copied : dict.copy}
              aria-label={copied ? dict.copied : dict.copy}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
            {forkEntryId && onFork ? (
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => onFork(forkEntryId)}
                title={dict.forkFromHere}
                aria-label={dict.forkFromHere}
              >
                <GitBranch size={13} />
              </button>
            ) : null}
          </div>
          {clock || model || speed ? (
            <div className="msg-turn-stats num">
              {clock && <time className="turn-time" dateTime={clock}>{clock}</time>}
              {model && <span className="turn-model" title={turnStats?.model}>{model}</span>}
              {speed && <span className="turn-speed-pill">{speed < 1 ? '<1' : Math.round(speed)} tok/s</span>}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

type TranscriptProps = {
  session: SessionMeta;
  items: TranscriptItem[];
  pending: PendingMessage[];
  theme: ThemeAppearance;
  sendKeyMode?: SendKeyMode;
  dict: Dict;
  onForkFromEntry?(entryId: string): void;
  onEditAndResend?(payload: EditResendPayload): void;
  onPreviewSnippet?(payload: PreviewSnippetPayload): void;
};

const Transcript = memo(function Transcript({
  session,
  items,
  pending,
  theme,
  sendKeyMode = 'enter',
  dict,
  onForkFromEntry,
  onEditAndResend,
  onPreviewSnippet,
}: TranscriptProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [editingSeq, setEditingSeq] = useState<number | null>(null);

  const isRunning = session.status === 'running' || pending.length > 0;
  const active = isRunning && pending.length === 0;
  const selectEntries = useMemo(createTranscriptSelector, []);
  const entries = useMemo(() => selectEntries(items, active), [items, active, selectEntries]);

  // Cancel any open inline editor if a new run starts
  useEffect(() => {
    if (isRunning && editingSeq !== null) {
      setEditingSeq(null);
    }
  }, [isRunning, editingSeq]);

  const onScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const atBottom = distance < 18;
    stickToBottom.current = atBottom;
    setShowJump((current) => (current === !atBottom ? current : !atBottom));
  }, []);

  // Escape closes the preview without also aborting the agent in App.
  useEffect(() => {
    if (!previewSrc) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPreviewSrc(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [previewSrc]);

  const jumpToLatest = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    stickToBottom.current = true;
    setShowJump(false);
    element.scrollTop = element.scrollHeight;
  }, []);

  const isEmpty = entries.length === 0 && pending.length === 0;
  const pendingId = pending.at(-1)?.id;

  // Observe actual layout changes, including delayed image loads, code
  // highlighting, lazy history measurement and the composer changing height.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const inner = innerRef.current;
    if (!element || !inner) return;
    jumpToLatest();
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) element.scrollTop = element.scrollHeight;
      else onScroll();
    });
    observer.observe(element);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [isEmpty, jumpToLatest, onScroll]);

  useLayoutEffect(() => {
    if (pendingId) jumpToLatest();
  }, [pendingId, jumpToLatest]);

  // Don't jump past the content the user just opened.
  const pauseFollowing = useCallback(() => {
    stickToBottom.current = false;
  }, []);

  const editMessage = useCallback((seq: number) => {
    pauseFollowing();
    setEditingSeq(seq);
  }, [pauseFollowing]);

  if (isEmpty) {
    return (
      <div className="transcript-area">
        <div className="transcript-empty">
          {isRunning ? (
            <>
              <p className="empty-hint">{dict.working}</p>
              <span className="thinking-dots" aria-label={dict.working}>
                <i />
                <i />
                <i />
              </span>
            </>
          ) : (
            <h2 className="home-avatar-wrap">
              <SafinaLogo className="home-avatar" alt={dict.appName} />
            </h2>
          )}
        </div>
      </div>
    );
  }

  // Show immediate animated waiting indicator if turn is running but no assistant/tool output has started yet
  const lastItem = items[items.length - 1];
  const waitingForFirstDelta =
    isRunning &&
    (pending.length > 0 ||
      !lastItem ||
      (lastItem.kind === 'message' && lastItem.role === 'user'));

  return (
    <div className="transcript-area">
      <div className="transcript" ref={scrollRef} onScroll={onScroll}>
        <div className="transcript-inner" ref={innerRef}>
          {(() => {
            let userCounter = 0;
            let lastUser: {
              seq: number;
              userIndex: number;
              entryId?: string;
              text: string;
              images?: ImageAttachment[];
              ts?: number;
            } | null = null;

            return entries.map((entry) => {
              if (entry.kind === 'reply') {
                return (
                  <Fragment key={entry.key}>
                    {entry.steps.length > 0 ? (
                      <WorkTimeline
                        steps={entry.steps}
                        dict={dict}
                        onInspect={pauseFollowing}
                        durationMs={entry.timestamp && lastUser?.ts
                          ? entry.timestamp - lastUser.ts
                          : entry.turnStats?.durationMs}
                        streaming={entry.streaming}
                      />
                    ) : null}
                    {entry.text || (entry.streaming && !entry.steps.length) ? (
                      <AssistantMessage
                        text={entry.text}
                        timestamp={entry.timestamp}
                        turnStats={entry.turnStats}
                        forkEntryId={lastUser?.entryId}
                        streaming={entry.streaming}
                        theme={theme}
                        dict={dict}
                        onFork={onForkFromEntry}
                        onPreviewSnippet={onPreviewSnippet}
                      />
                    ) : null}
                  </Fragment>
                );
              }
              const item = entry.item;
              const key = `${item.kind}-${item.seq}`;
              if (item.kind === 'notice') {
                if (!item.text.trim()) return null;
                const isAborted = item.code === 'aborted' || item.text === 'Assistant response aborted';
                if (isAborted) {
                  const targetUser = lastUser;
                  return (
                    <div key={key} className="notice notice-aborted">
                      <span>{dict.responseAborted}</span>
                      {!isRunning && targetUser && onEditAndResend ? (
                        <div className="notice-aborted-acts">
                          <button
                            type="button"
                            className="notice-act-btn"
                            onClick={() => editMessage(targetUser.seq)}
                          >
                            <Pencil size={12} />
                            <span>{dict.editMessage}</span>
                          </button>
                          <button
                            type="button"
                            className="notice-act-btn"
                            onClick={() =>
                              onEditAndResend({
                                entryId: targetUser.entryId,
                                userIndex: targetUser.userIndex,
                                text: targetUser.text,
                                images: targetUser.images,
                              })
                            }
                          >
                            <RotateCcw size={12} />
                            <span>{dict.retryMessage}</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                }
                return (
                  <div key={key} className={`notice notice-${item.level}`}>
                    {localizeNotice(item.text, dict)}
                  </div>
                );
              }
              if (item.role === 'user') {
                const thisUserIndex = userCounter;
                userCounter += 1;
                lastUser = {
                  seq: item.seq,
                  userIndex: thisUserIndex,
                  entryId: item.entryId,
                  text: item.text,
                  images: item.images,
                  ts: item.timestamp,
                };
                if (editingSeq === item.seq && onEditAndResend) {
                  return (
                    <InlineUserEditor
                      key={key}
                      seq={item.seq}
                      initialText={item.text}
                      initialImages={item.images}
                      sendKeyMode={sendKeyMode}
                      dict={dict}
                      onCancel={() => setEditingSeq(null)}
                      onSubmit={(nextText, nextImages) => {
                        setEditingSeq(null);
                        onEditAndResend({
                          entryId: item.entryId,
                          userIndex: thisUserIndex,
                          text: nextText,
                          images: nextImages,
                        });
                      }}
                    />
                  );
                }
                return (
                  <UserBubble
                    key={key}
                    seq={item.seq}
                    text={item.text}
                    images={item.images}
                    timestamp={item.timestamp}
                    canEdit={!isRunning && Boolean(onEditAndResend)}
                    dict={dict}
                    onEdit={editMessage}
                    onPreviewImage={setPreviewSrc}
                  />
                );
              }
              return item.text ? (
                <div key={key} className="msg-system">
                  {item.text}
                </div>
              ) : null;
            });
          })()}
          {pending.map((message) => (
            <UserBubble
              key={message.id}
              text={message.text}
              images={message.images}
              pending
              dict={dict}
              onPreviewImage={setPreviewSrc}
            />
          ))}
          {waitingForFirstDelta ? (
            <div className="msg msg-assistant">
              <span className="thinking-dots" aria-label={dict.working}>
                <i />
                <i />
                <i />
              </span>
            </div>
          ) : null}
        </div>
      </div>
      <TurnNavigator entries={entries} scrollRef={scrollRef} innerRef={innerRef}
        dict={dict} onNavigate={pauseFollowing} />
      {showJump ? (
        <button type="button" className="jump-pill" onClick={jumpToLatest}>
          <ArrowDown size={13} />
          <span>{dict.jumpToLatest}</span>
        </button>
      ) : null}
      {previewSrc ? (
        <div
          className="img-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={dict.previewContent}
          onClick={() => setPreviewSrc(null)}
        >
          <button
            type="button"
            autoFocus
            className="img-lightbox-close"
            onClick={() => setPreviewSrc(null)}
            aria-label={dict.close}
          >
            <X size={16} />
          </button>
          <img src={previewSrc} alt={dict.previewContent} onClick={(e) => e.stopPropagation()} />
        </div>
      ) : null}
    </div>
  );
});

export default Transcript;
