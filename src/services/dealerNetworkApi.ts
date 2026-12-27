import type {
  AdminDealerSummary,
  AuditLogEntry,
  DealerSessionProfile,
  NetworkSecuritySettings,
  NetworkStatusSummary,
  PublicDealerListing,
} from '../types/dealerNetwork';
import {
  StandaloneApiError,
  getStandaloneDealerEngine,
} from './standaloneDealerNetwork';
import {
  GATEWAY_URL_STORAGE_KEY,
  buildGatewayEndpoint,
  getConfiguredGatewayUrl,
  resolveGatewayPhotoUrl,
} from '../utils/gatewayConfig';

const DEVICE_ID_STORAGE_KEY = 'cadde_gsm_device_fingerprint_v1';

export class DealerApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    const id =
      'dev_' +
      Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return 'dev_session';
  }
}

/**
 * Executes a client-side remote wipe when Admin revokes/wipes a dealer's APK/PWA access:
 * clears local storage data, CacheStorage caches, and unregisters service workers.
 */
export async function executeClientRemoteWipe(): Promise<void> {
  if (typeof window === 'undefined') return;
  const deviceId = getOrCreateDeviceId();
  const savedGateway = getConfiguredGatewayUrl();
  try {
    window.localStorage.clear();
    // Preserve device fingerprint and gateway link so the banned device remains blocked on reload
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
    if (savedGateway) {
      window.localStorage.setItem(GATEWAY_URL_STORAGE_KEY, savedGateway);
    }
    window.sessionStorage.clear();
  } catch {
    // Ignore storage errors
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // Ignore cache errors
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // Ignore SW errors
  }

  try {
    if ('indexedDB' in window && typeof window.indexedDB.databases === 'function') {
      const dbs = await window.indexedDB.databases();
      await Promise.all(
        dbs
          .map((d) => d.name)
          .filter((name): name is string => Boolean(name))
          .map(
            (name) =>
              new Promise<void>((resolve) => {
                const req = window.indexedDB.deleteDatabase(name);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
              })
          )
      );
    }
  } catch {
    // Ignore IndexedDB errors
  }
}

let useStandaloneBackend = false;
let activeConnectionMode: 'gateway' | 'local' = 'gateway';

export function resetGatewayBackendDetection(): void {
  useStandaloneBackend = false;
  activeConnectionMode = getConfiguredGatewayUrl() ? 'gateway' : 'local';
}

export function getActiveConnectionMode(): 'gateway' | 'local' {
  return activeConnectionMode;
}

function isBundledNativeProtocol(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  return proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:';
}

function normalizeListingPhotos(listing: PublicDealerListing): PublicDealerListing {
  return {
    ...listing,
    photos: Array.isArray(listing.photos)
      ? listing.photos.map((p) => resolveGatewayPhotoUrl(p))
      : [],
  };
}

