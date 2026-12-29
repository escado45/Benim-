import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { createEmptyShopData } from '../utils/accountIsolation';
import { normalizeRepairPhotoList } from '../utils/repairPhotos';
import { calculateWarrantyEndDate } from '../utils/shopLogic';
import type {
  AccessoryItem,
  CashEntry,
  CreditRecord,
  DeviceItem,
  RepairTicket,
  SharedDevice,
  ShopDataState,
  WarrantyMonths,
} from '../types/shop';

const SCOPED_VAULT_PREFIX = 'cadde_gsm_account_vault_v2_';
const SCOPED_DELETED_PREFIX = 'cadde_gsm_account_deleted_v1_';

function toIsoString(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return new Date().toISOString();
}

export function normalizeRepairTicket(raw: RepairTicket): RepairTicket {
  const validMonths: WarrantyMonths =
    raw.warrantyMonths === 0 ||
    raw.warrantyMonths === 1 ||
    raw.warrantyMonths === 3 ||
    raw.warrantyMonths === 6 ||
    raw.warrantyMonths === 9
      ? raw.warrantyMonths
      : 3;

  const warrantyEndsAt =
    validMonths === 0
      ? ''
      : typeof raw.warrantyEndsAt === 'string' && raw.warrantyEndsAt.length > 0
        ? raw.warrantyEndsAt
        : calculateWarrantyEndDate(raw.createdAt, validMonths);

  const deliveredAt =
    typeof raw.deliveredAt === 'string'
      ? raw.deliveredAt
      : raw.status === 'Teslim Edildi'
        ? raw.updatedAt || raw.createdAt || ''
        : '';

  const hasPhotosField = Array.isArray(raw.photos);
  const normalizedPhotos = hasPhotosField ? normalizeRepairPhotoList(raw.photos) : undefined;

  return {
    ...raw,
    customerName: typeof raw.customerName === 'string' ? raw.customerName : '',
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    deviceModel: typeof raw.deviceModel === 'string' ? raw.deviceModel : 'Teknik Servis',
    imei: typeof raw.imei === 'string' ? raw.imei : '',
    issue: typeof raw.issue === 'string' ? raw.issue : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    warrantyMonths: validMonths,
    warrantyEndsAt,
    deliveredAt,
    ...(hasPhotosField ? { photos: normalizedPhotos } : {}),
  };
}

export function loadScopedLocalShopData(accountScope: string): ShopDataState {
  if (typeof window === 'undefined' || !accountScope) {
    return createEmptyShopData();
  }
  try {
    const raw = window.localStorage.getItem(`${SCOPED_VAULT_PREFIX}${accountScope}`);
    if (!raw) {
      return createEmptyShopData();
    }
    const parsed = JSON.parse(raw) as Partial<ShopDataState>;
    return {
      repairs: Array.isArray(parsed.repairs)
        ? parsed.repairs.map((r) => normalizeRepairTicket(r))
        : [],
      accessories: Array.isArray(parsed.accessories) ? parsed.accessories : [],
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      sharedDevices: Array.isArray(parsed.sharedDevices) ? parsed.sharedDevices : [],
      credits: Array.isArray(parsed.credits) ? parsed.credits : [],
      cashEntries: Array.isArray(parsed.cashEntries) ? parsed.cashEntries : [],
    };
  } catch {
    return createEmptyShopData();
  }
}

