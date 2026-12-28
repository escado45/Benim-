import type {
  AccessoryCategory,
  AccessoryItem,
  CashCategory,
  CashEntry,
  CashType,
  CreditRecord,
  CreditStatus,
  DeviceCondition,
  DeviceItem,
  PaymentMethod,
  RepairStatus,
  RepairTicket,
  SharedDevice,
  WarrantyMonths,
} from '../types/shop';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const REPAIR_STATUS_FLOW: RepairStatus[] = [
  'Beklemede',
  'İşlemde',
  'Parça Bekliyor',
  'Hazır',
  'Teslim Edildi',
];

export const WARRANTY_MONTH_OPTIONS: WarrantyMonths[] = [0, 1, 3, 6, 9];

export const ACCESSORY_CATEGORIES: AccessoryCategory[] = [
  'Kılıf',
  'Ekran Koruyucu',
  'Şarj & Kablo',
  'Kulaklık',
  'Diğer',
];

export const DEVICE_CONDITIONS: DeviceCondition[] = [
  'Sıfır',
  'İkinci El',
  'Yurt Dışı',
];

export const CASH_CATEGORIES: CashCategory[] = [
  'Teknik Servis',
  'Aksesuar',
  'Cihaz Satış',
  'Veresiye Tahsilat',
  'Toptancı / Parça',
  'Dükkan Gideri',
  'Diğer',
];

export const PAYMENT_METHODS: PaymentMethod[] = [
  'Nakit',
  'Kart / POS',
  'Havale / EFT',
];

