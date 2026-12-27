import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  LoginRateLimiter,
  MAX_DEALERS,
  MAX_PHOTO_BYTES,
  canAddDealer,
  constantTimeCompare,
  filterPublicApprovedListings,
  hashSecret,
  isValidEmail,
  normalizeEmail,
  normalizeUsername,
  signSessionToken,
  validateDealerProductInput,
  validateNewDealerInput,
  verifySecret,
  verifySessionToken,
} from '../src/utils/dealerSecurity.ts';
import type {
  AdminDealerSummary,
  AuditLogEntry,
  DealerStatus,
  NetworkSecuritySettings,
  PublicDealerListing,
} from '../src/types/dealerNetwork.ts';

interface StoredDealerRecord extends AdminDealerSummary {
  passwordHash: string;
}

interface DealerNetworkState {
  adminEmail: string | null;
  adminPasscodeHash: string | null;
  adminSessionVersion: number;
  settings: NetworkSecuritySettings;
  bannedDeviceIds: string[];
  dealers: StoredDealerRecord[];
  listings: PublicDealerListing[];
  auditLogs: AuditLogEntry[];
}

interface AuthenticatedRequest extends Request {
  authRole?: 'admin' | 'dealer';
  dealerRecord?: StoredDealerRecord;
}

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), '.data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_FILE = path.resolve(DATA_DIR, 'dealer-network.json');

const SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const adminRateLimiter = new LoginRateLimiter(5, 5 * 60 * 1000);
const dealerRateLimiter = new LoginRateLimiter(5, 5 * 60 * 1000);

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function defaultState(): DealerNetworkState {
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
      listings: Array.isArray(parsed.listings) ? parsed.listings : [],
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
  state.auditLogs = [entry, ...state.auditLogs].slice(0, 150);
}

function sanitizeDealer(d: StoredDealerRecord): AdminDealerSummary {
  const { passwordHash: _omitted, ...safe } = d;
  return safe;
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

function getClientKey(req: Request, suffix = ''): string {
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : undefined) ||
    req.socket.remoteAddress ||
    'unknown';
  return suffix ? `${ip}:${suffix}` : ip;
}

function savePhotoDataUrls(dataUrls: string[]): string[] {
  ensureDirs();
  const savedUrls: string[] = [];

  for (const dataUrl of dataUrls) {
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match || !ALLOWED_IMAGE_MIME_TYPES.has(match[1])) {
      throw new Error('Geçersiz fotoğraf formatı.');
    }
    const mime = match[1];
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > MAX_PHOTO_BYTES) {
      throw new Error('Fotoğraf boyutu sınırı aşıyor.');
    }

    const filename = `img_${crypto.randomUUID().replace(/-/g, '')}.${ext}`;
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('Geçersiz dosya yolu.');
    }
    fs.writeFileSync(resolved, buf);
    savedUrls.push(`/api/dealer-network/photos/${filename}`);
  }

  return savedUrls;
}

