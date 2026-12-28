import type {
  AdminDealerSummary,
  AuditLogEntry,
  DealerSessionProfile,
  DeviceControlStatus,
  DeviceRestrictionPolicy,
  DeviceSecurityDirective,
  NetworkSecuritySettings,
  NetworkStatusSummary,
  RegisteredDeviceIdentity,
} from '../types/dealerNetwork';
import {
  StandaloneApiError,
  getStandaloneDealerEngine,
} from './standaloneDealerNetwork';
import {
  GATEWAY_URL_STORAGE_KEY,
  buildGatewayEndpoint,
  getConfiguredGatewayUrl,
} from '../utils/gatewayConfig';
import { collectClientDeviceInfo } from '../utils/deviceIdentity';

const DEVICE_ID_STORAGE_KEY = 'cadde_gsm_device_fingerprint_v1';
const WIPE_TOMBSTONE_STORAGE_KEY = 'cadde_gsm_wiped_tombstone_v1';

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

export function isLocalWipeTombstoneActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(WIPE_TOMBSTONE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function clearLocalWipeTombstone(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(WIPE_TOMBSTONE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Executes a client-side remote APK wipe when Admin issues remote self-destruct:
 * clears all local storage vaults, caches, IndexedDB, and service workers,
 * while preserving ONLY the device fingerprint, Gateway URL, and an offline wipe tombstone.
 */
export async function executeClientRemoteWipe(reason?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const deviceId = getOrCreateDeviceId();
  const savedGateway = getConfiguredGatewayUrl();
  try {
    window.localStorage.clear();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
    window.localStorage.setItem(
      WIPE_TOMBSTONE_STORAGE_KEY,
      JSON.stringify({
        wipedAt: new Date().toISOString(),
        reason:
          reason ||
          'Bu cihazın APK erişimi yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.',
      })
    );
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

/**
 * Automatically checks in this APK/browser device with the Gateway Server
 * as soon as internet is available, registering its identity card in the Admin account
 * and retrieving any active remote security directive (kick, restrict, ban, wipe).
 */
export async function checkinDevice(
  token?: string | null,
  claimedEmail?: string | null
): Promise<{ ok: boolean; directive: DeviceSecurityDirective }> {
  const clientInfo = collectClientDeviceInfo(claimedEmail);
  return apiFetch<{ ok: boolean; directive: DeviceSecurityDirective }>('/device/checkin', {
    method: 'POST',
    token,
    body: {
      ...clientInfo,
      deviceId: getOrCreateDeviceId(),
    },
  });
}

// --- Admin Auth & Dashboard ---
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
  devices: RegisteredDeviceIdentity[];
  currentAdminDeviceId: string;
  dealers: AdminDealerSummary[];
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
    devices: Array.isArray(payload.devices) ? payload.devices : [],
    dealers: Array.isArray(payload.dealers) ? payload.dealers : [],
    auditLogs: Array.isArray(payload.auditLogs) ? payload.auditLogs : [],
  };
}

// --- Admin Remote Device Controls (Full Authority) ---
export async function kickConnectedDevice(token: string, deviceId: string): Promise<void> {
  await apiFetch(`/admin/devices/${encodeURIComponent(deviceId)}/kick`, {
    method: 'POST',
    token,
  });
}

export async function restrictConnectedDevice(
  token: string,
  deviceId: string,
  options: { readOnly?: boolean; blockedModules?: string[]; reason?: string }
): Promise<void> {
  await apiFetch(`/admin/devices/${encodeURIComponent(deviceId)}/restrict`, {
    method: 'POST',
    token,
    body: options,
  });
}

export async function unrestrictConnectedDevice(token: string, deviceId: string): Promise<void> {
  await apiFetch(`/admin/devices/${encodeURIComponent(deviceId)}/unrestrict`, {
    method: 'POST',
    token,
  });
}

export async function banConnectedDevice(
  token: string,
  deviceId: string,
  reason?: string
): Promise<void> {
  await apiFetch(`/admin/devices/${encodeURIComponent(deviceId)}/ban`, {
    method: 'POST',
    token,
    body: { reason },
  });
}

export async function unbanConnectedDevice(token: string, deviceId: string): Promise<void> {
  await apiFetch(`/admin/devices/${encodeURIComponent(deviceId)}/unban`, {
    method: 'POST',
    token,
  });
}

export async function wipeConnectedDeviceApk(
  token: string,
  deviceId: string,
  reason?: string
): Promise<void> {
  await apiFetch(`/admin/devices/${encodeURIComponent(deviceId)}/wipe`, {
    method: 'POST',
    token,
    body: { reason },
  });
}

export async function deleteConnectedDeviceRecord(
  token: string,
  deviceId: string,
  keepBan = true
): Promise<void> {
  await apiFetch(
    `/admin/devices/${encodeURIComponent(deviceId)}?keepBan=${keepBan ? '1' : '0'}`,
    {
      method: 'DELETE',
      token,
    }
  );
}

// --- Admin Dealer Account Controls ---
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

export async function deleteDealerAccount(token: string, dealerId: string): Promise<void> {
  await apiFetch(`/admin/dealers/${encodeURIComponent(dealerId)}`, {
    method: 'DELETE',
    token,
  });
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

// --- Dealer Auth ---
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
): Promise<{
  ok: boolean;
  dealer: DealerSessionProfile;
  deviceStatus?: DeviceControlStatus;
  restriction?: DeviceRestrictionPolicy | null;
}> {
  return apiFetch<{
    ok: boolean;
    dealer: DealerSessionProfile;
    deviceStatus?: DeviceControlStatus;
    restriction?: DeviceRestrictionPolicy | null;
  }>('/dealer/session-check', {
    token,
  });
}

// --- Per-Gmail Lossless Server Vault Sync (works on both Web & Android APK) ---
export interface GmailVaultSyncResponse {
  ok: boolean;
  email: string;
  data: import('../types/shop').ShopDataState;
  deletedIds: Record<string, string>;
  updatedAt: string;
}

export async function fetchGmailVault(token: string): Promise<GmailVaultSyncResponse | null> {
  if (!token || useStandaloneBackend) return null;
  try {
    const targetUrl = buildGatewayEndpoint('/api/dealer-network/vault');
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Device-Id': getOrCreateDeviceId(),
      },
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return null;
    return (await res.json()) as GmailVaultSyncResponse;
  } catch {
    return null;
  }
}

export async function syncGmailVault(
  token: string,
  data: import('../types/shop').ShopDataState,
  deletedIds: Record<string, string>
): Promise<GmailVaultSyncResponse | null> {
  if (!token || useStandaloneBackend) return null;
  try {
    const targetUrl = buildGatewayEndpoint('/api/dealer-network/vault');
    const res = await fetch(targetUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Device-Id': getOrCreateDeviceId(),
      },
      body: JSON.stringify({ data, deletedIds }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return null;
    return (await res.json()) as GmailVaultSyncResponse;
  } catch {
    return null;
  }
}