export function formatTRY(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${Math.round(safe).toLocaleString('tr-TR')} ₺`;
}

export function generateRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function getRepairAutoCreditId(repairId: string): string {
  return `crd_${repairId}`;
}

export function getRepairAutoCashId(repairId: string): string {
  return `csh_${repairId}`;
}

export function getNextRepairStatus(current: RepairStatus): RepairStatus | null {
  switch (current) {
    case 'Beklemede':
      return 'İşlemde';
    case 'Parça Bekliyor':
      return 'İşlemde';
    case 'İşlemde':
      return 'Hazır';
    case 'Hazır':
      return 'Teslim Edildi';
    case 'Teslim Edildi':
      return null;
  }
}

export function getRepairRemainingBalance(ticket: Pick<RepairTicket, 'estimatedPrice' | 'deposit'>): number {
  return Math.max(0, ticket.estimatedPrice - ticket.deposit);
}

export function calculateWarrantyEndDate(startIso: string, months: WarrantyMonths): string {
  if (months === 0) {
    return '';
  }
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) {
    const fallback = new Date();
    fallback.setMonth(fallback.getMonth() + months);
    return fallback.toISOString();
  }
  const targetYear = start.getUTCFullYear();
  const targetMonthIndex = start.getUTCMonth() + months;
  const origDay = start.getUTCDate();
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(origDay, lastDayOfTargetMonth);
  const end = new Date(
    Date.UTC(
      targetYear,
      targetMonthIndex,
      clampedDay,
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds()
    )
  );
  return end.toISOString();
}

export interface WarrantyStatusInfo {
  isActive: boolean;
  isExpired: boolean;
  isNoWarranty: boolean;
  remainingDays: number;
  warrantyMonths: WarrantyMonths;
  endsAtIso: string;
  formattedEndDate: string;
}

export function getWarrantyStatus(
  ticket: { createdAt: string; warrantyMonths?: number; warrantyEndsAt?: string },
  now: Date = new Date()
): WarrantyStatusInfo {
  const validMonths: WarrantyMonths =
    ticket.warrantyMonths === 0 ||
    ticket.warrantyMonths === 1 ||
    ticket.warrantyMonths === 3 ||
    ticket.warrantyMonths === 6 ||
    ticket.warrantyMonths === 9
      ? ticket.warrantyMonths
      : 3;

  if (validMonths === 0) {
    return {
      isActive: false,
      isExpired: false,
      isNoWarranty: true,
      remainingDays: 0,
      warrantyMonths: 0,
      endsAtIso: '',
      formattedEndDate: 'Garantisiz',
    };
  }

  const endsAtIso =
    ticket.warrantyEndsAt && !Number.isNaN(new Date(ticket.warrantyEndsAt).getTime())
      ? ticket.warrantyEndsAt
      : calculateWarrantyEndDate(ticket.createdAt, validMonths);

  const endMs = new Date(endsAtIso).getTime();
  const diffMs = endMs - now.getTime();
  const isActive = diffMs > 0;
  const remainingDays = isActive ? Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24))) : 0;
  const formattedEndDate = new Date(endsAtIso).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return {
    isActive,
    isExpired: !isActive,
    isNoWarranty: false,
    remainingDays,
    warrantyMonths: validMonths,
    endsAtIso,
    formattedEndDate,
  };
}

export type RepairGroupFilter =
  | 'all'
  | 'in-progress'
  | 'delivered'
  | 'warranty-expired'
  | 'warranty-active';

export function matchesRepairGroup(
  ticket: RepairTicket,
  group: RepairGroupFilter,
  now: Date = new Date()
): boolean {
  if (group === 'all') return true;
  if (group === 'in-progress') return ticket.status !== 'Teslim Edildi';
  if (group === 'delivered') return ticket.status === 'Teslim Edildi';
  const warranty = getWarrantyStatus(ticket, now);
  if (group === 'warranty-active') return warranty.isActive;
  if (group === 'warranty-expired') return warranty.isExpired;
  return true;
}

export function computeRepairGroupCounts(repairs: RepairTicket[], now: Date = new Date()) {
  let inProgress = 0;
  let delivered = 0;
  let warrantyActive = 0;
  let warrantyExpired = 0;

  for (const r of repairs) {
    if (r.status === 'Teslim Edildi') delivered += 1;
    else inProgress += 1;

    const w = getWarrantyStatus(r, now);
    if (w.isActive) warrantyActive += 1;
    else if (w.isExpired) warrantyExpired += 1;
  }

  return {
    all: repairs.length,
    inProgress,
    delivered,
    warrantyActive,
    warrantyExpired,
  };
}

export function computeRepairSummary(repairs: RepairTicket[]) {
  let activeCount = 0;
  let readyCount = 0;
  let deliveredCount = 0;
  let pendingReceivable = 0;

  for (const r of repairs) {
    if (r.status === 'Teslim Edildi') {
      deliveredCount += 1;
    } else {
      activeCount += 1;
      pendingReceivable += getRepairRemainingBalance(r);
      if (r.status === 'Hazır') {
        readyCount += 1;
      }
    }
  }

  return { activeCount, readyCount, deliveredCount, pendingReceivable };
}

export function computeAccessorySummary(items: AccessoryItem[]) {
  let totalSku = items.length;
  let totalStock = 0;
  let lowStockCount = 0;
  let inventoryValue = 0;

  for (const item of items) {
    totalStock += item.stock;
    inventoryValue += item.stock * item.salePrice;
    if (item.stock <= item.minStock) {
      lowStockCount += 1;
    }
  }

  return { totalSku, totalStock, lowStockCount, inventoryValue };
}

export function normalizeQrCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function stripCodeSeparators(code: string): string {
  return code.replace(/[\s\-_./]+/g, '');
}

function stripLeadingZerosIfNumeric(code: string): string {
  if (/^\d{6,}$/.test(code)) {
    return code.replace(/^0+/, '') || '0';
  }
  return code;
}

export function findAccessoryByQrCode(
  items: AccessoryItem[],
  rawCode: string
): AccessoryItem | null {
  const target = normalizeQrCode(rawCode);
  if (!target) return null;

  // 1. Exact trimmed case-insensitive match
  const exact = items.find((item) => normalizeQrCode(item.qrCode || '') === target);
  if (exact) return exact;

  // 2. Separator-insensitive match (e.g. CGSM-25W-001 === CGSM25W001)
  const compactTarget = stripCodeSeparators(target);
  if (compactTarget) {
    const compactMatch = items.find((item) => {
      const candidate = stripCodeSeparators(normalizeQrCode(item.qrCode || ''));
      return candidate.length > 0 && candidate === compactTarget;
    });
    if (compactMatch) return compactMatch;

    // 3. EAN-13 / UPC-A numeric leading-zero equivalence (e.g. 012345678905 === 12345678905)
    const numericTarget = stripLeadingZerosIfNumeric(compactTarget);
    if (numericTarget !== compactTarget || /^\d{6,}$/.test(compactTarget)) {
      const numericMatch = items.find((item) => {
        const candidate = stripCodeSeparators(normalizeQrCode(item.qrCode || ''));
        if (!/^\d{6,}$/.test(candidate)) return false;
        return stripLeadingZerosIfNumeric(candidate) === numericTarget;
      });
      if (numericMatch) return numericMatch;
    }
  }

  return null;
}

function normalizeTrSearch(value: string): string {
  return value
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function filterAccessoriesLocally(
  items: AccessoryItem[],
  query: string
): AccessoryItem[] {
  const clean = normalizeTrSearch(query.trim());
  if (!clean) return items;
  const tokens = clean.split(/\s+/).filter(Boolean);
  const compact = stripCodeSeparators(clean);
  return items.filter((item) => {
    const haystack = normalizeTrSearch(
      `${item.name} ${item.category} ${item.visualNotes || ''} ${item.qrCode || ''}`
    );
    if (tokens.every((token) => haystack.includes(token))) {
      return true;
    }
    const qrRaw = normalizeTrSearch(item.qrCode || '');
    return compact.length > 0 && stripCodeSeparators(qrRaw).includes(compact);
  });
}

export function generateAccessoryQrCode(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `CGSM-${num}`;
}

export function computeDeviceSummary(devices: DeviceItem[]) {
  let inStockCount = 0;
  let reservedCount = 0;
  let soldCount = 0;
  let stockPotentialRevenue = 0;

  for (const d of devices) {
    if (d.status === 'Stokta') {
      inStockCount += 1;
      stockPotentialRevenue += d.sellPrice;
    } else if (d.status === 'Rezerve') {
      reservedCount += 1;
      stockPotentialRevenue += d.sellPrice;
    } else {
      soldCount += 1;
    }
  }

  return { inStockCount, reservedCount, soldCount, stockPotentialRevenue };
}

export function computeSharedPoolSummary(items: SharedDevice[]) {
  let availableCount = 0;
  let reservedCount = 0;
  let soldCount = 0;

  for (const item of items) {
    if (item.status === 'Müsait') availableCount += 1;
    else if (item.status === 'Opsiyonlandı') reservedCount += 1;
    else soldCount += 1;
  }

  return { availableCount, reservedCount, soldCount };
}

export function getCreditRemaining(record: Pick<CreditRecord, 'totalAmount' | 'paidAmount'>): number {
  return Math.max(0, record.totalAmount - record.paidAmount);
}

export function computeCreditSummary(credits: CreditRecord[]) {
  let openCount = 0;
  let totalReceivable = 0;
  let totalCollected = 0;

  for (const c of credits) {
    const remaining = getCreditRemaining(c);
    totalReceivable += remaining;
    totalCollected += c.paidAmount;
    if (c.status !== 'Kapandı' && remaining > 0) {
      openCount += 1;
    }
  }

  return { openCount, totalReceivable, totalCollected };
}

export function applyCreditPayment(
  record: CreditRecord,
  paymentAmount: number,
  nowIso: string
): { ok: true; updated: CreditRecord; appliedAmount: number } | { ok: false; error: string } {
  if (record.status === 'Kapandı') {
    return { ok: false, error: 'Bu veresiye hesabı zaten kapanmış.' };
  }
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    return { ok: false, error: 'Tahsilat tutarı 0’dan büyük olmalıdır.' };
  }
  const remaining = getCreditRemaining(record);
  if (paymentAmount > remaining) {
    return {
      ok: false,
      error: `Tahsilat tutarı kalan borçtan (${formatTRY(remaining)}) fazla olamaz.`,
    };
  }

  const nextPaid = record.paidAmount + paymentAmount;
  const nextRemaining = Math.max(0, record.totalAmount - nextPaid);
  const nextStatus: CreditStatus = nextRemaining === 0 ? 'Kapandı' : 'Kısmi';

  return {
    ok: true,
    appliedAmount: paymentAmount,
    updated: {
      ...record,
      paidAmount: nextPaid,
      status: nextStatus,
      updatedAt: nowIso,
    },
  };
}

export function computeCashSummary(entries: CashEntry[]) {
  let totalIncome = 0;
  let totalExpense = 0;
  let nakitNet = 0;
  let kartNet = 0;
  let havaleNet = 0;

  for (const entry of entries) {
    const signed = entry.type === 'Gelir' ? entry.amount : -entry.amount;
    if (entry.type === 'Gelir') {
      totalIncome += entry.amount;
    } else {
      totalExpense += entry.amount;
    }

    if (entry.paymentMethod === 'Nakit') nakitNet += signed;
    else if (entry.paymentMethod === 'Kart / POS') kartNet += signed;
    else havaleNet += signed;
  }

  return {
    totalIncome,
    totalExpense,
    netBalance: totalIncome - totalExpense,
    nakitNet,
    kartNet,
    havaleNet,
  };
}

// --- Blueprint-Synchronized Input Validators ---

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateRepairInput(input: {
  customerName?: string;
  phone?: string;
  deviceModel?: string;
  imei?: string;
  issue?: string;
  estimatedPrice?: number;
  deposit?: number;
  notes?: string;
  warrantyMonths?: number;
}): ValidationResult {
  const customerName = (input.customerName ?? '').trim();
  const phone = (input.phone ?? '').trim();
  const deviceModel = (input.deviceModel ?? 'Teknik Servis').trim() || 'Teknik Servis';
  const imei = (input.imei ?? '').trim();
  const issue = (input.issue ?? '').trim();
  const notes = (input.notes ?? '').trim();
  const estimatedPrice = input.estimatedPrice ?? 0;
  const deposit = input.deposit ?? 0;
  const warrantyMonths = input.warrantyMonths ?? 0;

  if (customerName.length > 100) {
    return { valid: false, error: 'Adı soyadı en fazla 100 karakter olmalıdır.' };
  }
  if (phone.length > 30) {
    return { valid: false, error: 'Telefon numarası en fazla 30 karakter olmalıdır.' };
  }
  if (deviceModel.length > 100) {
    return { valid: false, error: 'Cihaz bilgisi en fazla 100 karakter olmalıdır.' };
  }
  if (imei.length > 32) {
    return { valid: false, error: 'IMEI / Seri No en fazla 32 karakter olabilir.' };
  }
  if (issue.length > 300) {
    return { valid: false, error: 'Açıklamalar en fazla 300 karakter olmalıdır.' };
  }
  if (!Number.isFinite(estimatedPrice) || estimatedPrice < 0 || estimatedPrice > 10_000_000) {
    return { valid: false, error: 'İşlem ücreti 0 veya üzerinde geçerli bir tutar olmalıdır.' };
  }
  if (!Number.isFinite(deposit) || deposit < 0 || deposit > estimatedPrice) {
    return { valid: false, error: 'Alınan tutar 0 ile işlem ücreti arasında olmalıdır.' };
  }
  if (notes.length > 500) {
    return { valid: false, error: 'Not alanı en fazla 500 karakter olabilir.' };
  }
  if (!WARRANTY_MONTH_OPTIONS.includes(warrantyMonths as WarrantyMonths)) {
    return { valid: false, error: 'Garanti süresi Garantisiz, 1, 3, 6 veya 9 ay olmalıdır.' };
  }
  return { valid: true };
}

export function validateAccessoryInput(input: {
  name: string;
  costPrice: number;
  salePrice: number;
  stock: number;
  minStock: number;
  qrCode?: string;
  visualNotes?: string;
}): ValidationResult {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: 'Aksesuar adı en az 2, en fazla 120 karakter olmalıdır.' };
  }
  if (!Number.isFinite(input.costPrice) || input.costPrice < 0 || input.costPrice > 1_000_000) {
    return { valid: false, error: 'Alış fiyatı geçersiz.' };
  }
  if (!Number.isFinite(input.salePrice) || input.salePrice < 0 || input.salePrice > 1_000_000) {
    return { valid: false, error: 'Satış fiyatı geçersiz.' };
  }
  if (!Number.isInteger(input.stock) || input.stock < 0 || input.stock > 100_000) {
    return { valid: false, error: 'Stok adedi 0 veya pozitif tam sayı olmalıdır.' };
  }
  if (!Number.isInteger(input.minStock) || input.minStock < 0 || input.minStock > 10_000) {
    return { valid: false, error: 'Kritik stok sınırı 0 veya pozitif tam sayı olmalıdır.' };
  }
  if ((input.qrCode ?? '').trim().length > 120) {
    return { valid: false, error: 'QR kodu en fazla 120 karakter olabilir.' };
  }
  if ((input.visualNotes ?? '').trim().length > 300) {
    return { valid: false, error: 'Görsel not en fazla 300 karakter olabilir.' };
  }
  return { valid: true };
}

export function validateDeviceInput(input: {
  brandModel: string;
  specs: string;
  imei: string;
  buyPrice: number;
  sellPrice: number;
}): ValidationResult {
  const brandModel = input.brandModel.trim();
  if (brandModel.length < 2 || brandModel.length > 120) {
    return { valid: false, error: 'Marka ve model en az 2, en fazla 120 karakter olmalıdır.' };
  }
  if (input.specs.trim().length > 120) {
    return { valid: false, error: 'Özellikler en fazla 120 karakter olabilir.' };
  }
  if (input.imei.trim().length > 32) {
    return { valid: false, error: 'IMEI en fazla 32 karakter olabilir.' };
  }
  if (!Number.isFinite(input.buyPrice) || input.buyPrice < 0 || input.buyPrice > 10_000_000) {
    return { valid: false, error: 'Alış fiyatı geçersiz.' };
  }
  if (!Number.isFinite(input.sellPrice) || input.sellPrice < 0 || input.sellPrice > 10_000_000) {
    return { valid: false, error: 'Satış fiyatı geçersiz.' };
  }
  return { valid: true };
}

export function validateSharedDeviceInput(input: {
  dealerName: string;
  brandModel: string;
  specs: string;
  poolPrice: number;
  contactPhone: string;
  notes: string;
}): ValidationResult {
  if (input.dealerName.trim().length < 2 || input.dealerName.trim().length > 100) {
    return { valid: false, error: 'Bayi / mağaza adı en az 2 karakter olmalıdır.' };
  }
  if (input.brandModel.trim().length < 2 || input.brandModel.trim().length > 120) {
    return { valid: false, error: 'Cihaz marka ve modeli en az 2 karakter olmalıdır.' };
  }
  if (input.specs.trim().length > 120) {
    return { valid: false, error: 'Özellikler en fazla 120 karakter olabilir.' };
  }
  if (!Number.isFinite(input.poolPrice) || input.poolPrice < 0 || input.poolPrice > 10_000_000) {
    return { valid: false, error: 'Havuz fiyatı geçersiz.' };
  }
  if (input.contactPhone.trim().length > 30) {
    return { valid: false, error: 'İletişim telefonu en fazla 30 karakter olabilir.' };
  }
  if (input.notes.trim().length > 300) {
    return { valid: false, error: 'Not en fazla 300 karakter olabilir.' };
  }
  return { valid: true };
}

export function validateCreditInput(input: {
  customerName: string;
  phone: string;
  description: string;
  totalAmount: number;
  paidAmount: number;
}): ValidationResult {
  if (input.customerName.trim().length < 2 || input.customerName.trim().length > 100) {
    return { valid: false, error: 'Müşteri adı en az 2 karakter olmalıdır.' };
  }
  if (input.phone.trim().length < 7 || input.phone.trim().length > 30) {
    return { valid: false, error: 'Geçerli bir telefon numarası girin (en az 7 karakter).' };
  }
  if (input.description.trim().length < 2 || input.description.trim().length > 250) {
    return { valid: false, error: 'Açıklama en az 2 karakter olmalıdır.' };
  }
  if (!Number.isFinite(input.totalAmount) || input.totalAmount <= 0 || input.totalAmount > 10_000_000) {
    return { valid: false, error: 'Toplam borç tutarı 0’dan büyük olmalıdır.' };
  }
  if (!Number.isFinite(input.paidAmount) || input.paidAmount < 0 || input.paidAmount > input.totalAmount) {
    return { valid: false, error: 'Peşin ödenen tutar toplam borçtan büyük olamaz.' };
  }
  return { valid: true };
}

export function validateCashEntryInput(input: {
  type: CashType;
  description: string;
  amount: number;
}): ValidationResult {
  if (input.type !== 'Gelir' && input.type !== 'Gider') {
    return { valid: false, error: 'İşlem türü Gelir veya Gider olmalıdır.' };
  }
  if (input.description.trim().length < 2 || input.description.trim().length > 250) {
    return { valid: false, error: 'Açıklama en az 2, en fazla 250 karakter olmalıdır.' };
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 10_000_000) {
    return { valid: false, error: 'Tutar 0’dan büyük olmalıdır.' };
  }
  return { valid: true };
}
