const SAVED_GMAILS_KEY = 'cadde_gsm_saved_gmails_v1';

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
  };
}

/**
 * Detects whether the app is running inside a packaged Android APK (Capacitor / Android WebView),
 * where Google OAuth popups (signInWithPopup) are blocked by Google's `disallowed_useragent` policy.
 */
export function isAndroidNativeApk(
  win: Pick<Window, 'location' | 'navigator'> | undefined = typeof window !== 'undefined'
    ? window
    : undefined
): boolean {
  if (!win) return false;
  const cap = (win as unknown as CapacitorWindow).Capacitor;
  if (cap?.isNativePlatform?.() === true) {
    return true;
  }
  const proto = win.location?.protocol || '';
  if (proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:') {
    return true;
  }
  const ua = win.navigator?.userAgent || '';
  // Android WebView includes "; wv)" or "Version/4.0 ... Chrome/... Mobile" without standard Chrome tabs
  if (/Android/i.test(ua) && /;\s*wv\)/i.test(ua)) {
    return true;
  }
  return false;
}

/**
 * Translates Firebase Google Auth error codes into clear, actionable Turkish user messages.
 */
export function mapGoogleAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error || '');

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google giriş penceresi kapatıldı. Gmail adresinizi doğrudan yazarak devam edebilirsiniz.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Tarayıcı açılır pencereyi engelledi. Gmail adresinizi doğrudan yazarak devam edebilirsiniz.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    msg.includes('disallowed_useragent')
  ) {
    return 'Bu ortamda Google penceresi desteklenmiyor. Aşağıya Gmail adresinizi yazarak güvenle giriş yapabilirsiniz.';
  }
  if (code === 'auth/network-request-failed') {
    return 'İnternet bağlantısı kurulamadı. Gmail adresinizi yazarak çevrimdışı kasanızla devam edebilirsiniz.';
  }
  return 'Google penceresi açılamadı. Aşağıya Gmail adresinizi yazarak devam edebilirsiniz.';
}

export function loadSavedGmails(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_GMAILS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function rememberGmail(email: string): string[] {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return loadSavedGmails();
  const next = [clean, ...loadSavedGmails().filter((e) => e !== clean)].slice(0, 6);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SAVED_GMAILS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}
