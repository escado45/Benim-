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

export function filterCentralDealers(
  dealers: CentralDealerProfile[],
  filters: {
    city?: string;
    status?: 'all' | CentralDealerStatus;
    search?: string;
  }
): CentralDealerProfile[] {
  const city = (filters.city ?? '').trim();
  const status = filters.status ?? 'all';
  const q = (filters.search ?? '').trim().toLowerCase();

  return dealers.filter((dealer) => {
    if (status !== 'all' && dealer.status !== status) return false;
    if (city && city !== 'ALL' && dealer.city !== city) return false;
    if (!q) return true;
    return (
      dealer.dealerName.toLowerCase().includes(q) ||
      dealer.dealerId.toLowerCase().includes(q) ||
      dealer.email.toLowerCase().includes(q) ||
      dealer.username.toLowerCase().includes(q) ||
      dealer.city.toLowerCase().includes(q) ||
      dealer.phone.toLowerCase().includes(q)
    );
  });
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
