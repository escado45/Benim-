export const GATEWAY_URL_STORAGE_KEY = 'cadde_gsm_gateway_url_v1';

export interface GatewayValidationOk {
  valid: true;
  normalized: string;
}

export interface GatewayValidationErr {
  valid: false;
  error: string;
}

export type GatewayValidationResult = GatewayValidationOk | GatewayValidationErr;

export interface GatewayHandshakeInfo {
  ok: true;
  service: string;
  url: string;
  latencyMs: number;
  adminConfigured: boolean;
  dealerCount: number;
  maxDealers: number;
  globalLock: boolean;
}

export function validateGatewayUrl(raw: string): GatewayValidationResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Lütfen Ağ Geçidi (Sunucu) HTTPS adresini girin.' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Geçerli bir sunucu adresi girin (ör. https://sunucunuz.run.app).' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalDevHost = host === 'localhost' || host === '127.0.0.1';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDevHost)) {
    return {
      valid: false,
      error: 'Güvenlik nedeniyle yalnızca HTTPS sunucu adreslerine izin verilir.',
    };
  }

  if (/^ais-(dev|pre)-.*\.run\.app$/i.test(host)) {
    return {
      valid: false,
      error:
        'Bu geçici AI Studio önizleme adresidir ve diğer telefonlarda çalışmaz. AI Studio içindeki Publish (Yayınla) butonuyla aldığınız kalıcı sunucu adresini girin.',
    };
  }

  return {
    valid: true,
    normalized: parsed.origin.replace(/\/+$/, ''),
  };
}

function getBuildTimeGatewayUrl(): string {
  try {
    const envUrl =
      typeof import.meta !== 'undefined' &&
      import.meta.env &&
      typeof import.meta.env.VITE_GATEWAY_URL === 'string'
        ? import.meta.env.VITE_GATEWAY_URL.trim()
        : '';
    if (!envUrl) return '';
    const check = validateGatewayUrl(envUrl);
    return check.valid ? check.normalized : '';
  } catch {
    return '';
  }
}

export function getConfiguredGatewayUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(GATEWAY_URL_STORAGE_KEY);
      if (saved && saved.trim()) {
        const check = validateGatewayUrl(saved);
        if (check.valid) return check.normalized;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return getBuildTimeGatewayUrl();
}

export function setConfiguredGatewayUrl(raw: string): GatewayValidationResult {
  const check = validateGatewayUrl(raw);
  if (!check.valid) return check;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GATEWAY_URL_STORAGE_KEY, check.normalized);
    } catch {
      // Ignore storage errors
    }
  }
  return check;
}

export function clearConfiguredGatewayUrl(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(GATEWAY_URL_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function buildGatewayEndpoint(apiPath: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const base = getConfiguredGatewayUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

export function resolveGatewayPhotoUrl(photoUrl: string, explicitBase?: string): string {
  if (!photoUrl || typeof photoUrl !== 'string') return '';
  if (photoUrl.startsWith('data:image/') || /^https?:\/\//i.test(photoUrl)) {
    return photoUrl;
  }
  if (photoUrl.startsWith('/api/')) {
    const base = explicitBase !== undefined ? explicitBase : getConfiguredGatewayUrl();
    return base ? `${base.replace(/\/+$/, '')}${photoUrl}` : photoUrl;
  }
  return photoUrl;
}

export async function testGatewayConnection(
  rawUrl: string
): Promise<{ ok: true; info: GatewayHandshakeInfo } | { ok: false; error: string }> {
  const check = validateGatewayUrl(rawUrl);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const startedAt = Date.now();

  try {
    const res = await fetch(`${check.normalized}/api/dealer-network/gateway-info`, {
      method: 'GET',
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        ok: false,
        error:
          'Sunucuya ulaşıldı ancak geçerli bir Cadde GSM Ağ Geçidi yanıtı alınamadı. Adresi kontrol edin.',
      };
    }
    const data = (await res.json()) as Partial<GatewayHandshakeInfo>;
    if (!data.ok || data.service !== 'cadde-gsm-gateway') {
      return {
        ok: false,
        error: 'Bu adres Cadde GSM Ağ Geçidi sunucusu değil.',
      };
    }
    return {
      ok: true,
      info: {
        ok: true,
        service: data.service,
        url: check.normalized,
        latencyMs: Math.max(1, Date.now() - startedAt),
        adminConfigured: Boolean(data.adminConfigured),
        dealerCount: Number(data.dealerCount) || 0,
        maxDealers: Number(data.maxDealers) || 25,
        globalLock: Boolean(data.globalLock),
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Sunucu yanıt vermedi (zaman aşımı). İnternet bağlantısını ve sunucunun açık olduğunu kontrol edin.'
        : 'Ağ Geçidi sunucusuna bağlanılamadı. Adresin doğru olduğundan ve sunucunun yayında olduğundan emin olun.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
