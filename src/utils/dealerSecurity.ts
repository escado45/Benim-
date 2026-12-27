import crypto from 'node:crypto';

export const MAX_DEALERS = 25;

export interface ValidationOutcome {
  valid: boolean;
  error?: string;
}

export interface SignedTokenPayload {
  role: 'admin' | 'dealer';
  sub: string;
  sv: number;
  gsv: number;
  iat: number;
  exp: number;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const clean = normalizeEmail(email);
  return clean.length >= 5 && clean.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function isValidUsername(username: string): boolean {
  const clean = normalizeUsername(username);
  return clean.length >= 3 && clean.length <= 40 && /^[a-z0-9._-]+$/.test(clean);
}

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const derivedBuf = crypto.scryptSync(plain, salt, 64);
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function constantTimeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function signSessionToken(
  payload: Omit<SignedTokenPayload, 'iat' | 'exp'>,
  signingKey: Buffer,
  ttlSeconds = 60 * 60 * 12
): string {
  const nowMs = Date.now();
  const fullPayload: SignedTokenPayload = {
    ...payload,
    iat: nowMs,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string,
  signingKey: Buffer,
  nowEpochSeconds = Math.floor(Date.now() / 1000)
): SignedTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', signingKey).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedTokenPayload;
    if (
      (parsed.role !== 'admin' && parsed.role !== 'dealer') ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.sv !== 'number' ||
      typeof parsed.gsv !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= nowEpochSeconds) {
      return null;
    }
    return {
      ...parsed,
      iat: typeof parsed.iat === 'number' ? parsed.iat : 0,
    };
  } catch {
    return null;
  }
}

export function canAddDealer(currentCount: number, maxDealers = MAX_DEALERS): boolean {
  return currentCount < maxDealers;
}

export function validateNewDealerInput(input: {
  dealerName: string;
  email: string;
  phone: string;
  username: string;
  password: string;
}): ValidationOutcome {
  const name = input.dealerName.trim();
  if (name.length < 2 || name.length > 80) {
    return { valid: false, error: 'Bayi / mağaza adı 2 ile 80 karakter arasında olmalıdır.' };
  }
  if (!isValidEmail(input.email)) {
    return { valid: false, error: 'Geçerli bir bayi e-posta adresi girin.' };
  }
  const phone = input.phone.trim();
  if (phone.length > 30) {
    return { valid: false, error: 'Telefon numarası en fazla 30 karakter olabilir.' };
  }
  if (!isValidUsername(input.username)) {
    return {
      valid: false,
      error: 'Kullanıcı adı 3-40 karakter olmalı ve sadece harf, rakam, nokta, tire içermelidir.',
    };
  }
  if (!input.password || input.password.length < 4 || input.password.length > 64) {
    return { valid: false, error: 'Bayi şifresi en az 4, en fazla 64 karakter olmalıdır.' };
  }
  return { valid: true };
}

export interface RateLimitEntry {
  failures: number;
  lockedUntil: number;
}

export class LoginRateLimiter {
  private readonly store = new Map<string, RateLimitEntry>();
  private readonly maxAttempts: number;
  private readonly lockDurationMs: number;

  constructor(maxAttempts = 5, lockDurationMs = 5 * 60 * 1000) {
    this.maxAttempts = maxAttempts;
    this.lockDurationMs = lockDurationMs;
  }

  check(key: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const entry = this.store.get(key);
    if (!entry) return { allowed: true, retryAfterSec: 0 };
    if (entry.lockedUntil > now) {
      return {
        allowed: false,
        retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000),
      };
    }
    if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      this.store.delete(key);
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(key: string, now = Date.now()): { locked: boolean; remainingAttempts: number } {
    const entry = this.store.get(key) ?? { failures: 0, lockedUntil: 0 };
    entry.failures += 1;
    if (entry.failures >= this.maxAttempts) {
      entry.lockedUntil = now + this.lockDurationMs;
      this.store.set(key, entry);
      return { locked: true, remainingAttempts: 0 };
    }
    this.store.set(key, entry);
    return { locked: false, remainingAttempts: this.maxAttempts - entry.failures };
  }

  reset(key: string): void {
    this.store.delete(key);
  }
}
