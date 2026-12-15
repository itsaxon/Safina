import os from 'node:os';
import path from 'node:path';

/** Date folders are local calendar days, matching how the sidebar labels time. */
export const DATE_FOLDER_NAME = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The default workspace is the user's Documents folder on both macOS and
 * Windows. SAFINA_DEFAULT_WORKSPACE can point tests or custom profiles at an
 * isolated folder without touching the real Documents directory.
 */
export function defaultWorkspaceDir(): string {
  const override = process.env.SAFINA_DEFAULT_WORKSPACE?.trim();
  if (override) return path.resolve(override);
  const home = process.env.USERPROFILE?.trim() || os.homedir();
  return path.join(home, 'Documents');
}

export function localDateKey(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Where a default-workspace chat created today stores its pi session file. */
export function defaultWorkspaceSessionDir(date: Date = new Date()): string {
  return path.join(defaultWorkspaceDir(), localDateKey(date));
}

export function isDefaultWorkspace(cwd: string): boolean {
  const normalize = (value: string) => path.resolve(value).replace(/[\\/]+$/, '').toLowerCase();
  return normalize(cwd) === normalize(defaultWorkspaceDir());
}
