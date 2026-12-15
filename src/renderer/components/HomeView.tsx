import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Folder, FolderPlus, Laptop, TriangleAlert } from 'lucide-react';
import { Dropdown } from './Dropdown';
import type { PiCommandInfo, WorkspaceFileEntry } from '@shared/types';
import type { Dict, Locale } from '../i18n';
import type { AppPrefs, DraftImage, ModelMenuState, RuntimeInfo } from '../ui-types';
import { basename } from '../utils';
import Composer from './Composer';
import type { ComposerHandle } from './Composer';
import SafineLogo from './SafineLogo';
import TokenActivity from './TokenActivity';
import type { WorkspaceEntry } from './Sidebar';

type HomeViewProps = {
  composerRef: RefObject<ComposerHandle | null>;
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
  prefs: AppPrefs;
  dict: Dict;
  locale: Locale;
  runtimeInfo: RuntimeInfo | null;
  onDraftChange(value: string): void;
  onAddImages(files: File[]): void;
  onPasteNativeClipboard(): void;
  onRemoveImage(id: string): void;
  onSelectCwd(cwd: string | null): void;
  onBrowseFolder(): void;
  onDismissWorkspace?(): void;
  onOpenModels(): void;
  onOpenRuntimeSettings(): void;
  onSelectModel(model: string, effort?: string): void;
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
  prefs,
  dict,
  locale,
  runtimeInfo,
  onDraftChange,
  onAddImages,
  onPasteNativeClipboard,
  onRemoveImage,
  onSelectCwd,
  onBrowseFolder,
  onDismissWorkspace,
  onOpenModels,
  onOpenRuntimeSettings,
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
  const scopeOptions = [
    { value: '', label: dict.thisComputer, icon: <Laptop size={15} /> },
    ...workspaces.map(ws => ({
      value: ws.cwd, label: ws.label, icon: <Folder size={15} />,
    })),
    ...(selectedCwd && !workspaces.some(ws => ws.cwd === selectedCwd)
      ? [{ value: selectedCwd, label: folder, icon: <Folder size={15} /> }]
      : []),
    { value: ':browse', label: dict.chooseAnotherFolder, icon: <FolderPlus size={15} /> },
  ];
  const selectedScope = scopeOptions.find(option => option.value === (selectedCwd || ''));
  const scopeLabel = selectedScope?.label ?? (selectedCwd ? folder : dict.thisComputer);
  const scopePicker = (
    <Dropdown className={`home-scope${selectedCwd ? ' is-project' : ''}`} label={dict.workingLocationLabel(scopeLabel)} minWidth={284}
      value={selectedCwd || ''}
      options={scopeOptions}
      onChange={value => value === ':browse' ? onBrowseFolder() : onSelectCwd(value || null)}
    />
  );
  const piMissing = runtimeInfo !== null && !runtimeInfo.piPath && !runtimeInfo.piVersion;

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
        <div className="home-center">
          <div className="home-overview">
            <h1 className="home-avatar-wrap">
              <SafineLogo className="home-avatar" alt={dict.appName} />
            </h1>
            <TokenActivity locale={locale} />
          </div>
        </div>
        <div className="home-dock">
          {piMissing ? (
            <div className="home-readiness" role="status">
              <TriangleAlert size={16} aria-hidden="true" />
              <div className="home-readiness-copy">
                <strong>{dict.piMissingTitle}</strong>
                <span>{dict.piMissingBody}</span>
              </div>
              <button type="button" className="home-readiness-action" onClick={onOpenRuntimeSettings}>
                {dict.openSettings}
              </button>
            </div>
          ) : null}
          <Composer
            ref={composerRef}
            variant="home-card"
            canMentionFiles={Boolean(selectedCwd)}
            scopeSlot={scopePicker}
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
