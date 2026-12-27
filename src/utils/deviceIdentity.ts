import type {
  DeviceCheckinClientInfo,
  DevicePlatformType,
} from '../types/dealerNetwork';
import { isAndroidNativeApk } from './runtimeEnv';

export const APP_CLIENT_VERSION = '2.0.0';
export const ONLINE_THRESHOLD_MS = 45_000;

export function sanitizeDeviceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(clean)) return '';
  return clean;
}

/**
 * Generates a compact, readable identity code (e.g. "CGM-9F4A-2B7C")
 * deterministically from any device fingerprint ID.
 */
export function formatIdentityCode(deviceId: string): string {
  const clean = (deviceId || '').replace(/^dev_/i, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length >= 8) {
    return `CGM-${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
  }
  const padded = (clean + '00000000').slice(0, 8);
  return `CGM-${padded.slice(0, 4)}-${padded.slice(4, 8)}`;
}

export function isDeviceOnline(lastSeenAt: string, nowMs = Date.now()): boolean {
  const ts = Date.parse(lastSeenAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= ONLINE_THRESHOLD_MS;
}

function humanizeAndroidModel(rawModel: string): string {
  const cleaned = rawModel
    .replace(/\bBuild\/.*$/i, '')
    .replace(/;?\s*wv\b/gi, '')
    .trim();
  if (!cleaned) return 'Android Cihaz';
  if (/^SM-/i.test(cleaned)) return `Samsung ${cleaned}`;
  if (/^Redmi/i.test(cleaned) || /^POCO/i.test(cleaned) || /^Mi\s/i.test(cleaned)) {
    return `Xiaomi ${cleaned}`;
  }
  if (/^Pixel/i.test(cleaned)) return `Google ${cleaned}`;
  if (/^CPH/i.test(cleaned)) return `OPPO ${cleaned}`;
  if (/^RMX/i.test(cleaned)) return `Realme ${cleaned}`;
  return cleaned.slice(0, 48);
}

export function parseUserAgentMetadata(
  ua: string,
  isNativeApk: boolean
): {
  platform: DevicePlatformType;
  deviceModel: string;
  osVersion: string;
} {
  const safeUa = (ua || '').trim();
  const androidMatch = safeUa.match(/Android\s+([0-9.]+)/i);
  const isAndroid = Boolean(androidMatch) || /Android/i.test(safeUa);
  const isIOS = /iPhone|iPad|iPod/i.test(safeUa);
  const isMobile = isNativeApk || isAndroid || isIOS || /Mobile/i.test(safeUa);

  let platform: DevicePlatformType = 'web-desktop';
  if (isNativeApk || (isAndroid && /;\s*wv\)/i.test(safeUa))) {
    platform = 'android-apk';
  } else if (isMobile) {
    platform = 'web-mobile';
  }

  let osVersion = 'Bilinmeyen OS';
  let deviceModel = 'Web Tarayıcı';

  if (isAndroid) {
    osVersion = androidMatch ? `Android ${androidMatch[1]}` : 'Android';
    const paren = safeUa.match(/\(([^)]+)\)/);
    if (paren) {
      const segments = paren[1].split(';').map((s) => s.trim());
      const modelSegment = segments.find(
        (s) =>
          s.length > 0 &&
          !/^Linux$/i.test(s) &&
          !/^U$/i.test(s) &&
          !/^Android/i.test(s) &&
          !/^wv$/i.test(s) &&
          !/^[a-z]{2}-[a-z]{2}$/i.test(s) &&
          !/^K$/i.test(s)
      );
      deviceModel = modelSegment ? humanizeAndroidModel(modelSegment) : 'Android Telefon';
    } else {
      deviceModel = 'Android Telefon';
    }
  } else if (isIOS) {
    const iosVer = safeUa.match(/OS\s+([0-9_]+)/i);
    osVersion = iosVer ? `iOS ${iosVer[1].replace(/_/g, '.')}` : 'iOS';
    deviceModel = /iPad/i.test(safeUa) ? 'Apple iPad' : 'Apple iPhone';
  } else if (/Windows NT/i.test(safeUa)) {
    osVersion = 'Windows';
    deviceModel = 'Windows Bilgisayar';
  } else if (/Mac OS X/i.test(safeUa)) {
    osVersion = 'macOS';
    deviceModel = 'Mac Bilgisayar';
  } else if (/Linux/i.test(safeUa)) {
    osVersion = 'Linux';
    deviceModel = 'Linux Cihaz';
  }

  return {
    platform,
    deviceModel: deviceModel.slice(0, 64),
    osVersion: osVersion.slice(0, 32),
  };
}

export function collectClientDeviceInfo(claimedEmail?: string | null): DeviceCheckinClientInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      platform: 'web-desktop',
      deviceModel: 'Sunucu',
      osVersion: 'Node',
      appVersion: APP_CLIENT_VERSION,
      screenResolution: '0x0',
      timezone: 'Europe/Istanbul',
      language: 'tr-TR',
      userAgent: 'server',
    };
  }

  const ua = navigator.userAgent || '';
  const nativeApk = isAndroidNativeApk();
  const parsed = parseUserAgentMetadata(ua, nativeApk);
  let timezone = 'Europe/Istanbul';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
  } catch {
    // Fallback timezone
  }
  const screenResolution =
    typeof window.screen !== 'undefined'
      ? `${window.screen.width}x${window.screen.height}`
      : `${window.innerWidth}x${window.innerHeight}`;

  return {
    platform: parsed.platform,
    deviceModel: parsed.deviceModel,
    osVersion: parsed.osVersion,
    appVersion: APP_CLIENT_VERSION,
    screenResolution: screenResolution.slice(0, 24),
    timezone: timezone.slice(0, 48),
    language: (navigator.language || 'tr-TR').slice(0, 16),
    userAgent: ua.slice(0, 240),
    claimedEmail: claimedEmail?.trim().toLowerCase() || undefined,
  };
}
