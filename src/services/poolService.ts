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
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  ACTIVE_FIREBASE_PROJECT_ID,
  OperationType,
  db,
  handleFirestoreError,
  storage,
} from '../firebase';
import type { PoolProduct, PoolProductCondition } from '../types/shop';
import { MAX_POOL_IMAGES, POOL_PRODUCT_CONDITIONS } from '../utils/sharedPool';
import { generateRecordId } from '../utils/shopLogic';

export const SUPER_ADMIN_POOL_NAME = 'Cadde GSM Merkez';
export const SUPER_ADMIN_POOL_PHONE = '0531 388 55 90';
export const SUPER_ADMIN_POOL_CITY = 'Merkez';
export const SUPER_ADMIN_POOL_DEALER_ID = 'MERKEZ';

export interface PoolUploadProgress {
  percent: number;
  currentFile: number;
  totalFiles: number;
  phase: 'compressing' | 'uploading';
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
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

/**
 * Compresses an uploaded/camera image file on the client before Firebase Storage upload.
 * Keeps max dimension <= 1080px and encodes as JPEG for fast mobile upload & low bandwidth.
 */
export async function compressImageToJpegBlob(
  file: File,
  maxDimension = 1080,
  quality = 0.78
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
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
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob) {
              resolve(blob);
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          quality
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Fotoğraf okunamadı. Lütfen geçerli bir görsel seçin.'));
    };
    img.src = objectUrl;
  });
}

export function mapStorageUploadError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');

  if (code === 'storage/unauthorized' || msg.includes('storage/unauthorized')) {
    return `Firebase Storage yükleme izni reddedildi. Firebase Console (${ACTIVE_FIREBASE_PROJECT_ID}) → Storage → Rules bölümüne storage.rules kurallarını yayınlayın.`;
  }
  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    msg.includes('bucket') ||
    msg.includes('404')
  ) {
    return `Firebase Storage henüz etkinleştirilmemiş görünüyor. Firebase Console (${ACTIVE_FIREBASE_PROJECT_ID}) → Storage bölümünden başlatın.`;
  }
  if (code === 'storage/quota-exceeded') {
    return 'Firebase Storage depolama kotası dolmuş.';
  }
  if (code === 'storage/canceled') {
    return 'Fotoğraf yüklemesi iptal edildi.';
  }
  if (code === 'storage/retry-limit-exceeded' || msg.toLowerCase().includes('network')) {
    return 'İnternet bağlantısı zayıf olduğu için fotoğraf yüklenemedi. Lütfen tekrar deneyin.';
  }
  return `Fotoğraf yüklenirken hata oluştu: ${code || msg || 'Bilinmeyen hata'}`;
}

export async function uploadPoolProductImages(
  ownerUid: string,
  productId: string,
  files: File[],
  onProgress?: (progress: PoolUploadProgress) => void
): Promise<string[]> {
  if (files.length === 0) return [];
  const selected = files.slice(0, MAX_POOL_IMAGES);
  const uploadedUrls: string[] = [];

  for (let i = 0; i < selected.length; i += 1) {
    const file = selected[i];
    onProgress?.({
      percent: Math.round((i / selected.length) * 100),
      currentFile: i + 1,
      totalFiles: selected.length,
      phase: 'compressing',
    });

    const compressedBlob = await compressImageToJpegBlob(file, 1080, 0.78);
    const fileName = `img_${Date.now()}_${i}.jpg`;
    const storageRef = ref(storage, `pool_products/${ownerUid}/${productId}/${fileName}`);

    const url = await new Promise<string>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, compressedBlob, {
        contentType: 'image/jpeg',
        cacheControl: 'public,max-age=31536000',
      });

      task.on(
        'state_changed',
        (snapshot) => {
          const fileRatio =
            snapshot.totalBytes > 0 ? snapshot.bytesTransferred / snapshot.totalBytes : 0;
          const overallPercent = Math.min(
            99,
            Math.round(((i + fileRatio) / selected.length) * 100)
          );
          onProgress?.({
            percent: overallPercent,
            currentFile: i + 1,
            totalFiles: selected.length,
            phase: 'uploading',
          });
        },
        (err) => {
          reject(new Error(mapStorageUploadError(err)));
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve(downloadUrl);
          } catch (err) {
            reject(new Error(mapStorageUploadError(err)));
          }
        }
      );
    });

    uploadedUrls.push(url);
  }

  onProgress?.({
    percent: 100,
    currentFile: selected.length,
    totalFiles: selected.length,
    phase: 'uploading',
  });

  return uploadedUrls;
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
        // Best-effort cleanup; ignore missing objects or permission mismatches on legacy URLs
      }
    })
  );
}

export function subscribePoolProducts(
  onUpdate: (products: PoolProduct[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'pool_products'), limit(200));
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

export function generatePoolProductId(): string {
  return generateRecordId('pool');
}

export async function createPoolProduct(input: {
  productId: string;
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
}): Promise<void> {
  const path = `pool_products/${input.productId}`;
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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
      updatedAt: serverTimestamp(),
    });
    if (removedImages.length > 0) {
      void deletePoolProductImages(removedImages);
    }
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
