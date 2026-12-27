import type {
  AdminDealerSummary,
  AuditLogEntry,
  DealerStatus,
  DeviceControlStatus,
  DevicePlatformType,
  DeviceRestrictionPolicy,
  DeviceSecurityDirective,
  NetworkSecuritySettings,
  RegisteredDeviceIdentity,
} from '../types/dealerNetwork';
import {
  formatIdentityCode,
  isDeviceOnline,
  parseUserAgentMetadata,
  sanitizeDeviceId,
} from '../utils/deviceIdentity';

const STANDALONE_STORE_KEY = 'cadde_gsm_standalone_network_v1';
const MAX_DEALERS = 25;
const ALLOWED_RESTRICT_MODULES = new Set([
  'teknik-servis',
  'aksesuar',
  'cihazlar',
  'veresiye',
  'kasa',
]);

interface StoredDealerRecord extends AdminDealerSummary {
  passwordHash: string;
}

interface StoredDeviceRecord extends Omit<RegisteredDeviceIdentity, 'isOnline'> {
  kickCounter: number;
}

interface StandaloneNetworkState {
  adminEmail: string | null;
  adminPasscodeHash: string | null;
  adminSessionVersion: number;
  settings: NetworkSecuritySettings;
  bannedDeviceIds: string[];
  dealers: StoredDealerRecord[];
  devices: StoredDeviceRecord[];
  auditLogs: AuditLogEntry[];
}

interface MemorySession {
  token: string;
  role: 'admin' | 'dealer';
  sub: string;
  sv: number;
  gsv: number;
  iat: number;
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

function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen) || fallback;
}

function sanitizePlatform(val: unknown, fallback: DevicePlatformType): DevicePlatformType {
  if (val === 'android-apk' || val === 'web-mobile' || val === 'web-desktop') {
    return val;
  }
  return fallback;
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
      globalLockMessage: 'Tüm APK erişimi yönetici tarafından geçici olarak kilitlenmiştir.',
      globalSessionVersion: 1,
      maxDealers: MAX_DEALERS,
    },
    bannedDeviceIds: [],
    dealers: [],
    devices: [],
    auditLogs: [],
  };
}

function sanitizeDealer(d: StoredDealerRecord): AdminDealerSummary {
  const { passwordHash: _omitted, ...safe } = d;
  return safe;
}

