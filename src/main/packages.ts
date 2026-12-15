import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import type {
  InstalledPackage,
  PackageActionResult,
  PackageCatalogQuery,
  PackageCatalogResult,
  PackageResourceType,
  PiCatalogPackage,
} from '../shared/types';
import { runPiCli } from './pi-rpc';
import { defaultWorkspaceDir } from './default-workspace';

const CATALOG_BASE_URL = 'https://pi.dev/packages';
const CATALOG_CACHE_TTL_MS = 5 * 60_000;
const USER_AGENT = `Safina/${app.getVersion()}`;

type CacheEntry = {
  at: number;
  result: PackageCatalogResult;
};

const catalogCache = new Map<string, CacheEntry>();

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function normalizeTypes(raw: string, badgeHtml: string): PackageResourceType[] {
  const found = new Set<PackageResourceType>();
  const valid = new Set<PackageResourceType>(['extension', 'skill', 'theme', 'prompt', 'package']);
  for (const part of raw.split(/[\s,]+/)) {
    const clean = part.trim().toLowerCase() as PackageResourceType;
    if (valid.has(clean)) found.add(clean);
  }
  const badgeRe = /data-type="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = badgeRe.exec(badgeHtml)) !== null) {
    const clean = match[1].trim().toLowerCase() as PackageResourceType;
    if (valid.has(clean)) found.add(clean);
  }
  if (found.size === 0) found.add('package');
  return [...found];
}

function parseAttr(tag: string, name: string): string {
  const re = new RegExp(`${name}="([^"]*)"`);
  const match = re.exec(tag);
  return match ? decodeHtmlEntities(match[1]) : '';
}

function formatDownloads(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0/mo';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M/mo`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 10_000 ? 0 : 1)}K/mo`;
  return `${count}/mo`;
}

function parsePiDevPackagesHtml(html: string, requestedPage: number): PackageCatalogResult {
  const items: PiCatalogPackage[] = [];
  const cardRe = /<article\b([^>]*data-package-card="true"[^>]*)>([\s\S]*?)<\/article>/g;
  let match: RegExpExecArray | null;

  while ((match = cardRe.exec(html)) !== null) {
    const attrs = match[1];
    const body = match[2];

    const name = parseAttr(attrs, 'data-package-name');
    if (!name) continue;

    const downloads = Number(parseAttr(attrs, 'data-package-downloads')) || 0;
    const rawTypes = parseAttr(attrs, 'data-package-types');

    const descMatch = /<p class="packages-desc">([\s\S]*?)<\/p>/.exec(body);
    const description = descMatch ? stripTags(descMatch[1]) : '';

    const metaMatch = /<div class="packages-meta">([\s\S]*?)<\/div>/.exec(body);
    const metaSpans: string[] = [];
    if (metaMatch) {
      const spanRe = /<span>([\s\S]*?)<\/span>/g;
      let sm: RegExpExecArray | null;
      while ((sm = spanRe.exec(metaMatch[1])) !== null) {
        metaSpans.push(stripTags(sm[1]));
      }
    }
    const author = metaSpans[0] || '';
    const downloadsLabel = metaSpans[1] || formatDownloads(downloads);
    const updatedLabel = metaSpans[2] || '';

    const badgesMatch = /<div class="packages-badges">([\s\S]*?)<\/div>/.exec(body);
    const types = normalizeTypes(rawTypes, badgesMatch ? badgesMatch[1] : '');

    const linksMatch = /<div class="packages-links"[\s\S]*?>([\s\S]*?)<\/div>/.exec(body);
    const linksHtml = linksMatch ? linksMatch[1] : body;
    const npmMatch = /href="(https:\/\/www\.npmjs\.com\/package\/[^"]+)"/.exec(linksHtml);
    const repoMatch =
      /href="(https:\/\/(?:github\.com|gitlab\.com|codeberg\.org)\/(?!earendil-works\/pi\/issues)[^"]+)"/.exec(
        linksHtml,
      );

    items.push({
      name,
      description,
      author,
      downloads,
      downloadsLabel,
      updatedLabel,
      types,
      npmUrl: npmMatch ? decodeHtmlEntities(npmMatch[1]) : `https://www.npmjs.com/package/${encodeURIComponent(name)}`,
      repoUrl: repoMatch ? decodeHtmlEntities(repoMatch[1]) : undefined,
      catalogUrl: `${CATALOG_BASE_URL}/${encodeURIComponent(name)}`,
      installSpec: `npm:${name}`,
    });
  }

  let totalPages = requestedPage;
  const pageLinkRe = /class="pagination-page[^"]*"[^>]*>(\d+)<\//g;
  let pm: RegExpExecArray | null;
  while ((pm = pageLinkRe.exec(html)) !== null) {
    const n = Number(pm[1]);
    if (Number.isFinite(n) && n > totalPages) totalPages = n;
  }

  return {
    items,
    page: requestedPage,
    totalPages: Math.max(1, totalPages),
    source: 'pi.dev',
  };
}

