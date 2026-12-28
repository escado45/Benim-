import type { ShopDataState } from '../types/shop';

export type GmailSyncStatus =
  | 'no-session'
  | 'not-connected'
  | 'unverified'
  | 'email-mismatch'
  | 'synced';

export interface GmailSyncEvaluation {
  status: GmailSyncStatus;
  canSyncCloud: boolean;
  boundEmail: string;
  googleEmail: string;
}

export function normalizeSyncEmail(email: string | null | undefined): string {
  if (!email || typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

/**
 * Produces a deterministic, safe storage key suffix for a single Gmail account.
 * Returns an empty string when no valid email is bound so unauthenticated state
 * never reads or writes any account's private vault.
 */
export function buildAccountStorageScope(email: string | null | undefined): string {
  const clean = normalizeSyncEmail(email);
  if (!clean || !clean.includes('@')) return '';
  // Safe lowercase alphanumeric + underscore encoding with simple non-colliding hex tag
  const safeSlug = clean.replace(/[^a-z0-9]/g, '_').slice(0, 48);
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const tag = (hash >>> 0).toString(16).padStart(8, '0');
  return `${safeSlug}_${tag}`;
}

/**
 * Strictly verifies that the signed-in Firebase Google account matches the
 * authenticated Admin or Dealer's bound Gmail before allowing ANY cloud sync.
 */
export function evaluateGmailSyncBinding(
  boundEmail: string | null | undefined,
  googleEmail: string | null | undefined,
  googleEmailVerified: boolean,
  isPasswordProvider = false
): GmailSyncEvaluation {
  const cleanBound = normalizeSyncEmail(boundEmail);
  const cleanGoogle = normalizeSyncEmail(googleEmail);

  if (!cleanBound) {
    return {
      status: 'no-session',
      canSyncCloud: false,
      boundEmail: '',
      googleEmail: cleanGoogle,
    };
  }

  if (!cleanGoogle) {
    return {
      status: 'not-connected',
      canSyncCloud: false,
      boundEmail: cleanBound,
      googleEmail: '',
    };
  }

  if (!googleEmailVerified && !isPasswordProvider) {
    return {
      status: 'unverified',
      canSyncCloud: false,
      boundEmail: cleanBound,
      googleEmail: cleanGoogle,
    };
  }

  if (cleanGoogle !== cleanBound) {
    return {
      status: 'email-mismatch',
      canSyncCloud: false,
      boundEmail: cleanBound,
      googleEmail: cleanGoogle,
    };
  }

  return {
    status: 'synced',
    canSyncCloud: true,
    boundEmail: cleanBound,
    googleEmail: cleanGoogle,
  };
}

export function createEmptyShopData(): ShopDataState {
  return {
    repairs: [],
    accessories: [],
    devices: [],
    sharedDevices: [],
    credits: [],
    cashEntries: [],
  };
}

export interface OfflineSyncPlan {
  merged: ShopDataState;
  pendingUpload: ShopDataState;
  pendingUpdates: ShopDataState;
  pendingDeletes: {
    repairs: string[];
    accessories: string[];
    devices: string[];
    sharedDevices: string[];
    credits: string[];
    cashEntries: string[];
  };
  mergedDeletedIds: Record<string, string>;
}

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function mergeDeletedTombstones(
  a?: Record<string, string>,
  b?: Record<string, string>
): Record<string, string> {
  const combined: Record<string, string> = {};
  const entries = [...Object.entries(a ?? {}), ...Object.entries(b ?? {})];
  for (const [id, iso] of entries) {
    if (!id || typeof iso !== 'string') continue;
    const prev = combined[id];
    if (!prev || parseIsoMs(iso) > parseIsoMs(prev)) {
      combined[id] = iso;
    }
  }
  const sorted = Object.entries(combined)
    .sort((x, y) => parseIsoMs(y[1]) - parseIsoMs(x[1]))
    .slice(0, 1000);
  return Object.fromEntries(sorted);
}

function mergeCollectionLossless<
  T extends { id: string; ownerId: string; createdAt: string; updatedAt: string },
>(
  remoteItems: T[],
  localItems: T[],
  targetOwnerId: string,
  deletedIds: Record<string, string>
): { merged: T[]; toCreate: T[]; toUpdate: T[]; toDeleteRemote: string[] } {
  const remoteMap = new Map<string, T>();
  for (const item of remoteItems) {
    if (item && typeof item.id === 'string') {
      remoteMap.set(item.id, item);
    }
  }

  const localMap = new Map<string, T>();
  for (const item of localItems) {
    if (item && typeof item.id === 'string') {
      localMap.set(item.id, item);
    }
  }

  const allIds = new Set<string>([...remoteMap.keys(), ...localMap.keys()]);
  const merged: T[] = [];
  const toCreate: T[] = [];
  const toUpdate: T[] = [];
  const toDeleteRemote: string[] = [];

  for (const id of allIds) {
    const remote = remoteMap.get(id);
    const local = localMap.get(id);
    const deletedAt = deletedIds[id];
    const deletedMs = parseIsoMs(deletedAt);

    const remoteMs = remote ? parseIsoMs(remote.updatedAt || remote.createdAt) : 0;
    const localMs = local ? parseIsoMs(local.updatedAt || local.createdAt) : 0;
    const newestItemMs = Math.max(remoteMs, localMs);

    if (deletedMs > 0 && deletedMs >= newestItemMs) {
      if (remote) {
        toDeleteRemote.push(id);
      }
      continue;
    }

    if (local && !remote) {
      const normalized = { ...local, ownerId: targetOwnerId || local.ownerId };
      toCreate.push(normalized);
      merged.push(normalized);
    } else if (remote && !local) {
      merged.push(remote);
    } else if (local && remote) {
      if (localMs > remoteMs) {
        const normalized = { ...local, ownerId: targetOwnerId || remote.ownerId };
        toUpdate.push(normalized);
        merged.push(normalized);
      } else {
        merged.push(remote);
      }
    }
  }

  merged.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return { merged, toCreate, toUpdate, toDeleteRemote };
}

/**
 * Lossless bi-directional merge between two copies of the SAME user's isolated vault.
 * Preserves every new record from both sides, resolves concurrent edits via updatedAt,
 * and respects explicit deletion tombstones so neither data nor deletions are ever lost.
 */
export function buildOfflineToCloudMergePlan(
  cloudData: ShopDataState,
  localVault: ShopDataState,
  cloudUid: string,
  cloudDeletedIds: Record<string, string> = {},
  localDeletedIds: Record<string, string> = {}
): OfflineSyncPlan {
  const mergedDeletedIds = mergeDeletedTombstones(cloudDeletedIds, localDeletedIds);

  const repairs = mergeCollectionLossless(
    cloudData.repairs,
    localVault.repairs,
    cloudUid,
    mergedDeletedIds
  );
  const accessories = mergeCollectionLossless(
    cloudData.accessories,
    localVault.accessories,
    cloudUid,
    mergedDeletedIds
  );
  const devices = mergeCollectionLossless(
    cloudData.devices,
    localVault.devices,
    cloudUid,
    mergedDeletedIds
  );
  const sharedDevices = mergeCollectionLossless(
    cloudData.sharedDevices,
    localVault.sharedDevices,
    cloudUid,
    mergedDeletedIds
  );
  const credits = mergeCollectionLossless(
    cloudData.credits,
    localVault.credits,
    cloudUid,
    mergedDeletedIds
  );
  const cashEntries = mergeCollectionLossless(
    cloudData.cashEntries,
    localVault.cashEntries,
    cloudUid,
    mergedDeletedIds
  );

  return {
    merged: {
      repairs: repairs.merged,
      accessories: accessories.merged,
      devices: devices.merged,
      sharedDevices: sharedDevices.merged,
      credits: credits.merged,
      cashEntries: cashEntries.merged,
    },
    pendingUpload: {
      repairs: repairs.toCreate,
      accessories: accessories.toCreate,
      devices: devices.toCreate,
      sharedDevices: sharedDevices.toCreate,
      credits: credits.toCreate,
      cashEntries: cashEntries.toCreate,
    },
    pendingUpdates: {
      repairs: repairs.toUpdate,
      accessories: accessories.toUpdate,
      devices: devices.toUpdate,
      sharedDevices: sharedDevices.toUpdate,
      credits: credits.toUpdate,
      cashEntries: cashEntries.toUpdate,
    },
    pendingDeletes: {
      repairs: repairs.toDeleteRemote,
      accessories: accessories.toDeleteRemote,
      devices: devices.toDeleteRemote,
      sharedDevices: sharedDevices.toDeleteRemote,
      credits: credits.toDeleteRemote,
      cashEntries: cashEntries.toDeleteRemote,
    },
    mergedDeletedIds,
  };
}
