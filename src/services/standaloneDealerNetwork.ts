import type {
  AdminDealerSummary,
  AuditLogEntry,
  DealerStatus,
  NetworkSecuritySettings,
  PublicDealerListing,
} from '../types/dealerNetwork';

const STANDALONE_STORE_KEY = 'cadde_gsm_standalone_network_v1';
const MAX_DEALERS = 25;
const MAX_PHOTOS_PER_PRODUCT = 4;
const ALLOWED_MIME_PREFIXES = ['data:image/jpeg;base64,', 'data:image/png;base64,', 'data:image/webp;base64,'];

interface StoredDealerRecord extends AdminDealerSummary {
  passwordHash: string;
}

interface StandaloneNetworkState {
  adminEmail: string | null;
  adminPasscodeHash: string | null;
  adminSessionVersion: number;
  settings: NetworkSecuritySettings;
  bannedDeviceIds: string[];
  dealers: StoredDealerRecord[];
  listings: PublicDealerListing[];
  auditLogs: AuditLogEntry[];
}

interface MemorySession {
  token: string;
  role: 'admin' | 'dealer';
  sub: string;
  sv: number;
  gsv: number;
  exp: number;
}

interface RateBucket {
  failures: number;
  lockedUntil: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StandaloneRequestOptions {
  method?: string;
  token?: string | null;
  body?: unknown;
  deviceId?: string;
}

export class StandaloneApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

function isValidEmail(raw: string): boolean {
  const clean = normalizeEmail(raw);
  return clean.length >= 5 && clean.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

async function derivePbkdf2Hash(secret: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const keyMaterial = await subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: encoder.encode(saltHex),
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return bytesToHex(new Uint8Array(derived));
  }
  // Fallback deterministic mixing if SubtleCrypto is ever unavailable in an old WebView
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const input = `${saltHex}:${secret}:cadde_gsm_v1`;
  for (let round = 0; round < 64; round += 1) {
    for (let i = 0; i < input.length; i += 1) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (ch + round), 0x85ebca6b) >>> 0;
    }
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

async function hashSecretWeb(secret: string): Promise<string> {
  const salt = randomHex(16);
  const digest = await derivePbkdf2Hash(secret, salt);
  return `pbkdf2_v1:${salt}:${digest}`;
}

async function verifySecretWeb(secret: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2_v1') return false;
  const [, salt, expected] = parts;
  const computed = await derivePbkdf2Hash(secret, salt);
  return constantTimeEqual(computed, expected);
}

function defaultState(): StandaloneNetworkState {
  return {
    adminEmail: null,
    adminPasscodeHash: null,
    adminSessionVersion: 1,
    settings: {
      globalLock: false,
      globalLockMessage: 'Bayi ağı şu anda yönetici tarafından geçici olarak kilitlenmiştir.',
      globalSessionVersion: 1,
      maxDealers: MAX_DEALERS,
    },
    bannedDeviceIds: [],
    dealers: [],
    listings: [],
    auditLogs: [],
  };
}

function sanitizeDealer(d: StoredDealerRecord): AdminDealerSummary {
  const { passwordHash: _omitted, ...safe } = d;
  return safe;
}

export class StandaloneDealerEngine {
  private storage: StorageLike | null;
  private state: StandaloneNetworkState;
  private sessions = new Map<string, MemorySession>();
  private rateBuckets = new Map<string, RateBucket>();

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.state = this.loadState();
  }

