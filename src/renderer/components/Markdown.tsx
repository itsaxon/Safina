import { isValidElement, memo, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Eye } from 'lucide-react';
import type { GeneratedContentKind, ThemeAppearance } from '@shared/types';
import type { Dict } from '../i18n';
import { getPi } from '../api';
import { highlightCode, normalizeLang } from '../highlight';

export type PreviewSnippetPayload = {
  kind: GeneratedContentKind;
  title: string;
  content: string;
  language: string;
};

const PREVIEWABLE_LANGS = new Set(['html', 'htm', 'svg', 'slides', 'marp', 'markdown', 'md']);

function classifyPreviewableCode(
  code: string,
  lang: string,
): { kind: GeneratedContentKind; title: string } | null {
  const lower = lang.toLowerCase();
  if (lower === 'html' || lower === 'htm') {
    if (code.length < 80) return null;
    const isSlide =
      /reveal\.js|slide-deck|presentation|class=["'][^"']*\bslide\b/i.test(code) ||
      ((code.match(/<section\b/gi)?.length ?? 0) >= 3 && /slide|deck|arrow|key/i.test(code));
    const titleMatch = /<title[^>]*>([^<]{2,64})<\/title>/i.exec(code);
    const h1Match = /<h1[^>]*>([^<]{2,64})<\/h1>/i.exec(code);
    return {
      kind: isSlide ? 'slides' : 'page',
      title: (titleMatch?.[1] || h1Match?.[1] || (isSlide ? 'Slides' : 'HTML Page')).trim(),
    };
  }
  if (lower === 'svg' && code.includes('<svg')) {
    const titleMatch = /<title[^>]*>([^<]{2,64})<\/title>/i.exec(code);
    return { kind: 'diagram', title: titleMatch?.[1]?.trim() || 'SVG Diagram' };
  }
  if (lower === 'slides' || lower === 'marp') {
    const h1 = /^#\s+(.+)$/m.exec(code);
    return { kind: 'slides', title: h1?.[1]?.trim() || 'Slides' };
  }
  if (lower === 'markdown' || lower === 'md') {
    const slides = code.split(/\r?\n---\r?\n/).filter((s) => s.trim().length > 0);
    if (slides.length >= 3) {
      const h1 = /^#\s+(.+)$/m.exec(code);
      return { kind: 'slides', title: h1?.[1]?.trim() || 'Slides' };
    }
    if (code.length >= 300) {
      const h1 = /^#\s+(.+)$/m.exec(code);
      return { kind: 'doc', title: h1?.[1]?.trim() || 'Document' };
    }
  }
  return null;
}

type CodeBlockProps = {
  code: string;
  lang: string;
  theme: ThemeAppearance;
  streaming?: boolean;
  dict: Dict;
  onPreviewSnippet?(payload: PreviewSnippetPayload): void;
};

const CodeBlock = memo(function CodeBlock({
  code,
  lang,
  theme,
  streaming,
  dict,
  onPreviewSnippet,
}: CodeBlockProps) {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const displayLang = normalizeLang(lang);
  const previewMeta = useMemo(() => {
    if (streaming || !onPreviewSnippet) return null;
    const raw = (lang || displayLang).toLowerCase();
    if (!PREVIEWABLE_LANGS.has(raw)) return null;
    return classifyPreviewableCode(code, raw);
  }, [code, lang, displayLang, streaming, onPreviewSnippet]);

  useEffect(() => {
    let alive = true;
    const delay = streaming ? 360 : 0;
    const timer = window.setTimeout(() => {
      void highlightCode(code, displayLang, theme).then((rendered) => {
        if (alive && rendered) setHtml(rendered);
      });
    }, delay);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [code, displayLang, theme, streaming]);

  const onCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="code-card">
      <div className="code-card-head">
        <span>{displayLang !== 'text' ? displayLang : 'code'}</span>
        <div className="code-card-acts">
          {previewMeta && onPreviewSnippet ? (
            <button
              type="button"
              className="copy-btn is-preview"
              onClick={() =>
                onPreviewSnippet({
                  kind: previewMeta.kind,
                  title: previewMeta.title,
                  content: code,
                  language: displayLang,
                })
              }
            >
              <Eye size={12} />
              <span>
                {previewMeta.kind === 'slides'
                  ? dict.previewSlides
                  : previewMeta.kind === 'page'
                    ? dict.previewPage
                    : dict.previewContent}
              </span>
            </button>
          ) : null}
          <button
            type="button"
            className={`copy-btn${copied ? ' is-copied' : ''}`}
            onClick={onCopy}
            aria-label={copied ? dict.copied : dict.copy}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? dict.copied : dict.copy}</span>
          </button>
        </div>
      </div>
      {html && !streaming ? (
        <div className="code-card-body" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="code-card-body">
          <pre>
            <code>{code}</code>
          </pre>
        </div>
      )}
    </div>
  );
});

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return '';
}

