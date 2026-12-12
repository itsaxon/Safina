import type { ThemeAppearance } from '@shared/types';
import { createHighlighterCore } from 'shiki/core';
import type { HighlighterCore, LanguageInput } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

const DARK_THEME = 'github-dark-default';
const LIGHT_THEME = 'github-light-default';

const LANG_LOADERS: Record<string, () => LanguageInput> = {
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  jsx: () => import('@shikijs/langs/jsx'),
  json: () => import('@shikijs/langs/json'),
  jsonc: () => import('@shikijs/langs/jsonc'),
  bash: () => import('@shikijs/langs/bash'),
  powershell: () => import('@shikijs/langs/powershell'),
  python: () => import('@shikijs/langs/python'),
  rust: () => import('@shikijs/langs/rust'),
  go: () => import('@shikijs/langs/go'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  java: () => import('@shikijs/langs/java'),
  sql: () => import('@shikijs/langs/sql'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  scss: () => import('@shikijs/langs/scss'),
  yaml: () => import('@shikijs/langs/yaml'),
  toml: () => import('@shikijs/langs/toml'),
  markdown: () => import('@shikijs/langs/markdown'),
  diff: () => import('@shikijs/langs/diff'),
  docker: () => import('@shikijs/langs/docker'),
  xml: () => import('@shikijs/langs/xml'),
};

const LANG_ALIASES: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  shellscript: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  pwsh: 'powershell',
  yml: 'yaml',
  md: 'markdown',
  rs: 'rust',
  cs: 'csharp',
  'c++': 'cpp',
  'c#': 'csharp',
  dockerfile: 'docker',
  txt: 'text',
  plaintext: 'text',
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();
const failedLangs = new Set<string>();

const MAX_HIGHLIGHT_CACHE = 180;
const MAX_HIGHLIGHT_CHARS = 50_000;
const highlightCache = new Map<string, string>();

function readHighlightCache(key: string): string | null {
  const hit = highlightCache.get(key);
  if (hit === undefined) return null;
  // Refresh LRU recency
  highlightCache.delete(key);
  highlightCache.set(key, hit);
  return hit;
}

function writeHighlightCache(key: string, html: string): void {
  highlightCache.delete(key);
  highlightCache.set(key, html);
  while (highlightCache.size > MAX_HIGHLIGHT_CACHE) {
    const oldest = highlightCache.keys().next().value;
    if (!oldest) break;
    highlightCache.delete(oldest);
  }
}

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [
        import('@shikijs/themes/github-dark-default'),
        import('@shikijs/themes/github-light-default'),
      ],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    });
  }
  return highlighterPromise;
}

export function normalizeLang(raw: string | undefined): string {
  if (!raw) return 'text';
  const cleaned = raw.trim().toLowerCase().replace(/^language-/, '');
  return LANG_ALIASES[cleaned] ?? (cleaned || 'text');
}

export async function highlightCode(
  code: string,
  rawLang: string | undefined,
  theme: ThemeAppearance,
): Promise<string | null> {
  if (code.length > MAX_HIGHLIGHT_CHARS) return null;
  const lang = normalizeLang(rawLang);
  const loader = LANG_LOADERS[lang];
  if (!loader || failedLangs.has(lang)) return null;

  const cacheKey = `${theme}:${lang}:${code.length}:${code}`;
  const cached = readHighlightCache(cacheKey);
  if (cached !== null) return cached;

  try {
    const highlighter = await getHighlighter();
    if (!loadedLangs.has(lang)) {
      try {
        await highlighter.loadLanguage(loader());
        loadedLangs.add(lang);
      } catch {
        failedLangs.add(lang);
        return null;
      }
    }
    const html = highlighter.codeToHtml(code, {
      lang,
      theme: theme === 'dark' ? DARK_THEME : LIGHT_THEME,
    });
    writeHighlightCache(cacheKey, html);
    return html;
  } catch {
    return null;
  }
}
