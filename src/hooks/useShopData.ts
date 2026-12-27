import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from '../firebase';
import {
  createAccessoryInFirestore,
  createCashEntryInFirestore,
  createCreditInFirestore,
  createDeviceInFirestore,
  createRepairInFirestore,
  createSharedDeviceInFirestore,
  deleteDocFromFirestore,
  fetchAllFromFirestore,
  loadScopedLocalShopData,
  saveScopedLocalShopData,
  updateAccessoryStockInFirestore,
  updateCreditPaymentInFirestore,
  updateDeviceStatusInFirestore,
  updateRepairStatusInFirestore,
  updateSharedDeviceStatusInFirestore,
} from '../services/shopStore';
import {
  buildAccountStorageScope,
  buildOfflineToCloudMergePlan,
  createEmptyShopData,
  evaluateGmailSyncBinding,
} from '../utils/accountIsolation';
import {
  applyCreditPayment,
  calculateWarrantyEndDate,
  generateRecordId,
  getRepairRemainingBalance,
} from '../utils/shopLogic';
import {
  loadAccessoryPhotos,
  loadRepairPhotos,
  removeAccessoryPhoto,
  removeRepairPhotos,
  saveAccessoryPhoto,
  saveRepairPhotos,
} from '../utils/photoStore';
import { mapGoogleAuthError, rememberGmail } from '../utils/runtimeEnv';
import type {
  AccessoryCategory,
  AccessoryItem,
  CashCategory,
  CashEntry,
  CashType,
  CreditRecord,
  DeviceCondition,
  DeviceItem,
  DeviceStatus,
  PaymentMethod,
  RepairStatus,
  RepairTicket,
  SharedDevice,
  SharedDeviceStatus,
  ShopDataState,
  WarrantyMonths,
} from '../types/shop';