function removePhotoUrls(urls: string[]): void {
  for (const u of urls) {
    const match = u.match(/^\/api\/dealer-network\/photos\/([a-zA-Z0-9_-]+\.(jpg|png|webp))$/);
    if (!match) continue;
    const resolved = path.resolve(UPLOADS_DIR, match[1]);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) continue;
    try {
      if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    } catch {
      // Ignore cleanup errors
    }
  }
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

  if (dealer.status === 'wiped' || dealer.wipeRequested) {
    res.status(403).json({
      error: 'Erişiminiz ve uygulama verileriniz yönetici tarafından uzaktan sıfırlandı.',
      code: 'REMOTE_WIPED',
    });
    return;
  }

  const deviceHeader = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
  if (deviceHeader && state.bannedDeviceIds.includes(deviceHeader)) {
    res.status(403).json({
      error: 'Bu cihazın sisteme erişimi yönetici tarafından iptal edildi.',
      code: 'REMOTE_WIPED',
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
    payload.sv !== dealer.sessionVersion
  ) {
    res.status(401).json({
      error: 'Oturumunuz yönetici tarafından sonlandırıldı. Lütfen tekrar giriş yapın.',
      code: 'SESSION_REVOKED',
    });
    return;
  }

  dealer.lastSeenAt = new Date().toISOString();
  req.authRole = 'dealer';
  req.dealerRecord = dealer;
  next();
}

export function createDealerNetworkRouter(): express.Router {
  const router = express.Router();

  // 0. Gateway Discovery & Connection Handshake (used by Android APK to verify live multi-phone gateway)
  router.get('/gateway-info', (_req, res) => {
    res.json({
      ok: true,
      service: 'cadde-gsm-gateway',
      adminConfigured: isAdminConfigured(),
      dealerCount: state.dealers.length,
      maxDealers: MAX_DEALERS,
      globalLock: state.settings.globalLock,
      serverTime: new Date().toISOString(),
    });
  });

  // 1. Public Network Status (non-sensitive summary + device ban status for app launch guard)
  router.get('/status', (req, res) => {
    const deviceId =
      typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id'].trim().slice(0, 64)
        : '';
    res.json({
      adminConfigured: isAdminConfigured(),
      adminEmailConfigured: Boolean(state.adminEmail),
      adminUsesEnv: Boolean(getEnvAdminPasscode()),
      globalLock: state.settings.globalLock,
      globalLockMessage: state.settings.globalLockMessage,
      dealerCount: state.dealers.length,
      maxDealers: MAX_DEALERS,
      deviceBanned: Boolean(deviceId && state.bannedDeviceIds.includes(deviceId)),
    });
  });

  // 2. Public Approved Products Showcase (everyone can browse ONLY admin-approved products)
  router.get('/public-listings', (_req, res) => {
    const approved = filterPublicApprovedListings(state.listings);
    res.json({ listings: approved });
  });

  // 3. Safe Confined Photo Serving
  router.get('/photos/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Geçersiz görsel adı.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Fotoğraf bulunamadı.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const contentType =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // 4. First-Run One-Time Admin Gmail & Passcode Setup (locked permanently once configured or if ADMIN_PASSCODE env is set)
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

  // 5. Admin Login (rate-limited, server-side verified passcode + bound Gmail verification)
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

    const isEmailProvided = email.length > 0;
    const isEmailValidFormat = isEmailProvided && isValidEmail(email);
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

  // 6. Dealer Login (requires dealer email + admin-issued username & password)
  router.post('/dealer/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    const username =
      typeof req.body?.username === 'string' ? normalizeUsername(req.body.username) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim().slice(0, 64) : '';

    if (deviceId && state.bannedDeviceIds.includes(deviceId)) {
      res.status(403).json({
        error: 'Bu cihaz yönetici tarafından kalıcı olarak sıfırlandı ve engellendi.',
        code: 'REMOTE_WIPED',
      });
      return;
    }

    if (state.settings.globalLock) {
      res.status(423).json({
        error: state.settings.globalLockMessage || 'Bayi ağı şu anda yönetici tarafından kilitlidir.',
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
        error: 'Bu bayi hesabı ve uygulama erişimi yönetici tarafından uzaktan sıfırlandı.',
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
    if (deviceId) dealer.lastDeviceId = deviceId;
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

  // 7. Dealer Live Security Heartbeat
  router.get('/dealer/session-check', requireDealer, (req: AuthenticatedRequest, res) => {
    const dealer = req.dealerRecord!;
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
    });
  });

  // 8. Dealer Own Listings
  router.get('/dealer/my-listings', requireDealer, (req: AuthenticatedRequest, res) => {
    const dealer = req.dealerRecord!;
    const mine = state.listings.filter((l) => l.dealerId === dealer.id);
    res.json({ listings: mine });
  });

  // 9. Dealer Submit New Product (1-4 photos, concise description -> enters 'pending' for Admin approval)
  router.post('/dealer/listings', requireDealer, (req: AuthenticatedRequest, res) => {
    const dealer = req.dealerRecord!;
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const price = Number(req.body?.price);
    const description = typeof req.body?.description === 'string' ? req.body.description : '';
    const contactPhone =
      typeof req.body?.contactPhone === 'string' && req.body.contactPhone.trim()
        ? req.body.contactPhone.trim()
        : dealer.phone;
    const photos = Array.isArray(req.body?.photos) ? req.body.photos : [];

    const check = validateDealerProductInput({
      title,
      price,
      description,
      contactPhone,
      photos,
    });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    try {
      const savedPhotos = savePhotoDataUrls(photos);
      const now = new Date().toISOString();
      const listing: PublicDealerListing = {
        id: `prd_${crypto.randomBytes(6).toString('hex')}`,
        dealerId: dealer.id,
        dealerName: dealer.dealerName,
        dealerEmail: dealer.email,
        contactPhone: contactPhone.slice(0, 30),
        title: title.trim(),
        price: Math.round(price),
        description: description.trim(),
        photos: savedPhotos,
        approvalStatus: 'pending',
        sold: false,
        createdAt: now,
        updatedAt: now,
      };

      state.listings = [listing, ...state.listings];
      appendAudit(
        dealer.dealerName,
        'PRODUCT_SUBMITTED',
        listing.title,
        `Onay kuyruğuna gönderildi (${savedPhotos.length} fotoğraf).`
      );
      persistState();

      res.status(201).json({ listing });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Fotoğraflar kaydedilemedi.',
      });
    }
  });

  // 10. Dealer Delete Own Listing
  router.delete('/dealer/listings/:id', requireDealer, (req: AuthenticatedRequest, res) => {
    const dealer = req.dealerRecord!;
    const id = String(req.params.id || '');
    const target = state.listings.find((l) => l.id === id);
    if (!target || target.dealerId !== dealer.id) {
      res.status(404).json({ error: 'İlan bulunamadı veya yetkiniz yok.' });
      return;
    }
    removePhotoUrls(target.photos);
    state.listings = state.listings.filter((l) => l.id !== id);
    appendAudit(dealer.dealerName, 'PRODUCT_DELETED', target.title, 'Bayi kendi ilanını sildi.');
    persistState();
    res.json({ ok: true });
  });

  // ============================================================
  // ADMIN CONTROL CENTER ROUTES (Strict Admin Token Required)
  // ============================================================

  router.get('/admin/dashboard', requireAdmin, (_req, res) => {
    res.json({
      dealers: state.dealers.map(sanitizeDealer),
      listings: state.listings,
      settings: state.settings,
      auditLogs: state.auditLogs,
      adminUsesEnv: Boolean(getEnvAdminPasscode()),
      adminEmail: state.adminEmail,
      bannedDeviceCount: state.bannedDeviceIds.length,
    });
  });

  // Update Admin's own bound Gmail sync address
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

  // Create Dealer (Enforces hard 25-dealer cap)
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

  // Reset Dealer Password (re-hashes + invalidates active sessions)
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

  // Remote Lock Dealer
  router.post('/admin/dealers/:id/lock', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 180)
        : 'Hesabınız yönetici tarafından uzaktan kilitlendi.';
    dealer.status = 'locked' as DealerStatus;
    dealer.lockReason = reason;
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    appendAudit('Yönetici', 'DEALER_LOCKED', dealer.dealerName, reason);
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  // Unlock Dealer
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
    dealer.updatedAt = new Date().toISOString();
    appendAudit('Yönetici', 'DEALER_UNLOCKED', dealer.dealerName, 'Bayi kilidi kaldırıldı ve erişim yeniden açıldı.');
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  // Force Kick Dealer (invalidates active tokens immediately)
  router.post('/admin/dealers/:id/kick', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    appendAudit('Yönetici', 'DEALER_KICKED', dealer.dealerName, 'Aktif bayi oturumu anında sistemden atıldı.');
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  // Remote APK / App Wipe & Device Ban
  router.post('/admin/dealers/:id/wipe', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    dealer.status = 'wiped';
    dealer.wipeRequested = true;
    dealer.lockReason = 'Uygulama erişiminiz yönetici tarafından uzaktan sıfırlandı ve iptal edildi.';
    dealer.sessionVersion += 1;
    dealer.updatedAt = new Date().toISOString();
    if (dealer.lastDeviceId && !state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
      state.bannedDeviceIds.push(dealer.lastDeviceId);
    }
    appendAudit(
      'Yönetici',
      'REMOTE_APK_WIPE',
      dealer.dealerName,
      'Uzaktan APK/PWA veri sıfırlama, oturum iptali ve cihaz engelleme uygulandı.'
    );
    persistState();
    res.json({ dealer: sanitizeDealer(dealer) });
  });

  // Permanently Delete Dealer (frees up slot in 25-dealer limit & bans last known device by default)
  router.delete('/admin/dealers/:id', requireAdmin, (req, res) => {
    const dealer = state.dealers.find((d) => d.id === req.params.id);
    if (!dealer) {
      res.status(404).json({ error: 'Bayi bulunamadı.' });
      return;
    }
    const removeListings = req.query.removeListings === '1';
    const banDevice = req.query.banDevice !== '0';
    if (removeListings) {
      for (const l of state.listings) {
        if (l.dealerId === dealer.id) removePhotoUrls(l.photos);
      }
      state.listings = state.listings.filter((l) => l.dealerId !== dealer.id);
    }
    if (banDevice && dealer.lastDeviceId && !state.bannedDeviceIds.includes(dealer.lastDeviceId)) {
      state.bannedDeviceIds.push(dealer.lastDeviceId);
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

  // Clear All Banned Device Fingerprints (Admin recovery)
  router.post('/admin/banned-devices/clear', requireAdmin, (_req, res) => {
    const count = state.bannedDeviceIds.length;
    state.bannedDeviceIds = [];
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
    const message =
      typeof req.body?.message === 'string' && req.body.message.trim()
        ? req.body.message.trim().slice(0, 200)
        : 'Bayi ağı yönetici tarafından geçici olarak kilitlenmiştir.';
    state.settings.globalLock = locked;
    state.settings.globalLockMessage = message;
    if (locked) {
      state.settings.globalSessionVersion += 1;
    }
    appendAudit(
      'Yönetici',
      locked ? 'GLOBAL_LOCK_ON' : 'GLOBAL_LOCK_OFF',
      'Tüm Bayi Ağı',
      locked ? `Acil sistem kilidi aktif edildi: ${message}` : 'Genel sistem kilidi kaldırıldı.'
    );
    persistState();
    res.json({ settings: state.settings });
  });

  // Kick ALL Active Dealers
  router.post('/admin/kick-all', requireAdmin, (_req, res) => {
    state.settings.globalSessionVersion += 1;
    appendAudit('Yönetici', 'KICK_ALL_DEALERS', 'Tüm Bayiler', 'Tüm aktif bayi oturumları anında sistemden atıldı.');
    persistState();
    res.json({ settings: state.settings });
  });

  // Change Admin Passcode (when not locked by process.env.ADMIN_PASSCODE)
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

  // Listing Moderation: Approve -> goes live to everyone!
  router.post('/admin/listings/:id/approve', requireAdmin, (req, res) => {
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Ürün bulunamadı.' });
      return;
    }
    const now = new Date().toISOString();
    listing.approvalStatus = 'approved';
    listing.rejectionReason = undefined;
    listing.approvedAt = now;
    listing.updatedAt = now;
    appendAudit('Yönetici', 'PRODUCT_APPROVED', listing.title, `${listing.dealerName} ürünü onaylandı ve paylaşıma açıldı.`);
    persistState();
    res.json({ listing });
  });

  // Listing Moderation: Reject
  router.post('/admin/listings/:id/reject', requireAdmin, (req, res) => {
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Ürün bulunamadı.' });
      return;
    }
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 180)
        : 'Yönetici tarafından onaylanmadı.';
    listing.approvalStatus = 'rejected';
    listing.rejectionReason = reason;
    listing.updatedAt = new Date().toISOString();
    appendAudit('Yönetici', 'PRODUCT_REJECTED', listing.title, reason);
    persistState();
    res.json({ listing });
  });

  // Toggle Sold status
  router.post('/admin/listings/:id/toggle-sold', requireAdmin, (req, res) => {
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Ürün bulunamadı.' });
      return;
    }
    listing.sold = !listing.sold;
    listing.updatedAt = new Date().toISOString();
    appendAudit(
      'Yönetici',
      listing.sold ? 'PRODUCT_MARKED_SOLD' : 'PRODUCT_MARKED_AVAILABLE',
      listing.title,
      listing.sold ? 'Ürün satıldı olarak işaretlendi.' : 'Ürün tekrar satışa açıldı.'
    );
    persistState();
    res.json({ listing });
  });

  // Admin Delete Listing
  router.delete('/admin/listings/:id', requireAdmin, (req, res) => {
    const listing = state.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Ürün bulunamadı.' });
      return;
    }
    removePhotoUrls(listing.photos);
    state.listings = state.listings.filter((l) => l.id !== listing.id);
    appendAudit('Yönetici', 'PRODUCT_DELETED', listing.title, 'Yönetici tarafından yayından kalıcı silindi.');
    persistState();
    res.json({ ok: true });
  });

  return router;
}