async function callStandalone<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  }
): Promise<T> {
  activeConnectionMode = 'local';
  try {
    return await getStandaloneDealerEngine().handle<T>(path, {
      method: options.method,
      token: options.token,
      body: options.body,
      deviceId: getOrCreateDeviceId(),
    });
  } catch (err) {
    if (err instanceof StandaloneApiError) {
      throw new DealerApiError(err.message, err.status, err.code);
    }
    throw new DealerApiError(
      err instanceof Error ? err.message : 'İşlem gerçekleştirilemedi.',
      500
    );
  }
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const configuredGateway = getConfiguredGatewayUrl();
  const targetUrl = buildGatewayEndpoint(`/api/dealer-network${path}`);

  // When a live Gateway Server URL is configured, ALWAYS talk directly to that server across phones!
  if (!configuredGateway && (useStandaloneBackend || isBundledNativeProtocol())) {
    useStandaloneBackend = true;
    return callStandalone<T>(path, options);
  }

  const headers: Record<string, string> = {
    'X-Device-Id': getOrCreateDeviceId(),
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let res: Response;
  try {
    res = await fetch(targetUrl, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    if (configuredGateway) {
      throw new DealerApiError(
        'Ağ Geçidi sunucusuna ulaşılamadı. İnternet bağlantınızı ve sunucu adresini kontrol edin.',
        503,
        'GATEWAY_UNREACHABLE'
      );
    }
    // No backend server reachable (standalone bundled APK without gateway configured) — use local engine
    useStandaloneBackend = true;
    return callStandalone<T>(path, options);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (configuredGateway) {
      throw new DealerApiError(
        'Ağ Geçidi sunucusu geçersiz yanıt döndürdü. Sunucu adresini kontrol edin.',
        502,
        'GATEWAY_INVALID_RESPONSE'
      );
    }
    // Capacitor/static host returned HTML or 404 for /api/* — run standalone engine seamlessly
    useStandaloneBackend = true;
    return callStandalone<T>(path, options);
  }

  activeConnectionMode = 'gateway';
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new DealerApiError(
      typeof data.error === 'string' ? data.error : 'İşlem gerçekleştirilemedi.',
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export async function fetchNetworkStatus(): Promise<NetworkStatusSummary> {
  return apiFetch<NetworkStatusSummary>('/status');
}

export async function fetchPublicListings(): Promise<PublicDealerListing[]> {
  const res = await apiFetch<{ listings: PublicDealerListing[] }>('/public-listings');
  return res.listings.map(normalizeListingPhotos);
}

// --- Admin API (Bearer token kept strictly in JS/React memory) ---
export async function setupAdminPasscode(
  email: string,
  passcode: string
): Promise<{ token: string; adminEmail: string }> {
  return apiFetch<{ token: string; adminEmail: string }>('/admin/setup', {
    method: 'POST',
    body: { email, passcode },
  });
}

export async function loginAdmin(
  email: string,
  passcode: string
): Promise<{ token: string; adminEmail: string }> {
  return apiFetch<{ token: string; adminEmail: string }>('/admin/login', {
    method: 'POST',
    body: { email, passcode },
  });
}

export async function changeAdminEmail(
  token: string,
  email: string
): Promise<{ adminEmail: string }> {
  return apiFetch<{ adminEmail: string }>('/admin/change-email', {
    method: 'POST',
    token,
    body: { email },
  });
}

export interface AdminDashboardPayload {
  dealers: AdminDealerSummary[];
  listings: PublicDealerListing[];
  settings: NetworkSecuritySettings;
  auditLogs: AuditLogEntry[];
  adminUsesEnv: boolean;
  adminEmail?: string | null;
  bannedDeviceCount?: number;
}

export async function fetchAdminDashboard(token: string): Promise<AdminDashboardPayload> {
  const payload = await apiFetch<AdminDashboardPayload>('/admin/dashboard', { token });
  return {
    ...payload,
    listings: Array.isArray(payload.listings) ? payload.listings.map(normalizeListingPhotos) : [],
  };
}

export async function createDealerAccount(
  token: string,
  input: {
    dealerName: string;
    email: string;
    phone: string;
    username: string;
    password: string;
  }
): Promise<{ dealer: AdminDealerSummary }> {
  return apiFetch<{ dealer: AdminDealerSummary }>('/admin/dealers', {
    method: 'POST',
    token,
    body: input,
  });
}

export async function resetDealerPassword(
  token: string,
  dealerId: string,
  password: string
): Promise<void> {
  await apiFetch(`/admin/dealers/${encodeURIComponent(dealerId)}/reset-password`, {
    method: 'POST',
    token,
    body: { password },
  });
}

export async function lockDealerAccount(
  token: string,
  dealerId: string,
  reason?: string
): Promise<void> {
  await apiFetch(`/admin/dealers/${encodeURIComponent(dealerId)}/lock`, {
    method: 'POST',
    token,
    body: { reason },
  });
}

export async function unlockDealerAccount(token: string, dealerId: string): Promise<void> {
  await apiFetch(`/admin/dealers/${encodeURIComponent(dealerId)}/unlock`, {
    method: 'POST',
    token,
  });
}

export async function kickDealerSession(token: string, dealerId: string): Promise<void> {
  await apiFetch(`/admin/dealers/${encodeURIComponent(dealerId)}/kick`, {
    method: 'POST',
    token,
  });
}

export async function wipeDealerApkAccess(token: string, dealerId: string): Promise<void> {
  await apiFetch(`/admin/dealers/${encodeURIComponent(dealerId)}/wipe`, {
    method: 'POST',
    token,
  });
}

export async function deleteDealerAccount(
  token: string,
  dealerId: string,
  removeListings = false
): Promise<void> {
  await apiFetch(
    `/admin/dealers/${encodeURIComponent(dealerId)}${removeListings ? '?removeListings=1' : ''}`,
    {
      method: 'DELETE',
      token,
    }
  );
}

export async function setGlobalNetworkLock(
  token: string,
  locked: boolean,
  message?: string
): Promise<void> {
  await apiFetch('/admin/global-lock', {
    method: 'POST',
    token,
    body: { locked, message },
  });
}

export async function kickAllDealers(token: string): Promise<void> {
  await apiFetch('/admin/kick-all', {
    method: 'POST',
    token,
  });
}

export async function clearBannedDevices(token: string): Promise<void> {
  await apiFetch('/admin/banned-devices/clear', {
    method: 'POST',
    token,
  });
}

export async function approveListing(token: string, listingId: string): Promise<void> {
  await apiFetch(`/admin/listings/${encodeURIComponent(listingId)}/approve`, {
    method: 'POST',
    token,
  });
}

export async function rejectListing(
  token: string,
  listingId: string,
  reason?: string
): Promise<void> {
  await apiFetch(`/admin/listings/${encodeURIComponent(listingId)}/reject`, {
    method: 'POST',
    token,
    body: { reason },
  });
}

export async function toggleListingSold(token: string, listingId: string): Promise<void> {
  await apiFetch(`/admin/listings/${encodeURIComponent(listingId)}/toggle-sold`, {
    method: 'POST',
    token,
  });
}

export async function deleteAdminListing(token: string, listingId: string): Promise<void> {
  await apiFetch(`/admin/listings/${encodeURIComponent(listingId)}`, {
    method: 'DELETE',
    token,
  });
}

// --- Dealer API (Bearer token kept strictly in JS/React memory) ---
export async function loginDealer(input: {
  email: string;
  username: string;
  password: string;
}): Promise<{ token: string; dealer: DealerSessionProfile }> {
  return apiFetch<{ token: string; dealer: DealerSessionProfile }>('/dealer/login', {
    method: 'POST',
    body: {
      ...input,
      deviceId: getOrCreateDeviceId(),
    },
  });
}

export async function checkDealerSession(
  token: string
): Promise<{ ok: boolean; dealer: DealerSessionProfile }> {
  return apiFetch<{ ok: boolean; dealer: DealerSessionProfile }>('/dealer/session-check', {
    token,
  });
}

export async function fetchDealerOwnListings(token: string): Promise<PublicDealerListing[]> {
  const res = await apiFetch<{ listings: PublicDealerListing[] }>('/dealer/my-listings', {
    token,
  });
  return res.listings.map(normalizeListingPhotos);
}

export async function submitDealerListing(
  token: string,
  input: {
    title: string;
    price: number;
    description: string;
    contactPhone?: string;
    photos: string[];
  }
): Promise<{ listing: PublicDealerListing }> {
  const res = await apiFetch<{ listing: PublicDealerListing }>('/dealer/listings', {
    method: 'POST',
    token,
    body: input,
  });
  return { listing: normalizeListingPhotos(res.listing) };
}

export async function deleteDealerOwnListing(token: string, listingId: string): Promise<void> {
  await apiFetch(`/dealer/listings/${encodeURIComponent(listingId)}`, {
    method: 'DELETE',
    token,
  });
}
