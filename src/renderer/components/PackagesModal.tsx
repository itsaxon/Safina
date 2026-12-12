import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderGit2,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { InstalledPackage, PiCatalogPackage } from '@shared/types';
import { getPi } from '../api';
import type { Dict } from '../i18n';
import { errorText } from '../utils';

type PackagesModalProps = {
  open: boolean;
  cwd?: string | null;
  dict: Dict;
  onClose(): void;
  onPackagesChanged?(): void;
};

type Tab = 'discover' | 'installed' | 'custom';
type TypeFilter = '' | 'extension' | 'skill' | 'theme' | 'prompt';
type SortMode = 'downloads' | 'recent' | 'name';

export default function PackagesModal({
  open,
  cwd,
  dict,
  onClose,
  onPackagesChanged,
}: PackagesModalProps) {
  const [tab, setTab] = useState<Tab>('discover');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('');
  const [sort, setSort] = useState<SortMode>('downloads');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [catalog, setCatalog] = useState<PiCatalogPackage[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [catalogFallback, setCatalogFallback] = useState(false);

  const [installed, setInstalled] = useState<InstalledPackage[]>([]);
  const [installedLoading, setInstalledLoading] = useState(false);
  const [installedError, setInstalledError] = useState<string | null>(null);
  const [installedRevision, setInstalledRevision] = useState(0);
  const [scopeLocal, setScopeLocal] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [updatingAll, setUpdatingAll] = useState(false);
  const [customSpec, setCustomSpec] = useState('');
  const [toast, setToast] = useState<{ level: 'ok' | 'err'; text: string } | null>(null);
  const local = scopeLocal && Boolean(cwd);
  const busy = updatingAll || busyKey !== null;
  const refreshInstalled = () => setInstalledRevision((n) => n + 1);

  useEffect(() => {
    if (!open) return;
    const api = getPi();
    if (!api.listInstalledPackages) {
      setInstalledError(dict.packagesLoadError);
      return;
    }
    let cancelled = false;
    setInstalledLoading(true);
    setInstalledError(null);
    void api.listInstalledPackages(cwd || undefined).then(
      (list) => { if (!cancelled) setInstalled(Array.isArray(list) ? list : []); },
      (error) => {
        if (cancelled) return;
        setInstalled([]);
        setInstalledError(errorText(error));
      },
    ).finally(() => { if (!cancelled) setInstalledLoading(false); });
    return () => { cancelled = true; };
  }, [open, cwd, installedRevision, dict.packagesLoadError]);

  useEffect(() => {
    if (!open || tab !== 'discover') return;
    const fetchCatalog = getPi().fetchPackageCatalog;
    if (!fetchCatalog) {
      setCatalogError(dict.packagesCatalogError);
      return;
    }
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    const timer = window.setTimeout(async () => {
      try {
        const result = await fetchCatalog({ query, type: typeFilter, sort, page });
        if (cancelled) return;
        setCatalog(result.items ?? []);
        setTotalPages(result.totalPages ?? 1);
        setCatalogFallback(result.source === 'npm');
      } catch (error) {
        if (!cancelled) setCatalogError(errorText(error));
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    }, query ? 260 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, tab, query, typeFilter, sort, page, catalogRevision, dict.packagesCatalogError]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // A global and a project install can have exactly the same package name.
  const scopedPackages = useMemo(
    () => installed.filter((item) => item.scope === (local ? 'project' : 'user')),
    [installed, local],
  );
  const installedNames = useMemo(() => {
    const map = new Map<string, InstalledPackage>();
    for (const item of scopedPackages) {
      if (!item.source.startsWith('npm:')) continue;
      map.set(item.name.toLowerCase(), item);
      map.set(item.source.toLowerCase(), item);
    }
    return map;
  }, [scopedPackages]);

  const handleInstall = async (source: string, key: string) => {
    const api = getPi();
    if (busy || !api.installPackage) return;
    setBusyKey(key);
    setToast(null);
    try {
      const res = await api.installPackage(source, {
        local,
        cwd: cwd || undefined,
      });
      if (res.ok) {
        setToast({ level: 'ok', text: dict.packageInstalled(source) });
        if (key === 'custom') setCustomSpec('');
        refreshInstalled();
        onPackagesChanged?.();
      } else {
        setToast({ level: 'err', text: [dict.packageInstallError(source), res.error].filter(Boolean).join('\n') });
      }
    } catch (error) {
      setToast({ level: 'err', text: errorText(error) });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemove = async (source: string, key: string) => {
    const api = getPi();
    if (busy || installedLoading || !api.removePackage) return;
    setBusyKey(key);
    setToast(null);
    try {
      const res = await api.removePackage(source, {
        local,
        cwd: cwd || undefined,
      });
      if (res.ok) {
        setToast({ level: 'ok', text: dict.packageRemoved(source) });
        refreshInstalled();
        onPackagesChanged?.();
      } else {
        setToast({ level: 'err', text: [dict.packageRemoveError(source), res.error].filter(Boolean).join('\n') });
      }
    } catch (error) {
      setToast({ level: 'err', text: errorText(error) });
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateAll = async () => {
    const api = getPi();
    if (busy || !api.updatePackages) return;
    setUpdatingAll(true);
    setToast(null);
    try {
      const res = await api.updatePackages();
      if (res.ok) {
        setToast({ level: 'ok', text: dict.packagesUpdated });
        refreshInstalled();
        onPackagesChanged?.();
      } else {
        setToast({ level: 'err', text: [dict.packagesUpdateError, res.error].filter(Boolean).join('\n') });
      }
    } catch (error) {
      setToast({ level: 'err', text: errorText(error) });
    } finally {
      setUpdatingAll(false);
    }
  };

  const openUrl = (url: string) => {
    void getPi().openExternal?.(url).catch((error) => setToast({ level: 'err', text: errorText(error) }));
  };

  if (!open) return null;

  const typeTabs: Array<{ value: TypeFilter; label: string }> = [
    { value: '', label: dict.packagesAllTypes },
    { value: 'extension', label: dict.packageTypes.extension },
    { value: 'skill', label: dict.packageTypes.skill },
    { value: 'theme', label: dict.packageTypes.theme },
    { value: 'prompt', label: dict.packageTypes.prompt },
  ];

  return (
    <div className="packages-view" aria-label={dict.packagesTitle}>
      <div className="modal modal-wide pkg-modal">
        <div className="modal-head">
          <div className="pkg-head-title">
            <Package size={16} />
            <div>
              <h2>{dict.packagesTitle}</h2>
              <p className="pkg-subtitle">{dict.packagesSubtitle}</p>
            </div>
          </div>
          <div className="pkg-head-actions">
            <button
              type="button"
              className="tb-btn"
              onClick={() => openUrl('https://pi.dev/packages')}
              title={dict.packagesOpenCatalog}
            >
              <ExternalLink size={12.5} />
              <span>pi.dev</span>
            </button>
            <button
              type="button"
              className="tb-btn"
              disabled={busy || !getPi().updatePackages}
              onClick={() => void handleUpdateAll()}
            >
              {updatingAll ? <Loader2 size={12.5} className="spin" /> : <RefreshCw size={12.5} />}
              <span>{updatingAll ? dict.packagesUpdating : dict.packagesUpdateAll}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title={dict.close}
              aria-label={dict.close}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="pkg-tabs-bar">
          <div className="pkg-tabs">
            <button
              type="button"
              className={`pkg-tab${tab === 'discover' ? ' active' : ''}`}
              onClick={() => setTab('discover')}
            >
              {dict.packagesDiscover}
            </button>
            <button
              type="button"
              className={`pkg-tab${tab === 'installed' ? ' active' : ''}`}
              onClick={() => setTab('installed')}
            >
              {dict.packagesInstalled}
              <span className="pkg-tab-badge">{installedError || installedLoading ? '—' : scopedPackages.length}</span>
            </button>
            <button
              type="button"
              className={`pkg-tab${tab === 'custom' ? ' active' : ''}`}
              onClick={() => setTab('custom')}
            >
              {dict.packagesCustom}
            </button>
          </div>

          <div className="pkg-scope-toggle" role="group" title={dict.packagesScope} aria-label={dict.packagesScope}>
            <button
              type="button"
              className={!local ? 'active' : ''}
              aria-pressed={!local}
              disabled={busy}
              onClick={() => setScopeLocal(false)}
            >
              {dict.packagesScopeUser}
            </button>
            <button
              type="button"
              className={local ? 'active' : ''}
              aria-pressed={local}
              title={cwd || dict.selectProject}
              disabled={busy || !cwd}
              onClick={() => setScopeLocal(true)}
            >
              {dict.packagesScopeProject}
            </button>
          </div>
        </div>

        {toast ? (
          <div role={toast.level === 'err' ? 'alert' : 'status'} className={`pkg-toast ${toast.level === 'err' ? 'is-err' : 'is-ok'}`}>
            <span>{toast.text}</span>
            <button type="button" className="icon-btn sm" onClick={() => setToast(null)} aria-label={dict.dismiss}>
              <X size={12} />
            </button>
          </div>
        ) : null}

        {tab === 'discover' ? (
          <>
            <div className="pkg-toolbar">
              <div className="pkg-search">
                <Search size={13.5} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={dict.packagesSearchPlaceholder}
                  spellCheck={false}
                />
                {query ? (
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label={dict.clearSearch}
                    onClick={() => {
                      setQuery('');
                      setPage(1);
                    }}
                  >
                    <X size={12} />
                  </button>
                ) : null}
              </div>

              <div className="pkg-filters">
                {typeTabs.map((t) => (
                  <button
                    key={t.value || 'all'}
                    type="button"
                    className={`pkg-chip${typeFilter === t.value ? ' active' : ''}`}
                    aria-pressed={typeFilter === t.value}
                    disabled={catalogFallback}
                    onClick={() => {
                      setTypeFilter(t.value);
                      setPage(1);
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <select
                className="pkg-sort"
                aria-label={dict.packagesSort}
                disabled={catalogFallback}
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as SortMode);
                  setPage(1);
                }}
              >
                <option value="downloads">{dict.packagesSortDownloads}</option>
                <option value="recent">{dict.packagesSortRecent}</option>
                <option value="name">{dict.packagesSortName}</option>
              </select>
            </div>

            {catalogFallback && !catalogLoading && !catalogError ? (
              <div className="pkg-toast" role="status">
                {dict.packagesFallback}
                <button type="button" className="tb-btn" onClick={() => setCatalogRevision((n) => n + 1)}>
                  {dict.retryLoad}
                </button>
              </div>
            ) : null}
            <div className="pkg-body" key={`${page}:${query}:${sort}:${typeFilter}`}>
              {catalogLoading ? (
                <div className="pkg-state">
                  <Loader2 size={18} className="spin" />
                  <span>{dict.packagesLoading}</span>
                </div>
              ) : catalogError ? (
                <div className="pkg-state is-err">
                  <span>{catalogError}</span>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => setCatalogRevision((n) => n + 1)}
                  >
                    {dict.retryLoad}
                  </button>
                </div>
              ) : catalog.length === 0 ? (
                <div className="pkg-state">{dict.packagesEmpty}</div>
              ) : (
                <div className="pkg-grid">
                  {catalog.map((pkg) => {
                    const existing =
                      installedNames.get(pkg.name.toLowerCase()) ??
                      installedNames.get(pkg.installSpec.toLowerCase());
                    const isBusy = busyKey === pkg.installSpec;
                    return (
                      <div className="pkg-card" key={pkg.name}>
                        <div className="pkg-card-top">
                          <div className="pkg-card-title-row">
                            <button
                              type="button"
                              className="pkg-card-name"
                              onClick={() => openUrl(pkg.catalogUrl)}
                              title={pkg.catalogUrl}
                            >
                              {pkg.name}
                            </button>
                            {existing ? (
                              <span className="pkg-installed-pill">
                                <Check size={10.5} />
                                {dict.packagesInstalledBadge}
                              </span>
                            ) : null}
                          </div>
                          <div className="pkg-card-meta">
                            {pkg.author ? <span>{pkg.author}</span> : null}
                            {pkg.downloadsLabel ? <span>{pkg.downloadsLabel}</span> : null}
                            {pkg.updatedLabel ? <span>{pkg.updatedLabel}</span> : null}
                          </div>
                        </div>

                        <p className="pkg-card-desc">{pkg.description || '—'}</p>

                        <div className="pkg-card-foot">
                          <div className="pkg-badges">
                            {pkg.types.slice(0, 3).map((t) => (
                              <span key={t} className={`pkg-type-badge type-${t}`}>
                                {dict.packageTypes[t]}
                              </span>
                            ))}
                          </div>

                          <div className="pkg-card-btns">
                            {pkg.repoUrl ? (
                              <button
                                type="button"
                                className="icon-btn sm"
                                onClick={() => openUrl(pkg.repoUrl!)}
                                title={pkg.repoUrl}
                              >
                                <FolderGit2 size={13} />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="icon-btn sm"
                              onClick={() => openUrl(pkg.npmUrl)}
                              title={pkg.npmUrl}
                            >
                              <ExternalLink size={12.5} />
                            </button>

                            {existing ? (
                              <button
                                type="button"
                                className="pkg-act-btn is-remove"
                                disabled={busy || installedLoading || !getPi().removePackage}
                                onClick={() => void handleRemove(existing.source, pkg.installSpec)}
                              >
                                {isBusy ? (
                                  <Loader2 size={12} className="spin" />
                                ) : (
                                  <Trash2 size={12} />
                                )}
                                <span>{isBusy ? dict.packagesRemoving : dict.packagesRemove}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="pkg-act-btn is-install"
                                disabled={busy || installedLoading || !getPi().installPackage}
                                onClick={() => void handleInstall(pkg.installSpec, pkg.installSpec)}
                              >
                                {isBusy ? (
                                  <Loader2 size={12} className="spin" />
                                ) : (
                                  <Download size={12} />
                                )}
                                <span>
                                  {isBusy ? dict.packagesInstalling : dict.packagesInstall}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {totalPages > 1 && !catalogError ? (
              <div className="pkg-pager">
                <button
                  type="button"
                  className="tb-btn"
                  disabled={page <= 1 || catalogLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={13} />
                  <span>{dict.packagesPrev}</span>
                </button>
                <span className="pkg-pager-info mono">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  className="tb-btn"
                  disabled={page >= totalPages || catalogLoading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <span>{dict.packagesNext}</span>
                  <ChevronRight size={13} />
                </button>
              </div>
            ) : null}
          </>
        ) : tab === 'installed' ? (
          <div className="pkg-body">
            {installedLoading ? (
              <div className="pkg-state">
                <Loader2 size={18} className="spin" />
              </div>
            ) : installedError ? (
              <div className="pkg-state is-err">
                <span>{installedError}</span>
                <button type="button" className="tb-btn" onClick={refreshInstalled}>{dict.retryLoad}</button>
              </div>
            ) : scopedPackages.length === 0 ? (
              <div className="pkg-state">{dict.packagesNoneInstalled}</div>
            ) : (
              <div className="pkg-installed-list">
                {scopedPackages.map((item) => {
                  const key = `${item.scope}:${item.source}`;
                  const isBusy = busyKey === key;
                  return (
                    <div className="pkg-installed-row" key={key}>
                      <div className="pkg-installed-info">
                        <div className="pkg-card-title-row">
                          <span className="pkg-card-name">{item.name}</span>
                          <span className="pkg-type-badge">
                            {item.scope === 'project' ? dict.packagesScopeProject : dict.packagesScopeUser}
                          </span>
                        </div>
                        <div className="pkg-installed-source mono">{item.source}</div>
                        {item.resolvedPath ? (
                          <div className="pkg-installed-path mono">{item.resolvedPath}</div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className="pkg-act-btn is-remove"
                        disabled={busy || !getPi().removePackage}
                        onClick={() => void handleRemove(item.source, key)}
                      >
                        {isBusy ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                        <span>{isBusy ? dict.packagesRemoving : dict.packagesRemove}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="pkg-body pkg-custom-pane">
            <p className="pkg-custom-hint">{dict.packagesCustomHint}</p>
            <div className="pkg-custom-form">
              <input
                type="text"
                value={customSpec}
                disabled={busy}
                onChange={(e) => setCustomSpec(e.target.value)}
                placeholder={dict.packagesCustomPlaceholder}
                spellCheck={false}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  if (e.key === 'Enter' && customSpec.trim() && !busy) {
                    e.preventDefault();
                    void handleInstall(customSpec.trim(), 'custom');
                  }
                }}
              />
              <button
                type="button"
                className="pkg-act-btn is-install"
                disabled={!customSpec.trim() || busy || !getPi().installPackage}
                onClick={() => void handleInstall(customSpec.trim(), 'custom')}
              >
                {busyKey === 'custom' ? (
                  <Loader2 size={13} className="spin" />
                ) : (
                  <Plus size={13} />
                )}
                <span>
                  {busyKey === 'custom' ? dict.packagesInstalling : dict.packagesInstall}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
