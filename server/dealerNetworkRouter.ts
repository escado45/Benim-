import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  LoginRateLimiter,
  MAX_DEALERS,
  canAddDealer,
  constantTimeCompare,
  hashSecret,
  isValidEmail,
  normalizeEmail,
  normalizeUsername,
  signSessionToken,
  validateNewDealerInput,
  verifySecret,
  verifySessionToken,
} from '../src/utils/dealerSecurity.ts';
import {
  formatIdentityCode,
  isDeviceOnline,
  parseUserAgentMetadata,
  sanitizeDeviceId,
} from '../src/utils/deviceIdentity.ts';
import {
  buildAccountStorageScope,
  buildOfflineToCloudMergePlan,
  createEmptyShopData,
} from '../src/utils/accountIsolation.ts';
import type { ShopDataState } from '../src/types/shop.ts';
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
} from '../src/types/dealerNetwork.ts';

interface StoredDealerRecord extends AdminDealerSummary {
  passwordHash: string;
}

interface StoredDeviceRecord extends Omit<RegisteredDeviceIdentity, 'isOnline'> {
  kickCounter: number;
}

interface DealerNetworkState {
  adminEmail: string | null;
  adminPasscodeHash: string | null;
  adminSessionVersion: number;
  settings: NetworkSecuritySettings;
  bannedDeviceIds: string[];
  dealers: StoredDealerRecord[];
  devices: StoredDeviceRecord[];
  auditLogs: AuditLogEntry[];
}

interface AuthenticatedRequest extends Request {
  authRole?: 'admin' | 'dealer';
  dealerRecord?: StoredDealerRecord;
  clientDeviceId?: string;
  vaultEmail?: string;
}

interface StoredGmailVault {
  email: string;
  data: ShopDataState;
  deletedIds: Record<string, string>;
  updatedAt: string;
}

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), '.data');
const STORE_FILE = path.resolve(DATA_DIR, 'dealer-network.json');
const VAULTS_DIR = path.resolve(DATA_DIR, 'gmail-vaults');
const MAX_TRACKED_DEVICES = 500;
const MAX_VAULT_ITEMS_PER_COLLECTION = 1000;
const ALLOWED_RESTRICT_MODULES = new Set([
  'teknik-servis',
  'aksesuar',
  'cihazlar',
  'veresiye',
  'kasa',
]);

const SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const adminRateLimiter = new LoginRateLimiter(5, 5 * 60 * 1000);
const dealerRateLimiter = new LoginRateLimiter(5, 5 * 60 * 1000);

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(VAULTS_DIR, { recursive: true });
}

function getVaultFilePath(email: string): string | null {
  const scope = buildAccountStorageScope(email);
  if (!scope || !/^[a-z0-9_]+$/.test(scope)) return null;
  const resolved = path.resolve(VAULTS_DIR, `${scope}.json`);
  if (!resolved.startsWith(VAULTS_DIR + path.sep)) return null;
  return resolved;
}

function sanitizeIncomingShopData(raw: unknown): ShopDataState {
  const empty = createEmptyShopData();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Partial<ShopDataState>;
  const cleanArr = <T extends { id?: unknown }>(arr: unknown): T[] => {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((item): item is T => Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'))
      .slice(0, MAX_VAULT_ITEMS_PER_COLLECTION);
  };
  return {
    repairs: cleanArr(obj.repairs),
    accessories: cleanArr(obj.accessories),
    devices: cleanArr(obj.devices),
    sharedDevices: cleanArr(obj.sharedDevices),
    credits: cleanArr(obj.credits),
    cashEntries: cleanArr(obj.cashEntries),
  };
}

function sanitizeDeletedIds(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 1000) break;
    if (typeof k === 'string' && k.length > 0 && k.length <= 128 && typeof v === 'string' && v.length <= 48) {
      result[k] = v;
      count += 1;
    }
  }
  return result;
}

function loadGmailVault(email: string): StoredGmailVault {
  ensureDirs();
  const filePath = getVaultFilePath(email);
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      email,
      data: createEmptyShopData(),
      deletedIds: {},
      updatedAt: new Date(0).toISOString(),
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<StoredGmailVault>;
    return {
      email,
      data: sanitizeIncomingShopData(parsed.data),
      deletedIds: sanitizeDeletedIds(parsed.deletedIds),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return {
      email,
      data: createEmptyShopData(),
      deletedIds: {},
      updatedAt: new Date(0).toISOString(),
    };
  }
}