const REMARK_PLUGINS = [remarkGfm];

/**
 * Split streaming markdown into stable completed top-level blocks + one active
 * trailing block, respecting open code fences so we never split mid-fence.
 * This turns O(N^2) streaming re-parsing into O(1) for completed paragraphs!
 */
function splitStreamingMarkdown(text: string): string[] {
  if (text.length < 900) return [text];
  const lines = text.split('\n');
  const blocks: string[] = [];
  let buf: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
        inFence = false;
      }
    }

    if (!inFence && line.trim() === '' && buf.length > 0) {
      // Flush completed block at blank line boundary (keep table/list continuity by checking next line)
      const nextLine = lines[i + 1] ?? '';
      const looksLikeListOrTable =
        /^\s*([-*+]|\d+\.)\s+/.test(nextLine) || /^\s*\|/.test(nextLine);
      if (!looksLikeListOrTable && buf.join('\n').length >= 160) {
        blocks.push(buf.join('\n'));
        buf = [];
        continue;
      }
    }
    buf.push(line);
  }

  if (buf.length > 0) {
    blocks.push(buf.join('\n'));
  }

  // Merge excessive tiny blocks so we don't mount too many ReactMarkdown roots
  if (blocks.length <= 2) return blocks;
  const merged: string[] = [];
  let acc = '';
  for (let i = 0; i < blocks.length - 1; i += 1) {
    acc = acc ? `${acc}\n\n${blocks[i]}` : blocks[i];
    if (acc.length >= 600) {
      merged.push(acc);
      acc = '';
    }
  }
  if (acc) merged.push(acc);
  merged.push(blocks[blocks.length - 1]);
  return merged;
}

const MarkdownChunk = memo(function MarkdownChunk({
  text,
  theme,
  streaming,
  dict,
  onPreviewSnippet,
}: {
  text: string;
  theme: ThemeAppearance;
  streaming?: boolean;
  dict: Dict;
  onPreviewSnippet?(payload: PreviewSnippetPayload): void;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      components={{
        pre({ children }) {
          if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
            const className = children.props.className ?? '';
            const langMatch = /language-([^\s]+)/.exec(className);
            const lang = langMatch ? langMatch[1] : 'text';
            const rawCode = extractText(children.props.children).replace(/\n$/, '');
            return (
              <CodeBlock
                code={rawCode}
                lang={lang}
                theme={theme}
                streaming={streaming}
                dict={dict}
                onPreviewSnippet={onPreviewSnippet}
              />
            );
          }
          return <pre>{children}</pre>;
        },
        table({ children }) {
          return (
            <div className="md-table-wrap">
              <table>{children}</table>
            </div>
          );
        },
        a({ href, children }) {
          if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>;
          return (
            <a href={href} target="_blank" rel="noreferrer noopener" onClick={(event) => {
              const open = getPi().openExternal;
              if (!open) return;
              event.preventDefault();
              void open(href).catch(() => undefined);
            }}>
              {children}
            </a>
          );
        },
      }}
    >
      {text}
    </ReactMarkdown>
  );
});

type MarkdownProps = {
  text: string;
  theme: ThemeAppearance;
  streaming?: boolean;
  dict: Dict;
  onPreviewSnippet?(payload: PreviewSnippetPayload): void;
};

const Markdown = memo(function Markdown({
  text,
  theme,
  streaming,
  dict,
  onPreviewSnippet,
}: MarkdownProps) {
  const chunks = useMemo(() => {
    if (!text) return [];
    return streaming ? splitStreamingMarkdown(text) : [text];
  }, [text, streaming]);

  if (!text) return null;

  return (
    <div className="md">
      {chunks.map((chunk, idx) => (
        <MarkdownChunk
          key={idx}
          text={chunk}
          theme={theme}
          streaming={Boolean(streaming) && idx === chunks.length - 1}
          dict={dict}
          onPreviewSnippet={onPreviewSnippet}
        />
      ))}
    </div>
  );
});

export default Markdown;
