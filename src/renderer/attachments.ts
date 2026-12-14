import type { ImageAttachment, PiModelInfo } from '@shared/types';
import type { DraftImage } from './ui-types';
import { isRecord } from './utils';

export const MAX_IMAGES = 8;

export function normalizeModelInfo(raw: unknown): PiModelInfo | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const name = typeof raw.name === 'string' ? raw.name : '';
  if (!id && !name) return null;
  const provider = typeof raw.provider === 'string' ? raw.provider : '';
  const thinkingLevels = Array.isArray(raw.thinkingLevels)
    ? raw.thinkingLevels.filter(
        (level): level is string => typeof level === 'string' && level.length > 0,
      )
    : undefined;
  const contextWindow = typeof raw.contextWindow === 'number' ? raw.contextWindow : undefined;
  return { id: id || name, name: name || id, provider, thinkingLevels, contextWindow,
    thinkingToggle: raw.thinkingToggle === true };
}

let imageCounter = 0;

export function inferImageMime(file: File): string | null {
  if (file.type && file.type.startsWith('image/')) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return null;
}

export function readImageFiles(files: File[]): Promise<DraftImage[]> {
  const imageFiles = files
    .map((file) => ({ file, mimeType: inferImageMime(file) }))
    .filter((entry): entry is { file: File; mimeType: string } => entry.mimeType !== null)
    .slice(0, MAX_IMAGES);
  return Promise.all(
    imageFiles.map(
      ({ file, mimeType }) =>
        new Promise<DraftImage | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const comma = result.indexOf(',');
            if (comma < 0) {
              resolve(null);
              return;
            }
            const data = result.slice(comma + 1);
            imageCounter += 1;
            resolve({
              id: `img-${Date.now()}-${imageCounter}`,
              data,
              mimeType,
              previewUrl: `data:${mimeType};base64,${data}`,
              name: file.name || 'pasted-image.png',
            });
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        }),
    ),
  ).then((items) => items.filter((item): item is DraftImage => item !== null));
}

export function toDraftImage(img: ImageAttachment & { name?: string }): DraftImage {
  imageCounter += 1;
  return {
    id: `img-${Date.now()}-${imageCounter}`,
    data: img.data,
    mimeType: img.mimeType,
    previewUrl: `data:${img.mimeType};base64,${img.data}`,
    name: img.name || 'clipboard.png',
  };
}

export function stripDraftImages(list: DraftImage[]): ImageAttachment[] | undefined {
  if (list.length === 0) return undefined;
  return list.map(({ data, mimeType }) => ({ data, mimeType }));
}
