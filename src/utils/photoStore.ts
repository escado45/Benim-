import jsQR from 'jsqr';

const PHOTO_STORAGE_PREFIX = 'cadde_gsm_accessory_photos_v2_';

export function loadAccessoryPhotos(accountScope: string): Record<string, string> {
  if (typeof window === 'undefined' || !accountScope) return {};
  try {
    const raw = window.localStorage.getItem(`${PHOTO_STORAGE_PREFIX}${accountScope}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.startsWith('data:image/')) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveAccessoryPhoto(
  accountScope: string,
  id: string,
  dataUrl: string
): Record<string, string> {
  if (!accountScope) return {};
  const current = loadAccessoryPhotos(accountScope);
  const next = { ...current, [id]: dataUrl };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${PHOTO_STORAGE_PREFIX}${accountScope}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota overflow gracefully
    }
  }
  return next;
}

export function removeAccessoryPhoto(accountScope: string, id: string): Record<string, string> {
  if (!accountScope) return {};
  const current = loadAccessoryPhotos(accountScope);
  if (!(id in current)) return current;
  const next = { ...current };
  delete next[id];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${PHOTO_STORAGE_PREFIX}${accountScope}`, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

const ACCESSORY_GALLERY_PREFIX = 'cadde_gsm_accessory_gallery_v1_';

export function loadAccessoryPhotoGalleries(accountScope: string): Record<string, string[]> {
  if (typeof window === 'undefined' || !accountScope) return {};
  const singleCover = loadAccessoryPhotos(accountScope);
  const merged: Record<string, string[]> = {};

  for (const [id, cover] of Object.entries(singleCover)) {
    merged[id] = [cover];
  }

  try {
    const raw = window.localStorage.getItem(`${ACCESSORY_GALLERY_PREFIX}${accountScope}`);
    if (!raw) return merged;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        const imgs = v
          .filter((item): item is string => typeof item === 'string' && item.startsWith('data:image/'))
          .slice(0, 3);
        if (imgs.length > 0) merged[k] = imgs;
      }
    }
  } catch {
    // Keep cover-based fallback
  }
  return merged;
}

export function saveAccessoryPhotoGallery(
  accountScope: string,
  id: string,
  photos: string[]
): Record<string, string[]> {
  if (!accountScope) return {};
  const current = loadAccessoryPhotoGalleries(accountScope);
  const safePhotos = photos
    .filter((p) => typeof p === 'string' && p.startsWith('data:image/'))
    .slice(0, 3);

  const next = { ...current };
  if (safePhotos.length > 0) {
    next[id] = safePhotos;
    saveAccessoryPhoto(accountScope, id, safePhotos[0]);
  } else {
    delete next[id];
    removeAccessoryPhoto(accountScope, id);
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${ACCESSORY_GALLERY_PREFIX}${accountScope}`,
        JSON.stringify(next)
      );
    } catch {
      // If quota is tight, keep at least the primary cover photo in single-photo store
    }
  }
  return next;
}

export function removeAccessoryPhotoGallery(
  accountScope: string,
  id: string
): Record<string, string[]> {
  if (!accountScope) return {};
  removeAccessoryPhoto(accountScope, id);
  const current = loadAccessoryPhotoGalleries(accountScope);
  if (!(id in current)) return current;
  const next = { ...current };
  delete next[id];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${ACCESSORY_GALLERY_PREFIX}${accountScope}`,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

const REPAIR_PHOTOS_STORAGE_PREFIX = 'cadde_gsm_repair_photos_v2_';

export function loadRepairPhotos(accountScope: string): Record<string, string[]> {
  if (typeof window === 'undefined' || !accountScope) return {};
  try {
    const raw = window.localStorage.getItem(`${REPAIR_PHOTOS_STORAGE_PREFIX}${accountScope}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        const imgs = v
          .filter((item): item is string => typeof item === 'string' && item.startsWith('data:image/'))
          .slice(0, 4);
        if (imgs.length > 0) clean[k] = imgs;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveRepairPhotos(
  accountScope: string,
  id: string,
  photos: string[]
): Record<string, string[]> {
  if (!accountScope) return {};
  const current = loadRepairPhotos(accountScope);
  const safePhotos = photos
    .filter((p) => typeof p === 'string' && p.startsWith('data:image/'))
    .slice(0, 4);
  const next = safePhotos.length > 0 ? { ...current, [id]: safePhotos } : current;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${REPAIR_PHOTOS_STORAGE_PREFIX}${accountScope}`,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota overflow gracefully
    }
  }
  return next;
}

export function removeRepairPhotos(accountScope: string, id: string): Record<string, string[]> {
  if (!accountScope) return {};
  const current = loadRepairPhotos(accountScope);
  if (!(id in current)) return current;
  const next = { ...current };
  delete next[id];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${REPAIR_PHOTOS_STORAGE_PREFIX}${accountScope}`,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export async function compressImageFile(file: File, maxDim = 512): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Fotoğraf okunamadı.'));
    reader.readAsDataURL(file);
  });

  return compressImageDataUrl(dataUrl, maxDim);
}

export async function compressImageDataUrl(dataUrl: string, maxDim = 512): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Görsel yüklenemedi.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.78);
}

export function captureVideoFrame(video: HTMLVideoElement, maxDim = 512): string | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

export function decodeQrFromVideo(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): string | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const scale = Math.min(1, 640 / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));

  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'dontInvert',
  });
  return decoded?.data ? decoded.data.trim() : null;
}

export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('QR görseli okunamadı.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('QR görseli yüklenemedi.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, 800 / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return decoded?.data ? decoded.data.trim() : null;
}
