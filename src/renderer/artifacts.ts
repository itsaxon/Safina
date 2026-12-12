import type { GeneratedContentItem, GeneratedContentKind, SessionMeta, TranscriptItem } from '@shared/types';
import { basename, isRecord } from './utils';

function cleanTitle(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.length > 56 ? `${collapsed.slice(0, 55).trimEnd()}…` : collapsed;
}

function detectHtmlKind(
  html: string,
  fileNameHint = '',
): { kind: GeneratedContentKind; slideCount?: number } {
  const lowerFile = fileNameHint.toLowerCase();
  const lowerHtml = html.slice(0, 4000).toLowerCase();
  const sections = html.match(/<section\b/gi);
  const slideClasses = html.match(/class=["'][^"']*\bslide\b/gi);
  if (
    /slide|deck|ppt|presentation/.test(lowerFile) ||
    /reveal\.js|slide-deck|presentation/.test(lowerHtml) ||
    (slideClasses && slideClasses.length >= 2) ||
    (sections && sections.length >= 3 && /slide|deck|arrow|keyboard|keydown/i.test(lowerHtml))
  ) {
    const count = Math.max(slideClasses?.length ?? 0, sections?.length ?? 0);
    return { kind: 'slides', ...(count >= 2 ? { slideCount: count } : {}) };
  }
  return { kind: 'page' };
}

function extractHtmlTitle(html: string, fallback: string): string {
  const titleMatch = /<title[^>]*>([^<]{2,80})<\/title>/i.exec(html);
  if (titleMatch?.[1]?.trim()) return cleanTitle(titleMatch[1]);
  const h1Match = /<h1[^>]*>([^<]{2,80})<\/h1>/i.exec(html);
  if (h1Match?.[1]?.trim()) return cleanTitle(h1Match[1]);
  return fallback;
}

function extractSvgTitle(svg: string, fallback: string): string {
  const titleMatch = /<title[^>]*>([^<]{2,80})<\/title>/i.exec(svg);
  if (titleMatch?.[1]?.trim()) return cleanTitle(titleMatch[1]);
  return fallback;
}

/**
 * Extract rich generated items (HTML pages, slide decks, SVG diagrams, structured docs)
 * from a session's loaded TranscriptItem[].
 */
export function extractGeneratedFromTranscript(
  session: SessionMeta,
  items: TranscriptItem[],
): GeneratedContentItem[] {
  const found = new Map<string, GeneratedContentItem>();
  const ts = session.lastActiveAt ?? session.createdAt;

  const put = (key: string, data: Omit<GeneratedContentItem, 'id'>) => {
    const id = `${session.id}:${key}`;
    found.set(id, { id, ...data });
  };

  for (const item of items) {
    if (item.kind === 'tool') {
      const name = item.call.name.toLowerCase();
      if (name !== 'write' && !name.includes('write_file')) continue;
      if (!isRecord(item.call.input)) continue;
      const filePath =
        (typeof item.call.input.path === 'string' && item.call.input.path.trim()) ||
        (typeof item.call.input.file_path === 'string' && item.call.input.file_path.trim()) ||
        (typeof item.call.input.filePath === 'string' && item.call.input.filePath.trim()) ||
        '';
      const body = typeof item.call.input.content === 'string' ? item.call.input.content : '';
      if (!filePath) continue;
      const base = basename(filePath) || filePath;
      const lower = base.toLowerCase();
      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const det = body ? detectHtmlKind(body, base) : { kind: 'page' as const };
        put(`file:${base}`, {
          sessionId: session.id,
          cwd: session.cwd,
          kind: det.kind,
          title: body ? extractHtmlTitle(body, base) : base,
          createdAt: ts,
          content: body || undefined,
          filePath,
          language: 'html',
          ...(det.slideCount ? { slideCount: det.slideCount } : {}),
        });
      } else if (lower.endsWith('.svg')) {
        put(`file:${base}`, {
          sessionId: session.id,
          cwd: session.cwd,
          kind: 'diagram',
          title: base,
          createdAt: ts,
          content: body || undefined,
          filePath,
          language: 'svg',
        });
      } else if (lower.endsWith('.md') && /slide|deck|ppt|report|guide|doc|plan|spec/i.test(base)) {
        const slides = body ? body.split(/\r?\n---\r?\n/).filter((s) => s.trim().length > 0) : [];
        const isSlides = /slide|deck|ppt/i.test(base) || slides.length >= 3;
        put(`file:${base}`, {
          sessionId: session.id,
          cwd: session.cwd,
          kind: isSlides ? 'slides' : 'doc',
          title: base.replace(/\.md$/i, ''),
          createdAt: ts,
          content: body || undefined,
          filePath,
          language: 'markdown',
          ...(isSlides && slides.length >= 2 ? { slideCount: slides.length } : {}),
        });
      }
      continue;
    }

    if (item.kind !== 'message' || item.role !== 'assistant' || item.streaming) continue;
    const text = item.text;
    if (text.length < 160) continue;

    let matchedFence = false;
    const fenceRe = /```(html|htm|svg|slides|marp|markdown|md)\s*\n([\s\S]*?)```/gi;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = fenceRe.exec(text)) !== null) {
      idx += 1;
      const lang = m[1].toLowerCase();
      const code = m[2].trim();
      if (code.length < 100) continue;
      if (lang === 'html' || lang === 'htm') {
        matchedFence = true;
        const det = detectHtmlKind(code);
        put(`fence:html:${idx}`, {
          sessionId: session.id,
          cwd: session.cwd,
          kind: det.kind,
          title: extractHtmlTitle(code, session.name || 'HTML Page'),
          createdAt: ts,
          content: code,
          language: 'html',
          ...(det.slideCount ? { slideCount: det.slideCount } : {}),
        });
      } else if (lang === 'svg' && code.includes('<svg')) {
        matchedFence = true;
        put(`fence:svg:${idx}`, {
          sessionId: session.id,
          cwd: session.cwd,
          kind: 'diagram',
          title: extractSvgTitle(code, session.name || 'SVG Diagram'),
          createdAt: ts,
          content: code,
          language: 'svg',
        });
      } else if (lang === 'slides' || lang === 'marp' || lang === 'markdown' || lang === 'md') {
        const slides = code.split(/\r?\n---\r?\n/).filter((s) => s.trim().length > 0);
        if (lang === 'slides' || lang === 'marp' || slides.length >= 3) {
          matchedFence = true;
          const h1 = /^#\s+(.+)$/m.exec(code);
          put(`fence:slides:${idx}`, {
            sessionId: session.id,
            cwd: session.cwd,
            kind: 'slides',
            title: h1 ? cleanTitle(h1[1]) : session.name || 'Slides',
            createdAt: ts,
            content: code,
            language: 'markdown',
            slideCount: Math.max(1, slides.length),
          });
        }
      }
    }

    if (!matchedFence && text.length >= 700) {
      // Only treat the reply as a generated doc when it opens with an H1 title;
      // strip code fences so `# shell comments` never become titles.
      const prose = text.replace(/```[\s\S]*?(?:```|$)/g, '').trimStart();
      const firstLine = prose.split(/\r?\n/, 1)[0] ?? '';
      const h1 = /^#\s+([^\n]{3,68})$/.exec(firstLine);
      const h2Count = (prose.match(/^##\s+/gm) ?? []).length;
      if (h1 && h2Count >= 2) {
        const slides = text.split(/\r?\n---\r?\n/).filter((s) => s.trim().length > 0);
        const isSlides =
          slides.length >= 4 && /slide|ppt|幻灯片|演示/i.test(`${session.name}\n${h1[1]}`);
        put('doc:main', {
          sessionId: session.id,
          cwd: session.cwd,
          kind: isSlides ? 'slides' : 'doc',
          title: cleanTitle(h1[1]),
          createdAt: ts,
          content: text,
          language: 'markdown',
          ...(isSlides ? { slideCount: slides.length } : {}),
        });
      }
    }
  }

  return [...found.values()].slice(-4);
}
