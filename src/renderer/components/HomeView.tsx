import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Check, ChevronDown, Folder, FolderPlus, Laptop, Columns3, CalendarClock, Images } from 'lucide-react';
import type { PiCommandInfo, ThemeAppearance, WorkspaceFileEntry } from '@shared/types';
import type { Dict } from '../i18n';
import type { AppPrefs, DraftImage, ModelMenuState, StudioPage } from '../ui-types';
import { basename } from '../utils';
import Composer from './Composer';
import type { ComposerHandle } from './Composer';
import LightRays from './reactbits/LightRays';
import Threads from './reactbits/Threads';
import SafinaLogo from './SafinaLogo';
import type { WorkspaceEntry } from './Sidebar';

type HomeViewProps = {
  mentionBot?: boolean;
  composerRef: RefObject<ComposerHandle>;
  draft: string;
  images: DraftImage[];
  selectedCwd: string | null;
  workspaces: WorkspaceEntry[];
  modelValue?: string;
  modelState?: ModelMenuState;
  thinkingValue?: string;
  thinkingLevels: string[];
  commands?: PiCommandInfo[];
  workspaceFiles?: WorkspaceFileEntry[];
  theme: ThemeAppearance;
  prefs: AppPrefs;
  dict: Dict;
  onDraftChange(value: string): void;
  onAddImages(files: File[]): void;
  onPasteNativeClipboard(): void;
  onRemoveImage(id: string): void;
  onSelectCwd(cwd: string | null): void;
  onBrowseFolder(): void;
  onOpenModels(): void;
  onSelectModel(model: string): void;
  onSelectThinking(level: string): void;
  onRequestFiles?(): void;
  onRequestCommands?(): void;
  onStudioCommand?(name: string): void;
  onOpenPage(page: StudioPage): void;
  onSubmit(text: string): void;
};

