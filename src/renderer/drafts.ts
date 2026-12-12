import { useCallback, useState } from 'react';
import type { DraftImage } from './ui-types';

export type Draft = { text: string; images: DraftImage[] };
const EMPTY: Draft = { text: '', images: [] };
type DraftKey = string | null;

/** A failed request can finish after the user has started writing a new message. */
export function restoreDraft(sent: Draft, current: Draft): Draft {
  return {
    text: [sent.text, current.text].filter(Boolean).join('\n'),
    images: [...sent.images, ...current.images],
  };
}

/** Drafts stay in memory. Async completions must address the originating chat explicitly. */
export function useChatDrafts(activeId: DraftKey) {
  const [drafts, setDrafts] = useState(() => new Map<DraftKey, Draft>());
  const updateDraft = useCallback((id: DraftKey, update: (draft: Draft) => Draft) => {
    setDrafts((previous) => {
      const draft = update(previous.get(id) ?? EMPTY);
      const next = new Map(previous);
      if (draft.text || draft.images.length) next.set(id, draft);
      else next.delete(id);
      return next;
    });
  }, []);
  const clearDraft = useCallback((id: DraftKey) => updateDraft(id, () => EMPTY), [updateDraft]);
  const recoverDraft = useCallback((id: DraftKey, text: string, images: DraftImage[] = []) =>
    updateDraft(id, (current) => restoreDraft({ text, images }, current)), [updateDraft]);
  const setText = useCallback((id: DraftKey, text: string) =>
    updateDraft(id, (current) => ({ ...current, text })), [updateDraft]);
  const setDraft = useCallback((text: string) => setText(activeId, text), [activeId, setText]);
  const removeImage = useCallback((imageId: string) => updateDraft(activeId, (current) => ({
    ...current, images: current.images.filter((image) => image.id !== imageId),
  })), [activeId, updateDraft]);
  return {
    currentDraft: drafts.get(activeId) ?? EMPTY,
    setDraft, setText, removeImage, updateDraft, clearDraft, recoverDraft,
  };
}