async function fetchFromNpmFallback(query: PackageCatalogQuery): Promise<PackageCatalogResult> {
  const page = Math.max(1, query.page ?? 1);
  const size = 24;
  const from = (page - 1) * size;
  const search = query.query?.trim()
    ? `keywords:pi-package ${query.query.trim()}`
    : 'keywords:pi-package';
  const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(search)}&size=${size}&from=${from}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`npm registry returned HTTP ${res.status}`);
  const data = (await res.json()) as {
    total?: number;
    objects?: Array<{
      package?: {
        name?: string;
        description?: string;
        publisher?: { username?: string };
        author?: { name?: string };
        date?: string;
        links?: { npm?: string; repository?: string };
      };
    }>;
  };
  const items: PiCatalogPackage[] = (data.objects ?? [])
    .map((entry) => entry.package)
    .filter((pkg): pkg is NonNullable<typeof pkg> => Boolean(pkg?.name))
    .map((pkg) => ({
      name: pkg.name!,
      description: pkg.description ?? '',
      author: pkg.publisher?.username || pkg.author?.name || '',
      downloads: 0,
      downloadsLabel: '',
      updatedLabel: pkg.date ? pkg.date.slice(0, 10) : '',
      types: ['package'] as PackageResourceType[],
      npmUrl: pkg.links?.npm || `https://www.npmjs.com/package/${encodeURIComponent(pkg.name!)}`,
      repoUrl: pkg.links?.repository,
      catalogUrl: `${CATALOG_BASE_URL}/${encodeURIComponent(pkg.name!)}`,
      installSpec: `npm:${pkg.name!}`,
    }));
  const totalPages = Math.max(1, Math.ceil((data.total ?? items.length) / size));
  return { items, page, totalPages, source: 'npm' };
}

export async function fetchPackageCatalog(
  query: PackageCatalogQuery = {},
): Promise<PackageCatalogResult> {
  const page = Math.max(1, query.page ?? 1);
  const name = query.query?.trim() ?? '';
  const type = query.type ?? '';
  const sort = query.sort ?? 'downloads';
  const cacheKey = `${name}|${type}|${sort}|${page}`;
  const cached = catalogCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CATALOG_CACHE_TTL_MS) {
    return cached.result;
  }

  const params = new URLSearchParams();
  if (name) params.set('name', name);
  if (type) params.set('type', type);
  if (sort) params.set('sort', sort);
  if (page > 1) params.set('page', String(page));
  const url = params.toString() ? `${CATALOG_BASE_URL}?${params.toString()}` : CATALOG_BASE_URL;

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`pi.dev returned HTTP ${res.status}`);
    const html = await res.text();
    const result = parsePiDevPackagesHtml(html, page);
    catalogCache.set(cacheKey, { at: Date.now(), result });
    return result;
  } catch {
    const fallback = await fetchFromNpmFallback(query);
    catalogCache.set(cacheKey, { at: Date.now(), result: fallback });
    return fallback;
  }
}

