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
  googleEmailVerified: boolean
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

  if (!googleEmailVerified) {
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
}

function mergeCollectionById<T extends { id: string; ownerId: string; createdAt: string }>(
  cloudItems: T[],
  localItems: T[],
  cloudUid: string
): { merged: T[]; toUpload: T[] } {
  const cloudIds = new Set(cloudItems.map((item) => item.id));
  const toUpload: T[] = [];

  for (const local of localItems) {
    if (!cloudIds.has(local.id)) {
      toUpload.push({
        ...local,
        ownerId: cloudUid,
      });
    }
  }

  const merged = [...toUpload, ...cloudItems].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  return { merged, toUpload };
}

/**
 * Merges offline records created within the SAME user's isolated vault with
 * their Firestore cloud records so zero data is lost when connecting Gmail.
 */
export function buildOfflineToCloudMergePlan(
  cloudData: ShopDataState,
  localVault: ShopDataState,
  cloudUid: string
): OfflineSyncPlan {
  const repairs = mergeCollectionById(cloudData.repairs, localVault.repairs, cloudUid);
  const accessories = mergeCollectionById(cloudData.accessories, localVault.accessories, cloudUid);
  const devices = mergeCollectionById(cloudData.devices, localVault.devices, cloudUid);
  const sharedDevices = mergeCollectionById(
    cloudData.sharedDevices,
    localVault.sharedDevices,
    cloudUid
  );
  const credits = mergeCollectionById(cloudData.credits, localVault.credits, cloudUid);
  const cashEntries = mergeCollectionById(cloudData.cashEntries, localVault.cashEntries, cloudUid);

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
      repairs: repairs.toUpload,
      accessories: accessories.toUpload,
      devices: devices.toUpload,
      sharedDevices: sharedDevices.toUpload,
      credits: credits.toUpload,
      cashEntries: cashEntries.toUpload,
    },
  };
}
