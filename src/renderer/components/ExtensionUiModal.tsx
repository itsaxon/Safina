import { useEffect, useState } from 'react';
import { Puzzle, X } from 'lucide-react';
import type { ExtensionUiRequest, ExtensionUiResponsePayload } from '@shared/types';
import type { Dict } from '../i18n';

type ExtensionUiModalProps = {
  request: ExtensionUiRequest | null;
  dict: Dict;
  onRespond(response: ExtensionUiResponsePayload): void;
};

export default function ExtensionUiModal({ request, dict, onRespond }: ExtensionUiModalProps) {
  const [textValue, setTextValue] = useState('');

  useEffect(() => {
    if (!request) return;
    setTextValue(request.prefill ?? '');
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onRespond({ id: request.id, cancelled: true });
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [request, onRespond]);

  if (!request) return null;

  const cancel = () => onRespond({ id: request.id, cancelled: true });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={request.title || dict.extUiDefaultTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div className="modal modal-ext-ui">
        <div className="modal-head">
          <div className="pkg-head-title">
            <Puzzle size={15} />
            <h2>{request.title || dict.extUiDefaultTitle}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={cancel} aria-label={dict.close}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {request.message ? <p className="ext-ui-msg">{request.message}</p> : null}

          {request.method === 'select' ? (
            <div className="ext-ui-options">
              {(request.options ?? []).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className="ext-ui-option"
                  onClick={() => onRespond({ id: request.id, value: opt })}
                >
                  {opt}
                </button>
              ))}
            </div>
          ) : null}

          {request.method === 'confirm' ? (
            <div className="ext-ui-actions">
              <button
                type="button"
                className="pkg-act-btn is-remove"
                onClick={() => onRespond({ id: request.id, confirmed: false })}
              >
                {dict.cancelBtn}
              </button>
              <button
                type="button"
                className="pkg-act-btn is-install"
                onClick={() => onRespond({ id: request.id, confirmed: true })}
              >
                {dict.confirmBtn}
              </button>
            </div>
          ) : null}

          {request.method === 'input' ? (
            <div className="ext-ui-form">
              <input
                type="text"
                autoFocus
                value={textValue}
                onChange={(e) => setTextValue(e.target.value)}
                placeholder={request.placeholder ?? ''}
                aria-label={request.title || dict.extUiDefaultTitle}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onRespond({ id: request.id, value: textValue });
                  }
                }}
              />
              <div className="ext-ui-actions">
                <button type="button" className="pkg-act-btn is-remove" onClick={cancel}>
                  {dict.cancelBtn}
                </button>
                <button
                  type="button"
                  className="pkg-act-btn is-install"
                  onClick={() => onRespond({ id: request.id, value: textValue })}
                >
                  {dict.submitBtn}
                </button>
              </div>
            </div>
          ) : null}

          {request.method === 'editor' ? (
            <div className="ext-ui-form">
              <textarea
                rows={7}
                autoFocus
                aria-label={request.title || dict.extUiDefaultTitle}
                value={textValue}
                onChange={(e) => setTextValue(e.target.value)}
              />
              <div className="ext-ui-actions">
                <button type="button" className="pkg-act-btn is-remove" onClick={cancel}>
                  {dict.cancelBtn}
                </button>
                <button
                  type="button"
                  className="pkg-act-btn is-install"
                  onClick={() => onRespond({ id: request.id, value: textValue })}
                >
                  {dict.submitBtn}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
