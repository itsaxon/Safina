// The trusted desktop entry point sets this before loading the provider modules.
let storage;
export function setStoragePath(path) {
  if (storage && storage !== path) throw new Error('Storage already initialized');
  storage = path;
}
export function getStoragePath() {
  if (!storage) throw new Error('Media library has not been initialized');
  return storage;
}
