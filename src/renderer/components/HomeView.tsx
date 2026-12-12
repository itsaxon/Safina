import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Folder, FolderPlus, Laptop } from 'lucide-react';
import { Dropdown } from './Dropdown';
import type { PiCommandInfo, ThemeAppearance, WorkspaceFileEntry } from '@shared/types';
import type { Dict } from '../i18n';
import type { AppPrefs, DraftImage, ModelMenuState } from '../ui-types';
import { basename } from '../utils';
import Composer from './Composer';
import type { ComposerHandle } from './Composer';
import LightRays from './reactbits/LightRays';
import Threads from './reactbits/Threads';
import { HomeMark } from './HomeMark';
import type { WorkspaceEntry } from './Sidebar';

type HomeViewProps = {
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
  onDismissWorkspace?(): void;
  onOpenModels(): void;
  onSelectModel(model: string): void;
  onSelectThinking(level: string): void;
  onRequestFiles?(): void;
  onRequestCommands?(): void;
  onStudioCommand?(name: string): void;
  onSubmit(text: string): void;
};

export default function HomeView({
  composerRef,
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
  onDismissWorkspace,
  onOpenModels,
  onSelectModel,
  onSelectThinking,
  onRequestFiles,
  onRequestCommands,
  onStudioCommand,
  onSubmit,
}: HomeViewProps) {
  const folder = selectedCwd ? basename(selectedCwd) : '';
  const placeholder = folder
    ? dict.homePlaceholderWithFolder(folder)
    : dict.homePlaceholderNoFolder;

  const isLight = theme === 'light';
  const home = useRef<HTMLDivElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);

  // A narrow or expanded workbench covers the composer. Keep the draft mounted,
  // but prevent typing and submission underneath it, even after a resize.
  useLayoutEffect(() => {
    const surface = home.current;
    const backdrop = dismiss.current;
    if (!surface || !backdrop) return;
    const sync = () => { surface.inert = backdrop.clientWidth > 0; };
    const observer = new ResizeObserver(sync);
    observer.observe(backdrop);
    sync();
    return () => {
      observer.disconnect();
      surface.inert = false;
    };
  }, [onDismissWorkspace]);

  return (
    <>
      <div className="home" ref={home}>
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
          <HomeMark name={dict.appName} />
        </div>
        <div className="home-dock">
          <div className="home-toolbar">
            <Dropdown className="home-scope" label={dict.selectProject} minWidth={284}
              value={selectedCwd || ''}
              options={[
                { value: '', label: dict.thisComputer, icon: <Laptop size={15} /> },
                ...workspaces.map(ws => ({
                  value: ws.cwd, label: ws.label, detail: ws.cwd, title: ws.cwd, icon: <Folder size={15} />,
                })),
                ...(selectedCwd && !workspaces.some(ws => ws.cwd === selectedCwd)
                  ? [{ value: selectedCwd, label: folder, detail: selectedCwd, icon: <Folder size={15} /> }]
                  : []),
                { value: ':browse', label: dict.chooseAnotherFolder, icon: <FolderPlus size={15} /> },
              ]}
              onChange={value => value === ':browse' ? onBrowseFolder() : onSelectCwd(value || null)}
            />
          </div>
          <Composer
            ref={composerRef}
            variant="home-card"
            canMentionFiles={Boolean(selectedCwd)}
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
            rimGlowEnabled={prefs.composerRimGlow}
            rimSpeed={prefs.rimSpeed}
            sendKeyMode={prefs.sendKey}
            runningSubmitMode={prefs.runningSubmit}
            onRequestFiles={onRequestFiles}
            onRequestCommands={onRequestCommands}
            onStudioCommand={onStudioCommand}
          />
        </div>
      </div>
      {onDismissWorkspace && (
        <button type="button" className="home-dismiss-workspace" ref={dismiss}
          tabIndex={-1} aria-label={dict.toggleRightSidebar} onClick={onDismissWorkspace} />
      )}
    </>
  );
}