function toPublicDevice(d: StoredDeviceRecord): RegisteredDeviceIdentity {
  const { kickCounter: _omitted, ...safe } = d;
  return {
    ...safe,
    isOnline: isDeviceOnline(d.lastSeenAt),
  };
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
        devices: Array.isArray(parsed.devices) ? parsed.devices : [],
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
    this.state.auditLogs = [entry, ...this.state.auditLogs].slice(0, 200);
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
    return { locked: false, remainingAttempts: Math.max(0, 5 - bucket.failures) };
  }

  private issueToken(role: 'admin' | 'dealer', sub: string, sv: number): string {
    const token = `stk_${randomHex(24)}`;
    const now = Date.now();
    this.sessions.set(token, {
      token,
      role,
      sub,
      sv,
      gsv: this.state.settings.globalSessionVersion,
      iat: now,
      exp: now + 12 * 60 * 60 * 1000,
    });
    return token;
  }

  private upsertDevice(opts: {
    deviceId: string;
    role?: 'admin' | 'dealer' | 'guest';
    dealer?: StoredDealerRecord | null;
    adminEmail?: string | null;
    clientInfo?: Record<string, unknown>;
  }): StoredDeviceRecord {
    const now = new Date().toISOString();
    const rawUa = safeStr(opts.clientInfo?.userAgent, 240, 'Android APK');
    const parsedUa = parseUserAgentMetadata(rawUa, opts.clientInfo?.platform === 'android-apk');
    const platform = sanitizePlatform(opts.clientInfo?.platform, parsedUa.platform);
    const deviceModel = safeStr(opts.clientInfo?.deviceModel, 64, parsedUa.deviceModel);
    const osVersion = safeStr(opts.clientInfo?.osVersion, 32, parsedUa.osVersion);
    const appVersion = safeStr(opts.clientInfo?.appVersion, 24, '2.0.0');
    const screenResolution = safeStr(opts.clientInfo?.screenResolution, 24, 'Mobil');
    const timezone = safeStr(opts.clientInfo?.timezone, 48, 'Europe/Istanbul');
    const language = safeStr(opts.clientInfo?.language, 16, 'tr-TR');

    let existing = this.state.devices.find((d) => d.deviceId === opts.deviceId);
    if (!existing) {
      const banned = this.state.bannedDeviceIds.includes(opts.deviceId);
      existing = {
        deviceId: opts.deviceId,
        identityCode: formatIdentityCode(opts.deviceId),
        role: 'guest',
        displayName: 'Giriş Yapmamış Cihaz',
        platform,
        deviceModel,
        osVersion,
        appVersion,
        screenResolution,
        timezone,
        language,
        ipAddress: 'Yerel Cihaz',
        userAgent: rawUa,
        status: banned ? 'banned' : 'active',
        restriction: null,
        firstSeenAt: now,
        lastSeenAt: now,
        checkinCount: 0,
        kickCounter: 0,
      };
      this.state.devices = [existing, ...this.state.devices];
    }

    existing.platform = platform;
    existing.deviceModel = deviceModel;
    existing.osVersion = osVersion;
    existing.appVersion = appVersion;
    existing.screenResolution = screenResolution;
    existing.timezone = timezone;
    existing.language = language;
    existing.userAgent = rawUa;
    existing.lastSeenAt = now;
    existing.checkinCount += 1;

    if (opts.role === 'admin') {
      existing.role = 'admin';
      existing.displayName = 'Yönetici (Tam Yetkili)';
      existing.email = opts.adminEmail || this.state.adminEmail || existing.email;
      existing.username = 'admin';
      existing.dealerId = undefined;
    } else if (opts.role === 'dealer' && opts.dealer) {
      existing.role = 'dealer';
      existing.dealerId = opts.dealer.id;
      existing.displayName = opts.dealer.dealerName;
      existing.email = opts.dealer.email;
      existing.username = opts.dealer.username;
      existing.phone = opts.dealer.phone;
    }

    return existing;
  }

  private requireAdmin(token?: string | null): void {
    if (!token) {
      throw new StandaloneApiError('Yönetici oturumu gerekli.', 401, 'UNAUTHORIZED');
    }
    const session = this.sessions.get(token);
    if (
      !session ||
      session.role !== 'admin' ||
      session.exp < Date.now() ||
      session.sv !== this.state.adminSessionVersion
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
    const session = this.sessions.get(token);
    if (!session || session.role !== 'dealer' || session.exp < Date.now()) {
      throw new StandaloneApiError('Bayi oturumu geçersiz.', 401, 'SESSION_REVOKED');
    }
    const dealer = this.state.dealers.find((d) => d.id === session.sub);
    if (!dealer) {
      throw new StandaloneApiError('Bayi kaydı silinmiş.', 401, 'REMOTE_WIPED');
    }
    const dev = deviceId ? this.state.devices.find((d) => d.deviceId === deviceId) : undefined;
    if (dealer.status === 'wiped' || dealer.wipeRequested || dev?.status === 'wiped') {
      throw new StandaloneApiError(
        'Erişiminiz ve uygulama verileriniz yönetici tarafından uzaktan imha edildi.',
        403,
        'REMOTE_WIPED'
      );
    }
    if (dev?.status === 'banned' || (deviceId && this.state.bannedDeviceIds.includes(deviceId))) {
      throw new StandaloneApiError(
        'Bu cihaz yönetici tarafından kalıcı olarak banlandı.',
        403,
        'DEVICE_BANNED'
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
      session.gsv !== this.state.settings.globalSessionVersion ||
      session.sv !== dealer.sessionVersion ||
      (dev?.sessionRevokedAt && Date.parse(dev.sessionRevokedAt) > session.iat)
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
    const method = (options.method ?? 'GET').toUpperCase();
    const [pathname, queryStr = ''] = rawPath.split('?');
    const query = new URLSearchParams(queryStr);
    const body = (options.body ?? {}) as Record<string, unknown>;
    const deviceId = sanitizeDeviceId(options.deviceId || body.deviceId);

    // 1. GET /status
    if (method === 'GET' && pathname === '/status') {
      const dev = deviceId ? this.state.devices.find((d) => d.deviceId === deviceId) : undefined;
      const isWiped = dev?.status === 'wiped';
      const isBanned =
        isWiped ||
        dev?.status === 'banned' ||
        Boolean(deviceId && this.state.bannedDeviceIds.includes(deviceId));
      return {
        adminConfigured: Boolean(this.state.adminPasscodeHash),
        adminEmailConfigured: Boolean(this.state.adminEmail),
        adminUsesEnv: false,
        globalLock: this.state.settings.globalLock,
        globalLockMessage: this.state.settings.globalLockMessage,
        dealerCount: this.state.dealers.length,
        maxDealers: MAX_DEALERS,
        deviceCount: this.state.devices.length,
        onlineDeviceCount: this.state.devices.filter((d) => isDeviceOnline(d.lastSeenAt)).length,
        deviceBanned: isBanned,
        deviceStatus: (isWiped ? 'wiped' : isBanned ? 'banned' : dev?.status ?? 'active') as DeviceControlStatus,
        deviceReason: dev?.statusReason || dev?.restriction?.reason,
        deviceRestriction: dev?.status === 'restricted' ? dev.restriction ?? null : null,
      } as T;
    }

    // 2. POST /device/checkin
    if (method === 'POST' && pathname === '/device/checkin') {
      if (!deviceId) {
        throw new StandaloneApiError('Geçerli cihaz kimliği gerekli.', 400);
      }
      const session = options.token ? this.sessions.get(options.token) : undefined;
      let role: 'admin' | 'dealer' | 'guest' = 'guest';
      let linkedDealer: StoredDealerRecord | null = null;
      let tokenValid = false;

      if (session && session.exp >= Date.now()) {
        if (session.role === 'admin' && session.sv === this.state.adminSessionVersion) {
          role = 'admin';
          tokenValid = true;
        } else if (session.role === 'dealer') {
          const dealer = this.state.dealers.find((d) => d.id === session.sub) ?? null;
          if (dealer) {
            linkedDealer = dealer;
            const prevDev = this.state.devices.find((d) => d.deviceId === deviceId);
            const revoked = Boolean(
              prevDev?.sessionRevokedAt && Date.parse(prevDev.sessionRevokedAt) > session.iat
            );
            if (
              session.gsv === this.state.settings.globalSessionVersion &&
              session.sv === dealer.sessionVersion &&
              !revoked &&
              dealer.status === 'active'
            ) {
              role = 'dealer';
              tokenValid = true;
            }
          }
        }
      }

      const dev = this.upsertDevice({
        deviceId,
        role,
        dealer: linkedDealer,
        adminEmail: role === 'admin' ? this.state.adminEmail : null,
        clientInfo: body,
      });
      this.persist();

      const now = new Date().toISOString();
      let directive: DeviceSecurityDirective;
      if (role === 'admin') {
        directive = {
          deviceId: dev.deviceId,
          identityCode: dev.identityCode,
          status: 'active',
          forceLogout: false,
          wipeRequested: false,
          restriction: null,
          globalLock: this.state.settings.globalLock,
          globalLockMessage: this.state.settings.globalLockMessage,
          serverTime: now,
        };
      } else if (dev.status === 'wiped' || linkedDealer?.status === 'wiped') {
        directive = {
          deviceId: dev.deviceId,
          identityCode: dev.identityCode,
          status: 'wiped',
          forceLogout: true,
          wipeRequested: true,
          reason: dev.statusReason || 'APK uzaktan imha edildi.',
          restriction: null,
          globalLock: this.state.settings.globalLock,
          globalLockMessage: this.state.settings.globalLockMessage,
          serverTime: now,
        };
      } else if (dev.status === 'banned' || this.state.bannedDeviceIds.includes(dev.deviceId)) {
        directive = {
          deviceId: dev.deviceId,
          identityCode: dev.identityCode,
          status: 'banned',
          forceLogout: true,
          wipeRequested: false,
          reason: dev.statusReason || 'Cihaz banlandı.',
          restriction: null,
          globalLock: this.state.settings.globalLock,
          globalLockMessage: this.state.settings.globalLockMessage,
          serverTime: now,
        };
      } else {
        const forceLogout = this.state.settings.globalLock || (!tokenValid && Boolean(dev.sessionRevokedAt));
        directive = {
          deviceId: dev.deviceId,
          identityCode: dev.identityCode,
          status: dev.status,
          forceLogout,
          wipeRequested: false,
          reason: this.state.settings.globalLock
            ? this.state.settings.globalLockMessage
            : dev.restriction?.reason || dev.statusReason,
          restriction: dev.status === 'restricted' ? dev.restriction ?? null : null,
          globalLock: this.state.settings.globalLock,
          globalLockMessage: this.state.settings.globalLockMessage,
          serverTime: now,
        };
      }
      return { ok: true, directive } as T;
    }

    // 3. POST /admin/setup
    if (method === 'POST' && pathname === '/admin/setup') {
      if (this.state.adminPasscodeHash) {
        throw new StandaloneApiError('Yönetici hesabı zaten tanımlı. Lütfen giriş ekranını kullanın.', 409);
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
      if (deviceId) {
        this.upsertDevice({ deviceId, role: 'admin', adminEmail: email });
      }
      this.appendAudit('Yönetici', 'ADMIN_SETUP', 'Sistem', `Yönetici Gmail (${email}) ve şifresi tanımlandı.`);
      this.persist();
      const token = this.issueToken('admin', 'admin-owner', this.state.adminSessionVersion);
      return { token, adminEmail: this.state.adminEmail } as T;
    }

    // 4. POST /admin/login
    if (method === 'POST' && pathname === '/admin/login') {
      if (!this.state.adminPasscodeHash) {
        throw new StandaloneApiError('Önce ilk kurulumdan yönetici Gmail ve şifresini oluşturun.', 409, 'SETUP_REQUIRED');
      }
      const rate = this.checkRateLimit('admin');
      if (!rate.allowed) {
        throw new StandaloneApiError(`Çok fazla hatalı deneme. ${rate.retryAfterSec} saniye sonra tekrar deneyin.`, 429);
      }
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      const passOk = await verifySecretWeb(passcode, this.state.adminPasscodeHash);
      const emailValid = email.length > 0 && isValidEmail(email);
      const emailOk = !this.state.adminEmail
        ? emailValid
        : emailValid && constantTimeEqual(email, this.state.adminEmail);
      if (!passOk || !emailOk) {
        const fail = this.recordFailure('admin');
        throw new StandaloneApiError(
          fail.locked
            ? '5 hatalı deneme nedeniyle giriş geçici olarak kilitlendi.'
            : `Yönetici Gmail adresi veya şifresi hatalı. Kalan deneme: ${fail.remainingAttempts}`,
          401
        );
      }
      if (!this.state.adminEmail && emailValid) this.state.adminEmail = email;
      if (deviceId) {
        const dev = this.upsertDevice({ deviceId, role: 'admin', adminEmail: this.state.adminEmail });
        dev.status = 'active';
        dev.statusReason = undefined;
        dev.restriction = null;
        this.state.bannedDeviceIds = this.state.bannedDeviceIds.filter((id) => id !== deviceId);
      }
      this.rateBuckets.delete('admin');
      this.appendAudit('Yönetici', 'ADMIN_LOGIN', 'Yönetici Paneli', `Yönetici giriş yaptı (${this.state.adminEmail}).`);
      this.persist();
      const token = this.issueToken('admin', 'admin-owner', this.state.adminSessionVersion);
      return { token, adminEmail: this.state.adminEmail } as T;
    }

    // 5. POST /dealer/login
    if (method === 'POST' && pathname === '/dealer/login') {
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const username = typeof body.username === 'string' ? normalizeUsername(body.username) : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const dev = deviceId ? this.state.devices.find((d) => d.deviceId === deviceId) : undefined;
      if (dev?.status === 'wiped') {
        throw new StandaloneApiError('Bu APK yönetici tarafından uzaktan imha edildi.', 403, 'REMOTE_WIPED');
      }
      if (dev?.status === 'banned' || (deviceId && this.state.bannedDeviceIds.includes(deviceId))) {
        throw new StandaloneApiError('Bu cihaz yönetici tarafından banlandı.', 403, 'DEVICE_BANNED');
      }
      if (this.state.settings.globalLock) {
        throw new StandaloneApiError(this.state.settings.globalLockMessage, 423, 'GLOBAL_LOCKED');
      }
      const dealer = this.state.dealers.find(
        (d) => normalizeUsername(d.username) === username && normalizeEmail(d.email) === email
      );
      const valid = dealer ? await verifySecretWeb(password, dealer.passwordHash) : false;
      if (!dealer || !valid) {
        throw new StandaloneApiError('E-posta, kullanıcı adı veya şifre hatalı.', 401);
      }
      if (dealer.status === 'wiped' || dealer.wipeRequested) {
        throw new StandaloneApiError('Bu bayi hesabı uzaktan imha edildi.', 403, 'REMOTE_WIPED');
      }
      if (dealer.status === 'locked') {
        throw new StandaloneApiError(dealer.lockReason || 'Hesabınız kilitlendi.', 403, 'DEALER_LOCKED');
      }
      if (deviceId) {
        dealer.lastDeviceId = deviceId;
        const d = this.upsertDevice({ deviceId, role: 'dealer', dealer });
        d.sessionRevokedAt = undefined;
      }
      dealer.lastSeenAt = new Date().toISOString();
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

    // 6. GET /dealer/session-check
    if (method === 'GET' && pathname === '/dealer/session-check') {
      const dealer = this.requireDealer(options.token, deviceId);
      const dev = deviceId ? this.state.devices.find((d) => d.deviceId === deviceId) : undefined;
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
        deviceStatus: dev?.status ?? 'active',
        restriction: dev?.status === 'restricted' ? dev.restriction ?? null : null,
      } as T;
    }

    // === ADMIN ROUTES ===
    if (method === 'GET' && pathname === '/admin/dashboard') {
      this.requireAdmin(options.token);
      return {
        devices: [...this.state.devices]
          .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
          .map(toPublicDevice),
        currentAdminDeviceId: deviceId,
        dealers: this.state.dealers.map(sanitizeDealer),
        settings: this.state.settings,
        auditLogs: this.state.auditLogs,
        adminUsesEnv: false,
        adminEmail: this.state.adminEmail,
        bannedDeviceCount: this.state.bannedDeviceIds.length,
      } as T;
    }

    // Admin Device Controls
    const deviceAction = pathname.match(
      /^\/admin\/devices\/([^/]+)(?:\/(kick|restrict|unrestrict|ban|unban|wipe))?$/
    );
    if (deviceAction) {
      this.requireAdmin(options.token);
      const targetId = sanitizeDeviceId(decodeURIComponent(deviceAction[1]));
      const action = deviceAction[2];
      const dev = this.state.devices.find((d) => d.deviceId === targetId);
      if (!dev) throw new StandaloneApiError('Cihaz kaydı bulunamadı.', 404);

      if (method === 'DELETE' && !action) {
        if (dev.deviceId === deviceId) {
          throw new StandaloneApiError('Aktif yönetici cihazını silemezsiniz.', 400);
        }
        if (query.get('keepBan') === '0') {
          this.state.bannedDeviceIds = this.state.bannedDeviceIds.filter((id) => id !== dev.deviceId);
        }
        this.state.devices = this.state.devices.filter((d) => d.deviceId !== dev.deviceId);
        this.persist();
        return { ok: true } as T;
      }

      if (method === 'POST' && action === 'kick') {
        if (dev.deviceId === deviceId) throw new StandaloneApiError('Kendi cihazınızı atamazsınız.', 400);
        dev.sessionRevokedAt = new Date().toISOString();
        dev.statusReason = 'Oturumunuz yönetici tarafından sonlandırıldı.';
        dev.kickCounter += 1;
        if (dev.dealerId) {
          const dlr = this.state.dealers.find((d) => d.id === dev.dealerId);
          if (dlr) dlr.sessionVersion += 1;
        }
        this.persist();
        return { device: toPublicDevice(dev) } as T;
      }

      if (method === 'POST' && action === 'restrict') {
        if (dev.deviceId === deviceId) throw new StandaloneApiError('Kendi cihazınızı kısıtlayamazsınız.', 400);
        const readOnly = body.readOnly !== false;
        const blockedModules = Array.isArray(body.blockedModules)
          ? body.blockedModules.filter(
              (m): m is string => typeof m === 'string' && ALLOWED_RESTRICT_MODULES.has(m)
            )
          : [];
        const reason = safeStr(
          body.reason,
          180,
          'Bu cihaz yönetici tarafından kısıtlandı.'
        );
        dev.status = 'restricted';
        dev.statusReason = reason;
        dev.restriction = {
          readOnly,
          reason,
          blockedModules,
          updatedAt: new Date().toISOString(),
        } as DeviceRestrictionPolicy;
        this.persist();
        return { device: toPublicDevice(dev) } as T;
      }

      if (method === 'POST' && action === 'unrestrict') {
        dev.status = 'active';
        dev.statusReason = undefined;
        dev.restriction = null;
        this.persist();
        return { device: toPublicDevice(dev) } as T;
      }

      if (method === 'POST' && action === 'ban') {
        if (dev.deviceId === deviceId) throw new StandaloneApiError('Kendi cihazınızı banlayamazsınız.', 400);
        const reason = safeStr(body.reason, 180, 'Bu cihaz yönetici tarafından banlandı.');
        dev.status = 'banned';
        dev.statusReason = reason;
        dev.restriction = null;
        dev.sessionRevokedAt = new Date().toISOString();
        if (!this.state.bannedDeviceIds.includes(dev.deviceId)) {
          this.state.bannedDeviceIds.push(dev.deviceId);
        }
        this.persist();
        return { device: toPublicDevice(dev) } as T;
      }

      if (method === 'POST' && action === 'unban') {
        dev.status = 'active';
        dev.statusReason = undefined;
        dev.restriction = null;
        dev.sessionRevokedAt = undefined;
        this.state.bannedDeviceIds = this.state.bannedDeviceIds.filter((id) => id !== dev.deviceId);
        this.persist();
        return { device: toPublicDevice(dev) } as T;
      }

      if (method === 'POST' && action === 'wipe') {
        if (dev.deviceId === deviceId) throw new StandaloneApiError('Kendi cihazınızı imha edemezsiniz.', 400);
        const reason = safeStr(body.reason, 180, 'APK uzaktan imha edildi ve engellendi.');
        dev.status = 'wiped';
        dev.statusReason = reason;
        dev.restriction = null;
        dev.sessionRevokedAt = new Date().toISOString();
        if (!this.state.bannedDeviceIds.includes(dev.deviceId)) {
          this.state.bannedDeviceIds.push(dev.deviceId);
        }
        if (dev.dealerId) {
          const dlr = this.state.dealers.find((d) => d.id === dev.dealerId);
          if (dlr) {
            dlr.status = 'wiped';
            dlr.wipeRequested = true;
            dlr.sessionVersion += 1;
          }
        }
        this.persist();
        return { device: toPublicDevice(dev) } as T;
      }
    }

    // Admin Dealer Create
    if (method === 'POST' && pathname === '/admin/dealers') {
      this.requireAdmin(options.token);
      if (this.state.dealers.length >= MAX_DEALERS) {
        throw new StandaloneApiError(`Maksimum ${MAX_DEALERS} bayi sınırına ulaşıldı.`, 409);
      }
      const dealerName = safeStr(body.dealerName, 80);
      const email = normalizeEmail(typeof body.email === 'string' ? body.email : '');
      const phone = safeStr(body.phone, 30);
      const username = normalizeUsername(typeof body.username === 'string' ? body.username : '');
      const password = typeof body.password === 'string' ? body.password : '';
      if (dealerName.length < 2 || !isValidEmail(email) || username.length < 3 || password.length < 4) {
        throw new StandaloneApiError('Bayi bilgilerini eksiksiz ve geçerli girin.', 400);
      }
      if (this.state.adminEmail && email === this.state.adminEmail) {
        throw new StandaloneApiError('Bu e-posta yönetici hesabı olarak kayıtlı.', 409);
      }
      if (
        this.state.dealers.some(
          (d) => normalizeUsername(d.username) === username || normalizeEmail(d.email) === email
        )
      ) {
        throw new StandaloneApiError('Bu kullanıcı adı veya e-posta zaten kayıtlı.', 409);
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
      this.persist();
      return { dealer: sanitizeDealer(record) } as T;
    }

    const dealerAction = pathname.match(
      /^\/admin\/dealers\/([^/]+)(?:\/(reset-password|lock|unlock|kick|wipe))?$/
    );
    if (dealerAction) {
      this.requireAdmin(options.token);
      const id = decodeURIComponent(dealerAction[1]);
      const action = dealerAction[2];
      const dealer = this.state.dealers.find((d) => d.id === id);
      if (!dealer) throw new StandaloneApiError('Bayi bulunamadı.', 404);

      if (method === 'DELETE' && !action) {
        if (dealer.lastDeviceId && !this.state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
          this.state.bannedDeviceIds.push(dealer.lastDeviceId);
        }
        this.state.dealers = this.state.dealers.filter((d) => d.id !== dealer.id);
        this.persist();
        return { ok: true } as T;
      }
      if (method === 'POST' && action === 'reset-password') {
        const pw = typeof body.password === 'string' ? body.password : '';
        if (pw.length < 4) throw new StandaloneApiError('Şifre en az 4 karakter olmalıdır.', 400);
        dealer.passwordHash = await hashSecretWeb(pw);
        dealer.sessionVersion += 1;
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }
      if (method === 'POST' && action === 'lock') {
        dealer.status = 'locked' as DealerStatus;
        dealer.sessionVersion += 1;
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }
      if (method === 'POST' && action === 'unlock') {
        dealer.status = 'active';
        dealer.wipeRequested = false;
        if (dealer.lastDeviceId) {
          this.state.bannedDeviceIds = this.state.bannedDeviceIds.filter((x) => x !== dealer.lastDeviceId);
        }
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }
      if (method === 'POST' && action === 'kick') {
        dealer.sessionVersion += 1;
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }
      if (method === 'POST' && action === 'wipe') {
        dealer.status = 'wiped';
        dealer.wipeRequested = true;
        dealer.sessionVersion += 1;
        if (dealer.lastDeviceId && !this.state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
          this.state.bannedDeviceIds.push(dealer.lastDeviceId);
        }
        this.persist();
        return { dealer: sanitizeDealer(dealer) } as T;
      }
    }

    if (method === 'POST' && pathname === '/admin/banned-devices/clear') {
      this.requireAdmin(options.token);
      const count = this.state.bannedDeviceIds.length;
      this.state.bannedDeviceIds = [];
      for (const d of this.state.devices) {
        if (d.status === 'banned' || d.status === 'wiped') {
          d.status = 'active';
          d.statusReason = undefined;
        }
      }
      this.persist();
      return { ok: true, cleared: count } as T;
    }

    if (method === 'POST' && pathname === '/admin/global-lock') {
      this.requireAdmin(options.token);
      this.state.settings.globalLock = Boolean(body.locked);
      if (typeof body.message === 'string' && body.message.trim()) {
        this.state.settings.globalLockMessage = body.message.trim().slice(0, 200);
      }
      if (this.state.settings.globalLock) this.state.settings.globalSessionVersion += 1;
      this.persist();
      return { settings: this.state.settings } as T;
    }

    if (method === 'POST' && pathname === '/admin/kick-all') {
      this.requireAdmin(options.token);
      this.state.settings.globalSessionVersion += 1;
      this.persist();
      return { settings: this.state.settings } as T;
    }

    throw new StandaloneApiError('Desteklenmeyen işlem.', 404);
  }
}

let singletonEngine: StandaloneDealerEngine | null = null;

export function getStandaloneDealerEngine(): StandaloneDealerEngine {
  if (!singletonEngine) {
    singletonEngine = new StandaloneDealerEngine();
  }
  return singletonEngine;
}
