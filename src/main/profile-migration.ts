import fs from 'node:fs';
import path from 'node:path';

/**
 * Product names used before the Safine rename. Their Electron profile folders
 * live next to the current one inside appData and may contain tasks, image/video
 * projects and encrypted keys.
 */
const LEGACY_PROFILE_NAMES = ['Safina'] as const;

/** Entries owned by Safine. Chromium runtime files are intentionally excluded. */
const PROFILE_DATA_ENTRIES = ['tasks.json', 'image-studio', 'video-studio', 'text-models'] as const;

type MigrationOptions = {
  appDataDir: string;
  userDataDir: string;
  legacyNames?: readonly string[];
};

function hasAppData(dir: string): boolean {
  return PROFILE_DATA_ENTRIES.some(entry => fs.existsSync(path.join(dir, entry)));
}

/**
 * Copy or move known Safine data entries from a legacy profile into the current
 * Electron profile without overwriting anything. Electron can create runtime
 * folders (Crashpad, caches) before the main script runs, so the current
 * profile is considered initialized only when it already holds Safine data.
 * Legacy profiles are left intact apart from entries moved with renameSync.
 */
export function migrateLegacyProfile(options: MigrationOptions): string | undefined {
  const { appDataDir, userDataDir, legacyNames = LEGACY_PROFILE_NAMES } = options;
  if (hasAppData(userDataDir)) return undefined;
  fs.mkdirSync(userDataDir, { recursive: true });
  for (const name of legacyNames) {
    if (!name) continue;
    const legacyDir = path.join(appDataDir, name);
    if (path.resolve(legacyDir) === path.resolve(userDataDir) || !fs.existsSync(legacyDir)) continue;
    let migrated = false;
    for (const entry of PROFILE_DATA_ENTRIES) {
      const source = path.join(legacyDir, entry);
      const target = path.join(userDataDir, entry);
      if (!fs.existsSync(source) || fs.existsSync(target)) continue;
      try {
        fs.renameSync(source, target);
      } catch {
        // Renames can fail for locked or cross-device files. Keep the source
        // as a safety copy and copy the entry instead.
        fs.cpSync(source, target, { recursive: true, force: false, errorOnExist: false });
      }
      migrated = true;
    }
    if (migrated) return legacyDir;
  }
  return undefined;
}
