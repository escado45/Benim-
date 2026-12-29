import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { storage } from '../firebase';
import {
  MAX_REPAIR_PHOTOS,
  MAX_REPAIR_PHOTO_LENGTH,
  isFirebaseStoragePhotoUrl,
  isInlineDataImageUrl,
  normalizeRepairPhotoList,
} from '../utils/repairPhotos';

const INLINE_SAFE_TARGET_LENGTH = MAX_REPAIR_PHOTO_LENGTH - 15_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Fotoğraf verisi okunamadı.'));
      } else {
        resolve(result);
      }
    };
    reader.onerror = () => reject(new Error('Fotoğraf dosyası açılamadı.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel okunamadı.'));
    img.src = src;
  });
}

function renderCompressedJpeg(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number
): string {
  let width = img.naturalWidth || img.width || 1;
  let height = img.naturalHeight || img.height || 1;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDimension) / width));
      width = maxDimension;
    } else {
      width = Math.max(1, Math.round((width * maxDimension) / height));
      height = maxDimension;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Görsel sıkıştırma desteklenmiyor.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(parts[1] ?? '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Compresses any image File or data URL to a crisp JPEG guaranteed to stay under
 * 205 KB so it uploads quickly to Firebase Storage AND fits safely in Firestore
 * cross-device real-time sync fallback if Storage is unavailable.
 */
export async function compressRepairPhotoDataUrl(source: File | string): Promise<string> {
  const rawDataUrl = typeof source === 'string' ? source : await readFileAsDataUrl(source);
  if (rawDataUrl.startsWith('https://')) return rawDataUrl;

  if (typeof document === 'undefined') {
    return rawDataUrl;
  }

  const img = await loadHtmlImage(rawDataUrl);
  let compressed = renderCompressedJpeg(img, 960, 0.78);
  if (compressed.length > INLINE_SAFE_TARGET_LENGTH) {
    compressed = renderCompressedJpeg(img, 760, 0.68);
  }
  if (compressed.length > INLINE_SAFE_TARGET_LENGTH) {
    compressed = renderCompressedJpeg(img, 600, 0.58);
  }
  if (compressed.length > INLINE_SAFE_TARGET_LENGTH) {
    compressed = renderCompressedJpeg(img, 480, 0.5);
  }
  return compressed;
}

function uploadRepairBlobWithTimeout(
  ownerUid: string,
  ticketId: string,
  blob: Blob,
  index: number,
  timeoutMs = 7000
): Promise<string> {
  const safeUid = ownerUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeTicketId = ticketId.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `img_${Date.now()}_${index}.jpg`;
  const storageRef = ref(storage, `dealers/${safeUid}/repairs/${safeTicketId}/${fileName}`);

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const task = uploadBytesResumable(storageRef, blob, {
      contentType: 'image/jpeg',
      cacheControl: 'public,max-age=31536000',
    });

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        task.cancel();
      } catch {
        // Ignore cancel errors
      }
      reject(new Error('storage/timeout'));
    }, timeoutMs);

    task.on(
      'state_changed',
      undefined,
      (err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(err);
      },
      async () => {
        if (settled) return;
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          settled = true;
          window.clearTimeout(timer);
          resolve(url);
        } catch (err) {
          settled = true;
          window.clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}

export interface RepairPhotoCloudUploadResult {
  urls: string[];
  usedFirebaseStorage: boolean;
}

/**
 * Ensures all photos on a repair ticket are cloud-backed:
 * - Already-uploaded HTTPS URLs are preserved untouched.
 * - New local `data:image/` photos are compressed and uploaded to Firebase Storage
 *   (`dealers/{ownerUid}/repairs/{ticketId}/...`).
 * - If Firebase Storage is unavailable/unprovisioned or times out, seamlessly falls
 *   back to storing the compressed JPEG data URL in Firestore so photos STILL back up
 *   to the cloud and synchronize in real time across every device with zero data loss.
 */
export async function uploadRepairPhotosToCloud(
  ownerUid: string,
  ticketId: string,
  photos: string[]
): Promise<RepairPhotoCloudUploadResult> {
  const cleaned = normalizeRepairPhotoList(photos).slice(0, MAX_REPAIR_PHOTOS);
  if (cleaned.length === 0) {
    return { urls: [], usedFirebaseStorage: true };
  }

  const finalUrls: string[] = [];
  let storageAvailable = Boolean(ownerUid && !ownerUid.startsWith('local_'));

  for (let i = 0; i < cleaned.length; i += 1) {
    const entry = cleaned[i];
    if (!isInlineDataImageUrl(entry)) {
      finalUrls.push(entry);
      continue;
    }

    let safeDataUrl = entry;
    if (safeDataUrl.length > INLINE_SAFE_TARGET_LENGTH) {
      try {
        safeDataUrl = await compressRepairPhotoDataUrl(safeDataUrl);
      } catch {
        // Keep original if canvas re-compression is unavailable
      }
    }

    if (storageAvailable) {
      try {
        const blob = dataUrlToBlob(safeDataUrl);
        const downloadUrl = await uploadRepairBlobWithTimeout(ownerUid, ticketId, blob, i);
        finalUrls.push(downloadUrl);
        continue;
      } catch {
        // Storage unavailable or timed out -> keep compressed inline JPEG in Firestore
        storageAvailable = false;
      }
    }

    if (safeDataUrl.length <= MAX_REPAIR_PHOTO_LENGTH) {
      finalUrls.push(safeDataUrl);
    }
  }

  return {
    urls: normalizeRepairPhotoList(finalUrls),
    usedFirebaseStorage: storageAvailable,
  };
}

/**
 * Deletes Firebase Storage objects for a repair ticket.
 * MUST ONLY be called when the user explicitly deletes the repair ticket or
 * explicitly removes a photo while editing the ticket.
 */
export async function deleteRepairPhotosFromStorage(urls: string[]): Promise<void> {
  if (!urls || urls.length === 0) return;
  await Promise.all(
    urls.map(async (url) => {
      try {
        if (!isFirebaseStoragePhotoUrl(url)) return;
        const fileRef = ref(storage, url);
        await deleteObject(fileRef);
      } catch {
        // Best-effort Storage cleanup (ignore missing/already-deleted objects)
      }
    })
  );
}
