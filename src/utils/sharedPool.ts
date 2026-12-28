import type {
  PoolApprovalStatus,
  PoolProduct,
  PoolProductCondition,
} from '../types/shop';

export const POOL_PRODUCT_CONDITIONS: readonly PoolProductCondition[] = [
  'Sıfır',
  'İkinci El',
  'Yurt Dışı',
  'Kutusuz / Temiz',
] as const;

export const POOL_STORAGE_PRESETS: readonly string[] = [
  '64 GB',
  '128 GB',
  '256 GB',
  '512 GB',
  '1 TB',
] as const;

export const MAX_POOL_IMAGES = 4;
export const MAX_INLINE_IMAGE_LENGTH = 220_000;

export type PoolSortOption = 'newest' | 'price-asc' | 'price-desc';

export interface PoolFilterParams {
  search?: string;
  minPrice?: number | string | null;
  maxPrice?: number | string | null;
  sort?: PoolSortOption;
  ownerUid?: string;
  approvalStatus?: 'all' | PoolApprovalStatus;
}

export interface PoolProductFormInput {
  brand: string;
  model: string;
  storage: string;
  color: string;
  condition: PoolProductCondition;
  price: number | string;
  description: string;
  images: string[];
}

export interface NormalizedPoolProductInput {
  brand: string;
  model: string;
  storage: string;
  color: string;
  condition: PoolProductCondition;
  price: number;
  description: string;
  images: string[];
}

export interface PoolUserContext {
  uid: string | null | undefined;
  isSuperAdmin: boolean;
  isActiveDealer: boolean;
  canSharePool: boolean;
}

/**
 * Normalizes Turkish and Latin characters cleanly so brand/model search works
 * reliably regardless of Turkish dotted/dotless I/İ/ı/i or diacritics
 * (e.g. "IPHONE", "İPHONE", "iphone", "şarj"/"sarj", "XİAOMİ"/"xiaomi").
 */
export function normalizeTurkishText(value: string): string {
  return value
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim();
}