  private loadState(): StandaloneNetworkState {
    if (!this.storage) return defaultState();
    try {
      const raw = this.storage.getItem(STANDALONE_STORE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw) as Partial<StandaloneNetworkState>;
      const base = defaultState();
      return {
        adminEmail:
          typeof parsed.adminEmail === 'string' && isValidEmail(parsed.adminEmail)
            ? normalizeEmail(parsed.adminEmail)
            : null,
        adminPasscodeHash:
          typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : null,
        adminSessionVersion:
          typeof parsed.adminSessionVersion === 'number' ? parsed.adminSessionVersion : 1,
        settings: {
          ...base.settings,
          ...(parsed.settings ?? {}),
          maxDealers: MAX_DEALERS,
        },
        bannedDeviceIds: Array.isArray(parsed.bannedDeviceIds) ? parsed.bannedDeviceIds : [],
        dealers: Array.isArray(parsed.dealers) ? parsed.dealers : [],
        listings: Array.isArray(parsed.listings) ? parsed.listings : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
    } catch {
      return defaultState();
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STANDALONE_STORE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors
    }
  }

  private appendAudit(actor: string, action: string, target: string, details: string): void {
    const entry: AuditLogEntry = {
      id: `aud_${randomHex(6)}`,
      actor,
      action,
      target,
      details: details.slice(0, 240),
      createdAt: new Date().toISOString(),
    };
    this.state.auditLogs = [entry, ...this.state.auditLogs].slice(0, 150);
  }

  private checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const bucket = this.rateBuckets.get(key);
    if (!bucket) return { allowed: true, retryAfterSec: 0 };
    if (bucket.lockedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((bucket.lockedUntil - now) / 1000) };
    }
    if (bucket.lockedUntil > 0 && bucket.lockedUntil <= now) {
      this.rateBuckets.delete(key);
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  private recordFailure(key: string): { locked: boolean; remainingAttempts: number } {
    const bucket = this.rateBuckets.get(key) ?? { failures: 0, lockedUntil: 0 };
    bucket.failures += 1;
    if (bucket.failures >= 5) {
      bucket.lockedUntil = Date.now() + 5 * 60 * 1000;
      this.rateBuckets.set(key, bucket);
      return { locked: true, remainingAttempts: 0 };
    }
    this.rateBuckets.set(key, bucket);
    return { locked: false, remainingAttempts: 5 - bucket.failures };
  }

  private issueToken(role: 'admin' | 'dealer', sub: string, sv: number): string {
    const token = `stk_${randomHex(24)}`;
    this.sessions.set(token, {
      token,
      role,
      sub,
      sv,
      gsv: this.state.settings.globalSessionVersion,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    });
    return token;
  }

  private requireAdmin(token?: string | null): void {
    if (!token) {
      throw new StandaloneApiError('Yönetici oturumu gerekli.', 401, 'UNAUTHORIZED');
    }
    const sess = this.sessions.get(token);
    if (
      !sess ||
      sess.role !== 'admin' ||
      sess.exp <= Date.now() ||
      sess.sv !== this.state.adminSessionVersion
    ) {
      throw new StandaloneApiError(
        'Yönetici oturumu geçersiz veya süresi dolmuş.',
        401,
        'SESSION_REVOKED'
      );
    }
  }

  private requireDealer(token?: string | null, deviceId?: string): StoredDealerRecord {
    if (!token) {
      throw new StandaloneApiError('Bayi oturumu gerekli.', 401, 'UNAUTHORIZED');
    }
    const sess = this.sessions.get(token);
    if (!sess || sess.role !== 'dealer' || sess.exp <= Date.now()) {
      throw new StandaloneApiError('Bayi oturumu geçersiz.', 401, 'SESSION_REVOKED');
    }
    const dealer = this.state.dealers.find((d) => d.id === sess.sub);
    if (!dealer) {
      throw new StandaloneApiError('Bayi kaydı silinmiş.', 401, 'REMOTE_WIPED');
    }
    if (dealer.status === 'wiped' || dealer.wipeRequested) {
      throw new StandaloneApiError(
        'Erişiminiz ve uygulama verileriniz yönetici tarafından uzaktan sıfırlandı.',
        403,
        'REMOTE_WIPED'
      );
    }
    if (deviceId && this.state.bannedDeviceIds.includes(deviceId)) {
      throw new StandaloneApiError(
        'Bu cihazın sisteme erişimi yönetici tarafından iptal edildi.',
        403,
        'REMOTE_WIPED'
      );
    }
    if (this.state.settings.globalLock) {
      throw new StandaloneApiError(
        this.state.settings.globalLockMessage || 'Sistem yönetici tarafından kilitlenmiştir.',
        423,
        'GLOBAL_LOCKED'
      );
    }
    if (dealer.status === 'locked') {
      throw new StandaloneApiError(
        dealer.lockReason || 'Bayi hesabınız yönetici tarafından uzaktan kilitlendi.',
        403,
        'DEALER_LOCKED'
      );
    }
    if (
      sess.gsv !== this.state.settings.globalSessionVersion ||
      sess.sv !== dealer.sessionVersion
    ) {
      throw new StandaloneApiError(
        'Oturumunuz yönetici tarafından sonlandırıldı. Lütfen tekrar giriş yapın.',
        401,
        'SESSION_REVOKED'
      );
    }
    dealer.lastSeenAt = new Date().toISOString();
    return dealer;
  }

  async handle<T>(rawPath: string, options: StandaloneRequestOptions = {}): Promise<T> {
    // Re-sync from storage in case storage was updated/cleared externally
    this.state = this.loadState();

    const method = (options.method ?? 'GET').toUpperCase();
    const [pathname, queryString] = rawPath.split('?');
    const query = new URLSearchParams(queryString || '');
    const body = (options.body ?? {}) as Record<string, unknown>;
    const deviceId = (options.deviceId || '').trim().slice(0, 64);

    // 1. GET /status
    if (method === 'GET' && pathname === '/status') {
      return {
        adminConfigured: Boolean(this.state.adminPasscodeHash),
        adminEmailConfigured: Boolean(this.state.adminEmail),
        adminUsesEnv: false,
        globalLock: this.state.settings.globalLock,
        globalLockMessage: this.state.settings.globalLockMessage,
        dealerCount: this.state.dealers.length,
        maxDealers: MAX_DEALERS,
        deviceBanned: Boolean(deviceId && this.state.bannedDeviceIds.includes(deviceId)),
      } as T;
    }

    // 2. GET /public-listings
    if (method === 'GET' && pathname === '/public-listings') {
      const approved = this.state.listings
        .filter((l) => l.approvalStatus === 'approved')
        .sort((a, b) => (b.approvedAt || b.createdAt).localeCompare(a.approvedAt || a.createdAt));
      return { listings: approved } as T;
    }

    // 3. POST /admin/setup
    if (method === 'POST' && pathname === '/admin/setup') {
      if (this.state.adminPasscodeHash) {
        throw new StandaloneApiError(
          'Yönetici hesabı zaten tanımlı. Lütfen giriş ekranını kullanın.',
          409
        );
      }
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      if (!isValidEmail(email)) {
        throw new StandaloneApiError('Geçerli bir yönetici Gmail / e-posta adresi girin.', 400);
      }
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      if (passcode.length < 4 || passcode.length > 64) {
        throw new StandaloneApiError('Yönetici şifresi en az 4 karakter olmalıdır.', 400);
      }
      this.state.adminEmail = email;
      this.state.adminPasscodeHash = await hashSecretWeb(passcode);
      this.state.adminSessionVersion = 1;
      this.appendAudit(
        'Yönetici',
        'ADMIN_SETUP',
        'Sistem',
        `Yönetici Gmail (${email}) ve şifresi ilk kurulumda tanımlandı.`
      );
      this.persist();
      const token = this.issueToken('admin', 'admin-owner', this.state.adminSessionVersion);
      return { token, adminEmail: this.state.adminEmail } as T;
    }

    // 4. POST /admin/login
    if (method === 'POST' && pathname === '/admin/login') {
      if (!this.state.adminPasscodeHash) {
        throw new StandaloneApiError(
          'Önce ilk kurulumdan yönetici Gmail ve şifresini oluşturun.',
          409,
          'SETUP_REQUIRED'
        );
      }
      const rateCheck = this.checkRateLimit('admin');
      if (!rateCheck.allowed) {
        throw new StandaloneApiError(
          `Çok fazla hatalı deneme. ${rateCheck.retryAfterSec} saniye sonra tekrar deneyin.`,
          429
        );
      }
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      const passcodeOk = await verifySecretWeb(passcode, this.state.adminPasscodeHash);
      const emailOk =
        !this.state.adminEmail
          ? isValidEmail(email)
          : isValidEmail(email) && constantTimeEqual(email, this.state.adminEmail);

      if (!passcodeOk || !emailOk) {
        const fail = this.recordFailure('admin');
        this.appendAudit(
          'Güvenlik',
          'ADMIN_LOGIN_FAILED',
          'Yönetici Girişi',
          fail.locked
            ? 'Hatalı yönetici Gmail/şifre — geçici kilitleme uygulandı.'
            : 'Hatalı yönetici Gmail veya şifre denemesi.'
        );
        this.persist();
        throw new StandaloneApiError(
          fail.locked
            ? '5 hatalı deneme nedeniyle giriş geçici olarak kilitlendi.'
            : `Yönetici Gmail adresi veya şifresi hatalı. Kalan deneme: ${fail.remainingAttempts}`,
          401
        );
      }
      if (!this.state.adminEmail && isValidEmail(email)) {
        this.state.adminEmail = email;
      }
      this.rateBuckets.delete('admin');
      this.appendAudit(
        'Yönetici',
        'ADMIN_LOGIN',
        'Yönetici Paneli',
        `Yönetici başarıyla giriş yaptı (${this.state.adminEmail}).`
      );
      this.persist();
      const token = this.issueToken('admin', 'admin-owner', this.state.adminSessionVersion);
      return { token, adminEmail: this.state.adminEmail } as T;
    }

    // 5. POST /dealer/login
    if (method === 'POST' && pathname === '/dealer/login') {
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const username = typeof body.username === 'string' ? normalizeUsername(body.username) : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const reqDeviceId =
        typeof body.deviceId === 'string' && body.deviceId.trim()
          ? body.deviceId.trim().slice(0, 64)
          : deviceId;

      if (reqDeviceId && this.state.bannedDeviceIds.includes(reqDeviceId)) {
        throw new StandaloneApiError(
          'Bu cihaz yönetici tarafından kalıcı olarak sıfırlandı ve engellendi.',
          403,
          'REMOTE_WIPED'
        );
      }
      if (this.state.settings.globalLock) {
        throw new StandaloneApiError(
          this.state.settings.globalLockMessage || 'Bayi ağı şu anda yönetici tarafından kilitlidir.',
          423,
          'GLOBAL_LOCKED'
        );
      }

      const rateKey = `dealer:${username || 'anon'}`;
      const rateCheck = this.checkRateLimit(rateKey);
      if (!rateCheck.allowed) {
        throw new StandaloneApiError(
          `Çok fazla hatalı deneme. ${rateCheck.retryAfterSec} saniye sonra tekrar deneyin.`,
          429
        );
      }

      const dealer = this.state.dealers.find(
        (d) => normalizeUsername(d.username) === username && normalizeEmail(d.email) === email
      );
      const passOk = dealer ? await verifySecretWeb(password, dealer.passwordHash) : false;
      if (!dealer || !passOk) {
        const fail = this.recordFailure(rateKey);
        this.appendAudit(
          'Güvenlik',
          'DEALER_LOGIN_FAILED',
          username || email || 'Bilinmeyen',
          'Hatalı bayi mail, kullanıcı adı veya şifre denemesi.'
        );
        this.persist();
        throw new StandaloneApiError(
          fail.locked
            ? '5 hatalı deneme nedeniyle giriş geçici olarak kilitlendi.'
            : 'E-posta, kullanıcı adı veya şifre hatalı. Yönetici tarafından verilen bilgileri kontrol edin.',
          401
        );
      }
      if (dealer.status === 'wiped' || dealer.wipeRequested) {
        throw new StandaloneApiError(
          'Bu bayi hesabı ve uygulama erişimi yönetici tarafından uzaktan sıfırlandı.',
          403,
          'REMOTE_WIPED'
        );
      }
      if (dealer.status === 'locked') {
        throw new StandaloneApiError(
          dealer.lockReason || 'Hesabınız yönetici tarafından uzaktan kilitlendi.',
          403,
          'DEALER_LOCKED'
        );
      }

      this.rateBuckets.delete(rateKey);
      if (reqDeviceId) dealer.lastDeviceId = reqDeviceId;
      dealer.lastSeenAt = new Date().toISOString();
      this.appendAudit(dealer.dealerName, 'DEALER_LOGIN', dealer.username, `Giriş yapıldı (${dealer.email})`);
      this.persist();

      const token = this.issueToken('dealer', dealer.id, dealer.sessionVersion);
      return {
        token,
        dealer: {
          id: dealer.id,
          dealerName: dealer.dealerName,
          email: dealer.email,
          phone: dealer.phone,
          username: dealer.username,
          status: dealer.status,
        },
      } as T;
    }

    // 6. Dealer Authenticated Routes
    if (method === 'GET' && pathname === '/dealer/session-check') {
      const dealer = this.requireDealer(options.token, deviceId);
      return {
        ok: true,
        dealer: {
          id: dealer.id,
          dealerName: dealer.dealerName,
          email: dealer.email,
          phone: dealer.phone,
          username: dealer.username,
          status: dealer.status,
        },
      } as T;
    }

    if (method === 'GET' && pathname === '/dealer/my-listings') {
      const dealer = this.requireDealer(options.token, deviceId);
      return { listings: this.state.listings.filter((l) => l.dealerId === dealer.id) } as T;
    }

    if (method === 'POST' && pathname === '/dealer/listings') {
      const dealer = this.requireDealer(options.token, deviceId);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const price = Number(body.price);
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const contactPhone =
        typeof body.contactPhone === 'string' && body.contactPhone.trim()
          ? body.contactPhone.trim().slice(0, 30)
          : dealer.phone;
      const photos = Array.isArray(body.photos) ? body.photos : [];

      if (title.length < 2 || title.length > 100) {
        throw new StandaloneApiError('Ürün başlığı 2 ile 100 karakter arasında olmalıdır.', 400);
      }
      if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) {
        throw new StandaloneApiError('Geçerli bir fiyat girin.', 400);
      }
      if (description.length < 3 || description.length > 240) {
        throw new StandaloneApiError('Ürün açıklaması kısa ve öz olmalıdır (3-240 karakter).', 400);
      }
      if (photos.length === 0 || photos.length > MAX_PHOTOS_PER_PRODUCT) {
        throw new StandaloneApiError(
          `En az 1, en fazla ${MAX_PHOTOS_PER_PRODUCT} adet ürün fotoğrafı yükleyebilirsiniz.`,
          400
        );
      }
      const cleanPhotos: string[] = [];
      for (const p of photos) {
        if (typeof p !== 'string' || !ALLOWED_MIME_PREFIXES.some((pref) => p.startsWith(pref))) {
          throw new StandaloneApiError('Yalnızca JPEG, PNG veya WebP fotoğraf yüklenebilir.', 400);
        }
        cleanPhotos.push(p);
      }

      const now = new Date().toISOString();
      const listing: PublicDealerListing = {
        id: `prd_${randomHex(6)}`,
        dealerId: dealer.id,
        dealerName: dealer.dealerName,
        dealerEmail: dealer.email,
        contactPhone,
        title,
        price: Math.round(price),
        description,
        photos: cleanPhotos,
        approvalStatus: 'pending',
        sold: false,
        createdAt: now,
        updatedAt: now,
      };
      this.state.listings = [listing, ...this.state.listings];
      this.appendAudit(
        dealer.dealerName,
        'PRODUCT_SUBMITTED',
        listing.title,
        `Onay kuyruğuna gönderildi (${cleanPhotos.length} fotoğraf).`
      );
      this.persist();
      return { listing } as T;
    }

    const dealerListingDel = pathname.match(/^\/dealer\/listings\/([^/]+)$/);
    if (method === 'DELETE' && dealerListingDel) {
      const dealer = this.requireDealer(options.token, deviceId);
      const id = decodeURIComponent(dealerListingDel[1]);
      const target = this.state.listings.find((l) => l.id === id);
      if (!target || target.dealerId !== dealer.id) {
        throw new StandaloneApiError('İlan bulunamadı veya yetkiniz yok.', 404);
      }
      this.state.listings = this.state.listings.filter((l) => l.id !== id);
      this.appendAudit(dealer.dealerName, 'PRODUCT_DELETED', target.title, 'Bayi kendi ilanını sildi.');
      this.persist();
      return { ok: true } as T;
    }

    // 7. Admin Authenticated Routes
    if (method === 'GET' && pathname === '/admin/dashboard') {
      this.requireAdmin(options.token);
      return {
        dealers: this.state.dealers.map(sanitizeDealer),
        listings: this.state.listings,
        settings: this.state.settings,
        auditLogs: this.state.auditLogs,
        adminUsesEnv: false,
        adminEmail: this.state.adminEmail,
        bannedDeviceCount: this.state.bannedDeviceIds.length,
      } as T;
    }

    if (method === 'POST' && pathname === '/admin/change-email') {
      this.requireAdmin(options.token);
      const nextEmail = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      if (!isValidEmail(nextEmail)) {
        throw new StandaloneApiError('Geçerli bir Gmail / e-posta adresi girin.', 400);
      }
      if (this.state.dealers.some((d) => normalizeEmail(d.email) === nextEmail)) {
        throw new StandaloneApiError(
          'Bu e-posta adresi bir bayiye kayıtlı. Yönetici ve bayi Gmail adresleri ayrı olmalıdır.',
          409
        );
      }
      this.state.adminEmail = nextEmail;
      this.appendAudit(
        'Yönetici',
        'ADMIN_EMAIL_CHANGED',
        'Sistem',
        `Yönetici senkron Gmail adresi güncellendi: ${nextEmail}`
      );
      this.persist();
      return { adminEmail: this.state.adminEmail } as T;
    }

    if (method === 'POST' && pathname === '/admin/dealers') {
      this.requireAdmin(options.token);
      if (this.state.dealers.length >= MAX_DEALERS) {
        throw new StandaloneApiError(
          `Maksimum ${MAX_DEALERS} bayi sınırına ulaşıldı. Yeni bayi eklemek için önce mevcut bir bayiyi silin.`,
          409
        );
      }
      const dealerName = typeof body.dealerName === 'string' ? body.dealerName.trim() : '';
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const username = typeof body.username === 'string' ? normalizeUsername(body.username) : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (dealerName.length < 2 || dealerName.length > 80) {
        throw new StandaloneApiError('Bayi adı 2 ile 80 karakter arasında olmalıdır.', 400);
      }
      if (!isValidEmail(email)) {
        throw new StandaloneApiError('Geçerli bir bayi e-posta adresi girin.', 400);
      }
      if (phone.length < 7 || phone.length > 30) {
        throw new StandaloneApiError('Geçerli bir bayi telefon numarası girin.', 400);
      }
      if (username.length < 3 || username.length > 32 || !/^[a-z0-9._-]+$/.test(username)) {
        throw new StandaloneApiError(
          'Kullanıcı adı 3-32 karakter olmalı; yalnızca harf, rakam, nokta, tire veya alt çizgi içermelidir.',
          400
        );
      }
      if (password.length < 4 || password.length > 64) {
        throw new StandaloneApiError('Bayi şifresi 4 ile 64 karakter arasında olmalıdır.', 400);
      }
      if (this.state.dealers.some((d) => normalizeUsername(d.username) === username)) {
        throw new StandaloneApiError('Bu kullanıcı adı başka bir bayiye atanmış.', 409);
      }
      if (this.state.adminEmail && email === this.state.adminEmail) {
        throw new StandaloneApiError(
          'Bu e-posta yönetici hesabı olarak kayıtlı. Her bayi kendi Gmail adresiyle tanımlanmalıdır.',
          409
        );
      }
      if (this.state.dealers.some((d) => normalizeEmail(d.email) === email)) {
        throw new StandaloneApiError('Bu e-posta adresi başka bir bayide kayıtlı.', 409);
      }

      const now = new Date().toISOString();
      const record: StoredDealerRecord = {
        id: `dlr_${randomHex(6)}`,
        dealerName,
        email,
        phone,
        username,
        passwordHash: await hashSecretWeb(password),
        status: 'active',
        wipeRequested: false,
        sessionVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.dealers = [record, ...this.state.dealers];
      this.appendAudit(
        'Yönetici',
        'DEALER_CREATED',
        record.dealerName,
        `Bayi eklendi (${record.email} / @${record.username}) — ${this.state.dealers.length}/${MAX_DEALERS}`
      );
      this.persist();
      return { dealer: sanitizeDealer(record) } as T;
    }

    const dealerActionMatch = pathname.match(
      /^\/admin\/dealers\/([^/]+)(?:\/(reset-password|lock|unlock|kick|wipe))?$/
    );
    if (dealerActionMatch) {
      this.requireAdmin(options.token);
      const id = decodeURIComponent(dealerActionMatch[1]);
      const action = dealerActionMatch[2];
      const dealer = this.state.dealers.find((d) => d.id === id);
      if (!dealer) {
        throw new StandaloneApiError('Bayi bulunamadı.', 404);
      }

      if (method === 'DELETE' && !action) {
        const removeListings = query.get('removeListings') === '1';
        const banDevice = query.get('banDevice') !== '0';
        if (removeListings) {
          this.state.listings = this.state.listings.filter((l) => l.dealerId !== dealer.id);
        }
        if (banDevice && dealer.lastDeviceId && !this.state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
          this.state.bannedDeviceIds.push(dealer.lastDeviceId);
        }
        this.state.dealers = this.state.dealers.filter((d) => d.id !== dealer.id);
        this.appendAudit(
          'Yönetici',
          'DEALER_DELETED',
          dealer.dealerName,
          `Bayi kalıcı silindi (${this.state.dealers.length}/${MAX_DEALERS}).`
        );
        this.persist();
        return { ok: true } as T;
      }

      if (method === 'POST' && action === 'reset-password') {
        const newPassword = typeof body.password === 'string' ? body.password : '';
        if (newPassword.length < 4 || newPassword.length > 64) {
          throw new StandaloneApiError('Yeni şifre 4 ile 64 karakter arasında olmalıdır.', 400);
        }
        dealer.passwordHash = await hashSecretWeb(newPassword);
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
        this.appendAudit('Yönetici', 'DEALER_PASSWORD_RESET', dealer.dealerName, 'Bayi şifresi yenilendi.');
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }

      if (method === 'POST' && action === 'lock') {
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 180)
            : 'Hesabınız yönetici tarafından uzaktan kilitlendi.';
        dealer.status = 'locked' as DealerStatus;
        dealer.lockReason = reason;
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
        this.appendAudit('Yönetici', 'DEALER_LOCKED', dealer.dealerName, reason);
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }

      if (method === 'POST' && action === 'unlock') {
        dealer.status = 'active';
        dealer.lockReason = undefined;
        dealer.wipeRequested = false;
        if (dealer.lastDeviceId) {
          this.state.bannedDeviceIds = this.state.bannedDeviceIds.filter((bid) => bid !== dealer.lastDeviceId);
        }
        dealer.updatedAt = new Date().toISOString();
        this.appendAudit('Yönetici', 'DEALER_UNLOCKED', dealer.dealerName, 'Bayi kilidi kaldırıldı.');
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }

      if (method === 'POST' && action === 'kick') {
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
        this.appendAudit('Yönetici', 'DEALER_KICKED', dealer.dealerName, 'Bayi oturumu sonlandırıldı.');
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }

      if (method === 'POST' && action === 'wipe') {
        dealer.status = 'wiped';
        dealer.wipeRequested = true;
        dealer.lockReason = 'Uygulama erişiminiz yönetici tarafından uzaktan sıfırlandı ve iptal edildi.';
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
        if (dealer.lastDeviceId && !this.state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
          this.state.bannedDeviceIds.push(dealer.lastDeviceId);
        }
        this.appendAudit('Yönetici', 'REMOTE_APK_WIPE', dealer.dealerName, 'Uzaktan APK sıfırlama uygulandı.');
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }
    }

    if (method === 'POST' && pathname === '/admin/banned-devices/clear') {
      this.requireAdmin(options.token);
      const count = this.state.bannedDeviceIds.length;
      this.state.bannedDeviceIds = [];
      this.appendAudit('Yönetici', 'BANNED_DEVICES_CLEARED', 'Engelli Cihazlar', `${count} kayıt temizlendi.`);
      this.persist();
      return { ok: true, cleared: count } as T;
    }

    if (method === 'POST' && pathname === '/admin/global-lock') {
      this.requireAdmin(options.token);
      const locked = Boolean(body.locked);
      const message =
        typeof body.message === 'string' && body.message.trim()
          ? body.message.trim().slice(0, 200)
          : 'Bayi ağı yönetici tarafından geçici olarak kilitlenmiştir.';
      this.state.settings.globalLock = locked;
      this.state.settings.globalLockMessage = message;
      if (locked) {
        this.state.settings.globalSessionVersion += 1;
      }
      this.appendAudit(
        'Yönetici',
        locked ? 'GLOBAL_LOCK_ON' : 'GLOBAL_LOCK_OFF',
        'Tüm Bayi Ağı',
        locked ? message : 'Genel sistem kilidi kaldırıldı.'
      );
      this.persist();
      return { settings: this.state.settings } as T;
    }

    if (method === 'POST' && pathname === '/admin/kick-all') {
      this.requireAdmin(options.token);
      this.state.settings.globalSessionVersion += 1;
      this.appendAudit('Yönetici', 'KICK_ALL_DEALERS', 'Tüm Bayiler', 'Tüm oturumlar sonlandırıldı.');
      this.persist();
      return { settings: this.state.settings } as T;
    }

    const adminListingMatch = pathname.match(
      /^\/admin\/listings\/([^/]+)(?:\/(approve|reject|toggle-sold))?$/
    );
    if (adminListingMatch) {
      this.requireAdmin(options.token);
      const id = decodeURIComponent(adminListingMatch[1]);
      const action = adminListingMatch[2];
      const listing = this.state.listings.find((l) => l.id === id);
      if (!listing) {
        throw new StandaloneApiError('Ürün bulunamadı.', 404);
      }

      if (method === 'DELETE' && !action) {
        this.state.listings = this.state.listings.filter((l) => l.id !== id);
        this.appendAudit('Yönetici', 'PRODUCT_DELETED', listing.title, 'Yayından kalıcı silindi.');
        this.persist();
        return { ok: true } as T;
      }

      if (method === 'POST' && action === 'approve') {
        const now = new Date().toISOString();
        listing.approvalStatus = 'approved';
        listing.rejectionReason = undefined;
        listing.approvedAt = now;
        listing.updatedAt = now;
        this.appendAudit('Yönetici', 'PRODUCT_APPROVED', listing.title, 'Ürün onaylandı.');
        this.persist();
        return { listing } as T;
      }

      if (method === 'POST' && action === 'reject') {
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 180)
            : 'Yönetici tarafından onaylanmadı.';
        listing.approvalStatus = 'rejected';
        listing.rejectionReason = reason;
        listing.updatedAt = new Date().toISOString();
        this.appendAudit('Yönetici', 'PRODUCT_REJECTED', listing.title, reason);
        this.persist();
        return { listing } as T;
      }

      if (method === 'POST' && action === 'toggle-sold') {
        listing.sold = !listing.sold;
        listing.updatedAt = new Date().toISOString();
        this.appendAudit(
          'Yönetici',
          listing.sold ? 'PRODUCT_MARKED_SOLD' : 'PRODUCT_MARKED_AVAILABLE',
          listing.title,
          listing.sold ? 'Satıldı işaretlendi.' : 'Tekrar satışa açıldı.'
        );
        this.persist();
        return { listing } as T;
      }
    }

    throw new StandaloneApiError('Desteklenmeyen istek.', 404);
  }
}

let singletonEngine: StandaloneDealerEngine | null = null;

export function getStandaloneDealerEngine(): StandaloneDealerEngine {
  if (!singletonEngine) {
    singletonEngine = new StandaloneDealerEngine();
  }
  return singletonEngine;
}
