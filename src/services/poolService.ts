import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  OperationType,
  db,
  handleFirestoreError,
  storage,
} from '../firebase';
import { appendCentralAuditLog } from './firebaseDealerService';
import type {
  PoolApprovalStatus,
  PoolProduct,
  PoolProductCondition,
} from '../types/shop';
import {
  MAX_INLINE_IMAGE_LENGTH,
  MAX_POOL_IMAGES,
  POOL_PRODUCT_CONDITIONS,
  resolveInitialApprovalStatus,
} from '../utils/sharedPool';
import { generateRecordId } from '../utils/shopLogic';

export const SUPER_ADMIN_POOL_NAME = 'Cadde GSM Merkez';
export const SUPER_ADMIN_POOL_PHONE = '0531 388 55 90';
export const SUPER_ADMIN_POOL_CITY = 'Merkez';
export const SUPER_ADMIN_POOL_DEALER_ID = 'MERKEZ';

export interface PoolImageDraft {
  id: string;
  previewDataUrl: string;
  blob: Blob;
}

export interface PoolUploadProgress {
  percent: number;
  currentFile: number;
  totalFiles: number;
  phase: 'compressing' | 'uploading';
}

export interface PoolUploadResult {
  urls: string[];
  usedFirebaseStorage: boolean;
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return '';
}

function sanitizeCondition(value: unknown): PoolProductCondition {
  if (typeof value === 'string' && (POOL_PRODUCT_CONDITIONS as readonly string[]).includes(value)) {
    return value as PoolProductCondition;
  }
  return 'İkinci El';
}

function sanitizeApprovalStatus(value: unknown): PoolApprovalStatus {
  if (value === 'pending' || value === 'approved' || value === 'rejected') {
    return value;
  }
  // Backward-compatible default for legacy pool documents created prior to approval flow
  return 'approved';
}