function saveGmailVault(vault: StoredGmailVault): void {
  ensureDirs();
  const filePath = getVaultFilePath(vault.email);
  if (!filePath) return;
  const tmpFile = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(vault), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

function defaultState(): DealerNetworkState {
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

function loadState(): DealerNetworkState {
  ensureDirs();
  if (!fs.existsSync(STORE_FILE)) {
    return defaultState();
  }
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DealerNetworkState>;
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

let state: DealerNetworkState = loadState();

function persistState(): void {
  ensureDirs();
  const tmpFile = `${STORE_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function appendAudit(actor: string, action: string, target: string, details: string): void {
  const entry: AuditLogEntry = {
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    actor,
    action,
    target,
    details: details.slice(0, 240),
    createdAt: new Date().toISOString(),
  };
  state.auditLogs = [entry, ...state.auditLogs].slice(0, 200);
}

function sanitizeDealer(d: StoredDealerRecord): AdminDealerSummary {
  const { passwordHash: _omitted, ...safe } = d;
  return safe;
}

function toPublicDeviceIdentity(d: StoredDeviceRecord): RegisteredDeviceIdentity {
  const { kickCounter: _omitted, ...rest } = d;
  return {
    ...rest,
    isOnline: isDeviceOnline(d.lastSeenAt),
  };
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminPasscode() || state.adminPasscodeHash);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function getClientIp(req: Request): string {
  const raw =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : undefined) ||
    req.socket.remoteAddress ||
    'Bilinmiyor';
  return raw.replace(/^::ffff:/, '').slice(0, 64);
}

function getClientKey(req: Request, suffix = ''): string {
  const ip = getClientIp(req);
  return suffix ? `${ip}:${suffix}` : ip;
}

function getRequestDeviceId(req: Request): string {
  const fromHeader = sanitizeDeviceId(req.headers['x-device-id']);
  if (fromHeader) return fromHeader;
  const fromBody = sanitizeDeviceId(req.body?.deviceId);
  return fromBody;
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

function upsertDeviceIdentity(
  req: Request,
  opts: {
    deviceId: string;
    role?: 'admin' | 'dealer' | 'guest';
    dealer?: StoredDealerRecord | null;
    adminEmail?: string | null;
    clientInfo?: Record<string, unknown>;
  }
): StoredDeviceRecord {
  const now = new Date().toISOString();
  const ipAddress = getClientIp(req);
  const rawUa =
    safeStr(opts.clientInfo?.userAgent, 240) ||
    safeStr(req.headers['user-agent'], 240, 'Bilinmeyen İstemci');
  const parsedUa = parseUserAgentMetadata(
    rawUa,
    opts.clientInfo?.platform === 'android-apk'
  );

  const platform = sanitizePlatform(opts.clientInfo?.platform, parsedUa.platform);
  const deviceModel = safeStr(opts.clientInfo?.deviceModel, 64, parsedUa.deviceModel);
  const osVersion = safeStr(opts.clientInfo?.osVersion, 32, parsedUa.osVersion);
  const appVersion = safeStr(opts.clientInfo?.appVersion, 24, '2.0.0');
  const screenResolution = safeStr(opts.clientInfo?.screenResolution, 24, '');
  const timezone = safeStr(opts.clientInfo?.timezone, 48, 'Europe/Istanbul');
  const language = safeStr(opts.clientInfo?.language, 16, 'tr-TR');

  let existing = state.devices.find((d) => d.deviceId === opts.deviceId);
  const isFirstSeen = !existing;

  if (!existing) {
    const initialBanned = state.bannedDeviceIds.includes(opts.deviceId);
    existing = {
      deviceId: opts.deviceId,
      identityCode: formatIdentityCode(opts.deviceId),
      role: 'guest',
      displayName: 'Giriş Yapmamış Cihaz',
      platform,
      deviceModel,
      osVersion,
      appVersion,
      screenResolution: screenResolution || 'Bilinmiyor',
      timezone,
      language,
      ipAddress,
      userAgent: rawUa,
      status: initialBanned ? 'banned' : 'active',
      statusReason: initialBanned
        ? 'Bu cihaz yönetici tarafından kalıcı olarak engellendi.'
        : undefined,
      restriction: null,
      firstSeenAt: now,
      lastSeenAt: now,
      checkinCount: 0,
      kickCounter: 0,
    };
    state.devices = [existing, ...state.devices];

    // Prune oldest non-banned guest records if cap exceeded
    if (state.devices.length > MAX_TRACKED_DEVICES) {
      const protectedDevices = state.devices.filter(
        (d) => d.status === 'banned' || d.status === 'wiped' || d.role === 'admin'
      );
      const others = state.devices
        .filter((d) => d.status !== 'banned' && d.status !== 'wiped' && d.role !== 'admin')
        .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
        .slice(0, Math.max(50, MAX_TRACKED_DEVICES - protectedDevices.length));
      state.devices = [...protectedDevices, ...others];
    }
  }

  existing.platform = platform;
  existing.deviceModel = deviceModel;
  existing.osVersion = osVersion;
  existing.appVersion = appVersion;
  if (screenResolution) existing.screenResolution = screenResolution;
  if (timezone) existing.timezone = timezone;
  if (language) existing.language = language;
  existing.ipAddress = ipAddress;
  existing.userAgent = rawUa;
  existing.lastSeenAt = now;
  existing.checkinCount += 1;

  // Bind verified identity only from server-authenticated role/records
  if (opts.role === 'admin') {
    existing.role = 'admin';
    existing.displayName = 'Yönetici (Tam Yetkili)';
    existing.email = opts.adminEmail || state.adminEmail || existing.email;
    existing.username = 'admin';
    existing.dealerId = undefined;
    existing.phone = undefined;
  } else if (opts.role === 'dealer' && opts.dealer) {
    existing.role = 'dealer';
    existing.dealerId = opts.dealer.id;
    existing.displayName = opts.dealer.dealerName;
    existing.email = opts.dealer.email;
    existing.username = opts.dealer.username;
    existing.phone = opts.dealer.phone;
  } else if (existing.role === 'guest') {
    // Allow unauthenticated login screen email hint only as informational preview if valid email
    const hintEmail = safeStr(opts.clientInfo?.claimedEmail, 120);
    if (hintEmail && isValidEmail(hintEmail)) {
      existing.email = normalizeEmail(hintEmail);
    }
  }

  if (isFirstSeen) {
    appendAudit(
      'Cihaz Ağı',
      'DEVICE_CONNECTED',
      existing.identityCode,
      `Yeni APK/cihaz bağlandı: ${existing.deviceModel} (${existing.osVersion}) · IP: ${ipAddress}`
    );
  }

  return existing;
}

function buildDeviceDirective(
  device: StoredDeviceRecord,
  isAuthenticatedAdmin: boolean,
  linkedDealer: StoredDealerRecord | null,
  tokenValid: boolean
): DeviceSecurityDirective {
  const now = new Date().toISOString();

  // Admin active session on their own device is never locked out by globalLock
  if (isAuthenticatedAdmin) {
    return {
      deviceId: device.deviceId,
      identityCode: device.identityCode,
      status: 'active',
      forceLogout: false,
      wipeRequested: false,
      restriction: null,
      globalLock: state.settings.globalLock,
      globalLockMessage: state.settings.globalLockMessage,
      serverTime: now,
    };
  }

  const isWiped =
    device.status === 'wiped' ||
    Boolean(linkedDealer && (linkedDealer.status === 'wiped' || linkedDealer.wipeRequested));

  if (isWiped) {
    return {
      deviceId: device.deviceId,
      identityCode: device.identityCode,
      status: 'wiped',
      forceLogout: true,
      wipeRequested: true,
      reason:
        device.statusReason ||
        'Bu APK yönetici tarafından uzaktan imha edildi, veriler silindi ve kalıcı olarak engellendi.',
      restriction: null,
      globalLock: state.settings.globalLock,
      globalLockMessage: state.settings.globalLockMessage,
      serverTime: now,
    };
  }

  const isBanned =
    device.status === 'banned' || state.bannedDeviceIds.includes(device.deviceId);

  if (isBanned) {
    return {
      deviceId: device.deviceId,
      identityCode: device.identityCode,
      status: 'banned',
      forceLogout: true,
      wipeRequested: false,
      reason:
        device.statusReason ||
        'Bu cihaz yönetici tarafından kalıcı olarak banlandı. Uygulamaya erişim engellendi.',
      restriction: null,
      globalLock: state.settings.globalLock,
      globalLockMessage: state.settings.globalLockMessage,
      serverTime: now,
    };
  }

  if (state.settings.globalLock) {
    return {
      deviceId: device.deviceId,
      identityCode: device.identityCode,
      status: device.status,
      forceLogout: true,
      wipeRequested: false,
      reason: state.settings.globalLockMessage,
      restriction: device.restriction ?? null,
      globalLock: true,
      globalLockMessage: state.settings.globalLockMessage,
      serverTime: now,
    };
  }

  if (linkedDealer && linkedDealer.status === 'locked') {
    return {
      deviceId: device.deviceId,
      identityCode: device.identityCode,
      status: 'banned',
      forceLogout: true,
      wipeRequested: false,
      reason: linkedDealer.lockReason || 'Hesabınız yönetici tarafından kilitlendi.',
      restriction: null,
      globalLock: false,
      globalLockMessage: state.settings.globalLockMessage,
      serverTime: now,
    };
  }

  const forceLogout = !tokenValid && Boolean(device.sessionRevokedAt);

  return {
    deviceId: device.deviceId,
    identityCode: device.identityCode,
    status: device.status,
    forceLogout,
    wipeRequested: false,
    reason: forceLogout
      ? device.statusReason || 'Oturumunuz yönetici tarafından sonlandırıldı.'
      : device.restriction?.reason || device.statusReason,
    restriction: device.status === 'restricted' ? device.restriction ?? null : null,
    globalLock: false,
    globalLockMessage: state.settings.globalLockMessage,
    serverTime: now,
  };
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Yönetici oturumu gerekli.', code: 'UNAUTHORIZED' });
    return;
  }
  const payload = verifySessionToken(token, SIGNING_KEY);
  if (!payload || payload.role !== 'admin' || payload.sv !== state.adminSessionVersion) {
    res.status(401).json({ error: 'Yönetici oturumu geçersiz veya süresi dolmuş.', code: 'SESSION_REVOKED' });
    return;
  }
  req.authRole = 'admin';
  req.clientDeviceId = getRequestDeviceId(req);
  next();
}

function requireDealer(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Bayi oturumu gerekli.', code: 'UNAUTHORIZED' });
    return;
  }
  const payload = verifySessionToken(token, SIGNING_KEY);
  if (!payload || payload.role !== 'dealer') {
    res.status(401).json({ error: 'Bayi oturumu geçersiz.', code: 'SESSION_REVOKED' });
    return;
  }

  const dealer = state.dealers.find((d) => d.id === payload.sub);
  if (!dealer) {
    res.status(401).json({ error: 'Bayi kaydı silinmiş.', code: 'REMOTE_WIPED' });
    return;
  }

  const deviceId = getRequestDeviceId(req);
  const deviceRecord = deviceId ? state.devices.find((d) => d.deviceId === deviceId) : undefined;

  if (dealer.status === 'wiped' || dealer.wipeRequested || deviceRecord?.status === 'wiped') {
    res.status(403).json({
      error:
        deviceRecord?.statusReason ||
        'Erişiminiz ve uygulama verileriniz yönetici tarafından uzaktan imha edildi.',
      code: 'REMOTE_WIPED',
    });
    return;
  }

  if (
    deviceRecord?.status === 'banned' ||
    (deviceId && state.bannedDeviceIds.includes(deviceId))
  ) {
    res.status(403).json({
      error:
        deviceRecord?.statusReason ||
        'Bu cihaz yönetici tarafından kalıcı olarak banlandı.',
      code: 'DEVICE_BANNED',
    });
    return;
  }

  if (state.settings.globalLock) {
    res.status(423).json({
      error: state.settings.globalLockMessage || 'Sistem yönetici tarafından kilitlenmiştir.',
      code: 'GLOBAL_LOCKED',
    });
    return;
  }

  if (dealer.status === 'locked') {
    res.status(403).json({
      error: dealer.lockReason || 'Bayi hesabınız yönetici tarafından uzaktan kilitlendi.',
      code: 'DEALER_LOCKED',
    });
    return;
  }

  if (
    payload.gsv !== state.settings.globalSessionVersion ||
    payload.sv !== dealer.sessionVersion ||
    (deviceRecord?.sessionRevokedAt &&
      Date.parse(deviceRecord.sessionRevokedAt) > (payload.iat ?? 0))
  ) {
    res.status(401).json({
      error: 'Oturumunuz yönetici tarafından sonlandırıldı. Lütfen tekrar giriş yapın.',
      code: 'SESSION_REVOKED',
    });
    return;
  }

  dealer.lastSeenAt = new Date().toISOString();
  if (deviceRecord) {
    deviceRecord.lastSeenAt = dealer.lastSeenAt;
  }
  req.authRole = 'dealer';
  req.dealerRecord = dealer;
  req.clientDeviceId = deviceId;
  next();
}

export function createDealerNetworkRouter(): express.Router {
  const router = express.Router();

  // 0. Gateway Discovery & Connection Handshake
  router.get('/gateway-info', (_req, res) => {
    const onlineCount = state.devices.filter((d) => isDeviceOnline(d.lastSeenAt)).length;
    res.json({
      ok: true,
      service: 'cadde-gsm-gateway',
      adminConfigured: isAdminConfigured(),
      dealerCount: state.dealers.length,
      maxDealers: MAX_DEALERS,
      deviceCount: state.devices.length,
      onlineDeviceCount: onlineCount,
      globalLock: state.settings.globalLock,
      serverTime: new Date().toISOString(),
    });
  });

  // 1. Public Network Status + Device Security State
  router.get('/status', (req, res) => {
    const deviceId = getRequestDeviceId(req);
    const device = deviceId ? state.devices.find((d) => d.deviceId === deviceId) : undefined;
    const isWiped = device?.status === 'wiped';
    const isBanned =
      isWiped ||
      device?.status === 'banned' ||
      Boolean(deviceId && state.bannedDeviceIds.includes(deviceId));
    const onlineCount = state.devices.filter((d) => isDeviceOnline(d.lastSeenAt)).length;

    res.json({
      adminConfigured: isAdminConfigured(),
      adminEmailConfigured: Boolean(state.adminEmail),
      adminUsesEnv: Boolean(getEnvAdminPasscode()),
      globalLock: state.settings.globalLock,
      globalLockMessage: state.settings.globalLockMessage,
      dealerCount: state.dealers.length,
      maxDealers: MAX_DEALERS,
      deviceCount: state.devices.length,
      onlineDeviceCount: onlineCount,
      deviceBanned: isBanned,
      deviceStatus: isWiped
        ? 'wiped'
        : isBanned
          ? 'banned'
          : device?.status ?? 'active',
      deviceReason: device?.statusReason || device?.restriction?.reason,
      deviceRestriction: device?.status === 'restricted' ? device.restriction ?? null : null,
    });
  });

  // 2. Automatic Online APK / Client Identity Check-In & Live Security Directive Heartbeat
  router.post('/device/checkin', (req, res) => {
    const deviceId = getRequestDeviceId(req);
    if (!deviceId) {
      res.status(400).json({ error: 'Geçerli cihaz kimliği (X-Device-Id) gerekli.' });
      return;
    }

    const token = extractBearerToken(req);
    let verifiedRole: 'admin' | 'dealer' | 'guest' = 'guest';
    let linkedDealer: StoredDealerRecord | null = null;
    let tokenValid = false;

    if (token) {
      const payload = verifySessionToken(token, SIGNING_KEY);
      if (payload?.role === 'admin' && payload.sv === state.adminSessionVersion) {
        verifiedRole = 'admin';
        tokenValid = true;
      } else if (payload?.role === 'dealer') {
        const dealer = state.dealers.find((d) => d.id === payload.sub) ?? null;
        if (dealer) {
          linkedDealer = dealer;
          const existingDev = state.devices.find((d) => d.deviceId === deviceId);
          const revokedByDevice = Boolean(
            existingDev?.sessionRevokedAt &&
              Date.parse(existingDev.sessionRevokedAt) > (payload.iat ?? 0)
          );
          if (
            payload.gsv === state.settings.globalSessionVersion &&
            payload.sv === dealer.sessionVersion &&
            !revokedByDevice &&
            dealer.status === 'active'
          ) {
            verifiedRole = 'dealer';
            tokenValid = true;
            dealer.lastSeenAt = new Date().toISOString();
            dealer.lastDeviceId = deviceId;
          }
        }
      }
    }

    const clientInfo =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const device = upsertDeviceIdentity(req, {
      deviceId,
      role: verifiedRole,
      dealer: linkedDealer,
      adminEmail: verifiedRole === 'admin' ? state.adminEmail : null,
      clientInfo,
    });

    // If linked dealer was not resolved via token, check if device previously belonged to a dealer
    if (!linkedDealer && device.dealerId) {
      linkedDealer = state.dealers.find((d) => d.id === device.dealerId) ?? null;
    }

    persistState();

    const directive = buildDeviceDirective(
      device,
      verifiedRole === 'admin',
      linkedDealer,
      tokenValid
    );
    res.json({ ok: true, directive });
  });

  // 3. First-Run One-Time Admin Gmail & Passcode Setup
  router.post('/admin/setup', (req, res) => {
    if (isAdminConfigured()) {
      res.status(409).json({
        error: 'Yönetici hesabı zaten tanımlı. Lütfen giriş ekranını kullanın.',
      });
      return;
    }
    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Geçerli bir yönetici Gmail / e-posta adresi girin.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      res.status(400).json({ error: 'Yönetici şifresi en az 4 karakter olmalıdır.' });
      return;
    }

    state.adminEmail = email;
    state.adminPasscodeHash = hashSecret(passcode);
    state.adminSessionVersion = 1;

    const deviceId = getRequestDeviceId(req);
    if (deviceId) {
      upsertDeviceIdentity(req, {
        deviceId,
        role: 'admin',
        adminEmail: email,
      });
    }

    appendAudit(
      'Yönetici',
      'ADMIN_SETUP',
      'Sistem',
      `Yönetici Gmail (${email}) ve şifresi ilk kurulumda tanımlandı.`
    );
    persistState();

    const token = signSessionToken(
      {
        role: 'admin',
        sub: 'admin-owner',
        sv: state.adminSessionVersion,
        gsv: state.settings.globalSessionVersion,
      },
      SIGNING_KEY
    );
    res.status(201).json({ token, adminEmail: state.adminEmail });
  });

  // 4. Admin Login
  router.post('/admin/login', (req, res) => {
    if (!isAdminConfigured()) {
      res.status(409).json({
        error: 'Önce ilk kurulumdan yönetici Gmail ve şifresini oluşturun.',
        code: 'SETUP_REQUIRED',
      });
      return;
    }

    const key = getClientKey(req, 'admin');
    const rateCheck = adminRateLimiter.check(key);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Çok fazla hatalı deneme. ${rateCheck.retryAfterSec} saniye sonra tekrar deneyin.`,
      });
      return;
    }

    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    const envPasscode = getEnvAdminPasscode();
    const isPasscodeValid = envPasscode
      ? constantTimeCompare(passcode, envPasscode)
      : state.adminPasscodeHash
        ? verifySecret(passcode, state.adminPasscodeHash)
        : false;

    const isEmailValidFormat = email.length > 0 && isValidEmail(email);
    const isEmailMatch =
      !state.adminEmail
        ? isEmailValidFormat
        : isEmailValidFormat && constantTimeCompare(email, state.adminEmail);

    if (!isPasscodeValid || !isEmailMatch) {
      const fail = adminRateLimiter.recordFailure(key);
      appendAudit(
        'Güvenlik',
        'ADMIN_LOGIN_FAILED',
        'Yönetici Girişi',
        fail.locked
          ? 'Hatalı yönetici Gmail/şifre — geçici kilitleme uygulandı.'
          : 'Hatalı yönetici Gmail veya şifre denemesi.'
      );
      persistState();
      res.status(401).json({
        error: fail.locked
          ? '5 hatalı deneme nedeniyle giriş geçici olarak kilitlendi.'
          : `Yönetici Gmail adresi veya şifresi hatalı. Kalan deneme: ${fail.remainingAttempts}`,
      });
      return;
    }

    if (!state.adminEmail && isEmailValidFormat) {
      state.adminEmail = email;
    }

    const deviceId = getRequestDeviceId(req);
    if (deviceId) {
      const dev = upsertDeviceIdentity(req, {
        deviceId,
        role: 'admin',
        adminEmail: state.adminEmail,
      });
      // Admin recovery login clears any lock on the admin's own device
      dev.status = 'active';
      dev.statusReason = undefined;
      dev.restriction = null;
      state.bannedDeviceIds = state.bannedDeviceIds.filter((id) => id !== deviceId);
    }

    adminRateLimiter.reset(key);
    appendAudit(
      'Yönetici',
      'ADMIN_LOGIN',
      'Yönetici Paneli',
      `Yönetici başarıyla giriş yaptı (${state.adminEmail}).`
    );
    persistState();

    const token = signSessionToken(
      {
        role: 'admin',
        sub: 'admin-owner',
        sv: state.adminSessionVersion,
        gsv: state.settings.globalSessionVersion,
      },
      SIGNING_KEY
    );
    res.json({ token, adminEmail: state.adminEmail });
  });

  // 5. Dealer Login
  router.post('/dealer/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    const username =
      typeof req.body?.username === 'string' ? normalizeUsername(req.body.username) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const deviceId = getRequestDeviceId(req);

    const existingDevice = deviceId
      ? state.devices.find((d) => d.deviceId === deviceId)
      : undefined;

    if (existingDevice?.status === 'wiped') {
      res.status(403).json({
        error:
          existingDevice.statusReason ||
          'Bu APK yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.',
        code: 'REMOTE_WIPED',
      });
      return;
    }

    if (
      existingDevice?.status === 'banned' ||
      (deviceId && state.bannedDeviceIds.includes(deviceId))
    ) {
      res.status(403).json({
        error:
          existingDevice?.statusReason ||
          'Bu cihaz yönetici tarafından kalıcı olarak banlandı.',
        code: 'DEVICE_BANNED',
      });
      return;
    }

    if (state.settings.globalLock) {
      res.status(423).json({
        error: state.settings.globalLockMessage || 'Sistem şu anda yönetici tarafından kilitlidir.',
        code: 'GLOBAL_LOCKED',
      });
      return;
    }

    const key = getClientKey(req, `dealer:${username || 'anon'}`);
    const rateCheck = dealerRateLimiter.check(key);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Çok fazla hatalı deneme. ${rateCheck.retryAfterSec} saniye sonra tekrar deneyin.`,
      });
      return;
    }

    const dealer = state.dealers.find(
      (d) => normalizeUsername(d.username) === username && normalizeEmail(d.email) === email
    );

    if (!dealer || !verifySecret(password, dealer.passwordHash)) {
      const fail = dealerRateLimiter.recordFailure(key);
      appendAudit(
        'Güvenlik',
        'DEALER_LOGIN_FAILED',
        username || email || 'Bilinmeyen',
        'Hatalı bayi mail, kullanıcı adı veya şifre denemesi.'
      );
      persistState();
      res.status(401).json({
        error: fail.locked
          ? '5 hatalı deneme nedeniyle giriş geçici olarak kilitlendi.'
          : 'E-posta, kullanıcı adı veya şifre hatalı. Yönetici tarafından verilen bilgileri kontrol edin.',
      });
      return;
    }

    if (dealer.status === 'wiped' || dealer.wipeRequested) {
      res.status(403).json({
        error: 'Bu bayi hesabı ve uygulama erişimi yönetici tarafından uzaktan imha edildi.',
        code: 'REMOTE_WIPED',
      });
      return;
    }

    if (dealer.status === 'locked') {
      res.status(403).json({
        error: dealer.lockReason || 'Hesabınız yönetici tarafından uzaktan kilitlendi.',
        code: 'DEALER_LOCKED',
      });
      return;
    }

    dealerRateLimiter.reset(key);
    if (deviceId) {
      dealer.lastDeviceId = deviceId;
      const dev = upsertDeviceIdentity(req, {
        deviceId,
        role: 'dealer',
        dealer,
      });
      dev.sessionRevokedAt = undefined;
    }
    dealer.lastSeenAt = new Date().toISOString();
    appendAudit(dealer.dealerName, 'DEALER_LOGIN', dealer.username, `Giriş yapıldı (${dealer.email})`);
    persistState();

    const token = signSessionToken(
      {
        role: 'dealer',
        sub: dealer.id,
        sv: dealer.sessionVersion,
        gsv: state.settings.globalSessionVersion,
      },
      SIGNING_KEY
    );

    res.json({
      token,
      dealer: {
        id: dealer.id,
        dealerName: dealer.dealerName,
        email: dealer.email,
        phone: dealer.phone,
        username: dealer.username,
        status: dealer.status,
      },
    });
  });

  // 6. Dealer Live Security Heartbeat
  router.get('/dealer/session-check', requireDealer, (req: AuthenticatedRequest, res) => {
    const dealer = req.dealerRecord!;
    const device = req.clientDeviceId
      ? state.devices.find((d) => d.deviceId === req.clientDeviceId)
      : undefined;
    res.json({
      ok: true,
      dealer: {
        id: dealer.id,
        dealerName: dealer.dealerName,
        email: dealer.email,
        phone: dealer.phone,
        username: dealer.username,
        status: dealer.status,
      },
      deviceStatus: device?.status ?? 'active',
      restriction: device?.status === 'restricted' ? device.restriction ?? null : null,
    });
  });

  // ============================================================
  // ADMIN DEVICE IDENTITY & SECURITY CONTROL CENTER ROUTES
  // ============================================================

  router.get('/admin/dashboard', requireAdmin, (req: AuthenticatedRequest, res) => {
    const sortedDevices = [...state.devices]
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
      .map(toPublicDeviceIdentity);

    res.json({
      devices: sortedDevices,
      currentAdminDeviceId: req.clientDeviceId || '',
      dealers: state.dealers.map(sanitizeDealer),
      settings: state.settings,
      auditLogs: state.auditLogs,
      adminUsesEnv: Boolean(getEnvAdminPasscode()),
      adminEmail: state.adminEmail,
      bannedDeviceCount: state.bannedDeviceIds.length,
    });
  });

  // --- Device-Level Full Authority Controls ---

  // Kick Device (Force immediate logout from system)
  router.post('/admin/devices/:deviceId/kick', requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    if (device.deviceId === req.clientDeviceId) {
      res.status(400).json({ error: 'Kendi aktif yönetici cihazınızı sistemden atamazsınız.' });
      return;
    }

    device.sessionRevokedAt = new Date().toISOString();
    device.statusReason = 'Oturumunuz yönetici tarafından anında sistemden atıldı.';
    device.kickCounter += 1;
    if (device.dealerId) {
      const dealer = state.dealers.find((d) => d.id === device.dealerId);
      if (dealer) {
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
      }
    }
    appendAudit(
      'Yönetici',
      'DEVICE_KICKED',
      `${device.displayName} (${device.identityCode})`,
      `Cihaz oturumu anında sonlandırıldı · IP: ${device.ipAddress}`
    );
    persistState();
    res.json({ device: toPublicDeviceIdentity(device) });
  });

  // Restrict Device (Read-only mode and/or blocked modules)
  router.post('/admin/devices/:deviceId/restrict', requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    if (device.deviceId === req.clientDeviceId) {
      res.status(400).json({ error: 'Kendi aktif yönetici cihazınızı kısıtlayamazsınız.' });
      return;
    }

    const readOnly = req.body?.readOnly !== false;
    const rawBlocked = Array.isArray(req.body?.blockedModules) ? req.body.blockedModules : [];
    const blockedModules = rawBlocked.filter(
      (m: unknown): m is string => typeof m === 'string' && ALLOWED_RESTRICT_MODULES.has(m)
    );
    const reason = safeStr(
      req.body?.reason,
      180,
      readOnly
        ? 'Bu cihaz yönetici tarafından salt okunur moda kısıtlandı. Yeni kayıt, düzenleme ve silme kapalıdır.'
        : 'Bu cihazın belirli modüllerine erişimi yönetici tarafından kısıtlandı.'
    );

    const policy: DeviceRestrictionPolicy = {
      readOnly,
      reason,
      blockedModules,
      updatedAt: new Date().toISOString(),
    };
    device.status = 'restricted';
    device.statusReason = reason;
    device.restriction = policy;

    appendAudit(
      'Yönetici',
      'DEVICE_RESTRICTED',
      `${device.displayName} (${device.identityCode})`,
      `Kısıtlama uygulandı${readOnly ? ' (Salt Okunur)' : ''}${
        blockedModules.length > 0 ? ` · Engelli Modüller: ${blockedModules.join(', ')}` : ''
      }`
    );
    persistState();
    res.json({ device: toPublicDeviceIdentity(device) });
  });

  // Remove Device Restrictions / Restore Active
  router.post('/admin/devices/:deviceId/unrestrict', requireAdmin, (req, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    device.status = 'active';
    device.statusReason = undefined;
    device.restriction = null;
    appendAudit(
      'Yönetici',
      'DEVICE_UNRESTRICTED',
      `${device.displayName} (${device.identityCode})`,
      'Cihaz üzerindeki tüm kısıtlamalar kaldırıldı.'
    );
    persistState();
    res.json({ device: toPublicDeviceIdentity(device) });
  });

  // Ban Device (Permanently blocks login & app access on this device)
  router.post('/admin/devices/:deviceId/ban', requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    if (device.deviceId === req.clientDeviceId) {
      res.status(400).json({ error: 'Kendi aktif yönetici cihazınızı banlayamazsınız.' });
      return;
    }

    const reason = safeStr(
      req.body?.reason,
      180,
      'Bu cihaz yönetici tarafından kalıcı olarak banlandı ve sisteme girişi engellendi.'
    );
    device.status = 'banned';
    device.statusReason = reason;
    device.restriction = null;
    device.sessionRevokedAt = new Date().toISOString();
    if (!state.bannedDeviceIds.includes(device.deviceId)) {
      state.bannedDeviceIds.push(device.deviceId);
    }
    if (device.dealerId) {
      const dealer = state.dealers.find((d) => d.id === device.dealerId);
      if (dealer) {
        dealer.status = 'locked';
        dealer.lockReason = reason;
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
      }
    }
    appendAudit(
      'Yönetici',
      'DEVICE_BANNED',
      `${device.displayName} (${device.identityCode})`,
      `Cihaz kalıcı olarak banlandı · IP: ${device.ipAddress} · ${reason}`
    );
    persistState();
    res.json({ device: toPublicDeviceIdentity(device) });
  });

  // Unban / Restore Device
  router.post('/admin/devices/:deviceId/unban', requireAdmin, (req, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    device.status = 'active';
    device.statusReason = undefined;
    device.restriction = null;
    device.sessionRevokedAt = undefined;
    state.bannedDeviceIds = state.bannedDeviceIds.filter((id) => id !== device.deviceId);
    if (device.dealerId) {
      const dealer = state.dealers.find((d) => d.id === device.dealerId);
      if (dealer && dealer.status !== 'active') {
        dealer.status = 'active';
        dealer.lockReason = undefined;
        dealer.wipeRequested = false;
        dealer.updatedAt = new Date().toISOString();
      }
    }
    appendAudit(
      'Yönetici',
      'DEVICE_UNBANNED',
      `${device.displayName} (${device.identityCode})`,
      'Cihaz banı / imha kilidi kaldırıldı ve erişim tekrar açıldı.'
    );
    persistState();
    res.json({ device: toPublicDeviceIdentity(device) });
  });

  // Remote APK Self-Destruct / Wipe Device Data + Permanent Ban
  router.post('/admin/devices/:deviceId/wipe', requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    if (device.deviceId === req.clientDeviceId) {
      res.status(400).json({ error: 'Kendi aktif yönetici cihazınızı uzaktan imha edemezsiniz.' });
      return;
    }

    const reason = safeStr(
      req.body?.reason,
      180,
      'APK erişiminiz ve tüm yerel verileriniz yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.'
    );
    device.status = 'wiped';
    device.statusReason = reason;
    device.restriction = null;
    device.sessionRevokedAt = new Date().toISOString();
    if (!state.bannedDeviceIds.includes(device.deviceId)) {
      state.bannedDeviceIds.push(device.deviceId);
    }
    if (device.dealerId) {
      const dealer = state.dealers.find((d) => d.id === device.dealerId);
      if (dealer) {
        dealer.status = 'wiped';
        dealer.wipeRequested = true;
        dealer.lockReason = reason;
        dealer.sessionVersion += 1;
        dealer.updatedAt = new Date().toISOString();
      }
    }
    appendAudit(
      'Yönetici',
      'DEVICE_REMOTE_APK_WIPE',
      `${device.displayName} (${device.identityCode})`,
      `Uzaktan APK imha, tüm yerel veri temizliği ve kalıcı ban komutu gönderildi · IP: ${device.ipAddress}`
    );
    persistState();
    res.json({ device: toPublicDeviceIdentity(device) });
  });

  // Delete Device Identity Record from Roster
  router.delete('/admin/devices/:deviceId', requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = state.devices.find((d) => d.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
      return;
    }
    if (device.deviceId === req.clientDeviceId) {
      res.status(400).json({ error: 'Aktif yönetici cihaz kaydını silemezsiniz.' });
      return;
    }
    const keepBan = req.query.keepBan !== '0';
    if (!keepBan) {
      state.bannedDeviceIds = state.bannedDeviceIds.filter((id) => id !== device.deviceId);
    }
    state.devices = state.devices.filter((d) => d.deviceId !== device.deviceId);
    appendAudit(
      'Yönetici',
      'DEVICE_RECORD_DELETED',
      `${device.displayName} (${device.identityCode})`,
      keepBan
        ? 'Cihaz listeden kaldırıldı (varsa ban kaydı korundu).'
        : 'Cihaz listeden ve engel listesinden tamamen silindi.'
    );
    persistState();
    res.json({ ok: true });
  });

  // --- Admin Email & Passcode ---

  router.post('/admin/change-email', requireAdmin, (req, res) => {
    const nextEmail = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    if (!isValidEmail(nextEmail)) {
      res.status(400).json({ error: 'Geçerli bir Gmail / e-posta adresi girin.' });
      return;
    }
    if (state.dealers.some((d) => normalizeEmail(d.email) === nextEmail)) {
      res.status(409).json({
        error: 'Bu e-posta adresi bir bayiye kayıtlı. Yönetici ve bayi Gmail adresleri ayrı olmalıdır.',
      });
      return;
    }
    state.adminEmail = nextEmail;
    appendAudit('Yönetici', 'ADMIN_EMAIL_CHANGED', 'Sistem', `Yönetici senkron Gmail adresi güncellendi: ${nextEmail}`);
    persistState();
    res.json({ adminEmail: state.adminEmail });
  });

  // --- Dealer Accounts Management (2-Tab Login Accounts) ---

  router.post('/admin/dealers', requireAdmin, (req, res) => {
    if (!canAddDealer(state.dealers.length, MAX_DEALERS)) {
      res.status(409).json({
        error: `Maksimum ${MAX_DEALERS} bayi sınırına ulaşıldı. Yeni bayi eklemek için önce mevcut bir bayiyi silin.`,
      });
      return;
    }

    const dealerName = typeof req.body?.dealerName === 'string' ? req.body.dealerName : '';
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const check = validateNewDealerInput({ dealerName, email, phone, username, password });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const cleanUsername = normalizeUsername(username);
    const cleanEmail = normalizeEmail(email);

    if (state.dealers.some((d) => normalizeUsername(d.username) === cleanUsername)) {
      res.status(409).json({ error: 'Bu kullanıcı adı başka bir bayiye atanmış.' });
      return;
    }
    if (state.adminEmail && cleanEmail === state.adminEmail) {
      res.status(409).json({
        error: 'Bu e-posta yönetici hesabı olarak kayıtlı. Her bayi kendi Gmail adresiyle tanımlanmalıdır.',
      });
      return;
    }
    if (state.dealers.some((d) => normalizeEmail(d.email) === cleanEmail)) {
      res.status(409).json({ error: 'Bu e-posta adresi başka bir bayide kayıtlı.' });
      return;
    }

    const now = new Date().toISOString();
    const record: StoredDealerRecord = {
      id: `dlr_${crypto.randomBytes(6).toString('hex')}`,
      dealerName: dealerName.trim(),
      email: cleanEmail,
      phone: phone.trim(),
      username: cleanUsername,
      passwordHash: hashSecret(password),
      status: 'active',
      wipeRequested: false,
      sessionVersion: 1,
      createdAt: now,
      updatedAt: now,
    };

    state.dealers = [record, ...state.dealers];
    appendAudit(
      'Yönetici',
      'DEALER_CREATED',
      record.dealerName,
      `Bayi eklendi (${record.email} / @${record.username}) — ${state.dealers.length}/${MAX_DEALERS}`
    );
    persistState();

    res.status(201).json({ dealer: sanitizeDealer(record) });
  });

  router.post('/admin/dealers/:id/reset-password', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (newPassword.length < 4 || newPassword.length > 64) {
      res.status(400).json({ error: 'Yeni şifre 4 ile 64 karakter arasında olmalıdır.' });
      return;
    }
    dealer.passwordHash = hashSecret(newPassword);
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    appendAudit('Yönetici', 'DEALER_PASSWORD_RESET', dealer.dealerName, 'Bayi şifresi yenilendi ve eski oturumlar sonlandırıldı.');
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  router.post('/admin/dealers/:id/lock', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    const reason = safeStr(
      req.body?.reason,
      180,
      'Hesabınız yönetici tarafından uzaktan kilitlendi.'
    );
    dealer.status = 'locked' as DealerStatus;
    dealer.lockReason = reason;
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    for (const dev of state.devices) {
      if (dev.dealerId === dealer.id) {
        dev.status = 'banned';
        dev.statusReason = reason;
        dev.sessionRevokedAt = new Date().toISOString();
      }
    }
    appendAudit('Yönetici', 'DEALER_LOCKED', dealer.dealerName, reason);
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  router.post('/admin/dealers/:id/unlock', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    dealer.status = 'active';
    dealer.lockReason = undefined;
    dealer.wipeRequested = false;
    if (dealer.lastDeviceId) {
      state.bannedDeviceIds = state.bannedDeviceIds.filter((id) => id !== dealer.lastDeviceId);
    }
    for (const dev of state.devices) {
      if (dev.dealerId === dealer.id) {
        dev.status = 'active';
        dev.statusReason = undefined;
        dev.restriction = null;
        dev.sessionRevokedAt = undefined;
        state.bannedDeviceIds = state.bannedDeviceIds.filter((id) => id !== dev.deviceId);
      }
    }
    dealer.updatedAt = new Date().toISOString();
    appendAudit('Yönetici', 'DEALER_UNLOCKED', dealer.dealerName, 'Bayi kilidi kaldırıldı ve erişim yeniden açıldı.');
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  router.post('/admin/dealers/:id/kick', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    for (const dev of state.devices) {
      if (dev.dealerId === dealer.id) {
        dev.sessionRevokedAt = new Date().toISOString();
        dev.statusReason = 'Oturumunuz yönetici tarafından anında sonlandırıldı.';
      }
    }
    appendAudit('Yönetici', 'DEALER_KICKED', dealer.dealerName, 'Aktif bayi oturumu anında sistemden atıldı.');
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  router.post('/admin/dealers/:id/wipe', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    const reason = 'Uygulama erişiminiz ve verileriniz yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.';
    dealer.status = 'wiped';
    dealer.wipeRequested = true;
    dealer.lockReason = reason;
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    if (dealer.lastDeviceId && !state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
      state.bannedDeviceIds.push(dealer.lastDeviceId);
    }
    for (const dev of state.devices) {
      if (dev.dealerId === dealer.id || (dealer.lastDeviceId && dev.deviceId === dealer.lastDeviceId)) {
        dev.status = 'wiped';
        dev.statusReason = reason;
        dev.restriction = null;
        dev.sessionRevokedAt = new Date().toISOString();
        if (!state.bannedDeviceIds.includes(dev.deviceId)) {
          state.bannedDeviceIds.push(dev.deviceId);
        }
      }
    }
    appendAudit(
      'Yönetici',
      'REMOTE_APK_WIPE',
      dealer.dealerName,
      'Uzaktan APK imha, oturum iptali ve kalıcı cihaz banı uygulandı.'
    );
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  router.delete('/admin/dealers/:id', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    const banDevice = req.query.banDevice !== '0';
    if (banDevice && dealer.lastDeviceId && !state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
      state.bannedDeviceIds.push(dealer.lastDeviceId);
    }
    for (const dev of state.devices) {
      if (dev.dealerId === dealer.id) {
        if (banDevice) {
          dev.status = 'banned';
          dev.statusReason = 'Bayi hesabı silindi ve cihaz erişimi kalıcı olarak engellendi.';
          if (!state.bannedDeviceIds.includes(dev.deviceId)) {
            state.bannedDeviceIds.push(dev.deviceId);
          }
        }
        dev.dealerId = undefined;
      }
    }
    state.dealers = state.dealers.filter((d) => d.id !== dealer.id);
    appendAudit(
      'Yönetici',
      'DEALER_DELETED',
      dealer.dealerName,
      `Bayi kalıcı silindi${banDevice && dealer.lastDeviceId ? ' ve cihazı APK erişiminden engellendi' : ''} (${state.dealers.length}/${MAX_DEALERS}).`
    );
    persistState();
    res.json({ ok: true });
  });

  // Clear All Banned Device Fingerprints
  router.post('/admin/banned-devices/clear', requireAdmin, (_req, res) => {
    const count = state.bannedDeviceIds.length;
    state.bannedDeviceIds = [];
    for (const dev of state.devices) {
      if (dev.status === 'banned' || dev.status === 'wiped') {
        dev.status = 'active';
        dev.statusReason = undefined;
        dev.sessionRevokedAt = undefined;
      }
    }
    appendAudit(
      'Yönetici',
      'BANNED_DEVICES_CLEARED',
      'Engelli Cihazlar',
      `${count} adet engelli cihaz kaydı yönetici tarafından temizlendi.`
    );
    persistState();
    res.json({ ok: true, cleared: count });
  });

  // Global System Lock / Emergency Kill-Switch
  router.post('/admin/global-lock', requireAdmin, (req, res) => {
    const locked = Boolean(req.body?.locked);
    const message = safeStr(
      req.body?.message,
      200,
      'Tüm APK erişimi yönetici tarafından geçici olarak kilitlenmiştir.'
    );
    state.settings.globalLock = locked;
    state.settings.globalLockMessage = message;
    if (locked) {
      state.settings.globalSessionVersion += 1;
    }
    appendAudit(
      'Yönetici',
      locked ? 'GLOBAL_LOCK_ON' : 'GLOBAL_LOCK_OFF',
      'Tüm APK Cihazları',
      locked ? `Acil sistem kilidi aktif edildi: ${message}` : 'Genel sistem kilidi kaldırıldı.'
    );
    persistState();
    res.json({ settings: state.settings });
  });

  // Kick ALL Active Devices & Dealers
  router.post('/admin/kick-all', requireAdmin, (req: AuthenticatedRequest, res) => {
    const now = new Date().toISOString();
    state.settings.globalSessionVersion += 1;
    for (const dev of state.devices) {
      if (dev.deviceId !== req.clientDeviceId && dev.role !== 'admin') {
        dev.sessionRevokedAt = now;
        dev.statusReason = 'Tüm cihazların oturumları yönetici tarafından sonlandırıldı.';
      }
    }
    appendAudit('Yönetici', 'KICK_ALL_DEVICES', 'Tüm Cihazlar', 'Tüm aktif cihaz ve bayi oturumları anında sistemden atıldı.');
    persistState();
    res.json({ settings: state.settings });
  });

  // Change Admin Passcode
  router.post('/admin/change-passcode', requireAdmin, (req, res) => {
    if (getEnvAdminPasscode()) {
      res.status(409).json({
        error: 'Yönetici şifresi sunucu ortam değişkeninden (ADMIN_PASSCODE) yönetiliyor.',
      });
      return;
    }
    const newPasscode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (newPasscode.length < 4 || newPasscode.length > 64) {
      res.status(400).json({ error: 'Yeni yönetici şifresi en az 4 karakter olmalıdır.' });
      return;
    }
    state.adminPasscodeHash = hashSecret(newPasscode);
    state.adminSessionVersion += 1;
    appendAudit('Yönetici', 'ADMIN_PASSCODE_CHANGED', 'Sistem', 'Yönetici giriş şifresi güncellendi.');
    persistState();

    const token = signSessionToken(
      {
        role: 'admin',
        sub: 'admin-owner',
        sv: state.adminSessionVersion,
        gsv: state.settings.globalSessionVersion,
      },
      SIGNING_KEY
    );
    res.json({ token });
  });

  // --- Authenticated Per-Gmail Real-Time Lossless Vault Sync (Admin OR Dealer own Gmail ONLY) ---
  const authenticateVaultOwner = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Senkronizasyon için oturum gerekli.', code: 'UNAUTHORIZED' });
      return;
    }
    const payload = verifySessionToken(token, SIGNING_KEY);
    if (!payload) {
      res.status(401).json({ error: 'Oturum geçersiz veya süresi dolmuş.', code: 'SESSION_REVOKED' });
      return;
    }
    if (payload.role === 'admin') {
      if (payload.sv !== state.adminSessionVersion) {
        res.status(401).json({ error: 'Yönetici oturumu geçersiz.', code: 'SESSION_REVOKED' });
        return;
      }
      if (!state.adminEmail) {
        res.status(400).json({ error: 'Yönetici Gmail adresi tanımlı değil.', code: 'NO_EMAIL' });
        return;
      }
      req.authRole = 'admin';
      req.vaultEmail = state.adminEmail;
      req.clientDeviceId = getRequestDeviceId(req);
      next();
      return;
    }
    // Delegate full dealer security validation (ban/wipe/lock/kick)
    requireDealer(req, res, () => {
      if (!req.dealerRecord?.email) {
        res.status(400).json({ error: 'Bayi Gmail adresi tanımlı değil.', code: 'NO_EMAIL' });
        return;
      }
      req.vaultEmail = req.dealerRecord.email;
      next();
    });
  };

  router.get('/vault', authenticateVaultOwner, (req: AuthenticatedRequest, res) => {
    const email = req.vaultEmail!;
    const vault = loadGmailVault(email);
    res.json({
      ok: true,
      email: vault.email,
      data: vault.data,
      deletedIds: vault.deletedIds,
      updatedAt: vault.updatedAt,
    });
  });

  router.put('/vault', authenticateVaultOwner, (req: AuthenticatedRequest, res) => {
    const email = req.vaultEmail!;
    if (req.authRole === 'dealer' && req.clientDeviceId) {
      const dev = state.devices.find((d) => d.deviceId === req.clientDeviceId);
      if (dev?.status === 'restricted' && dev.restriction?.readOnly) {
        res.status(403).json({
          error: dev.restriction.reason || 'Cihazınız salt okunur modda kısıtlandı.',
          code: 'DEVICE_RESTRICTED',
        });
        return;
      }
    }

    const incomingData = sanitizeIncomingShopData(req.body?.data);
    const incomingDeletedIds = sanitizeDeletedIds(req.body?.deletedIds);
    const current = loadGmailVault(email);
    const ownerScope = `gmail_${buildAccountStorageScope(email)}`;

    const plan = buildOfflineToCloudMergePlan(
      current.data,
      incomingData,
      ownerScope,
      current.deletedIds,
      incomingDeletedIds
    );

    const updatedVault: StoredGmailVault = {
      email,
      data: plan.merged,
      deletedIds: plan.mergedDeletedIds,
      updatedAt: new Date().toISOString(),
    };
    saveGmailVault(updatedVault);

    res.json({
      ok: true,
      email: updatedVault.email,
      data: updatedVault.data,
      deletedIds: updatedVault.deletedIds,
      updatedAt: updatedVault.updatedAt,
    });
  });

  return router;
}
