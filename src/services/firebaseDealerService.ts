import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  changeFirebaseDealerPassword,
  createFirebaseDealerAccount,
  db,
  handleFirestoreError,
  sendDealerPasswordReset,
} from '../firebase';
import { fetchAllFromFirestore } from './shopStore';
import {
  deriveSafeUsernameFromEmail,
  generateDealerCode,
  type CentralAuditLog,
  type CentralDealerProfile,
  type CentralDealerStatus,
  type CentralDeviceRecord,
  type CentralDeviceStatus,
  type CreateDealerFormInput,
  type DealerCredentialRecord,
  type OrphanedDeletedDealerCandidate,
  type SuperAdminProfile,
} from '../utils/dealerDirectory';
import { generateRecordId } from '../utils/shopLogic';
import type { ShopDataState } from '../types/shop';

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return '';
}

function mapDealerDoc(uid: string, raw: Record<string, unknown>): CentralDealerProfile {
  return {
    uid,
    dealerId: typeof raw.dealerId === 'string' ? raw.dealerId : `BAYI-00-${uid.slice(0, 4).toUpperCase()}`,
    dealerName: typeof raw.dealerName === 'string' ? raw.dealerName : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    email: typeof raw.email === 'string' ? raw.email : '',
    username: typeof raw.username === 'string' ? raw.username : '',
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    role: 'dealer',
    status:
      raw.status === 'frozen' || raw.status === 'deleted' ? raw.status : 'active',
    statusReason: typeof raw.statusReason === 'string' ? raw.statusReason : '',
    canSharePool: raw.poolShareBlocked === true ? false : true,
    mustChangePassword: Boolean(raw.mustChangePassword),
    lastLoginAt: toIso(raw.lastLoginAt),
    lastActiveAt: toIso(raw.lastActiveAt),
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : '',
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapDeviceDoc(deviceId: string, raw: Record<string, unknown>): CentralDeviceRecord {
  return {
    deviceId,
    identityCode: typeof raw.identityCode === 'string' ? raw.identityCode : deviceId.slice(0, 12),
    dealerUid: typeof raw.dealerUid === 'string' ? raw.dealerUid : '',
    dealerId: typeof raw.dealerId === 'string' ? raw.dealerId : '',
    dealerName: typeof raw.dealerName === 'string' ? raw.dealerName : 'Bilinmeyen Cihaz',
    email: typeof raw.email === 'string' ? raw.email : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    role: raw.role === 'admin' ? 'admin' : 'dealer',
    platform:
      raw.platform === 'android-apk' || raw.platform === 'web-mobile'
        ? raw.platform
        : 'web-desktop',
    deviceModel: typeof raw.deviceModel === 'string' ? raw.deviceModel : 'Cihaz',
    osVersion: typeof raw.osVersion === 'string' ? raw.osVersion : '',
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '1.0',
    status: raw.status === 'revoked' ? 'revoked' : 'active',
    statusReason: typeof raw.statusReason === 'string' ? raw.statusReason : '',
    lastActiveAt: toIso(raw.lastActiveAt),
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapAuditDoc(id: string, raw: Record<string, unknown>): CentralAuditLog {
  return {
    id,
    actorUid: typeof raw.actorUid === 'string' ? raw.actorUid : '',
    actorEmail: typeof raw.actorEmail === 'string' ? raw.actorEmail : '',
    action: typeof raw.action === 'string' ? raw.action : '',
    target: typeof raw.target === 'string' ? raw.target : '',
    details: typeof raw.details === 'string' ? raw.details : '',
    createdAt: toIso(raw.createdAt),
  };
}

function mapDealerCredentialDoc(
  uid: string,
  raw: Record<string, unknown>
): DealerCredentialRecord {
  return {
    uid,
    email: typeof raw.email === 'string' ? raw.email : '',
    currentPassword: typeof raw.currentPassword === 'string' ? raw.currentPassword : '',
    updatedByRole: raw.updatedByRole === 'admin' ? 'admin' : 'dealer',
    updatedAt: toIso(raw.updatedAt),
  };
}

// =========================================================================
// Super Admin Profile (tracks mandatory first-login password change)
// =========================================================================
export async function getOrInitSuperAdminProfile(
  uid: string,
  email: string,
  providerId?: string
): Promise<SuperAdminProfile> {
  const ref = doc(db, 'system_admins', uid);
  const path = `system_admins/${uid}`;
  try {
    const snap = await getDoc(ref);
    const nowIso = new Date().toISOString();
    if (snap.exists()) {
      const raw = snap.data();
      await updateDoc(ref, {
        lastLoginAt: nowIso,
        updatedAt: serverTimestamp(),
      });
      return {
        uid,
        email: typeof raw.email === 'string' ? raw.email : email,
        role: 'super_admin',
        passwordChanged: Boolean(raw.passwordChanged),
        lastLoginAt: nowIso,
        createdAt: toIso(raw.createdAt),
        updatedAt: nowIso,
      };
    }

    // First-time Super Admin sign-in: password provider requires mandatory password change
    const passwordChanged = providerId === 'google.com';
    await setDoc(ref, {
      email: email.trim().toLowerCase(),
      role: 'super_admin',
      passwordChanged,
      lastLoginAt: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      uid,
      email: email.trim().toLowerCase(),
      role: 'super_admin',
      passwordChanged,
      lastLoginAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markSuperAdminPasswordChanged(uid: string, email: string): Promise<void> {
  const ref = doc(db, 'system_admins', uid);
  const path = `system_admins/${uid}`;
  try {
    const snap = await getDoc(ref);
    const nowIso = new Date().toISOString();
    if (snap.exists()) {
      await updateDoc(ref, {
        passwordChanged: true,
        lastLoginAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: email.trim().toLowerCase(),
        role: 'super_admin',
        passwordChanged: true,
        lastLoginAt: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await appendCentralAuditLog({
      actorUid: uid,
      actorEmail: email,
      action: 'ADMIN_PASSWORD_CHANGED',
      target: email,
      details: 'Baş yönetici ilk giriş şifresini güvenli yeni şifre ile güncelledi.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================================
// Centralized Audit Logs
// =========================================================================
export async function appendCentralAuditLog(input: {
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
}): Promise<void> {
  const id = generateRecordId('log');
  const path = `audit_logs/${id}`;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorUid: input.actorUid,
      actorEmail: input.actorEmail.trim().toLowerCase().slice(0, 120),
      action: input.action.trim().slice(0, 60),
      target: input.target.trim().slice(0, 120),
      details: input.details.trim().slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging should not crash the primary user workflow if offline
  }
}

export function subscribeCentralAuditLogs(
  onUpdate: (logs: CentralAuditLog[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'audit_logs'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapAuditDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(list);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

// =========================================================================
// Centralized Multi-Dealer Management (Real Firebase Auth + Firestore)
// =========================================================================
export async function createCentralDealer(
  adminUid: string,
  adminEmail: string,
  input: CreateDealerFormInput
): Promise<CentralDealerProfile> {
  // Step 1: Create (or recover previously deleted) real Firebase Auth account in isolated secondary app
  const { uid, email, recoveredExistingAuth } = await createFirebaseDealerAccount(
    input.email,
    input.temporaryPassword
  );

  // Step 2: Write or reactivate centralized dealer profile in Firestore under dealers/{uid}
  const nowIso = new Date().toISOString();
  const path = `dealers/${uid}`;
  const docRef = doc(db, 'dealers', uid);
  let dealerId = generateDealerCode(input.city);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      dealerId =
        typeof existingData.dealerId === 'string' && existingData.dealerId
          ? existingData.dealerId
          : dealerId;
      await updateDoc(docRef, {
        dealerName: input.dealerName.trim().slice(0, 100),
        city: input.city.trim().slice(0, 40),
        username: input.username.trim().toLowerCase().slice(0, 40),
        phone: input.phone.trim().slice(0, 30),
        status: 'active',
        statusReason: '',
        canSharePool: true,
        poolShareBlocked: false,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        dealerId,
        dealerName: input.dealerName.trim().slice(0, 100),
        city: input.city.trim().slice(0, 40),
        email,
        username: input.username.trim().toLowerCase().slice(0, 40),
        phone: input.phone.trim().slice(0, 30),
        role: 'dealer',
        status: 'active',
        statusReason: '',
        canSharePool: true,
        poolShareBlocked: false,
        mustChangePassword: !recoveredExistingAuth,
        lastLoginAt: '',
        lastActiveAt: '',
        createdBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  // Record active dealer password in Super-Admin-only isolated collection
  await upsertDealerCredential(uid, email, input.temporaryPassword, 'admin').catch(() => undefined);

  await appendCentralAuditLog({
    actorUid: adminUid,
    actorEmail: adminEmail,
    action: recoveredExistingAuth ? 'DEALER_RESTORED' : 'DEALER_CREATED',
    target: `${input.dealerName} (${dealerId})`,
    details: recoveredExistingAuth
      ? `${input.city} · ${email} daha önce silinmiş Firebase hesabı yeniden aktif edildi.`
      : `${input.city} · ${email} için gerçek Firebase bayi hesabı oluşturuldu.`,
  });

  return {
    uid,
    dealerId,
    dealerName: input.dealerName.trim(),
    city: input.city.trim(),
    email,
    username: input.username.trim().toLowerCase(),
    phone: input.phone.trim(),
    role: 'dealer',
    status: 'active',
    statusReason: '',
    canSharePool: true,
    mustChangePassword: !recoveredExistingAuth,
    lastLoginAt: '',
    lastActiveAt: '',
    createdBy: adminUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function getDealerProfileByUid(uid: string): Promise<CentralDealerProfile | null> {
  const path = `dealers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'dealers', uid));
    if (!snap.exists()) return null;
    return mapDealerDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeCentralDealers(
  onUpdate: (dealers: CentralDealerProfile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'dealers'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDealerDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(list);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function updateCentralDealer(
  adminUid: string,
  adminEmail: string,
  dealerUid: string,
  patch: { dealerName: string; city: string; phone: string; username: string }
): Promise<void> {
  const path = `dealers/${dealerUid}`;
  try {
    await updateDoc(doc(db, 'dealers', dealerUid), {
      dealerName: patch.dealerName.trim().slice(0, 100),
      city: patch.city.trim().slice(0, 40),
      phone: patch.phone.trim().slice(0, 30),
      username: patch.username.trim().toLowerCase().slice(0, 40),
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DEALER_UPDATED',
      target: patch.dealerName,
      details: `${patch.city} · @${patch.username} bilgileri güncellendi.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setCentralDealerStatus(
  adminUid: string,
  adminEmail: string,
  dealer: CentralDealerProfile,
  status: CentralDealerStatus,
  reason = ''
): Promise<void> {
  const path = `dealers/${dealer.uid}`;
  try {
    await updateDoc(doc(db, 'dealers', dealer.uid), {
      status,
      statusReason: reason.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action:
        status === 'frozen'
          ? 'DEALER_FROZEN'
          : status === 'active'
            ? 'DEALER_ACTIVATED'
            : 'DEALER_DISABLED',
      target: `${dealer.dealerName} (${dealer.dealerId})`,
      details:
        reason.trim() ||
        (status === 'frozen'
          ? 'Bayi hesabı donduruldu ve Firestore erişimi anında kapatıldı.'
          : status === 'active'
            ? 'Bayi hesabı tekrar aktif hale getirildi.'
            : 'Bayi hesabı pasife alındı.'),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setCentralDealerPoolPermission(
  adminUid: string,
  adminEmail: string,
  dealer: CentralDealerProfile,
  canSharePool: boolean
): Promise<void> {
  const path = `dealers/${dealer.uid}`;
  try {
    await updateDoc(doc(db, 'dealers', dealer.uid), {
      canSharePool,
      poolShareBlocked: !canSharePool,
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: canSharePool ? 'POOL_PERMISSION_GRANTED' : 'POOL_PERMISSION_REVOKED',
      target: `${dealer.dealerName} (${dealer.dealerId})`,
      details: canSharePool
        ? 'Bayiye Ortak Cihaz Havuzu ürün paylaşım yetkisi verildi.'
        : 'Bayinin Ortak Cihaz Havuzu ürün paylaşım yetkisi kaldırıldı.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Soft-deletes / expels a dealer: immediately revokes all login, Firestore, and shared-pool
 * access while moving the dealer to the "Silinmiş Bayiler" archive tab so Super Admin can
 * reactivate them anytime without hitting Firebase Auth `email-already-in-use`.
 */
export async function deleteCentralDealer(
  adminUid: string,
  adminEmail: string,
  dealer: CentralDealerProfile,
  reason = ''
): Promise<void> {
  const path = `dealers/${dealer.uid}`;
  const cleanReason =
    reason.trim().slice(0, 200) ||
    'Bayi hesabı baş yönetici tarafından silindi / sistemden çıkarıldı.';
  try {
    await updateDoc(doc(db, 'dealers', dealer.uid), {
      status: 'deleted',
      statusReason: cleanReason,
      canSharePool: false,
      poolShareBlocked: true,
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DEALER_DELETED',
      target: `${dealer.dealerName} (${dealer.dealerId})`,
      details: `${dealer.email} silinmiş bayiler sekmesine taşındı ve tüm erişimi kapatıldı.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Reactivates a soft-deleted dealer from the "Silinmiş Bayiler" tab and optionally
 * restores any revoked devices tied to that dealer so they can log in immediately.
 */
export async function restoreCentralDealer(
  adminUid: string,
  adminEmail: string,
  dealer: CentralDealerProfile,
  revokedDeviceIds: string[] = []
): Promise<void> {
  const path = `dealers/${dealer.uid}`;
  try {
    await updateDoc(doc(db, 'dealers', dealer.uid), {
      status: 'active',
      statusReason: '',
      canSharePool: true,
      poolShareBlocked: false,
      updatedAt: serverTimestamp(),
    });
    if (revokedDeviceIds.length > 0) {
      await Promise.all(
        revokedDeviceIds.map((deviceId) =>
          updateDoc(doc(db, 'registered_devices', deviceId), {
            status: 'active',
            statusReason: '',
            updatedAt: serverTimestamp(),
          }).catch(() => undefined)
        )
      );
    }
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DEALER_RESTORED',
      target: `${dealer.dealerName} (${dealer.dealerId})`,
      details: `${dealer.email} silinmiş bayilerden çıkarılarak tekrar aktif edildi.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Recreates the Firestore `dealers/{uid}` document for a dealer that was hard-deleted
 * before soft-delete existed, using the preserved UID/email from `registered_devices`.
 */
export async function recreateDeletedDealerProfile(
  adminUid: string,
  adminEmail: string,
  candidate: OrphanedDeletedDealerCandidate,
  revokedDeviceIds: string[] = []
): Promise<void> {
  const path = `dealers/${candidate.uid}`;
  const cleanDealerId = /^[A-Z0-9-]+$/.test(candidate.dealerId) && candidate.dealerId.length >= 4
    ? candidate.dealerId.slice(0, 40)
    : generateDealerCode(candidate.city || 'İstanbul');
  const cleanName =
    candidate.dealerName.trim().length >= 2
      ? candidate.dealerName.trim().slice(0, 100)
      : 'Geri Yüklenen Bayi';
  const cleanCity =
    candidate.city.trim().length >= 2 ? candidate.city.trim().slice(0, 40) : 'İstanbul';
  const cleanEmail = candidate.email.trim().toLowerCase().slice(0, 120);
  const cleanUsername = deriveSafeUsernameFromEmail(cleanEmail, cleanName);

  try {
    await setDoc(doc(db, 'dealers', candidate.uid), {
      dealerId: cleanDealerId,
      dealerName: cleanName,
      city: cleanCity,
      email: cleanEmail,
      username: cleanUsername,
      phone: '',
      role: 'dealer',
      status: 'active',
      statusReason: '',
      canSharePool: true,
      poolShareBlocked: false,
      mustChangePassword: false,
      lastLoginAt: '',
      lastActiveAt: candidate.lastActiveAt || '',
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (revokedDeviceIds.length > 0) {
      await Promise.all(
        revokedDeviceIds.map((deviceId) =>
          updateDoc(doc(db, 'registered_devices', deviceId), {
            status: 'active',
            statusReason: '',
            updatedAt: serverTimestamp(),
          }).catch(() => undefined)
        )
      );
    }

    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DEALER_RESTORED',
      target: `${cleanName} (${cleanDealerId})`,
      details: `${cleanEmail} önceki cihaz kayıtlarından kurtarılarak yeniden aktif edildi.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function upsertDealerCredential(
  uid: string,
  email: string,
  currentPassword: string,
  updatedByRole: 'admin' | 'dealer'
): Promise<void> {
  const cleanPassword = currentPassword.trim();
  const cleanEmail = email.trim().toLowerCase().slice(0, 120);
  if (!uid || !cleanEmail || cleanPassword.length < 4 || cleanPassword.length > 64) {
    return;
  }
  const path = `dealer_credentials/${uid}`;
  try {
    await setDoc(doc(db, 'dealer_credentials', uid), {
      email: cleanEmail,
      currentPassword: cleanPassword,
      updatedByRole,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeDealerCredentials(
  onUpdate: (credentialsByUid: Record<string, DealerCredentialRecord>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'dealer_credentials'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, DealerCredentialRecord> = {};
      for (const d of snap.docs) {
        map[d.id] = mapDealerCredentialDoc(d.id, d.data() as Record<string, unknown>);
      }
      onUpdate(map);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function changeCentralDealerPassword(
  adminUid: string,
  adminEmail: string,
  dealer: CentralDealerProfile,
  input: {
    currentPassword: string;
    newPassword: string;
    requireChangeOnLogin?: boolean;
  }
): Promise<void> {
  const cleanCurrent = input.currentPassword.trim();
  const cleanNew = input.newPassword.trim();

  // Step 1: Update the REAL Firebase Auth password via isolated secondary app
  await changeFirebaseDealerPassword(dealer.email, cleanCurrent, cleanNew);

  // Step 2: Persist updated current password in Super-Admin-only isolated collection
  await upsertDealerCredential(dealer.uid, dealer.email, cleanNew, 'admin');

  // Step 3: Update dealer profile flag (e.g. mustChangePassword)
  const path = `dealers/${dealer.uid}`;
  try {
    await updateDoc(doc(db, 'dealers', dealer.uid), {
      mustChangePassword: Boolean(input.requireChangeOnLogin),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  // Step 4: Record audit trail without EVER storing any password value
  await appendCentralAuditLog({
    actorUid: adminUid,
    actorEmail: adminEmail,
    action: 'DEALER_PASSWORD_CHANGED',
    target: `${dealer.dealerName} (${dealer.dealerId})`,
    details: `${dealer.email} hesabının giriş şifresi baş yönetici tarafından doğrudan güncellendi.`,
  });
}

export async function sendCentralDealerPasswordReset(
  adminUid: string,
  adminEmail: string,
  dealer: CentralDealerProfile
): Promise<void> {
  await sendDealerPasswordReset(dealer.email);
  await appendCentralAuditLog({
    actorUid: adminUid,
    actorEmail: adminEmail,
    action: 'DEALER_PASSWORD_RESET_SENT',
    target: `${dealer.dealerName} (${dealer.dealerId})`,
    details: `${dealer.email} adresine Firebase şifre sıfırlama bağlantısı gönderildi.`,
  });
}

export async function recordDealerActivity(
  uid: string,
  options?: { isLogin?: boolean }
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const patch: Record<string, unknown> = {
      lastActiveAt: nowIso,
      updatedAt: serverTimestamp(),
    };
    if (options?.isLogin) {
      patch.lastLoginAt = nowIso;
    }
    await updateDoc(doc(db, 'dealers', uid), patch);
  } catch {
    // Non-fatal heartbeat update
  }
}

export async function markDealerPasswordChanged(
  uid: string,
  newPassword?: string,
  email?: string
): Promise<void> {
  const path = `dealers/${uid}`;
  try {
    await updateDoc(doc(db, 'dealers', uid), {
      mustChangePassword: false,
      lastActiveAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
    if (newPassword && email) {
      await upsertDealerCredential(uid, email, newPassword, 'dealer').catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Allows the Super Admin to inspect any dealer's live Firestore shop records.
 */
export async function fetchDealerShopRecords(dealerUid: string): Promise<ShopDataState> {
  return fetchAllFromFirestore(dealerUid);
}

// =========================================================================
// Centralized Device Tracking across ALL phones in Turkey (Firestore)
// =========================================================================
export function buildCentralDeviceDocId(uid: string, rawDeviceId: string): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'user';
  const safeDev = rawDeviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'device';
  return `dev_${safeUid}_${safeDev}`;
}

export async function upsertCentralDevice(input: {
  deviceId: string;
  identityCode: string;
  dealerUid: string;
  dealerId: string;
  dealerName: string;
  email: string;
  city: string;
  role: 'admin' | 'dealer';
  platform: 'android-apk' | 'web-mobile' | 'web-desktop';
  deviceModel: string;
  osVersion: string;
  appVersion: string;
}): Promise<CentralDeviceStatus> {
  const docId = buildCentralDeviceDocId(input.dealerUid, input.deviceId);
  const ref = doc(db, 'registered_devices', docId);
  const nowIso = new Date().toISOString();
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (existingData.status === 'revoked' && input.role !== 'admin') {
        return 'revoked';
      }
      await updateDoc(ref, {
        dealerId: input.dealerId.slice(0, 40),
        dealerName: input.dealerName.slice(0, 100),
        email: input.email.trim().toLowerCase().slice(0, 120),
        city: input.city.slice(0, 40),
        deviceModel: input.deviceModel.slice(0, 100),
        osVersion: input.osVersion.slice(0, 60),
        appVersion: input.appVersion.slice(0, 40),
        lastActiveAt: nowIso,
        updatedAt: serverTimestamp(),
      });
      return existingData.status === 'revoked' ? 'revoked' : 'active';
    }

    await setDoc(ref, {
      identityCode: input.identityCode.slice(0, 40),
      dealerUid: input.dealerUid,
      dealerId: input.dealerId.slice(0, 40),
      dealerName: input.dealerName.slice(0, 100),
      email: input.email.trim().toLowerCase().slice(0, 120),
      city: input.city.slice(0, 40),
      role: input.role,
      platform: input.platform,
      deviceModel: input.deviceModel.slice(0, 100),
      osVersion: input.osVersion.slice(0, 60),
      appVersion: input.appVersion.slice(0, 40),
      status: 'active',
      statusReason: '',
      lastActiveAt: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'active';
  } catch {
    return 'active';
  }
}

export async function checkCentralDeviceRevoked(
  uid: string,
  rawDeviceId: string
): Promise<{
  revoked: boolean;
  reason: string;
}> {
  const docId = buildCentralDeviceDocId(uid, rawDeviceId);
  try {
    const snap = await getDoc(doc(db, 'registered_devices', docId));
    if (!snap.exists()) return { revoked: false, reason: '' };
    const data = snap.data();
    return {
      revoked: data.status === 'revoked',
      reason: typeof data.statusReason === 'string' ? data.statusReason : '',
    };
  } catch {
    return { revoked: false, reason: '' };
  }
}

export function subscribeCentralDevices(
  onUpdate: (devices: CentralDeviceRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'registered_devices'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDeviceDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
      onUpdate(list);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function setCentralDeviceStatus(
  adminUid: string,
  adminEmail: string,
  device: CentralDeviceRecord,
  status: CentralDeviceStatus,
  reason = ''
): Promise<void> {
  const path = `registered_devices/${device.deviceId}`;
  try {
    await updateDoc(doc(db, 'registered_devices', device.deviceId), {
      status,
      statusReason: reason.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: status === 'revoked' ? 'DEVICE_REVOKED' : 'DEVICE_RESTORED',
      target: `${device.deviceModel} (${device.identityCode})`,
      details:
        reason.trim() ||
        (status === 'revoked'
          ? `${device.dealerName} cihazının sistem erişimi iptal edildi.`
          : `${device.dealerName} cihazının erişimi yeniden açıldı.`),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function touchCentralDeviceHeartbeat(
  uid: string,
  rawDeviceId: string
): Promise<void> {
  if (!uid || !rawDeviceId) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const docId = buildCentralDeviceDocId(uid, rawDeviceId);
  try {
    await updateDoc(doc(db, 'registered_devices', docId), {
      lastActiveAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: device record may have been permanently deleted by Super Admin
  }
}

export async function markDealerAndDeviceOffline(
  uid: string,
  rawDeviceId: string,
  isDealer: boolean
): Promise<void> {
  if (!uid) return;
  const offlineIso = new Date(Date.now() - 180_000).toISOString();
  const ops: Promise<unknown>[] = [];
  if (isDealer) {
    ops.push(
      updateDoc(doc(db, 'dealers', uid), {
        lastActiveAt: offlineIso,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined)
    );
  }
  if (rawDeviceId) {
    const docId = buildCentralDeviceDocId(uid, rawDeviceId);
    ops.push(
      updateDoc(doc(db, 'registered_devices', docId), {
        lastActiveAt: offlineIso,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined)
    );
  }
  await Promise.all(ops);
}

export async function deleteCentralDevice(
  adminUid: string,
  adminEmail: string,
  device: CentralDeviceRecord
): Promise<void> {
  const path = `registered_devices/${device.deviceId}`;
  try {
    await deleteDoc(doc(db, 'registered_devices', device.deviceId));
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DEVICE_DELETED',
      target: `${device.deviceModel} (${device.identityCode})`,
      details: `${device.dealerName} cihaz kaydı merkezi listeden komple silindi.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCentralDevicesBulk(
  adminUid: string,
  adminEmail: string,
  devices: readonly CentralDeviceRecord[]
): Promise<number> {
  if (devices.length === 0) return 0;
  const path = 'registered_devices';
  try {
    const chunkSize = 400;
    for (let i = 0; i < devices.length; i += chunkSize) {
      const slice = devices.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const dev of slice) {
        batch.delete(doc(db, 'registered_devices', dev.deviceId));
      }
      await batch.commit();
    }
    await appendCentralAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DEVICES_BULK_DELETED',
      target: `${devices.length} Bağlı Cihaz`,
      details: `Baş yönetici tarafından ${devices.length} adet bağlı cihaz kaydı komple silindi.`,
    });
    return devices.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllDealersRecordCounts(
  dealers: CentralDealerProfile[]
): Promise<Record<string, { repairs: number; devices: number; credits: number }>> {
  const result: Record<string, { repairs: number; devices: number; credits: number }> = {};
  const batch = dealers.slice(0, 25);
  await Promise.all(
    batch.map(async (dealer) => {
      try {
        const [repSnap, devSnap, crdSnap] = await Promise.all([
          getDocs(query(collection(db, 'repairs'), where('ownerId', '==', dealer.uid), limit(100))),
          getDocs(query(collection(db, 'devices'), where('ownerId', '==', dealer.uid), limit(100))),
          getDocs(query(collection(db, 'credits'), where('ownerId', '==', dealer.uid), limit(100))),
        ]);
        result[dealer.uid] = {
          repairs: repSnap.size,
          devices: devSnap.size,
          credits: crdSnap.size,
        };
      } catch {
        result[dealer.uid] = { repairs: 0, devices: 0, credits: 0 };
      }
    })
  );
  return result;
}
