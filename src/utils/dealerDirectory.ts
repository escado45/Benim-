export type CentralDealerStatus = 'active' | 'frozen' | 'deleted';

export interface CentralDealerProfile {
  uid: string;
  dealerId: string;
  dealerName: string;
  city: string;
  email: string;
  username: string;
  phone: string;
  role: 'dealer';
  status: CentralDealerStatus;
  statusReason: string;
  canSharePool: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string;
  lastActiveAt: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SuperAdminProfile {
  uid: string;
  email: string;
  role: 'super_admin';
  passwordChanged: boolean;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export type CentralDeviceStatus = 'active' | 'revoked';

export interface CentralDeviceRecord {
  deviceId: string;
  identityCode: string;
  dealerUid: string;
  dealerId: string;
  dealerName: string;
  email: string;
  city: string;
  role: 'admin' | 'dealer';
  platform: 'android-apk' | 'web-mobile' | 'web-desktop';
  deviceModel: string;
  osVersion: string;
  appVersion: string;
  status: CentralDeviceStatus;
  statusReason: string;
  lastActiveAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CentralAuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
  createdAt: string;
}

export interface DealerCredentialRecord {
  uid: string;
  email: string;
  currentPassword: string;
  updatedByRole: 'admin' | 'dealer';
  updatedAt: string;
}

export interface OrphanedDeletedDealerCandidate {
  uid: string;
  dealerId: string;
  dealerName: string;
  city: string;
  email: string;
  lastActiveAt: string;
  deviceModel: string;
}

export const TURKEY_CITIES: readonly string[] = [
  'Adana',
  'Adıyaman',
  'Afyonkarahisar',
  'Ağrı',
  'Aksaray',
  'Amasya',
  'Ankara',
  'Antalya',
  'Ardahan',
  'Artvin',
  'Aydın',
  'Balıkesir',
  'Bartın',
  'Batman',
  'Bayburt',
  'Bilecik',
  'Bingöl',
  'Bitlis',
  'Bolu',
  'Burdur',
  'Bursa',
  'Çanakkale',
  'Çankırı',
  'Çorum',
  'Denizli',
  'Diyarbakır',
  'Düzce',
  'Edirne',
  'Elazığ',
  'Erzincan',
  'Erzurum',
  'Eskişehir',
  'Gaziantep',
  'Giresun',
  'Gümüşhane',
  'Hakkari',
  'Hatay',
  'Iğdır',
  'Isparta',
  'İstanbul',
  'İzmir',
  'Kahramanmaraş',
  'Karabük',
  'Karaman',
  'Kars',
  'Kastamonu',
  'Kayseri',
  'Kırıkkale',
  'Kırklareli',
  'Kırşehir',
  'Kilis',
  'Kocaeli',
  'Konya',
  'Kütahya',
  'Malatya',
  'Manisa',
  'Mardin',
  'Mersin',
  'Muğla',
  'Muş',
  'Nevşehir',
  'Niğde',
  'Ordu',
  'Osmaniye',
  'Rize',
  'Sakarya',
  'Samsun',
  'Siirt',
  'Sinop',
  'Sivas',
  'Şanlıurfa',
  'Şırnak',
  'Tekirdağ',
  'Tokat',
  'Trabzon',
  'Tunceli',
  'Uşak',
  'Van',
  'Yalova',
  'Yozgat',
  'Zonguldak',
] as const;

const CITY_PLATE_CODES: Record<string, string> = {
  Adana: '01',
  Adıyaman: '02',
  Afyonkarahisar: '03',
  Ağrı: '04',
  Amasya: '05',
  Ankara: '06',
  Antalya: '07',
  Artvin: '08',
  Aydın: '09',
  Balıkesir: '10',
  Bilecik: '11',
  Bingöl: '12',
  Bitlis: '13',
  Bolu: '14',
  Burdur: '15',
  Bursa: '16',
  Çanakkale: '17',
  Çankırı: '18',
  Çorum: '19',
  Denizli: '20',
  Diyarbakır: '21',
  Edirne: '22',
  Elazığ: '23',
  Erzincan: '24',
  Erzurum: '25',
  Eskişehir: '26',
  Gaziantep: '27',
  Giresun: '28',
  Gümüşhane: '29',
  Hakkari: '30',
  Hatay: '31',
  Isparta: '32',
  Mersin: '33',
  İstanbul: '34',
  İzmir: '35',
  Kars: '36',
  Kastamonu: '37',
  Kayseri: '38',
  Kırklareli: '39',
  Kırşehir: '40',
  Kocaeli: '41',
  Konya: '42',
  Kütahya: '43',
  Malatya: '44',
  Manisa: '45',
  Kahramanmaraş: '46',
  Mardin: '47',
  Muğla: '48',
  Muş: '49',
  Nevşehir: '50',
  Niğde: '51',
  Ordu: '52',
  Rize: '53',
  Sakarya: '54',
  Samsun: '55',
  Siirt: '56',
  Sinop: '57',
  Sivas: '58',
  Tekirdağ: '59',
  Tokat: '60',
  Trabzon: '61',
  Tunceli: '62',
  Şanlıurfa: '63',
  Uşak: '64',
  Van: '65',
  Yozgat: '66',
  Zonguldak: '67',
  Aksaray: '68',
  Bayburt: '69',
  Karaman: '70',
  Kırıkkale: '71',
  Batman: '72',
  Şırnak: '73',
  Bartın: '74',
  Ardahan: '75',
  Iğdır: '76',
  Yalova: '77',
  Karabük: '78',
  Kilis: '79',
  Osmaniye: '80',
  Düzce: '81',
};

export function generateDealerCode(city: string, randomSeed?: number): string {
  const plate = CITY_PLATE_CODES[city.trim()] ?? '00';
  const rand =
    typeof randomSeed === 'number'
      ? Math.abs(Math.floor(randomSeed)) % 9000 + 1000
      : Math.floor(1000 + Math.random() * 9000);
  return `BAYI-${plate}-${rand}`;
}

export interface CreateDealerFormInput {
  dealerName: string;
  city: string;
  email: string;
  username: string;
  phone: string;
  temporaryPassword: string;
}

export function validateCreateDealerInput(
  input: CreateDealerFormInput
): { ok: true; normalized: CreateDealerFormInput } | { ok: false; error: string } {
  const dealerName = input.dealerName.trim();
  const city = input.city.trim();
  const email = input.email.trim().toLowerCase();
  const username = input.username.trim().toLowerCase();
  const phone = input.phone.trim();
  const temporaryPassword = input.temporaryPassword.trim();

  if (dealerName.length < 2 || dealerName.length > 100) {
    return { ok: false, error: 'Bayi adı en az 2, en fazla 100 karakter olmalıdır.' };
  }
  if (!city || city.length < 2 || city.length > 40) {
    return { ok: false, error: 'Lütfen bayinin bulunduğu şehri seçin.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    return { ok: false, error: 'Geçerli bir bayi e-posta adresi girin.' };
  }
  if (username.length < 2 || username.length > 40 || !/^[a-z0-9._-]+$/.test(username)) {
    return {
      ok: false,
      error: 'Kullanıcı adı 2-40 karakter olmalı ve yalnızca harf, rakam, nokta, tire veya alt çizgi içermelidir.',
    };
  }
  if (phone.length > 30) {
    return { ok: false, error: 'Telefon numarası en fazla 30 karakter olabilir.' };
  }
  if (temporaryPassword.length < 6 || temporaryPassword.length > 64) {
    return { ok: false, error: 'Geçici şifre en az 6 karakter uzunluğunda olmalıdır.' };
  }

  return {
    ok: true,
    normalized: {
      dealerName,
      city,
      email,
      username,
      phone,
      temporaryPassword,
    },
  };
}

export function validatePasswordChangeInput(
  newPassword: string,
  confirmPassword: string,
  currentPassword?: string,
  requireCurrent = false
): { ok: true } | { ok: false; error: string } {
  const cleanNew = newPassword.trim();
  const cleanConfirm = confirmPassword.trim();
  const cleanCurrent = (currentPassword ?? '').trim();

  if (requireCurrent && !cleanCurrent) {
    return { ok: false, error: 'Mevcut şifrenizi girin.' };
  }
  if (cleanNew.length < 6) {
    return { ok: false, error: 'Yeni şifre en az 6 karakter olmalıdır.' };
  }
  if (cleanNew.length > 64) {
    return { ok: false, error: 'Yeni şifre en fazla 64 karakter olabilir.' };
  }
  if (cleanNew !== cleanConfirm) {
    return { ok: false, error: 'Yeni şifre ve şifre tekrarı eşleşmiyor.' };
  }
  if (cleanCurrent && cleanNew === cleanCurrent) {
    return { ok: false, error: 'Yeni şifre mevcut şifreden farklı olmalıdır.' };
  }
  return { ok: true };
}

export interface AdminDealerPasswordChangeInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export function validateAdminDealerPasswordChange(
  input: AdminDealerPasswordChangeInput
):
  | { ok: true; currentPassword: string; newPassword: string }
  | { ok: false; error: string } {
  const currentPassword = input.currentPassword.trim();
  const newPassword = input.newPassword.trim();
  const confirmPassword = input.confirmPassword.trim();

  if (currentPassword.length < 4 || currentPassword.length > 64) {
    return {
      ok: false,
      error:
        'Firebase şifresini doğrudan güncellemek için bayinin mevcut şifresini eksiksiz girin.',
    };
  }
  if (newPassword.length < 6) {
    return { ok: false, error: 'Yeni şifre en az 6 karakter uzunluğunda olmalıdır.' };
  }
  if (newPassword.length > 64) {
    return { ok: false, error: 'Yeni şifre en fazla 64 karakter olabilir.' };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: 'Yeni şifre ve şifre tekrarı eşleşmiyor.' };
  }
  if (newPassword === currentPassword) {
    return { ok: false, error: 'Yeni şifre bayinin mevcut şifresinden farklı olmalıdır.' };
  }

  return { ok: true, currentPassword, newPassword };
}

export function maskPasswordForDisplay(
  password: string | undefined | null,
  revealed: boolean
): string {
  const clean = (password ?? '').trim();
  if (!clean) return '';
  if (revealed) return clean;
  return '•'.repeat(Math.min(12, Math.max(6, clean.length)));
}

export function generateDealerPassword(seed?: number): string {
  const prefixes = ['Cadde', 'Gsm', 'Bayi', 'Mobil'];
  const idx =
    typeof seed === 'number'
      ? Math.abs(Math.floor(seed)) % prefixes.length
      : Math.floor(Math.random() * prefixes.length);
  const digits =
    typeof seed === 'number'
      ? (Math.abs(Math.floor(seed * 7919)) % 9000) + 1000
      : Math.floor(1000 + Math.random() * 9000);
  return `${prefixes[idx]}${digits}`;
}

export const DEALER_ONLINE_THRESHOLD_MS = 65_000;

export interface DealerPresenceInfo {
  isOnline: boolean;
  lastSeenAt: string;
  label: string;
  relativeTime: string;
  onlineDeviceCount: number;
  totalDeviceCount: number;
}

export function isTimestampOnline(
  iso: string | undefined | null,
  nowMs = Date.now(),
  thresholdMs = DEALER_ONLINE_THRESHOLD_MS
): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  const diff = nowMs - ts;
  return diff >= -15_000 && diff <= thresholdMs;
}

export function formatRelativeActivityTr(
  iso: string | undefined | null,
  nowMs = Date.now()
): string {
  if (!iso) return 'Henüz bağlantı yok';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Henüz bağlantı yok';
  const diffMs = Math.max(0, nowMs - ts);
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 45) return 'Az önce aktif';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} saat önce`;
  const days = Math.floor(hours / 24);
  return `${days} gün önce`;
}

export function getDealerPresence(
  dealer: CentralDealerProfile,
  devices: readonly CentralDeviceRecord[],
  nowMs = Date.now()
): DealerPresenceInfo {
  const dealerDevices = devices.filter(
    (d) => d.role === 'dealer' && d.dealerUid === dealer.uid
  );
  let latestSeenAt = dealer.lastActiveAt || '';
  let latestMs = Number.isFinite(Date.parse(latestSeenAt)) ? Date.parse(latestSeenAt) : -1;
  let onlineDeviceCount = 0;

  for (const dev of dealerDevices) {
    if (dev.status === 'revoked') continue;
    const devMs = Date.parse(dev.lastActiveAt || '');
    if (Number.isFinite(devMs) && devMs > latestMs) {
      latestMs = devMs;
      latestSeenAt = dev.lastActiveAt;
    }
    if (isTimestampOnline(dev.lastActiveAt, nowMs)) {
      onlineDeviceCount += 1;
    }
  }

  const isOnline =
    dealer.status === 'active' &&
    (onlineDeviceCount > 0 || isTimestampOnline(latestSeenAt, nowMs));

  return {
    isOnline,
    lastSeenAt: latestSeenAt,
    label: isOnline ? 'İnternete Bağlı' : 'Çevrimdışı',
    relativeTime: formatRelativeActivityTr(latestSeenAt, nowMs),
    onlineDeviceCount,
    totalDeviceCount: dealerDevices.length,
  };
}

export type CentralDeviceFilterMode =
  | 'all'
  | 'online'
  | 'offline'
  | 'admin'
  | 'dealer'
  | 'revoked';

function normalizeSearchTr(text: string): string {
  return text
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function filterCentralDevices(
  devices: readonly CentralDeviceRecord[],
  options: {
    search?: string;
    mode?: CentralDeviceFilterMode;
    nowMs?: number;
  }
): CentralDeviceRecord[] {
  const q = normalizeSearchTr((options.search ?? '').trim());
  const mode = options.mode ?? 'all';
  const nowMs = options.nowMs ?? Date.now();

  return devices.filter((d) => {
    const online = d.status !== 'revoked' && isTimestampOnline(d.lastActiveAt, nowMs);
    if (mode === 'online' && !online) return false;
    if (mode === 'offline' && online) return false;
    if (mode === 'admin' && d.role !== 'admin') return false;
    if (mode === 'dealer' && d.role !== 'dealer') return false;
    if (mode === 'revoked' && d.status !== 'revoked') return false;
    if (!q) return true;
    return (
      normalizeSearchTr(d.deviceModel).includes(q) ||
      normalizeSearchTr(d.dealerName).includes(q) ||
      normalizeSearchTr(d.dealerId).includes(q) ||
      normalizeSearchTr(d.email).includes(q) ||
      normalizeSearchTr(d.identityCode).includes(q) ||
      normalizeSearchTr(d.city).includes(q)
    );
  });
}

export function filterCentralDealers(
  dealers: CentralDealerProfile[],
  filters: {
    city?: string;
    status?: 'all' | CentralDealerStatus;
    presence?: 'all' | 'online' | 'offline';
    onlineUids?: ReadonlySet<string>;
    search?: string;
    excludeDeleted?: boolean;
  }
): CentralDealerProfile[] {
  const city = (filters.city ?? '').trim();
  const status = filters.status ?? 'all';
  const presence = filters.presence ?? 'all';
  const onlineUids = filters.onlineUids;
  const q = normalizeSearchTr((filters.search ?? '').trim());

  return dealers.filter((dealer) => {
    if (filters.excludeDeleted && dealer.status === 'deleted') return false;
    if (status !== 'all' && dealer.status !== status) return false;
    if (presence === 'online' && onlineUids && !onlineUids.has(dealer.uid)) return false;
    if (presence === 'offline' && onlineUids && onlineUids.has(dealer.uid)) return false;
    if (city && city !== 'ALL' && dealer.city !== city) return false;
    if (!q) return true;
    return (
      normalizeSearchTr(dealer.dealerName).includes(q) ||
      normalizeSearchTr(dealer.dealerId).includes(q) ||
      normalizeSearchTr(dealer.email).includes(q) ||
      normalizeSearchTr(dealer.username).includes(q) ||
      normalizeSearchTr(dealer.city).includes(q) ||
      normalizeSearchTr(dealer.phone).includes(q)
    );
  });
}

export function deriveSafeUsernameFromEmail(email: string, fallbackName = ''): string {
  const raw = (email.split('@')[0] || fallbackName || 'bayi')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  if (raw.length >= 2) return raw;
  return `bayi_${raw || 'hesap'}`;
}

/**
 * Finds previously hard-deleted dealers whose Firestore `dealers/{uid}` document
 * was removed before soft-delete existed, but whose real Firebase Auth UID, email,
 * dealerId, dealerName, and city are still preserved in `registered_devices`.
 */
export function extractOrphanedDeletedDealers(
  dealers: readonly CentralDealerProfile[],
  devices: readonly CentralDeviceRecord[]
): OrphanedDeletedDealerCandidate[] {
  const existingUids = new Set(dealers.map((d) => d.uid));
  const byUid = new Map<string, OrphanedDeletedDealerCandidate>();

  for (const dev of devices) {
    if (dev.role !== 'dealer') continue;
    const uid = dev.dealerUid.trim();
    const email = dev.email.trim().toLowerCase();
    if (!uid || !email || existingUids.has(uid)) continue;

    const prev = byUid.get(uid);
    if (!prev || dev.lastActiveAt.localeCompare(prev.lastActiveAt) > 0) {
      byUid.set(uid, {
        uid,
        dealerId: dev.dealerId.trim() || generateDealerCode(dev.city || 'İstanbul'),
        dealerName: dev.dealerName.trim() || email.split('@')[0] || 'Silinmiş Bayi',
        city: dev.city.trim() || 'İstanbul',
        email,
        lastActiveAt: dev.lastActiveAt || dev.updatedAt || dev.createdAt,
        deviceModel: dev.deviceModel,
      });
    }
  }

  return Array.from(byUid.values()).sort((a, b) =>
    b.lastActiveAt.localeCompare(a.lastActiveAt)
  );
}

export function canDealerAccessSystem(
  dealer: CentralDealerProfile | null | undefined
): { allowed: true } | { allowed: false; reason: string } {
  if (!dealer) {
    return {
      allowed: false,
      reason: 'Bu hesap yetkili bir Cadde GSM bayisi olarak tanımlı değil.',
    };
  }
  if (dealer.role !== 'dealer' || !dealer.dealerId) {
    return {
      allowed: false,
      reason: 'Bayi rol doğrulaması başarısız oldu. Erişim engellendi.',
    };
  }
  if (dealer.status === 'frozen') {
    return {
      allowed: false,
      reason:
        dealer.statusReason ||
        'Bayi hesabınız baş yönetici tarafından geçici olarak dondurulmuştur.',
    };
  }
  if (dealer.status === 'deleted') {
    return {
      allowed: false,
      reason: 'Bu bayi hesabının sistem erişimi iptal edilmiştir.',
    };
  }
  return { allowed: true };
}
