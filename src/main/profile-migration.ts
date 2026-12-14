import fs from 'node:fs';
import path from 'node:path';

/**
 * Product names used before the Safine rename. Their Electron profile folders
 * live next to the current one inside appData and contain tasks, image/video
 * projects, encrypted keys and Chromium state.
 */
const LEGACY_PROFILE_NAMES = ['Safina'] as const;

type MigrationOptions = {
  appDataDir: string;
  userDataDir: string;
  legacyNames?: readonly string[];
};

function isEmptyDir(dir: string): boolean {
  try {
    return fs.readdirSync(dir).length === 0;
  } catch {
    return false;
  }
}

/**
 * Move the first legacy profile into the current Electron profile directory.
 * The legacy folder is renamed when possible (atomic, no duplicate media) and
 * copied when a rename is not allowed. An existing non-empty current profile
 * always wins; legacy data is never merged or deleted.
 */
export function migrateLegacyProfile(options: MigrationOptions): string | undefined {
  const { appDataDir, userDataDir, legacyNames = LEGACY_PROFILE_NAMES } = options;
  if (fs.existsSync(userDataDir) && !isEmptyDir(userDataDir)) return undefined;
  for (const name of legacyNames) {
    if (!name) continue;
    const legacyDir = path.join(appDataDir, name);
    if (path.resolve(legacyDir) === path.resolve(userDataDir)) continue;
    if (!fs.existsSync(legacyDir)) continue;
    fs.mkdirSync(path.dirname(userDataDir), { recursive: true });
    if (fs.existsSync(userDataDir)) fs.rmdirSync(userDataDir);
    try {
      fs.renameSync(legacyDir, userDataDir);
    } catch {
      try {
        fs.cpSync(legacyDir, userDataDir, { recursive: true, force: false, errorOnExist: false });
      } catch (error) {
        fs.rmSync(userDataDir, { recursive: true, force: true });
        throw error;
      }
    }
    return legacyDir;
  }
  return undefined;
}