export default function HomeView({
  composerRef,
  mentionBot,
  draft,
  images,
  selectedCwd,
  workspaces,
  modelValue,
  modelState,
  thinkingValue,
  thinkingLevels,
  commands,
  workspaceFiles,
  theme,
  prefs,
  dict,
  onDraftChange,
  onAddImages,
  onPasteNativeClipboard,
  onRemoveImage,
  onSelectCwd,
  onBrowseFolder,
  onOpenModels,
  onSelectModel,
  onSelectThinking,
  onRequestFiles,
  onRequestCommands,
  onStudioCommand,
  onSubmit,
  onOpenPage,
}: HomeViewProps) {
  const [projMenuOpen, setProjMenuOpen] = useState(false);
  const projMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!projMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (
        projMenuRef.current &&
        event.target instanceof Node &&
        !projMenuRef.current.contains(event.target)
      ) {
        setProjMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setProjMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [projMenuOpen]);

  const folder = selectedCwd ? basename(selectedCwd) : '';
  const placeholder = folder
    ? dict.homePlaceholderWithFolder(folder)
    : dict.homePlaceholderNoFolder;

  const isLight = theme === 'light';

  return (
    <div className="home">
      {prefs.homeHeroFx ? (
        <div className="home-hero-fx" aria-hidden="true">
          <div className="home-hero-rays">
            <LightRays
              raysOrigin="top-center"
              lightMode={isLight}
              raysColor={isLight ? '#6366f1' : '#a5b4fc'}
              raysSpeed={0.55}
              lightSpread={1.15}
              rayLength={1.35}
              rayDensity={1.0}
              fadeDistance={1.05}
              saturation={isLight ? 0.65 : 0.7}
              intensity={isLight ? 0.55 : 0.85}
              glow={isLight ? 0.45 : 0.75}
              haze={isLight ? 0.28 : 0.4}
              followMouse
              mouseInfluence={0.14}
              opacity={isLight ? 0.48 : 0.42}
              maxDevicePixelRatio={1.5}
            />
          </div>
          <div className="home-hero-threads">
            <Threads
              color={isLight ? '#334155' : '#94a3b8'}
              accentColor={isLight ? '#6366f1' : '#e2e8f0'}
              lineCount={26}
              amplitude={0.85}
              distance={0.24}
              thickness={1.15}
              softness={0.5}
              speed={0.42}
              waves={1.05}
              parting={0.75}
              taper={0.92}
              brightness={isLight ? 0.95 : 1.15}
              fade={0.4}
              opacity={isLight ? 0.46 : 0.58}
              enableMouseInteraction
            />
          </div>
        </div>
      ) : null}

      <div className="home-center">
        <h1 className="home-avatar-wrap">
          <SafinaLogo className="home-avatar" alt={dict.appName} />
        </h1>
        <div className="home-dock">
          <div className="home-scope-shelf" ref={projMenuRef}>
            <button
              type="button"
              className={`home-scope-tab${!selectedCwd ? ' active' : ''}`}
              onClick={() => {
                setProjMenuOpen(false);
                onSelectCwd(null);
              }}
              aria-pressed={!selectedCwd}
            >
              <Laptop size={14} />
              <span>{dict.thisComputer}</span>
            </button>

            <div className="home-proj-pick-wrap">
              <button
                type="button"
                className={`home-scope-tab${selectedCwd ? ' active' : ''}${projMenuOpen ? ' is-open' : ''}`}
                onClick={() => {
                  if (workspaces.length === 0) {
                    onBrowseFolder();
                  } else {
                    setProjMenuOpen((v) => !v);
                  }
                }}
                aria-haspopup={workspaces.length > 0 ? 'menu' : undefined}
                aria-expanded={projMenuOpen}
                title={selectedCwd || dict.selectProject}
              >
                <Folder size={14} />
                <span className="home-scope-tab-label">{folder || dict.selectProject}</span>
                {workspaces.length > 0 ? <ChevronDown size={12.5} className="home-scope-chev" /> : null}
              </button>

              {projMenuOpen ? (
                <div className="menu home-proj-menu" role="menu">
                  <div className="menu-heading">{dict.sectionProjects}</div>
                  {workspaces.map((ws) => {
                    const active = selectedCwd === ws.cwd;
                    return (
                      <button
                        key={ws.key}
                        type="button"
                        className={`menu-item${active ? ' active' : ''}`}
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onSelectCwd(ws.cwd);
                          setProjMenuOpen(false);
                        }}
                        title={ws.cwd}
                      >
                        <Folder size={13} />
                        <span className="menu-item-text">
                          <span className="menu-item-label">{ws.label}</span>
                          <span className="menu-item-sub mono">{ws.cwd}</span>
                        </span>
                        {active ? <Check size={13} /> : null}
                      </button>
                    );
                  })}
                  <div className="menu-sep" />
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      setProjMenuOpen(false);
                      onBrowseFolder();
                    }}
                  >
                    <FolderPlus size={13} />
                    <span>{dict.chooseAnotherFolder}</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <Composer
            mentionBot={mentionBot}
            ref={composerRef}
            variant="home-card"
            value={draft}
            images={images}
            onChange={onDraftChange}
            onAddImages={onAddImages}
            onPasteNativeClipboard={onPasteNativeClipboard}
            onRemoveImage={onRemoveImage}
            onSend={onSubmit}
            placeholder={placeholder}
            dict={dict}
            showModelPicker
            modelValue={modelValue}
            modelState={modelState}
            onOpenModels={onOpenModels}
            onSelectModel={onSelectModel}
            thinkingValue={thinkingValue}
            thinkingLevels={thinkingLevels}
            onSelectThinking={onSelectThinking}
            commands={commands}
            workspaceFiles={workspaceFiles}
            selectedCwd={selectedCwd}
            workspaces={workspaces}
            onSelectCwd={(cwd) => onSelectCwd(cwd)}
            onBrowseFolder={onBrowseFolder}
            theme={theme}
            rimGlowEnabled={prefs.composerRimGlow}
            rimSpeed={prefs.rimSpeed}
            sendKeyMode={prefs.sendKey}
            runningSubmitMode={prefs.runningSubmit}
            onRequestFiles={onRequestFiles}
            onRequestCommands={onRequestCommands}
            onStudioCommand={onStudioCommand}
          />
          <div className="home-shortcuts">
            <button type="button" onClick={() => onOpenPage('board')}><Columns3 size={15} />{dict.taskBoard}</button>
            <button type="button" onClick={() => onOpenPage('schedule')}><CalendarClock size={15} />{dict.schedules}</button>
            <button type="button" onClick={() => onOpenPage('media')}><Images size={15} />{dict.mediaStudio}</button>
          </div>
        </div>
      </div>

    </div>
  );
}