export function useShopData(boundEmail: string | null) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const accountScope = useMemo(() => buildAccountStorageScope(boundEmail), [boundEmail]);
  const syncEval = useMemo(
    () => evaluateGmailSyncBinding(boundEmail, user?.email, Boolean(user?.emailVerified)),
    [boundEmail, user]
  );

  // Cloud sync is strictly gated: ONLY enabled when verified Firebase Google email === logged-in Admin/Dealer bound Gmail
  const isCloudVerified = syncEval.canSyncCloud;
  const activeOwnerId =
    isCloudVerified && user
      ? user.uid
      : accountScope
        ? `local_${accountScope}`
        : 'unauthenticated';

  const [data, setData] = useState<ShopDataState>(() =>
    accountScope ? loadScopedLocalShopData(accountScope) : createEmptyShopData()
  );
  const [accessoryPhotos, setAccessoryPhotos] = useState<Record<string, string>>(() =>
    accountScope ? loadAccessoryPhotos(accountScope) : {}
  );
  const [repairPhotos, setRepairPhotos] = useState<Record<string, string[]>>(() =>
    accountScope ? loadRepairPhotos(accountScope) : {}
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const showNotice = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const updateState = useCallback(
    (updater: (prev: ShopDataState) => ShopDataState) => {
      setData((prev) => {
        const next = updater(prev);
        if (accountScope) {
          saveScopedLocalShopData(accountScope, next);
        }
        return next;
      });
    },
    [accountScope]
  );

  const pushPendingOfflineRecords = useCallback(async (pending: ShopDataState) => {
    const tasks: Promise<void>[] = [];
    for (const r of pending.repairs) tasks.push(createRepairInFirestore(r));
    for (const a of pending.accessories) tasks.push(createAccessoryInFirestore(a));
    for (const d of pending.devices) tasks.push(createDeviceInFirestore(d));
    for (const s of pending.sharedDevices) tasks.push(createSharedDeviceInFirestore(s));
    for (const c of pending.credits) tasks.push(createCreditInFirestore(c));
    for (const e of pending.cashEntries) tasks.push(createCashEntryInFirestore(e));
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }, []);

  const loadCloudData = useCallback(
    async (uid: string, scope: string) => {
      if (!scope) return;
      setIsSyncing(true);
      setErrorBanner(null);
      const localVault = loadScopedLocalShopData(scope);
      setData(localVault);
      try {
        const cloudData = await fetchAllFromFirestore(uid);
        const plan = buildOfflineToCloudMergePlan(cloudData, localVault, uid);
        await pushPendingOfflineRecords(plan.pendingUpload);
        setData(plan.merged);
        saveScopedLocalShopData(scope, plan.merged);
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? 'Bulut verileri alınırken hata oluştu. Lütfen Yenile butonunu deneyin.'
            : 'Bulut bağlantısı kurulamadı.'
        );
      } finally {
        setIsSyncing(false);
      }
    },
    [pushPendingOfflineRecords]
  );

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Strictly isolate vault & photos whenever boundEmail or verified Google match changes
  useEffect(() => {
    setErrorBanner(null);
    setStatusMessage(null);
    if (!accountScope) {
      setData(createEmptyShopData());
      setAccessoryPhotos({});
      setRepairPhotos({});
      setLastSyncedAt(null);
      return;
    }

    setAccessoryPhotos(loadAccessoryPhotos(accountScope));
    setRepairPhotos(loadRepairPhotos(accountScope));

    if (isCloudVerified && user) {
      void loadCloudData(user.uid, accountScope);
    } else {
      setData(loadScopedLocalShopData(accountScope));
      setLastSyncedAt(null);
    }
  }, [accountScope, isCloudVerified, loadCloudData, user]);

  const refreshData = useCallback(async () => {
    if (!accountScope) return;
    setIsSyncing(true);
    setErrorBanner(null);
    try {
      if (isCloudVerified && user) {
        const localVault = loadScopedLocalShopData(accountScope);
        const fresh = await fetchAllFromFirestore(user.uid);
        const plan = buildOfflineToCloudMergePlan(fresh, localVault, user.uid);
        await pushPendingOfflineRecords(plan.pendingUpload);
        setData(plan.merged);
        saveScopedLocalShopData(accountScope, plan.merged);
        setLastSyncedAt(new Date().toISOString());
        showNotice(`${syncEval.boundEmail} Gmail verileri eşitlendi`);
      } else {
        const local = loadScopedLocalShopData(accountScope);
        setData(local);
        await new Promise((r) => window.setTimeout(r, 250));
        showNotice('Hesap verileri yenilendi');
      }
    } catch {
      setErrorBanner('Veriler yenilenemedi. İnternet bağlantınızı kontrol edin.');
    } finally {
      setIsSyncing(false);
    }
  }, [accountScope, isCloudVerified, pushPendingOfflineRecords, showNotice, syncEval.boundEmail, user]);

  useEffect(() => {
    if (syncEval.boundEmail) {
      rememberGmail(syncEval.boundEmail);
    }
  }, [syncEval.boundEmail]);

  const handleGoogleSignIn = useCallback(
    async (expectedEmail?: string): Promise<{ ok: boolean; email?: string; error?: string }> => {
      setErrorBanner(null);
      const hint = expectedEmail || syncEval.boundEmail || undefined;
      try {
        const cred = await signInWithGoogle(hint);
        const signedEmail = cred.user.email?.trim().toLowerCase() ?? '';
        if (signedEmail) {
          rememberGmail(signedEmail);
        }
        if (syncEval.boundEmail && signedEmail && signedEmail !== syncEval.boundEmail) {
          const mismatchMsg = `Seçilen Google hesabı (${signedEmail}) giriş yaptığınız hesapla (${syncEval.boundEmail}) eşleşmiyor. Güvenlik nedeniyle bulut eşitlemesi durduruldu.`;
          setErrorBanner(mismatchMsg);
          return { ok: false, email: signedEmail, error: mismatchMsg };
        }
        showNotice(
          signedEmail
            ? `${signedEmail} Gmail senkronizasyonu bağlandı`
            : 'Google hesabı bağlandı'
        );
        return { ok: true, email: signedEmail };
      } catch (err) {
        const msg = mapGoogleAuthError(err);
        setErrorBanner(msg);
        return { ok: false, error: msg };
      }
    },
    [showNotice, syncEval.boundEmail]
  );

  const exportAccountBackup = useCallback(() => {
    if (!accountScope || !syncEval.boundEmail) return;
    try {
      const payload = {
        app: 'Cadde GSM Android Servis',
        version: 1,
        boundEmail: syncEval.boundEmail,
        exportedAt: new Date().toISOString(),
        data,
        accessoryPhotos,
        repairPhotos,
      };
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const safeName = syncEval.boundEmail.replace(/[^a-z0-9]/gi, '_');
      const a = document.createElement('a');
      a.href = url;
      a.download = `cadde-gsm-${safeName}-yedek.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showNotice(`${syncEval.boundEmail} yedeği indirildi`);
    } catch {
      setErrorBanner('Yedek dosyası oluşturulamadı.');
    }
  }, [accessoryPhotos, accountScope, data, repairPhotos, showNotice, syncEval.boundEmail]);

  const importAccountBackup = useCallback(
    async (file: File) => {
      if (!accountScope || !syncEval.boundEmail) return;
      setErrorBanner(null);
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as {
          boundEmail?: string;
          data?: Partial<ShopDataState>;
          accessoryPhotos?: Record<string, string>;
          repairPhotos?: Record<string, string[]>;
        };
        if (!parsed || typeof parsed !== 'object' || !parsed.data) {
          setErrorBanner('Geçersiz yedek dosyası seçildi.');
          return;
        }
        if (
          parsed.boundEmail &&
          parsed.boundEmail.trim().toLowerCase() !== syncEval.boundEmail
        ) {
          setErrorBanner(
            `Bu yedek ${parsed.boundEmail} hesabına ait. Güvenlik nedeniyle yalnızca ${syncEval.boundEmail} yedeği yüklenebilir.`
          );
          return;
        }
        const empty = createEmptyShopData();
        const restored: ShopDataState = {
          repairs: Array.isArray(parsed.data.repairs) ? parsed.data.repairs : empty.repairs,
          accessories: Array.isArray(parsed.data.accessories)
            ? parsed.data.accessories
            : empty.accessories,
          devices: Array.isArray(parsed.data.devices) ? parsed.data.devices : empty.devices,
          sharedDevices: Array.isArray(parsed.data.sharedDevices)
            ? parsed.data.sharedDevices
            : empty.sharedDevices,
          credits: Array.isArray(parsed.data.credits) ? parsed.data.credits : empty.credits,
          cashEntries: Array.isArray(parsed.data.cashEntries)
            ? parsed.data.cashEntries
            : empty.cashEntries,
        };
        setData(restored);
        saveScopedLocalShopData(accountScope, restored);

        if (parsed.accessoryPhotos && typeof parsed.accessoryPhotos === 'object') {
          for (const [id, photo] of Object.entries(parsed.accessoryPhotos)) {
            if (typeof photo === 'string' && photo.startsWith('data:image/')) {
              saveAccessoryPhoto(accountScope, id, photo);
            }
          }
          setAccessoryPhotos(loadAccessoryPhotos(accountScope));
        }

        if (parsed.repairPhotos && typeof parsed.repairPhotos === 'object') {
          for (const [id, photos] of Object.entries(parsed.repairPhotos)) {
            if (Array.isArray(photos) && photos.length > 0) {
              saveRepairPhotos(accountScope, id, photos);
            }
          }
          setRepairPhotos(loadRepairPhotos(accountScope));
        }

        showNotice(`${syncEval.boundEmail} yedeği geri yüklendi`);
      } catch {
        setErrorBanner('Yedek dosyası okunamadı. Lütfen geçerli bir Cadde GSM yedeği seçin.');
      }
    },
    [accountScope, showNotice, syncEval.boundEmail]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
      setData(accountScope ? loadScopedLocalShopData(accountScope) : createEmptyShopData());
      setLastSyncedAt(null);
      showNotice('Gmail bulut bağlantısı ayrıldı');
    } catch {
      setErrorBanner('Çıkış yapılırken hata oluştu.');
    }
  }, [accountScope, showNotice]);

  // --- Cash Entry Helper ---
  const addCashEntry = useCallback(
    async (input: {
      type: CashType;
      category: CashCategory;
      description: string;
      amount: number;
      paymentMethod: PaymentMethod;
    }) => {
      const now = new Date().toISOString();
      const entry: CashEntry = {
        id: generateRecordId('csh'),
        ownerId: activeOwnerId,
        type: input.type,
        category: input.category,
        description: input.description.trim(),
        amount: Math.round(input.amount),
        paymentMethod: input.paymentMethod,
        createdAt: now,
        updatedAt: now,
      };
      updateState((prev) => ({
        ...prev,
        cashEntries: [entry, ...prev.cashEntries],
      }));
      if (isCloudVerified) {
        await createCashEntryInFirestore(entry);
      }
      return entry;
    },
    [activeOwnerId, isCloudVerified, updateState]
  );

  const deleteCashEntry = useCallback(
    async (id: string) => {
      updateState((prev) => ({
        ...prev,
        cashEntries: prev.cashEntries.filter((e) => e.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('cash_entries', id);
      }
      showNotice('Kasa hareketi silindi');
    },
    [isCloudVerified, showNotice, updateState]
  );

  // --- Teknik Servis ---
  const addRepair = useCallback(
    async (input: {
      customerName: string;
      phone: string;
      issue: string;
      fee: number;
      warrantyMonths: WarrantyMonths;
      photos: string[];
      recordToCash: boolean;
    }) => {
      const now = new Date().toISOString();
      const fee = Math.round(input.fee);
      const warrantyEndsAt = calculateWarrantyEndDate(now, input.warrantyMonths);
      const ticket: RepairTicket = {
        id: generateRecordId('rep'),
        ownerId: activeOwnerId,
        customerName: input.customerName.trim(),
        phone: input.phone.trim(),
        deviceModel: 'Teknik Servis',
        imei: '',
        issue: input.issue.trim(),
        estimatedPrice: fee,
        deposit: fee,
        status: 'Teslim Edildi',
        notes: '',
        warrantyMonths: input.warrantyMonths,
        warrantyEndsAt,
        createdAt: now,
        updatedAt: now,
      };
      if (input.photos.length > 0 && accountScope) {
        setRepairPhotos(saveRepairPhotos(accountScope, ticket.id, input.photos));
      }
      updateState((prev) => ({
        ...prev,
        repairs: [ticket, ...prev.repairs],
      }));
      if (isCloudVerified) {
        await createRepairInFirestore(ticket);
      }
      if (input.recordToCash && fee > 0) {
        await addCashEntry({
          type: 'Gelir',
          category: 'Teknik Servis',
          description: `${ticket.customerName} — ${ticket.issue}`,
          amount: fee,
          paymentMethod: 'Nakit',
        });
      }
      showNotice('Servis kaydı oluşturuldu');
      return ticket;
    },
    [accountScope, activeOwnerId, addCashEntry, isCloudVerified, showNotice, updateState]
  );

  const updateRepairStatus = useCallback(
    async (
      ticket: RepairTicket,
      nextStatus: RepairStatus,
      options?: { recordBalanceToCash?: boolean; paymentMethod?: PaymentMethod }
    ) => {
      if (ticket.status === 'Teslim Edildi') return;
      const now = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        repairs: prev.repairs.map((r) =>
          r.id === ticket.id ? { ...r, status: nextStatus, updatedAt: now } : r
        ),
      }));
      if (isCloudVerified) {
        await updateRepairStatusInFirestore(ticket.id, nextStatus);
      }
      if (nextStatus === 'Teslim Edildi' && options?.recordBalanceToCash) {
        const remaining = getRepairRemainingBalance(ticket);
        if (remaining > 0) {
          await addCashEntry({
            type: 'Gelir',
            category: 'Teknik Servis',
            description: `${ticket.customerName} — ${ticket.deviceModel} servis teslimi`,
            amount: remaining,
            paymentMethod: options.paymentMethod ?? 'Nakit',
          });
        }
      }
      showNotice(`Servis durumu "${nextStatus}" olarak güncellendi`);
    },
    [addCashEntry, isCloudVerified, showNotice, updateState]
  );

  const deleteRepair = useCallback(
    async (id: string) => {
      if (accountScope) {
        setRepairPhotos(removeRepairPhotos(accountScope, id));
      }
      updateState((prev) => ({
        ...prev,
        repairs: prev.repairs.filter((r) => r.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('repairs', id);
      }
      showNotice('Servis kaydı silindi');
    },
    [accountScope, isCloudVerified, showNotice, updateState]
  );

  // --- Aksesuar ---
  const addAccessory = useCallback(
    async (input: {
      name: string;
      category: AccessoryCategory;
      costPrice: number;
      salePrice: number;
      stock: number;
      minStock: number;
      qrCode?: string;
      visualNotes?: string;
      photoDataUrl?: string;
    }) => {
      const now = new Date().toISOString();
      const item: AccessoryItem = {
        id: generateRecordId('acc'),
        ownerId: activeOwnerId,
        name: input.name.trim(),
        category: input.category,
        costPrice: Math.round(input.costPrice),
        salePrice: Math.round(input.salePrice),
        stock: Math.round(input.stock),
        minStock: Math.round(input.minStock),
        qrCode: (input.qrCode ?? '').trim(),
        visualNotes: (input.visualNotes ?? '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      if (input.photoDataUrl && accountScope) {
        setAccessoryPhotos(saveAccessoryPhoto(accountScope, item.id, input.photoDataUrl));
      }
      updateState((prev) => ({
        ...prev,
        accessories: [item, ...prev.accessories],
      }));
      if (isCloudVerified) {
        await createAccessoryInFirestore(item);
      }
      showNotice('Aksesuar kaydedildi');
      return item;
    },
    [accountScope, activeOwnerId, isCloudVerified, showNotice, updateState]
  );

  const sellAccessory = useCallback(
    async (item: AccessoryItem, paymentMethod: PaymentMethod = 'Nakit') => {
      if (item.stock <= 0) return;
      const nextStock = item.stock - 1;
      const now = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        accessories: prev.accessories.map((a) =>
          a.id === item.id ? { ...a, stock: nextStock, updatedAt: now } : a
        ),
      }));
      if (isCloudVerified) {
        await updateAccessoryStockInFirestore(item.id, nextStock);
      }
      if (item.salePrice > 0) {
        await addCashEntry({
          type: 'Gelir',
          category: 'Aksesuar',
          description: `${item.name} (1 adet satış)`,
          amount: item.salePrice,
          paymentMethod,
        });
      }
      showNotice(`${item.name} satıldı ve kasaya işlendi`);
    },
    [addCashEntry, isCloudVerified, showNotice, updateState]
  );

  const adjustAccessoryStock = useCallback(
    async (item: AccessoryItem, delta: number) => {
      const nextStock = Math.max(0, item.stock + delta);
      const now = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        accessories: prev.accessories.map((a) =>
          a.id === item.id ? { ...a, stock: nextStock, updatedAt: now } : a
        ),
      }));
      if (isCloudVerified) {
        await updateAccessoryStockInFirestore(item.id, nextStock);
      }
      showNotice('Stok güncellendi');
    },
    [isCloudVerified, showNotice, updateState]
  );

  const deleteAccessory = useCallback(
    async (id: string) => {
      if (accountScope) {
        setAccessoryPhotos(removeAccessoryPhoto(accountScope, id));
      }
      updateState((prev) => ({
        ...prev,
        accessories: prev.accessories.filter((a) => a.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('accessories', id);
      }
      showNotice('Aksesuar silindi');
    },
    [accountScope, isCloudVerified, showNotice, updateState]
  );

  // --- Cihazlar ---
  const addDevice = useCallback(
    async (input: {
      brandModel: string;
      specs: string;
      condition: DeviceCondition;
      imei: string;
      buyPrice: number;
      sellPrice: number;
    }) => {
      const now = new Date().toISOString();
      const item: DeviceItem = {
        id: generateRecordId('dev'),
        ownerId: activeOwnerId,
        brandModel: input.brandModel.trim(),
        specs: input.specs.trim(),
        condition: input.condition,
        imei: input.imei.trim(),
        buyPrice: Math.round(input.buyPrice),
        sellPrice: Math.round(input.sellPrice),
        status: 'Stokta',
        createdAt: now,
        updatedAt: now,
      };
      updateState((prev) => ({
        ...prev,
        devices: [item, ...prev.devices],
      }));
      if (isCloudVerified) {
        await createDeviceInFirestore(item);
      }
      showNotice('Cihaz stoğa eklendi');
      return item;
    },
    [activeOwnerId, isCloudVerified, showNotice, updateState]
  );

  const updateDeviceStatus = useCallback(
    async (
      item: DeviceItem,
      nextStatus: DeviceStatus,
      options?: { recordSaleToCash?: boolean; paymentMethod?: PaymentMethod }
    ) => {
      if (item.status === 'Satıldı') return;
      const now = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        devices: prev.devices.map((d) =>
          d.id === item.id ? { ...d, status: nextStatus, updatedAt: now } : d
        ),
      }));
      if (isCloudVerified) {
        await updateDeviceStatusInFirestore(item.id, nextStatus);
      }
      if (nextStatus === 'Satıldı' && options?.recordSaleToCash && item.sellPrice > 0) {
        await addCashEntry({
          type: 'Gelir',
          category: 'Cihaz Satış',
          description: `${item.brandModel} (${item.condition}) satışı`,
          amount: item.sellPrice,
          paymentMethod: options.paymentMethod ?? 'Nakit',
        });
      }
      showNotice(`Cihaz durumu "${nextStatus}" olarak güncellendi`);
    },
    [addCashEntry, isCloudVerified, showNotice, updateState]
  );

  const deleteDevice = useCallback(
    async (id: string) => {
      updateState((prev) => ({
        ...prev,
        devices: prev.devices.filter((d) => d.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('devices', id);
      }
      showNotice('Cihaz silindi');
    },
    [isCloudVerified, showNotice, updateState]
  );

  // --- Ortak Cihaz Havuzu ---
  const addSharedDevice = useCallback(
    async (input: {
      dealerName: string;
      brandModel: string;
      specs: string;
      poolPrice: number;
      contactPhone: string;
      notes: string;
    }) => {
      const now = new Date().toISOString();
      const item: SharedDevice = {
        id: generateRecordId('shr'),
        ownerId: activeOwnerId,
        dealerName: input.dealerName.trim(),
        brandModel: input.brandModel.trim(),
        specs: input.specs.trim(),
        poolPrice: Math.round(input.poolPrice),
        status: 'Müsait',
        contactPhone: input.contactPhone.trim(),
        notes: input.notes.trim(),
        createdAt: now,
        updatedAt: now,
      };
      updateState((prev) => ({
        ...prev,
        sharedDevices: [item, ...prev.sharedDevices],
      }));
      if (isCloudVerified) {
        await createSharedDeviceInFirestore(item);
      }
      showNotice('Ortak Cihaz Havuzuna eklendi');
      return item;
    },
    [activeOwnerId, isCloudVerified, showNotice, updateState]
  );

  const shareDeviceToPool = useCallback(
    async (device: DeviceItem) => {
      await addSharedDevice({
        dealerName: 'Cadde GSM Turgutlu',
        brandModel: device.brandModel,
        specs: `${device.condition}${device.specs ? ` · ${device.specs}` : ''}`,
        poolPrice: device.sellPrice,
        contactPhone: '0533 210 45 00',
        notes: device.imei ? `IMEI son 4: ${device.imei.slice(-4)}` : 'Mağaza stoğundan aktarıldı.',
      });
    },
    [addSharedDevice]
  );

  const updateSharedDeviceStatus = useCallback(
    async (item: SharedDevice, nextStatus: SharedDeviceStatus) => {
      if (item.status === 'Satıldı') return;
      const now = new Date().toISOString();
      updateState((prev) => ({
        ...prev,
        sharedDevices: prev.sharedDevices.map((s) =>
          s.id === item.id ? { ...s, status: nextStatus, updatedAt: now } : s
        ),
      }));
      if (isCloudVerified) {
        await updateSharedDeviceStatusInFirestore(item.id, nextStatus);
      }
      showNotice(`Havuz kaydı "${nextStatus}" oldu`);
    },
    [isCloudVerified, showNotice, updateState]
  );

  const deleteSharedDevice = useCallback(
    async (id: string) => {
      updateState((prev) => ({
        ...prev,
        sharedDevices: prev.sharedDevices.filter((s) => s.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('shared_devices', id);
      }
      showNotice('Havuz ilanı silindi');
    },
    [isCloudVerified, showNotice, updateState]
  );

  // --- Veresiye ---
  const addCredit = useCallback(
    async (input: {
      customerName: string;
      phone: string;
      description: string;
      totalAmount: number;
      paidAmount: number;
      dueDate: string;
    }) => {
      const now = new Date().toISOString();
      const total = Math.round(input.totalAmount);
      const paid = Math.round(input.paidAmount);
      const status = paid >= total ? 'Kapandı' : paid > 0 ? 'Kısmi' : 'Açık';
      const record: CreditRecord = {
        id: generateRecordId('crd'),
        ownerId: activeOwnerId,
        customerName: input.customerName.trim(),
        phone: input.phone.trim(),
        description: input.description.trim(),
        totalAmount: total,
        paidAmount: paid,
        dueDate: input.dueDate.trim(),
        status,
        createdAt: now,
        updatedAt: now,
      };
      updateState((prev) => ({
        ...prev,
        credits: [record, ...prev.credits],
      }));
      if (isCloudVerified) {
        await createCreditInFirestore(record);
      }
      showNotice('Veresiye kaydı eklendi');
      return record;
    },
    [activeOwnerId, isCloudVerified, showNotice, updateState]
  );

  const collectCreditPayment = useCallback(
    async (
      record: CreditRecord,
      paymentAmount: number,
      paymentMethod: PaymentMethod = 'Nakit'
    ): Promise<{ ok: boolean; error?: string }> => {
      const now = new Date().toISOString();
      const result = applyCreditPayment(record, Math.round(paymentAmount), now);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }

      updateState((prev) => ({
        ...prev,
        credits: prev.credits.map((c) => (c.id === record.id ? result.updated : c)),
      }));
      if (isCloudVerified) {
        await updateCreditPaymentInFirestore(
          record.id,
          result.updated.paidAmount,
          result.updated.status
        );
      }
      await addCashEntry({
        type: 'Gelir',
        category: 'Veresiye Tahsilat',
        description: `${record.customerName} — veresiye tahsilatı`,
        amount: result.appliedAmount,
        paymentMethod,
      });
      showNotice('Tahsilat alındı ve kasaya işlendi');
      return { ok: true };
    },
    [addCashEntry, isCloudVerified, showNotice, updateState]
  );

  const deleteCredit = useCallback(
    async (id: string) => {
      updateState((prev) => ({
        ...prev,
        credits: prev.credits.filter((c) => c.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('credits', id);
      }
      showNotice('Veresiye kaydı silindi');
    },
    [isCloudVerified, showNotice, updateState]
  );

  return {
    user,
    authReady,
    isCloudVerified,
    syncStatus: syncEval.status,
    boundEmail: syncEval.boundEmail,
    mismatchedGoogleEmail: syncEval.status === 'email-mismatch' ? syncEval.googleEmail : null,
    data,
    accessoryPhotos,
    repairPhotos,
    isSyncing,
    lastSyncedAt,
    statusMessage,
    errorBanner,
    refreshData,
    handleGoogleSignIn,
    handleSignOut,
    exportAccountBackup,
    importAccountBackup,
    addRepair,
    updateRepairStatus,
    deleteRepair,
    addAccessory,
    sellAccessory,
    adjustAccessoryStock,
    deleteAccessory,
    addDevice,
    updateDeviceStatus,
    deleteDevice,
    addSharedDevice,
    shareDeviceToPool,
    updateSharedDeviceStatus,
    deleteSharedDevice,
    addCredit,
    collectCreditPayment,
    deleteCredit,
    addCashEntry,
    deleteCashEntry,
  };
}