export function saveScopedLocalShopData(accountScope: string, state: ShopDataState): void {
  if (typeof window === 'undefined' || !accountScope) return;
  try {
    window.localStorage.setItem(`${SCOPED_VAULT_PREFIX}${accountScope}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts
  }
}

export function loadScopedDeletedIds(accountScope: string): Record<string, string> {
  if (typeof window === 'undefined' || !accountScope) return {};
  try {
    const raw = window.localStorage.getItem(`${SCOPED_DELETED_PREFIX}${accountScope}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveScopedDeletedIds(
  accountScope: string,
  deletedIds: Record<string, string>
): void {
  if (typeof window === 'undefined' || !accountScope) return;
  try {
    window.localStorage.setItem(
      `${SCOPED_DELETED_PREFIX}${accountScope}`,
      JSON.stringify(deletedIds)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function sortByCreatedDesc<T extends { createdAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchAllFromFirestore(uid: string): Promise<ShopDataState> {
  const fetchCollection = async <T extends { id: string; createdAt: string; updatedAt: string }>(
    colName: string,
    maxDocs = 100
  ): Promise<T[]> => {
    try {
      const q = query(collection(db, colName), where('ownerId', '==', uid), limit(maxDocs));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => {
        const raw = d.data();
        return {
          ...raw,
          id: d.id,
          createdAt: toIsoString(raw.createdAt),
          updatedAt: toIsoString(raw.updatedAt),
        } as T;
      });
      return sortByCreatedDesc(list);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colName);
    }
  };

  const [repairs, accessories, devices, credits, cashEntries] = await Promise.all([
    fetchCollection<RepairTicket>('repairs', 300),
    fetchCollection<AccessoryItem>('accessories'),
    fetchCollection<DeviceItem>('devices'),
    fetchCollection<CreditRecord>('credits'),
    fetchCollection<CashEntry>('cash_entries', 500),
  ]);

  return {
    repairs: repairs.map((r) => normalizeRepairTicket(r)),
    accessories,
    devices,
    sharedDevices: [],
    credits,
    cashEntries,
  };
}

/**
 * Attaches real-time Firestore onSnapshot listeners scoped strictly to the verified user's UID
 * so every device signed into that Gmail syncs instantly with zero data loss.
 */
export function subscribeToFirestoreShopData(
  uid: string,
  onCollectionUpdate: <K extends keyof ShopDataState>(key: K, items: ShopDataState[K]) => void,
  onError?: (err: Error) => void
): () => void {
  const unsubs: Unsubscribe[] = [];

  const attach = <
    K extends keyof ShopDataState,
    T extends { id: string; createdAt: string; updatedAt: string },
  >(
    colName: string,
    stateKey: K,
    transform?: (item: T) => T,
    maxDocs = 100
  ) => {
    const q = query(collection(db, colName), where('ownerId', '==', uid), limit(maxDocs));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => {
          const raw = d.data();
          const base = {
            ...raw,
            id: d.id,
            createdAt: toIsoString(raw.createdAt),
            updatedAt: toIsoString(raw.updatedAt),
          } as T;
          return transform ? transform(base) : base;
        });
        onCollectionUpdate(stateKey, sortByCreatedDesc(list) as unknown as ShopDataState[K]);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, colName);
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );
    unsubs.push(unsub);
  };

  attach('repairs', 'repairs', normalizeRepairTicket, 300);
  attach('accessories', 'accessories');
  attach('devices', 'devices');
  attach('credits', 'credits');
  attach('cash_entries', 'cashEntries', undefined, 500);

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export async function createRepairInFirestore(ticket: RepairTicket): Promise<void> {
  const path = `repairs/${ticket.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: ticket.ownerId,
      customerName: ticket.customerName,
      phone: ticket.phone,
      deviceModel: ticket.deviceModel,
      imei: ticket.imei,
      issue: ticket.issue,
      estimatedPrice: ticket.estimatedPrice,
      deposit: ticket.deposit,
      status: ticket.status,
      notes: ticket.notes,
      warrantyMonths: ticket.warrantyMonths,
      warrantyEndsAt: ticket.warrantyEndsAt,
      deliveredAt: ticket.deliveredAt ?? '',
      photos: normalizeRepairPhotoList(ticket.photos ?? []),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (ticket.dealerId) payload.dealerId = ticket.dealerId.slice(0, 40);
    await setDoc(doc(db, 'repairs', ticket.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRepairInFirestore(ticket: RepairTicket): Promise<void> {
  const path = `repairs/${ticket.id}`;
  try {
    const patch: Record<string, unknown> = {
      customerName: ticket.customerName,
      phone: ticket.phone,
      deviceModel: ticket.deviceModel,
      imei: ticket.imei,
      issue: ticket.issue,
      estimatedPrice: ticket.estimatedPrice,
      deposit: ticket.deposit,
      status: ticket.status,
      notes: ticket.notes,
      warrantyMonths: ticket.warrantyMonths,
      warrantyEndsAt: ticket.warrantyEndsAt,
      deliveredAt: ticket.deliveredAt ?? '',
      updatedAt: serverTimestamp(),
    };
    if (ticket.photos !== undefined) {
      patch.photos = normalizeRepairPhotoList(ticket.photos);
    }
    await updateDoc(doc(db, 'repairs', ticket.id), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRepairPhotosInFirestore(
  id: string,
  photos: string[]
): Promise<void> {
  const path = `repairs/${id}`;
  try {
    await updateDoc(doc(db, 'repairs', id), {
      photos: normalizeRepairPhotoList(photos),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRepairStatusInFirestore(
  id: string,
  status: RepairTicket['status'],
  deliveredAt = '',
  deposit?: number,
  warrantyEndsAt?: string
): Promise<void> {
  const path = `repairs/${id}`;
  try {
    const patch: Record<string, unknown> = {
      status,
      deliveredAt,
      updatedAt: serverTimestamp(),
    };
    if (deposit !== undefined) patch.deposit = deposit;
    if (warrantyEndsAt !== undefined) patch.warrantyEndsAt = warrantyEndsAt;
    await updateDoc(doc(db, 'repairs', id), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createAccessoryInFirestore(item: AccessoryItem): Promise<void> {
  const path = `accessories/${item.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: item.ownerId,
      name: item.name,
      category: item.category,
      costPrice: item.costPrice,
      salePrice: item.salePrice,
      stock: item.stock,
      minStock: item.minStock,
      qrCode: item.qrCode ?? '',
      visualNotes: item.visualNotes ?? '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (item.dealerId) payload.dealerId = item.dealerId.slice(0, 40);
    await setDoc(doc(db, 'accessories', item.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAccessoryStockInFirestore(id: string, stock: number): Promise<void> {
  const path = `accessories/${id}`;
  try {
    await updateDoc(doc(db, 'accessories', id), {
      stock,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createDeviceInFirestore(item: DeviceItem): Promise<void> {
  const path = `devices/${item.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: item.ownerId,
      brandModel: item.brandModel,
      specs: item.specs,
      condition: item.condition,
      imei: item.imei,
      buyPrice: item.buyPrice,
      sellPrice: item.sellPrice,
      status: item.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (item.dealerId) payload.dealerId = item.dealerId.slice(0, 40);
    await setDoc(doc(db, 'devices', item.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDeviceStatusInFirestore(
  id: string,
  status: DeviceItem['status']
): Promise<void> {
  const path = `devices/${id}`;
  try {
    await updateDoc(doc(db, 'devices', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createSharedDeviceInFirestore(item: SharedDevice): Promise<void> {
  const path = `shared_devices/${item.id}`;
  try {
    await setDoc(doc(db, 'shared_devices', item.id), {
      ownerId: item.ownerId,
      dealerName: item.dealerName,
      brandModel: item.brandModel,
      specs: item.specs,
      poolPrice: item.poolPrice,
      status: item.status,
      contactPhone: item.contactPhone,
      notes: item.notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSharedDeviceStatusInFirestore(
  id: string,
  status: SharedDevice['status']
): Promise<void> {
  const path = `shared_devices/${id}`;
  try {
    await updateDoc(doc(db, 'shared_devices', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createCreditInFirestore(record: CreditRecord): Promise<void> {
  const path = `credits/${record.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: record.ownerId,
      customerName: record.customerName,
      phone: record.phone,
      description: record.description,
      totalAmount: record.totalAmount,
      paidAmount: record.paidAmount,
      dueDate: record.dueDate,
      status: record.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (record.dealerId) payload.dealerId = record.dealerId.slice(0, 40);
    await setDoc(doc(db, 'credits', record.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCreditInFirestore(record: CreditRecord): Promise<void> {
  const path = `credits/${record.id}`;
  try {
    await updateDoc(doc(db, 'credits', record.id), {
      customerName: record.customerName,
      phone: record.phone,
      description: record.description,
      totalAmount: record.totalAmount,
      paidAmount: record.paidAmount,
      dueDate: record.dueDate,
      status: record.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCreditPaymentInFirestore(
  id: string,
  paidAmount: number,
  status: CreditRecord['status']
): Promise<void> {
  const path = `credits/${id}`;
  try {
    await updateDoc(doc(db, 'credits', id), {
      paidAmount,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createCashEntryInFirestore(entry: CashEntry): Promise<void> {
  const path = `cash_entries/${entry.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: entry.ownerId,
      type: entry.type,
      category: entry.category,
      description: entry.description,
      amount: entry.amount,
      paymentMethod: entry.paymentMethod,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (entry.dealerId) payload.dealerId = entry.dealerId.slice(0, 40);
    await setDoc(doc(db, 'cash_entries', entry.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCashEntryInFirestore(entry: CashEntry): Promise<void> {
  const path = `cash_entries/${entry.id}`;
  try {
    await updateDoc(doc(db, 'cash_entries', entry.id), {
      type: entry.type,
      category: entry.category,
      description: entry.description,
      amount: entry.amount,
      paymentMethod: entry.paymentMethod,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDocFromFirestore(colName: string, id: string): Promise<void> {
  const path = `${colName}/${id}`;
  try {
    await deleteDoc(doc(db, colName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