export function parseOptionalPrice(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const cleaned = value.replace(/\./g, '').replace(/,/g, '.').replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function isValidPoolImageEntry(value: string): boolean {
  const clean = value.trim();
  if (clean.length < 8 || clean.length > MAX_INLINE_IMAGE_LENGTH) return false;
  return clean.startsWith('https://') || clean.startsWith('data:image/');
}

export function resolveInitialApprovalStatus(isSuperAdmin: boolean): PoolApprovalStatus {
  return isSuperAdmin ? 'approved' : 'pending';
}

export function canUserSeePoolProduct(
  user: PoolUserContext,
  product: Pick<PoolProduct, 'ownerUid' | 'approvalStatus'>
): boolean {
  if (!user.uid) return false;
  if (user.isSuperAdmin) return true;
  if (!user.isActiveDealer) return false;
  if (product.approvalStatus === 'approved') return true;
  return product.ownerUid === user.uid;
}

export function filterAndSortPoolProducts(
  products: readonly PoolProduct[],
  params: PoolFilterParams
): PoolProduct[] {
  const query = normalizeTurkishText(params.search ?? '');
  const minPrice = parseOptionalPrice(params.minPrice);
  const maxPrice = parseOptionalPrice(params.maxPrice);
  const sort: PoolSortOption = params.sort ?? 'newest';
  const ownerUid = (params.ownerUid ?? '').trim();
  const approvalStatus = params.approvalStatus ?? 'all';

  const filtered = products.filter((item) => {
    if (ownerUid && item.ownerUid !== ownerUid) return false;
    if (approvalStatus !== 'all' && item.approvalStatus !== approvalStatus) return false;
    if (minPrice !== null && item.price < minPrice) return false;
    if (maxPrice !== null && item.price > maxPrice) return false;

    if (!query) return true;
    const haystack = normalizeTurkishText(
      `${item.brand} ${item.model} ${item.description} ${item.storage} ${item.color} ${item.ownerName} ${item.ownerCity}`
    );
    const tokens = query.split(/\s+/).filter(Boolean);
    return tokens.every((token) => haystack.includes(token));
  });

  const sorted = [...filtered];
  if (sort === 'price-asc') {
    sorted.sort((a, b) => a.price - b.price || b.createdAt.localeCompare(a.createdAt));
  } else if (sort === 'price-desc') {
    sorted.sort((a, b) => b.price - a.price || b.createdAt.localeCompare(a.createdAt));
  } else {
    sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return sorted;
}

export function validatePoolProductInput(
  input: PoolProductFormInput,
  pendingNewImageCount = 0
):
  | { ok: true; normalized: NormalizedPoolProductInput }
  | { ok: false; error: string } {
  const brand = input.brand.trim();
  const model = input.model.trim();
  const storage = input.storage.trim();
  const color = input.color.trim();
  const description = input.description.trim();
  const condition = input.condition;
  const priceNum =
    typeof input.price === 'number'
      ? input.price
      : Number(String(input.price).replace(/\./g, '').replace(/,/g, '.').trim());

  if (brand.length < 2 || brand.length > 60) {
    return { ok: false, error: 'Marka en az 2, en fazla 60 karakter olmalıdır.' };
  }
  if (model.length < 1 || model.length > 80) {
    return { ok: false, error: 'Model alanı zorunludur (en fazla 80 karakter).' };
  }
  if (storage.length < 1 || storage.length > 40) {
    return { ok: false, error: 'Depolama kapasitesi zorunludur (ör. 128 GB).' };
  }
  if (color.length < 1 || color.length > 40) {
    return { ok: false, error: 'Renk bilgisi zorunludur.' };
  }
  if (!POOL_PRODUCT_CONDITIONS.includes(condition)) {
    return { ok: false, error: 'Geçerli bir cihaz durumu seçin.' };
  }
  if (!Number.isFinite(priceNum) || priceNum <= 0 || priceNum > 10_000_000) {
    return { ok: false, error: 'Geçerli ve 0 TL üzerinde bir fiyat girin.' };
  }
  if (description.length > 1000) {
    return { ok: false, error: 'Ürün açıklaması en fazla 1000 karakter olabilir.' };
  }

  const cleanImages = input.images
    .map((u) => u.trim())
    .filter((u) => isValidPoolImageEntry(u));

  if (cleanImages.length + pendingNewImageCount > MAX_POOL_IMAGES) {
    return {
      ok: false,
      error: `En fazla ${MAX_POOL_IMAGES} adet fotoğraf yükleyebilirsiniz.`,
    };
  }

  return {
    ok: true,
    normalized: {
      brand,
      model,
      storage,
      color,
      condition,
      price: Math.round(priceNum),
      description,
      images: cleanImages,
    },
  };
}

/**
 * Formats Turkish phone numbers to E.164 digits without '+' for wa.me links.
 */
export function formatTurkishWhatsAppPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0090') && digits.length >= 14) {
    return digits.slice(2);
  }
  if (digits.startsWith('90') && digits.length === 12) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return `90${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('5')) {
    return `90${digits}`;
  }
  return digits;
}

export function buildPoolWhatsAppMessage(
  product: Pick<PoolProduct, 'brand' | 'model' | 'storage' | 'price'>
): string {
  const storagePart = product.storage ? ` (${product.storage})` : '';
  const pricePart =
    Number.isFinite(product.price) && product.price > 0
      ? ` - ${product.price.toLocaleString('tr-TR')} TL`
      : '';
  return `Merhaba, Cadde GSM Ortak Cihaz Havuzu'nda paylaştığınız ${product.brand} ${product.model}${storagePart}${pricePart} cihazı hakkında bilgi alabilir miyim?`;
}

export function buildPoolWhatsAppUrl(
  product: Pick<PoolProduct, 'brand' | 'model' | 'storage' | 'price' | 'ownerPhone'>
): string | null {
  const phone = formatTurkishWhatsAppPhone(product.ownerPhone);
  if (!phone || phone.length < 10) return null;
  const text = encodeURIComponent(buildPoolWhatsAppMessage(product));
  return `https://wa.me/${phone}?text=${text}`;
}

export function canUserCreatePoolProduct(user: PoolUserContext): boolean {
  if (!user.uid) return false;
  if (user.isSuperAdmin) return true;
  return user.isActiveDealer && user.canSharePool === true;
}

export function canUserManagePoolProduct(
  user: PoolUserContext,
  product: Pick<PoolProduct, 'ownerUid'>
): boolean {
  if (!user.uid) return false;
  if (user.isSuperAdmin) return true;
  return user.isActiveDealer && product.ownerUid === user.uid;
}