function packageDisplayName(source: string): string {
  const trimmed = source.trim();
  if (trimmed.startsWith('npm:')) {
    const withoutPrefix = trimmed.slice(4);
    // Strip trailing @version while preserving scoped @org/pkg
    const atIdx = withoutPrefix.lastIndexOf('@');
    if (atIdx > 0) return withoutPrefix.slice(0, atIdx);
    return withoutPrefix;
  }
  if (trimmed.startsWith('git:') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const clean = trimmed.replace(/^git:/, '').replace(/\.git$/, '').replace(/@[^/]+$/, '');
    const parts = clean.split('/').filter(Boolean);
    return parts[parts.length - 1] || trimmed;
  }
  return path.basename(trimmed) || trimmed;
}

function readSettingsPackages(filePath: string, scope: 'user' | 'project'): InstalledPackage[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { packages?: unknown };
    if (!Array.isArray(parsed.packages)) return [];
    const out: InstalledPackage[] = [];
    for (const entry of parsed.packages) {
      const source =
        typeof entry === 'string'
          ? entry.trim()
          : entry && typeof entry === 'object' && typeof (entry as { source?: unknown }).source === 'string'
            ? (entry as { source: string }).source.trim()
            : '';
      if (!source) continue;
      out.push({ source, name: packageDisplayName(source), scope });
    }
    return out;
  } catch {
    return [];
  }
}

function parsePiListOutput(stdout: string): InstalledPackage[] {
  const items: InstalledPackage[] = [];
  let scope: 'user' | 'project' = 'user';
  const lines = stdout.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^user packages:/i.test(trimmed)) {
      scope = 'user';
      continue;
    }
    if (/^project packages:/i.test(trimmed)) {
      scope = 'project';
      continue;
    }
    if (/^no packages/i.test(trimmed)) continue;

    const indent = rawLine.length - rawLine.trimStart().length;
    if (indent >= 4 && items.length > 0 && !items[items.length - 1].resolvedPath) {
      items[items.length - 1].resolvedPath = trimmed;
      continue;
    }
    if (indent >= 2) {
      items.push({
        source: trimmed,
        name: packageDisplayName(trimmed),
        scope,
      });
    }
  }
  return items;
}

export async function listInstalledPackages(cwd?: string): Promise<InstalledPackage[]> {
  const home = process.env.USERPROFILE || os.homedir();
  const userSettings = path.join(home, '.pi', 'agent', 'settings.json');
  const fromSettings = [
    ...readSettingsPackages(userSettings, 'user'),
    ...(cwd ? readSettingsPackages(path.join(cwd, '.pi', 'settings.json'), 'project') : []),
  ];

  try {
    const { stdout } = await runPiCli(['list'], { cwd: cwd || defaultWorkspaceDir(), timeoutMs: 15_000 });
    const parsed = parsePiListOutput(stdout);
    if (parsed.length > 0) return parsed;
  } catch {
    /* fallback to settings.json */
  }
  return fromSettings;
}

export async function installPackage(
  source: string,
  options?: { local?: boolean; cwd?: string },
): Promise<PackageActionResult> {
  const spec = source.trim();
  if (!spec) return { ok: false, output: '', error: 'Package source cannot be empty' };
  const args = ['install', spec, ...(options?.local ? ['-l'] : [])];
  try {
    const { stdout, stderr } = await runPiCli(args, {
      cwd: options?.cwd || defaultWorkspaceDir(),
      timeoutMs: 180_000,
    });
    return { ok: true, output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n') };
  } catch (error) {
    return {
      ok: false,
      output: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function removePackage(
  source: string,
  options?: { local?: boolean; cwd?: string },
): Promise<PackageActionResult> {
  const spec = source.trim();
  if (!spec) return { ok: false, output: '', error: 'Package source cannot be empty' };
  const args = ['remove', spec, ...(options?.local ? ['-l'] : [])];
  try {
    const { stdout, stderr } = await runPiCli(args, {
      cwd: options?.cwd || defaultWorkspaceDir(),
      timeoutMs: 90_000,
    });
    return { ok: true, output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n') };
  } catch (error) {
    return {
      ok: false,
      output: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function updatePackages(): Promise<PackageActionResult> {
  try {
    const { stdout, stderr } = await runPiCli(['update', '--extensions'], {
      timeoutMs: 180_000,
    });
    return { ok: true, output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n') };
  } catch (error) {
    return {
      ok: false,
      output: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