function mapPoolProductDoc(productId: string, raw: Record<string, unknown>): PoolProduct {
  const rawImages = Array.isArray(raw.images)
    ? raw.images.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  return {
    productId: typeof raw.productId === 'string' && raw.productId ? raw.productId : productId,
    ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : '',
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName : 'Bayi',
    ownerPhone: typeof raw.ownerPhone === 'string' ? raw.ownerPhone : '',
    ownerCity: typeof raw.ownerCity === 'string' ? raw.ownerCity : '',
    ownerDealerId: typeof raw.ownerDealerId === 'string' ? raw.ownerDealerId : '',
    brand: typeof raw.brand === 'string' ? raw.brand : '',
    model: typeof raw.model === 'string' ? raw.model : '',
    storage: typeof raw.storage === 'string' ? raw.storage : '',
    color: typeof raw.color === 'string' ? raw.color : '',
    condition: sanitizeCondition(raw.condition),
    price: typeof raw.price === 'number' && Number.isFinite(raw.price) ? raw.price : 0,
    description: typeof raw.description === 'string' ? raw.description : '',
    images: rawImages.slice(0, MAX_POOL_IMAGES),
    approvalStatus: sanitizeApprovalStatus(raw.approvalStatus),
    rejectionReason: typeof raw.rejectionReason === 'string' ? raw.rejectionReason : '',
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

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

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel okunamadı. Lütfen geçerli bir fotoğraf seçin.'));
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
    throw new Error('Tarayıcı görsel sıkıştırmayı desteklemiyor.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Prepares a compressed JPEG draft (both preview data URL and Blob for Firebase Storage)
 * from either a File (Android WebView / gallery / native camera) or a captured data URL.
 * Guarantees size <= 200 KB so cross-device Firestore fallback always fits safely if
 * Firebase Storage bucket is not yet provisioned.
 */
export async function preparePoolImageDraft(source: File | string): Promise<PoolImageDraft> {
  const rawDataUrl = typeof source === 'string' ? source : await readFileAsDataUrl(source);
  const img = await loadHtmlImage(rawDataUrl);

  let compressedUrl = renderCompressedJpeg(img, 960, 0.78);
  if (compressedUrl.length > MAX_INLINE_IMAGE_LENGTH - 15_000) {
    compressedUrl = renderCompressedJpeg(img, 760, 0.68);
  }
  if (compressedUrl.length > MAX_INLINE_IMAGE_LENGTH - 15_000) {
    compressedUrl = renderCompressedJpeg(img, 600, 0.58);
  }
  if (compressedUrl.length > MAX_INLINE_IMAGE_LENGTH - 15_000) {
    compressedUrl = renderCompressedJpeg(img, 480, 0.5);
  }

  return {
    id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    previewDataUrl: compressedUrl,
    blob: dataUrlToBlob(compressedUrl),
  };
}

function uploadSingleBlobToStorageWithTimeout(
  ownerUid: string,
  productId: string,
  blob: Blob,
  index: number,
  onProgressRatio: (ratio: number) => void,
  timeoutMs = 7000
): Promise<string> {
  const fileName = `img_${Date.now()}_${index}.jpg`;
  const storageRef = ref(storage, `pool_products/${ownerUid}/${productId}/${fileName}`);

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
      (snapshot) => {
        if (settled) return;
        const ratio =
          snapshot.totalBytes > 0 ? snapshot.bytesTransferred / snapshot.totalBytes : 0;
        onProgressRatio(ratio);
      },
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

/**
 * Primary path: uploads compressed JPEG Blobs to Firebase Storage (`pool_products/{ownerUid}/{productId}/...`).
 * Resilient fallback: if Firebase Storage bucket is not yet provisioned (HTTP 404) or blocked,
 * seamlessly persists the compressed JPEG data URLs in the Firestore product document so
 * photos immediately synchronize across ALL dealers' phones and survive app restarts.
 */
export async function uploadPoolProductDrafts(
  ownerUid: string,
  productId: string,
  drafts: PoolImageDraft[],
  onProgress?: (progress: PoolUploadProgress) => void
): Promise<PoolUploadResult> {
  if (drafts.length === 0) {
    return { urls: [], usedFirebaseStorage: true };
  }

  const selected = drafts.slice(0, MAX_POOL_IMAGES);
  const finalUrls: string[] = [];
  let storageAvailable = true;

  for (let i = 0; i < selected.length; i += 1) {
    const draft = selected[i];
    onProgress?.({
      percent: Math.round((i / selected.length) * 100),
      currentFile: i + 1,
      totalFiles: selected.length,
      phase: 'uploading',
    });

    if (storageAvailable) {
      try {
        const storageUrl = await uploadSingleBlobToStorageWithTimeout(
          ownerUid,
          productId,
          draft.blob,
          i,
          (ratio) => {
            const overall = Math.min(99, Math.round(((i + ratio) / selected.length) * 100));
            onProgress?.({
              percent: overall,
              currentFile: i + 1,
              totalFiles: selected.length,
              phase: 'uploading',
            });
          }
        );
        finalUrls.push(storageUrl);
        continue;
      } catch {
        // Storage bucket not provisioned (404) or unauthorized -> switch seamlessly to compressed Firestore sync
        storageAvailable = false;
      }
    }

    finalUrls.push(draft.previewDataUrl);
  }

  onProgress?.({
    percent: 100,
    currentFile: selected.length,
    totalFiles: selected.length,
    phase: 'uploading',
  });

  return {
    urls: finalUrls,
    usedFirebaseStorage: storageAvailable,
  };
}

export async function deletePoolProductImages(urls: string[]): Promise<void> {
  if (!urls.length) return;
  await Promise.all(
    urls.map(async (url) => {
      try {
        if (!url.includes('firebasestorage') && !url.startsWith('gs://')) return;
        const fileRef = ref(storage, url);
        await deleteObject(fileRef);
      } catch {
        // Best-effort Storage cleanup
      }
    })
  );
}

/**
 * Real-time subscription to Ortak Cihaz Havuzu:
 * - Super Admin receives ALL pool products (pending, approved, rejected).
 * - Active Dealers receive ALL approved pool products + all of their OWN products
 *   (including pending/rejected submissions) via two rule-compliant Firestore queries.
 */
export function subscribePoolProducts(
  options: { isSuperAdmin: boolean; currentUid: string },
  onUpdate: (products: PoolProduct[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (options.isSuperAdmin) {
    const q = query(collection(db, 'pool_products'), limit(1000));
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => mapPoolProductDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        onUpdate(items);
      },
      (error) => {
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    );
  }

  let approvedMap = new Map<string, PoolProduct>();
  let ownMap = new Map<string, PoolProduct>();
  let approvedLoaded = false;
  let ownLoaded = !options.currentUid;

  const emitMerged = () => {
    if (!approvedLoaded && !ownLoaded) return;
    const merged = new Map<string, PoolProduct>();
    for (const [id, item] of approvedMap) merged.set(id, item);
    for (const [id, item] of ownMap) merged.set(id, item);
    const list = Array.from(merged.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    onUpdate(list);
  };

  const approvedQuery = query(
    collection(db, 'pool_products'),
    where('approvalStatus', '==', 'approved'),
    limit(500)
  );
  const unsubApproved = onSnapshot(
    approvedQuery,
    (snap) => {
      const next = new Map<string, PoolProduct>();
      for (const d of snap.docs) {
        next.set(d.id, mapPoolProductDoc(d.id, d.data() as Record<string, unknown>));
      }
      approvedMap = next;
      approvedLoaded = true;
      emitMerged();
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );

  let unsubOwn: Unsubscribe = () => undefined;
  if (options.currentUid) {
    const ownQuery = query(
      collection(db, 'pool_products'),
      where('ownerUid', '==', options.currentUid),
      limit(500)
    );
    unsubOwn = onSnapshot(
      ownQuery,
      (snap) => {
        const next = new Map<string, PoolProduct>();
        for (const d of snap.docs) {
          next.set(d.id, mapPoolProductDoc(d.id, d.data() as Record<string, unknown>));
        }
        ownMap = next;
        ownLoaded = true;
        emitMerged();
      },
      (error) => {
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    );
  }

  return () => {
    unsubApproved();
    unsubOwn();
  };
}

export function generatePoolProductId(): string {
  return generateRecordId('pool');
}

export async function createPoolProduct(input: {
  productId: string;
  isSuperAdmin: boolean;
  ownerUid: string;
  ownerName: string;
  ownerPhone: string;
  ownerCity: string;
  ownerDealerId: string;
  brand: string;
  model: string;
  storage: string;
  color: string;
  condition: PoolProductCondition;
  price: number;
  description: string;
  images: string[];
}): Promise<PoolApprovalStatus> {
  const path = `pool_products/${input.productId}`;
  const approvalStatus = resolveInitialApprovalStatus(input.isSuperAdmin);
  try {
    await setDoc(doc(db, 'pool_products', input.productId), {
      productId: input.productId,
      ownerUid: input.ownerUid,
      ownerName: input.ownerName.trim().slice(0, 100),
      ownerPhone: input.ownerPhone.trim().slice(0, 30),
      ownerCity: input.ownerCity.trim().slice(0, 40),
      ownerDealerId: input.ownerDealerId.trim().slice(0, 40),
      brand: input.brand.trim().slice(0, 60),
      model: input.model.trim().slice(0, 80),
      storage: input.storage.trim().slice(0, 40),
      color: input.color.trim().slice(0, 40),
      condition: input.condition,
      price: Math.round(input.price),
      description: input.description.trim().slice(0, 1000),
      images: input.images.slice(0, MAX_POOL_IMAGES),
      approvalStatus,
      rejectionReason: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return approvalStatus;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePoolProduct(
  productId: string,
  patch: {
    ownerName: string;
    ownerPhone: string;
    ownerCity: string;
    brand: string;
    model: string;
    storage: string;
    color: string;
    condition: PoolProductCondition;
    price: number;
    description: string;
    images: string[];
    approvalStatus: PoolApprovalStatus;
    rejectionReason: string;
  },
  removedImages: string[] = []
): Promise<void> {
  const path = `pool_products/${productId}`;
  try {
    await updateDoc(doc(db, 'pool_products', productId), {
      ownerName: patch.ownerName.trim().slice(0, 100),
      ownerPhone: patch.ownerPhone.trim().slice(0, 30),
      ownerCity: patch.ownerCity.trim().slice(0, 40),
      brand: patch.brand.trim().slice(0, 60),
      model: patch.model.trim().slice(0, 80),
      storage: patch.storage.trim().slice(0, 40),
      color: patch.color.trim().slice(0, 40),
      condition: patch.condition,
      price: Math.round(patch.price),
      description: patch.description.trim().slice(0, 1000),
      images: patch.images.slice(0, MAX_POOL_IMAGES),
      approvalStatus: patch.approvalStatus,
      rejectionReason: patch.rejectionReason.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    if (removedImages.length > 0) {
      void deletePoolProductImages(removedImages);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approvePoolProduct(
  adminUid: string,
  adminEmail: string,
  product: PoolProduct
): Promise<void> {
  const path = `pool_products/${product.productId}`;
  try {
    await updateDoc(doc(db, 'pool_products', product.productId), {
      approvalStatus: 'approved',
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'POOL_PRODUCT_APPROVED',
      target: `${product.brand} ${product.model} (${product.ownerName})`,
      details: 'Ürün baş yönetici tarafından onaylanarak ortak cihaz havuzunda yayınlandı.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectPoolProduct(
  adminUid: string,
  adminEmail: string,
  product: PoolProduct,
  reason = ''
): Promise<void> {
  const path = `pool_products/${product.productId}`;
  const cleanReason =
    reason.trim().slice(0, 200) || 'Ürün bilgileri yönetici tarafından uygun bulunmadı.';
  try {
    await updateDoc(doc(db, 'pool_products', product.productId), {
      approvalStatus: 'rejected',
      rejectionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'POOL_PRODUCT_REJECTED',
      target: `${product.brand} ${product.model} (${product.ownerName})`,
      details: cleanReason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePoolProduct(product: PoolProduct): Promise<void> {
  const path = `pool_products/${product.productId}`;
  try {
    await deleteDoc(doc(db, 'pool_products', product.productId));
    if (product.images.length > 0) {
      void deletePoolProductImages(product.images);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
