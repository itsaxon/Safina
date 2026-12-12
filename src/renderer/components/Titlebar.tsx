import { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  FolderOpen,
  GitBranch,
  Minimize2,
  PanelLeftOpen,
  SquarePen,
  PanelRight,
  Pencil,
  Pin,
  Trash2,
} from 'lucide-react';
import type { SessionMeta } from '@shared/types';
import type { Dict } from '../i18n';
import { basename } from '../utils';

type TitlebarProps = {
  session: SessionMeta | null;
  railOpen: boolean;
  rightSidebarOpen?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
  pinned?: boolean;
  dict: Dict;
  onReturnChat?(): void;
  pageTitle?: string;
  botTools?: React.ReactNode;
  onNewChat(): void;
  projectName?: string;
  onToggleRail(): void;
  onToggleRightSidebar?(): void;
  onGoBack?(): void;
  onGoForward?(): void;
  onRenameSession(id: string, name: string): void;
  onTogglePin?(): void;
  onClone?(): void;
  onCompact?(): void;
  onExport?(format: 'html' | 'markdown'): void;
  onOpenEditor?(cwd: string): void;
  onOpenExplorer?(cwd: string): void;
  onDeleteSession?(id: string): void;
};

const Titlebar = memo(function Titlebar({
  session,
  railOpen,
  rightSidebarOpen,
  canGoBack,
  canGoForward,
  pinned,
  dict,
  onReturnChat,
  pageTitle,
  botTools,
  onNewChat,
  projectName,
  onToggleRail,
  onToggleRightSidebar,
  onGoBack,
  onGoForward,
  onRenameSession,
  onTogglePin,
  onClone,
  onCompact,
  onExport,
  onOpenEditor,
  onOpenExplorer,
  onDeleteSession,
}: TitlebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [subOpen, setSubOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);
  const renameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRenaming(false);
    setMenuOpen(false);
    setSubOpen(false);
  }, [session?.id]);

  useEffect(() => {
    if (renaming) {
      window.requestAnimationFrame(() => {
        renameRef.current?.focus();
        renameRef.current?.select();
      });
    }
  }, [renaming]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
        setSubOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
        setSubOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);

  const folder = session ? basename(session.cwd) : '';
  const isGeneratingTitle = Boolean(session?.titleGenerating);

  const beginRename = () => {
    if (!session) return;
    setDraftName(session.titleGenerating ? '' : session.name || folder);
    setRenaming(true);
    setMenuOpen(false);
    setSubOpen(false);
  };

  const commitRename = () => {
    if (!session || !renaming) return;
    const trimmed = draftName.trim();
    setRenaming(false);
    if (trimmed && trimmed !== session.name) {
      onRenameSession(session.id, trimmed);
    }
  };

  const closeMenu = () => {
    setMenuOpen(false);
    setSubOpen(false);
  };

  return (
    <header className={`titlebar${session || onReturnChat || pageTitle ? '' : ' is-home'}`}>
      {!railOpen ? (
        <div className="tb-left-chrome tb-nodrag">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleRail}
            title={`${dict.showSidebar} (Ctrl+B)`}
            aria-label={dict.showSidebar}
          >
            <PanelLeftOpen size={15} />
          </button>
          <button type="button" className="icon-btn tb-new"
            title={`${projectName ? dict.newChatInProject + ' · ' + projectName : dict.newSession} (Ctrl+N)`}
            aria-label={projectName ? dict.newChatInProject : dict.newSession} onClick={onNewChat}>
            <SquarePen size={15} />
          </button>
          {onGoBack && onGoForward ? (
            <div className="nav-hist-btns">
              <button
                type="button"
                className="icon-btn sm"
                disabled={!canGoBack}
                onClick={onGoBack}
                title={dict.navBack}
                aria-label={dict.navBack}
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                className="icon-btn sm"
                disabled={!canGoForward}
                onClick={onGoForward}
                title={dict.navForward}
                aria-label={dict.navForward}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {session ? (
        <>
          <div className="tb-crumb">
            <div className="tb-title-wrap" ref={menuRef}>
              {renaming ? (
                <input
                  ref={renameRef}
                  type="text"
                  className="tb-rename-input tb-nodrag"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRename();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setRenaming(false);
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={`tb-title-btn tb-nodrag${isGeneratingTitle ? ' is-generating' : ''}`}
                  disabled={session.id.startsWith('optimistic-')}
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  title={session.cwd}
                >
                  <span className="tb-title">
                    {isGeneratingTitle ? dict.generatingTitle : session.name || folder}
                  </span>
                  <ChevronDown size={13} className={`tb-title-chev${menuOpen ? ' is-open' : ''}`} />
                </button>
              )}

              {menuOpen ? (
                <div className="menu tb-menu" role="menu">
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={beginRename}
                  >
                    <Pencil size={13} />
                    <span>{dict.renameSession}</span>
                  </button>
                  {onTogglePin ? (
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitem"
                      onClick={() => {
                        closeMenu();
                        onTogglePin();
                      }}
                    >
                      <Pin size={13} />
                      <span>{pinned ? dict.unpinItem : dict.pinItem}</span>
                    </button>
                  ) : null}
                  {onClone ? (
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitem"
                      disabled={session.status === 'running'}
                      onClick={() => {
                        closeMenu();
                        onClone();
                      }}
                    >
                      <GitBranch size={13} />
                      <span>{dict.branchClone}</span>
                    </button>
                  ) : null}
                  {onCompact ? (
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitem"
                      disabled={session.status === 'running'}
                      onClick={() => {
                        closeMenu();
                        onCompact();
                      }}
                    >
                      <Minimize2 size={13} />
                      <span>{dict.compactContext}</span>
                    </button>
                  ) : null}
                  {onExport ? (
                    <>
                      <button
                        type="button"
                        className="menu-item"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          onExport('html');
                        }}
                      >
                        <Download size={13} />
                        <span>{dict.exportHtml}</span>
                      </button>
                      <button
                        type="button"
                        className="menu-item"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          onExport('markdown');
                        }}
                      >
                        <Download size={13} />
                        <span>{dict.exportMarkdown}</span>
                      </button>
                    </>
                  ) : null}
                  {session.cwd && (onOpenEditor || onOpenExplorer) ? (
                    <div
                      className="tb-sub-wrap"
                      onMouseEnter={() => setSubOpen(true)}
                      onMouseLeave={() => setSubOpen(false)}
                    >
                      <button
                        type="button"
                        className="menu-item"
                        role="menuitem"
                        aria-expanded={subOpen}
                        onClick={() => setSubOpen(true)}
                      >
                        <FolderOpen size={13} />
                        <span>{dict.openWith}</span>
                        <ChevronRight size={12} className="tb-sub-chev" />
                      </button>
                      {subOpen ? (
                        <div className="menu tb-submenu" role="menu">
                          {onOpenEditor ? (
                            <button
                              type="button"
                              className="menu-item"
                              role="menuitem"
                              onClick={() => {
                                closeMenu();
                                onOpenEditor(session.cwd);
                              }}
                            >
                              <Code2 size={13} />
                              <span>{dict.openInEditor}</span>
                            </button>
                          ) : null}
                          {onOpenExplorer ? (
                            <button
                              type="button"
                              className="menu-item"
                              role="menuitem"
                              onClick={() => {
                                closeMenu();
                                onOpenExplorer(session.cwd);
                              }}
                            >
                              <FolderOpen size={13} />
                              <span>{dict.openInExplorer}</span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {onDeleteSession ? (
                    <>
                      <div className="menu-sep" />
                      <button
                        type="button"
                        className="menu-item danger"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          onDeleteSession(session.id);
                        }}
                      >
                        <Trash2 size={13} />
                        <span>{dict.deleteSession}</span>
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
            {session.gitBranch ? (
              <span className="tb-branch" title={session.gitBranch}>
                <GitBranch size={11} />
                <span>{session.gitBranch}</span>
              </span>
            ) : null}
          </div>

          <span className="tb-sp" />

          <div className="tb-acts">
            {botTools}
            {onToggleRightSidebar ? (
              <button
                type="button"
                className={`icon-btn tb-nodrag${rightSidebarOpen ? ' active' : ''}`}
                onClick={onToggleRightSidebar}
                title={dict.toggleRightSidebar}
                aria-label={dict.toggleRightSidebar}
                aria-pressed={Boolean(rightSidebarOpen)}
              >
                <PanelRight size={15} />
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          {pageTitle && <span className="tb-page-title">{pageTitle}</span>}
          {onReturnChat && (
            <button className="tb-return tb-nodrag" type="button" onClick={onReturnChat}>
              <ChevronLeft size={15} />{dict.returnChat}
            </button>
          )}
          <span className="tb-sp" />
          <div className="tb-acts tb-home-acts">
            {botTools}
            {onToggleRightSidebar ? (
              <button
                type="button"
                className={`icon-btn tb-nodrag${rightSidebarOpen ? ' active' : ''}`}
                onClick={onToggleRightSidebar}
                title={dict.toggleRightSidebar}
                aria-label={dict.toggleRightSidebar}
                aria-pressed={Boolean(rightSidebarOpen)}
              >
                <PanelRight size={15} />
              </button>
            ) : null}
          </div>
        </>
      )}
    </header>
  );
});

export default Titlebar;
