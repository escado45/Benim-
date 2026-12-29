import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  loadScopedDeletedIds,
  loadScopedLocalShopData,
  normalizeRepairTicket,
  saveScopedDeletedIds,
  saveScopedLocalShopData,
  subscribeToFirestoreShopData,
  updateAccessoryStockInFirestore,
  updateCashEntryInFirestore,
  updateCreditInFirestore,
  updateCreditPaymentInFirestore,
  updateDeviceStatusInFirestore,
  updateRepairInFirestore,
  updateRepairPhotosInFirestore,
  updateRepairStatusInFirestore,
  updateSharedDeviceStatusInFirestore,
} from '../services/shopStore';
import {
  compressRepairPhotoDataUrl,
  deleteRepairPhotosFromStorage,
  uploadRepairPhotosToCloud,
} from '../services/repairPhotoService';
import { syncGmailVault } from '../services/dealerNetworkApi';
import {
  buildAccountStorageScope,
  buildOfflineToCloudMergePlan,
  createEmptyShopData,
  evaluateGmailSyncBinding,
  mergeDeletedTombstones,
} from '../utils/accountIsolation';
import {
  applyCreditPayment,
  calculateWarrantyEndDate,
  generateRecordId,
  getRepairAutoCashId,
  getRepairAutoCreditId,
  getRepairRemainingBalance,
} from '../utils/shopLogic';
import {
  loadAccessoryPhotos,
  loadRepairPhotos,
  removeAccessoryPhoto,
  removeRepairPhotos,
  saveAccessoryPhoto,
  saveRepairPhotos,
  syncRepairPhotosCache,
} from '../utils/photoStore';
import {
  attachMissingLocalPhotosToTickets,
  findLegacyTicketsNeedingPhotoBackfill,
  getRemovedStoragePhotoUrls,
  isInlineDataImageUrl,
  mergeRepairPhotosIntoLocalMap,
  normalizeRepairPhotoList,
  resolveRepairPhotosForTicket,
} from '../utils/repairPhotos';
import { mapGoogleAuthError, rememberGmail } from '../utils/runtimeEnv';
import type {
  AccessoryCategory,
  AccessoryItem,
  CashCategory,
  CashEntry,
  CashType,
  CreditRecord,
  CreditStatus,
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

function buildRepairCreditDescription(issue: string): string {
  const clean = issue.trim();
  if (!clean) return 'Teknik Servis İşlem Ücreti';
  return `Teknik Servis: ${clean}`.slice(0, 250);
}

function buildRepairCashDescription(customerName: string, issue: string): string {
  const name = customerName.trim() || 'İsimsiz Müşteri';
  const cleanIssue = issue.trim();
  const full = cleanIssue ? `${name} — ${cleanIssue}` : `${name} — Teknik Servis Teslimi`;
  return full.slice(0, 250);
}

export function useShopData(
  boundEmail: string | null,
  sessionToken: string | null = null,
  activeDealerId: string | null = null
) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const accountScope = useMemo(() => buildAccountStorageScope(boundEmail), [boundEmail]);
  const isPasswordProvider = useMemo(
    () => Boolean(user?.providerData?.some((p) => p.providerId === 'password')),
    [user]
  );
  const syncEval = useMemo(
    () =>
      evaluateGmailSyncBinding(
        boundEmail,
        user?.email,
        Boolean(user?.emailVerified),
        isPasswordProvider
      ),
    [boundEmail, isPasswordProvider, user]
  );

  // Layer 1: Firestore real-time cloud sync (verified Google OR Firebase Email/Password === bound email)
  const isCloudVerified = syncEval.canSyncCloud;
  const activeOwnerId =
    isCloudVerified && user
      ? user.uid
      : accountScope
        ? `local_${accountScope}`
        : 'unauthenticated';
  const cleanDealerId = activeDealerId?.trim() || undefined;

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
  const [isServerVaultSynced, setIsServerVaultSynced] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const dataRef = useRef<ShopDataState>(data);
  const repairPhotosRef = useRef<Record<string, string[]>>(repairPhotos);
  const deletedIdsRef = useRef<Record<string, string>>(
    accountScope ? loadScopedDeletedIds(accountScope) : {}
  );
  const vaultPushTimerRef = useRef<number | null>(null);
  const vaultSyncInFlightRef = useRef(false);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    repairPhotosRef.current = repairPhotos;
  }, [repairPhotos]);

  const hydrateRepairPhotosFromTickets = useCallback(
    (tickets: RepairTicket[], deletedIds: Record<string, string> = {}) => {
      if (!accountScope) return;
      const mergedMap = mergeRepairPhotosIntoLocalMap(
        tickets,
        repairPhotosRef.current,
        deletedIds
      );
      repairPhotosRef.current = mergedMap;
      setRepairPhotos(mergedMap);
      syncRepairPhotosCache(accountScope, mergedMap);
    },
    [accountScope]
  );

  const showNotice = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const pushServerVaultNow = useCallback(
    async (overrideData?: ShopDataState, overrideDeleted?: Record<string, string>) => {
      if (!sessionToken || !accountScope) return false;
      if (vaultSyncInFlightRef.current) return false;
      vaultSyncInFlightRef.current = true;
      try {
        const rawLocal = overrideData ?? dataRef.current;
        const localData: ShopDataState = {
          ...rawLocal,
          repairs: attachMissingLocalPhotosToTickets(rawLocal.repairs, repairPhotosRef.current),
        };
        const localDeleted = overrideDeleted ?? deletedIdsRef.current;
        const res = await syncGmailVault(sessionToken, localData, localDeleted);
        if (!res || !res.ok || !res.data) return false;

        const normalizedRemote: ShopDataState = {
          ...res.data,
          repairs: (res.data.repairs ?? []).map((r) => normalizeRepairTicket(r)),
        };
        const mergedDeleted = mergeDeletedTombstones(res.deletedIds, deletedIdsRef.current);
        const plan = buildOfflineToCloudMergePlan(
          normalizedRemote,
          localData,
          activeOwnerId,
          res.deletedIds,
          mergedDeleted
        );

        deletedIdsRef.current = plan.mergedDeletedIds;
        saveScopedDeletedIds(accountScope, plan.mergedDeletedIds);
        dataRef.current = plan.merged;
        setData(plan.merged);
        saveScopedLocalShopData(accountScope, plan.merged);
        hydrateRepairPhotosFromTickets(plan.merged.repairs, plan.mergedDeletedIds);
        setIsServerVaultSynced(true);
        setLastSyncedAt(res.updatedAt || new Date().toISOString());
        return true;
      } catch {
        return false;
      } finally {
        vaultSyncInFlightRef.current = false;
      }
    },
    [accountScope, activeOwnerId, hydrateRepairPhotosFromTickets, sessionToken]
  );

  const scheduleServerVaultPush = useCallback(() => {
    if (!sessionToken || !accountScope) return;
    if (vaultPushTimerRef.current !== null) {
      window.clearTimeout(vaultPushTimerRef.current);
    }
    vaultPushTimerRef.current = window.setTimeout(() => {
      vaultPushTimerRef.current = null;
      void pushServerVaultNow();
    }, 250);
  }, [accountScope, pushServerVaultNow, sessionToken]);

  useEffect(() => {
    return () => {
      if (vaultPushTimerRef.current !== null) {
        window.clearTimeout(vaultPushTimerRef.current);
      }
    };
  }, []);

  const recordDeletedTombstone = useCallback(
    (id: string, nowIso?: string) => {
      if (!accountScope || !id) return;
      const next = {
        ...deletedIdsRef.current,
        [id]: nowIso ?? new Date().toISOString(),
      };
      deletedIdsRef.current = next;
      saveScopedDeletedIds(accountScope, next);
    },
    [accountScope]
  );

  const clearDeletedTombstone = useCallback(
    (id: string) => {
      if (!accountScope || !id || !(id in deletedIdsRef.current)) return;
      const next = { ...deletedIdsRef.current };
      delete next[id];
      deletedIdsRef.current = next;
      saveScopedDeletedIds(accountScope, next);
    },
    [accountScope]
  );

  const updateState = useCallback(
    (updater: (prev: ShopDataState) => ShopDataState, options?: { skipVaultPush?: boolean }) => {
      setData((prev) => {
        const next = updater(prev);
        dataRef.current = next;
        if (accountScope) {
          saveScopedLocalShopData(accountScope, next);
        }
        return next;
      });
      if (!options?.skipVaultPush) {
        scheduleServerVaultPush();
      }
    },
    [accountScope, scheduleServerVaultPush]
  );

  const prepareRepairForCloudWrite = useCallback(
    async (ticket: RepairTicket, ownerUid: string): Promise<RepairTicket> => {
      const resolvedPhotos = resolveRepairPhotosForTicket(ticket, repairPhotosRef.current);
      if (resolvedPhotos.length === 0) {
        return ticket.photos !== undefined ? { ...ticket, photos: [] } : ticket;
      }
      const needsUpload = resolvedPhotos.some((p) => isInlineDataImageUrl(p));
      if (!needsUpload) {
        return { ...ticket, photos: resolvedPhotos };
      }
      const uploaded = await uploadRepairPhotosToCloud(ownerUid, ticket.id, resolvedPhotos);
      return { ...ticket, photos: uploaded.urls };
    },
    []
  );

  const backfillLegacyRepairPhotos = useCallback(
    async (tickets: RepairTicket[], ownerUid: string) => {
      if (!accountScope || !ownerUid || ownerUid.startsWith('local_')) return;
      const pending = findLegacyTicketsNeedingPhotoBackfill(tickets, repairPhotosRef.current);
      if (pending.length === 0) return;

      for (const entry of pending) {
        try {
          const uploaded = await uploadRepairPhotosToCloud(ownerUid, entry.ticketId, entry.photos);
          if (uploaded.urls.length === 0) continue;
          await updateRepairPhotosInFirestore(entry.ticketId, uploaded.urls);
          const nextMap = saveRepairPhotos(accountScope, entry.ticketId, uploaded.urls);
          repairPhotosRef.current = nextMap;
          setRepairPhotos(nextMap);
          setData((prev) => {
            const next: ShopDataState = {
              ...prev,
              repairs: prev.repairs.map((r) =>
                r.id === entry.ticketId ? { ...r, photos: uploaded.urls } : r
              ),
            };
            dataRef.current = next;
            saveScopedLocalShopData(accountScope, next);
            return next;
          });
        } catch {
          // Will retry automatically on next sync without losing local photos
        }
      }
    },
    [accountScope]
  );

  const applyPendingFirestorePlan = useCallback(
    async (
      plan: ReturnType<typeof buildOfflineToCloudMergePlan>,
      ownerUid: string
    ): Promise<Map<string, string[]>> => {
      const uploadedRepairPhotos = new Map<string, string[]>();
      const tasks: Promise<void>[] = [];

      for (const r of plan.pendingUpload.repairs) {
        tasks.push(
          (async () => {
            const ready = await prepareRepairForCloudWrite(r, ownerUid);
            if (Array.isArray(ready.photos) && ready.photos.length > 0) {
              uploadedRepairPhotos.set(ready.id, ready.photos);
            }
            await createRepairInFirestore(ready);
          })()
        );
      }
      for (const a of plan.pendingUpload.accessories) tasks.push(createAccessoryInFirestore(a));
      for (const d of plan.pendingUpload.devices) tasks.push(createDeviceInFirestore(d));
      for (const s of plan.pendingUpload.sharedDevices) tasks.push(createSharedDeviceInFirestore(s));
      for (const c of plan.pendingUpload.credits) tasks.push(createCreditInFirestore(c));
      for (const e of plan.pendingUpload.cashEntries) tasks.push(createCashEntryInFirestore(e));

      for (const r of plan.pendingUpdates.repairs) {
        tasks.push(
          (async () => {
            const ready = await prepareRepairForCloudWrite(r, ownerUid);
            if (Array.isArray(ready.photos)) {
              uploadedRepairPhotos.set(ready.id, ready.photos);
            }
            await updateRepairInFirestore(ready);
          })()
        );
      }
      for (const a of plan.pendingUpdates.accessories)
        tasks.push(updateAccessoryStockInFirestore(a.id, a.stock));
      for (const d of plan.pendingUpdates.devices)
        tasks.push(updateDeviceStatusInFirestore(d.id, d.status));
      for (const s of plan.pendingUpdates.sharedDevices)
        tasks.push(updateSharedDeviceStatusInFirestore(s.id, s.status));
      for (const c of plan.pendingUpdates.credits) tasks.push(updateCreditInFirestore(c));
      for (const e of plan.pendingUpdates.cashEntries) tasks.push(updateCashEntryInFirestore(e));

      for (const id of plan.pendingDeletes.repairs) tasks.push(deleteDocFromFirestore('repairs', id));
      for (const id of plan.pendingDeletes.accessories)
        tasks.push(deleteDocFromFirestore('accessories', id));
      for (const id of plan.pendingDeletes.devices) tasks.push(deleteDocFromFirestore('devices', id));
      for (const id of plan.pendingDeletes.sharedDevices)
        tasks.push(deleteDocFromFirestore('shared_devices', id));
      for (const id of plan.pendingDeletes.credits) tasks.push(deleteDocFromFirestore('credits', id));
      for (const id of plan.pendingDeletes.cashEntries)
        tasks.push(deleteDocFromFirestore('cash_entries', id));

      if (tasks.length > 0) {
        await Promise.allSettled(tasks);
      }
      return uploadedRepairPhotos;
    },
    [prepareRepairForCloudWrite]
  );

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Strictly isolate vault & photos + attach real-time Firestore & Server Per-Gmail Vault Sync
  useEffect(() => {
    setErrorBanner(null);
    setStatusMessage(null);
    setIsServerVaultSynced(false);

    if (!accountScope) {
      const empty = createEmptyShopData();
      dataRef.current = empty;
      deletedIdsRef.current = {};
      setData(empty);
      setAccessoryPhotos({});
      setRepairPhotos({});
      setLastSyncedAt(null);
      return;
    }

    const localVault = loadScopedLocalShopData(accountScope);
    const localDeleted = loadScopedDeletedIds(accountScope);
    const initialRepairPhotos = loadRepairPhotos(accountScope);
    dataRef.current = localVault;
    deletedIdsRef.current = localDeleted;
    repairPhotosRef.current = initialRepairPhotos;
    setData(localVault);
    setAccessoryPhotos(loadAccessoryPhotos(accountScope));
    setRepairPhotos(initialRepairPhotos);

    let cancelled = false;
    let unsubFirestore: (() => void) | null = null;

    const initRealtimeSync = async () => {
      // 1. Immediate lossless Server Per-Gmail Vault sync (works in both Web & Android APK!)
      if (sessionToken) {
        await pushServerVaultNow(dataRef.current, deletedIdsRef.current);
      }

      // 2. Real-time Firestore sync if verified Google email matches bound Gmail
      if (!cancelled && isCloudVerified && user) {
        setIsSyncing(true);
        try {
          const cloudData = await fetchAllFromFirestore(user.uid);
          if (cancelled) return;
          const localWithPhotos: ShopDataState = {
            ...dataRef.current,
            repairs: attachMissingLocalPhotosToTickets(
              dataRef.current.repairs,
              repairPhotosRef.current
            ),
          };
          const plan = buildOfflineToCloudMergePlan(
            cloudData,
            localWithPhotos,
            user.uid,
            {},
            deletedIdsRef.current
          );
          const uploadedMap = await applyPendingFirestorePlan(plan, user.uid);
          if (cancelled) return;

          const mergedRepairs = plan.merged.repairs.map((r) =>
            uploadedMap.has(r.id) ? { ...r, photos: uploadedMap.get(r.id) } : r
          );
          const mergedState: ShopDataState = {
            ...plan.merged,
            repairs: mergedRepairs,
          };

          deletedIdsRef.current = plan.mergedDeletedIds;
          saveScopedDeletedIds(accountScope, plan.mergedDeletedIds);
          dataRef.current = mergedState;
          setData(mergedState);
          saveScopedLocalShopData(accountScope, mergedState);
          hydrateRepairPhotosFromTickets(mergedRepairs, plan.mergedDeletedIds);
          setLastSyncedAt(new Date().toISOString());

          // Automatically back up any legacy local-only repair photos to cloud
          void backfillLegacyRepairPhotos(cloudData.repairs, user.uid);

          unsubFirestore = subscribeToFirestoreShopData(
            user.uid,
            (key, items) => {
              if (cancelled) return;
              if (key === 'repairs') {
                const incomingRepairs = items as RepairTicket[];
                const incomingIds = new Set(incomingRepairs.map((r) => r.id));
                const remoteDeletedMap: Record<string, string> = { ...deletedIdsRef.current };
                for (const prevTicket of dataRef.current.repairs) {
                  if (!incomingIds.has(prevTicket.id)) {
                    remoteDeletedMap[prevTicket.id] = new Date().toISOString();
                  }
                }
                const hydratedRepairs = attachMissingLocalPhotosToTickets(
                  incomingRepairs,
                  repairPhotosRef.current
                );
                setData((prev) => {
                  const next: ShopDataState = { ...prev, repairs: hydratedRepairs };
                  dataRef.current = next;
                  saveScopedLocalShopData(accountScope, next);
                  return next;
                });
                hydrateRepairPhotosFromTickets(incomingRepairs, remoteDeletedMap);
              } else {
                setData((prev) => {
                  const next: ShopDataState = { ...prev, [key]: items };
                  dataRef.current = next;
                  saveScopedLocalShopData(accountScope, next);
                  return next;
                });
              }
              setLastSyncedAt(new Date().toISOString());
              scheduleServerVaultPush();
            },
            () => {
              if (!cancelled) {
                setErrorBanner(
                  'Bulut senkronizasyonu geçici olarak kesildi. Bağlantı dönünce otomatik eşitlenecek.'
                );
              }
            }
          );
        } catch (err) {
          if (!cancelled) {
            setErrorBanner(
              err instanceof Error
                ? 'Bulut verileri alınırken hata oluştu. Lütfen Yenile butonunu deneyin.'
                : 'Bulut bağlantısı kurulamadı.'
            );
          }
        } finally {
          if (!cancelled) setIsSyncing(false);
        }
      }
    };

    void initRealtimeSync();

    // Background real-time polling + focus/online sync for Server Per-Gmail Vault (8s interval)
    const pollInterval = sessionToken
      ? window.setInterval(() => {
          if (document.visibilityState === 'hidden') return;
          void pushServerVaultNow();
        }, 8_000)
      : null;

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'hidden') return;
      if (sessionToken) {
        void pushServerVaultNow();
      }
    };
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('focus', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);

    return () => {
      cancelled = true;
      unsubFirestore?.();
      if (pollInterval !== null) window.clearInterval(pollInterval);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('focus', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
    };
  }, [
    accountScope,
    applyPendingFirestorePlan,
    backfillLegacyRepairPhotos,
    hydrateRepairPhotosFromTickets,
    isCloudVerified,
    pushServerVaultNow,
    scheduleServerVaultPush,
    sessionToken,
    user,
  ]);

  const refreshData = useCallback(async () => {
    if (!accountScope) return;
    setIsSyncing(true);
    setErrorBanner(null);
    try {
      let syncedAny = false;
      if (sessionToken) {
        const ok = await pushServerVaultNow(dataRef.current, deletedIdsRef.current);
        if (ok) syncedAny = true;
      }

      if (isCloudVerified && user) {
        const fresh = await fetchAllFromFirestore(user.uid);
        const localWithPhotos: ShopDataState = {
          ...dataRef.current,
          repairs: attachMissingLocalPhotosToTickets(
            dataRef.current.repairs,
            repairPhotosRef.current
          ),
        };
        const plan = buildOfflineToCloudMergePlan(
          fresh,
          localWithPhotos,
          user.uid,
          {},
          deletedIdsRef.current
        );
        const uploadedMap = await applyPendingFirestorePlan(plan, user.uid);
        const mergedRepairs = plan.merged.repairs.map((r) =>
          uploadedMap.has(r.id) ? { ...r, photos: uploadedMap.get(r.id) } : r
        );
        const mergedState: ShopDataState = {
          ...plan.merged,
          repairs: mergedRepairs,
        };
        deletedIdsRef.current = plan.mergedDeletedIds;
        saveScopedDeletedIds(accountScope, plan.mergedDeletedIds);
        dataRef.current = mergedState;
        setData(mergedState);
        saveScopedLocalShopData(accountScope, mergedState);
        hydrateRepairPhotosFromTickets(mergedRepairs, plan.mergedDeletedIds);
        void backfillLegacyRepairPhotos(fresh.repairs, user.uid);
        setLastSyncedAt(new Date().toISOString());
        syncedAny = true;
      }

      if (syncedAny) {
        showNotice(`${syncEval.boundEmail} Gmail verileri kayıpsız eşitlendi`);
      } else {
        const local = loadScopedLocalShopData(accountScope);
        dataRef.current = local;
        setData(local);
        await new Promise((r) => window.setTimeout(r, 200));
        showNotice('Hesap verileri yenilendi');
      }
    } catch {
      setErrorBanner('Veriler yenilenemedi. İnternet bağlantınızı kontrol edin.');
    } finally {
      setIsSyncing(false);
    }
  }, [
    accountScope,
    applyPendingFirestorePlan,
    backfillLegacyRepairPhotos,
    hydrateRepairPhotosFromTickets,
    isCloudVerified,
    pushServerVaultNow,
    sessionToken,
    showNotice,
    syncEval.boundEmail,
    user,
  ]);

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
          repairs: Array.isArray(parsed.data.repairs)
            ? parsed.data.repairs.map((r) => normalizeRepairTicket(r))
            : empty.repairs,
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
        dataRef.current = restored;
        setData(restored);
        saveScopedLocalShopData(accountScope, restored);
        scheduleServerVaultPush();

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
    [accountScope, scheduleServerVaultPush, showNotice, syncEval.boundEmail]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
      const local = accountScope ? loadScopedLocalShopData(accountScope) : createEmptyShopData();
      dataRef.current = local;
      setData(local);
      setLastSyncedAt(null);
      showNotice('Gmail bulut bağlantısı ayrıldı');
    } catch {
      setErrorBanner('Çıkış yapılırken hata oluştu.');
    }
  }, [accountScope, showNotice]);

  // --- Cash Entry Helper ---
  const addCashEntry = useCallback(
    async (input: {
      id?: string;
      type: CashType;
      category: CashCategory;
      description: string;
      amount: number;
      paymentMethod: PaymentMethod;
    }) => {
      const now = new Date().toISOString();
      const entryId = input.id ?? generateRecordId('csh');
      clearDeletedTombstone(entryId);
      const entry: CashEntry = {
        id: entryId,
        ownerId: activeOwnerId,
        ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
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
        cashEntries: [entry, ...prev.cashEntries.filter((e) => e.id !== entryId)],
      }));
      if (isCloudVerified) {
        await createCashEntryInFirestore(entry);
      }
      return entry;
    },
    [activeOwnerId, cleanDealerId, clearDeletedTombstone, isCloudVerified, updateState]
  );

  const updateCashEntry = useCallback(
    async (
      existing: CashEntry,
      input: {
        type: CashType;
        category: CashCategory;
        description: string;
        amount: number;
        paymentMethod: PaymentMethod;
      }
    ) => {
      const now = new Date().toISOString();
      const updated: CashEntry = {
        ...existing,
        type: input.type,
        category: input.category,
        description: input.description.trim(),
        amount: Math.round(input.amount),
        paymentMethod: input.paymentMethod,
        updatedAt: now,
      };
      updateState((prev) => ({
        ...prev,
        cashEntries: prev.cashEntries.map((e) => (e.id === existing.id ? updated : e)),
      }));
      if (isCloudVerified) {
        await updateCashEntryInFirestore(updated);
      }
      showNotice('Kasa hareketi güncellendi');
      return updated;
    },
    [isCloudVerified, showNotice, updateState]
  );

  const deleteCashEntry = useCallback(
    async (id: string) => {
      recordDeletedTombstone(id);
      updateState((prev) => ({
        ...prev,
        cashEntries: prev.cashEntries.filter((e) => e.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('cash_entries', id);
      }
      showNotice('Kasa hareketi silindi');
    },
    [isCloudVerified, recordDeletedTombstone, showNotice, updateState]
  );

  // --- Teknik Servis ---
  // New repair starts as "İşlemde" (not delivered).
  // Fee > 0 is automatically held in Veresiye Defteri until "Teslim Edildi" is clicked,
  // and ZERO profit is recorded in Kasa until delivered.
  const addRepair = useCallback(
    async (input: {
      customerName: string;
      phone: string;
      issue: string;
      fee: number;
      warrantyMonths: WarrantyMonths;
      photos: string[];
    }) => {
      const now = new Date().toISOString();
      const fee = Math.max(0, Math.round(Number.isFinite(input.fee) ? input.fee : 0));
      const warrantyEndsAt = calculateWarrantyEndDate(now, input.warrantyMonths);
      const ticketId = generateRecordId('rep');

      const rawPhotos = normalizeRepairPhotoList(input.photos);
      const preparedPhotos: string[] = [];
      for (const p of rawPhotos) {
        if (isInlineDataImageUrl(p)) {
          try {
            preparedPhotos.push(await compressRepairPhotoDataUrl(p));
          } catch {
            preparedPhotos.push(p);
          }
        } else {
          preparedPhotos.push(p);
        }
      }

      const ticket: RepairTicket = {
        id: ticketId,
        ownerId: activeOwnerId,
        ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
        customerName: input.customerName.trim(),
        phone: input.phone.trim(),
        deviceModel: 'Teknik Servis',
        imei: '',
        issue: input.issue.trim(),
        estimatedPrice: fee,
        deposit: 0,
        status: 'İşlemde',
        notes: '',
        warrantyMonths: input.warrantyMonths,
        warrantyEndsAt,
        deliveredAt: '',
        photos: preparedPhotos,
        createdAt: now,
        updatedAt: now,
      };

      const autoCredit: CreditRecord | null =
        fee > 0
          ? {
              id: getRepairAutoCreditId(ticketId),
              ownerId: activeOwnerId,
              ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
              customerName: ticket.customerName || 'İsimsiz Müşteri',
              phone: ticket.phone,
              description: buildRepairCreditDescription(ticket.issue),
              totalAmount: fee,
              paidAmount: 0,
              dueDate: '',
              status: 'Açık',
              createdAt: now,
              updatedAt: now,
            }
          : null;

      if (autoCredit) {
        clearDeletedTombstone(autoCredit.id);
      }
      if (preparedPhotos.length > 0 && accountScope) {
        const nextPhotos = saveRepairPhotos(accountScope, ticket.id, preparedPhotos);
        repairPhotosRef.current = nextPhotos;
        setRepairPhotos(nextPhotos);
      }

      updateState((prev) => ({
        ...prev,
        repairs: [ticket, ...prev.repairs],
        credits: autoCredit
          ? [autoCredit, ...prev.credits.filter((c) => c.id !== autoCredit.id)]
          : prev.credits,
      }));

      let finalTicket = ticket;
      if (isCloudVerified && user) {
        let cloudPhotos = preparedPhotos;
        if (preparedPhotos.length > 0) {
          const uploaded = await uploadRepairPhotosToCloud(user.uid, ticketId, preparedPhotos);
          cloudPhotos = uploaded.urls;
        }
        finalTicket = { ...ticket, photos: cloudPhotos };
        if (cloudPhotos.length > 0 && accountScope) {
          const nextPhotos = saveRepairPhotos(accountScope, ticket.id, cloudPhotos);
          repairPhotosRef.current = nextPhotos;
          setRepairPhotos(nextPhotos);
        }
        updateState((prev) => ({
          ...prev,
          repairs: prev.repairs.map((r) => (r.id === ticketId ? finalTicket : r)),
        }));
        await createRepairInFirestore(finalTicket);
        if (autoCredit) {
          await createCreditInFirestore(autoCredit);
        }
      }

      showNotice(
        autoCredit
          ? preparedPhotos.length > 0
            ? 'Servis kaydı ve fotoğraflar buluta yedeklendi · Ücret Veresiyeye eklendi'
            : 'Servis kaydı oluşturuldu · Ücret Veresiye Defterine eklendi'
          : preparedPhotos.length > 0
            ? 'Servis kaydı ve fotoğraflar buluta yedeklendi'
            : 'Servis kaydı oluşturuldu'
      );
      return finalTicket;
    },
    [
      accountScope,
      activeOwnerId,
      cleanDealerId,
      clearDeletedTombstone,
      isCloudVerified,
      showNotice,
      updateState,
      user,
    ]
  );

  const updateRepair = useCallback(
    async (
      existing: RepairTicket,
      input: {
        customerName: string;
        phone: string;
        issue: string;
        fee: number;
        warrantyMonths: WarrantyMonths;
        photos: string[];
      }
    ) => {
      const now = new Date().toISOString();
      const fee = Math.max(0, Math.round(Number.isFinite(input.fee) ? input.fee : 0));
      const warrantyBaseIso = existing.deliveredAt || existing.createdAt || now;
      const warrantyEndsAt = calculateWarrantyEndDate(warrantyBaseIso, input.warrantyMonths);
      const isDelivered = existing.status === 'Teslim Edildi';

      const previousPhotos = resolveRepairPhotosForTicket(existing, repairPhotosRef.current);
      const rawPhotos = normalizeRepairPhotoList(input.photos);
      const preparedPhotos: string[] = [];
      for (const p of rawPhotos) {
        if (isInlineDataImageUrl(p)) {
          try {
            preparedPhotos.push(await compressRepairPhotoDataUrl(p));
          } catch {
            preparedPhotos.push(p);
          }
        } else {
          preparedPhotos.push(p);
        }
      }

      const updatedTicket: RepairTicket = {
        ...existing,
        customerName: input.customerName.trim(),
        phone: input.phone.trim(),
        issue: input.issue.trim(),
        estimatedPrice: fee,
        deposit: isDelivered ? fee : existing.deposit,
        warrantyMonths: input.warrantyMonths,
        warrantyEndsAt,
        photos: preparedPhotos,
        updatedAt: now,
      };

      if (accountScope) {
        const nextPhotos =
          preparedPhotos.length > 0
            ? saveRepairPhotos(accountScope, existing.id, preparedPhotos)
            : removeRepairPhotos(accountScope, existing.id);
        repairPhotosRef.current = nextPhotos;
        setRepairPhotos(nextPhotos);
      }

      const autoCreditId = getRepairAutoCreditId(existing.id);
      const autoCashId = getRepairAutoCashId(existing.id);
      const existingCredit = dataRef.current.credits.find((c) => c.id === autoCreditId);
      const existingCash = dataRef.current.cashEntries.find((e) => e.id === autoCashId);

      let creditToCreate: CreditRecord | null = null;
      let creditToUpdate: CreditRecord | null = null;
      let creditIdToDelete: string | null = null;

      let cashToCreate: CashEntry | null = null;
      let cashToUpdate: CashEntry | null = null;
      let cashIdToDelete: string | null = null;

      if (!isDelivered) {
        if (fee > 0) {
          if (existingCredit) {
            const clampedPaid = Math.min(existingCredit.paidAmount, fee);
            const nextCreditStatus: CreditStatus =
              clampedPaid >= fee ? 'Kapandı' : clampedPaid > 0 ? 'Kısmi' : 'Açık';
            creditToUpdate = {
              ...existingCredit,
              customerName: updatedTicket.customerName || 'İsimsiz Müşteri',
              phone: updatedTicket.phone,
              description: buildRepairCreditDescription(updatedTicket.issue),
              totalAmount: fee,
              paidAmount: clampedPaid,
              status: nextCreditStatus,
              updatedAt: now,
            };
          } else {
            clearDeletedTombstone(autoCreditId);
            creditToCreate = {
              id: autoCreditId,
              ownerId: activeOwnerId,
              ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
              customerName: updatedTicket.customerName || 'İsimsiz Müşteri',
              phone: updatedTicket.phone,
              description: buildRepairCreditDescription(updatedTicket.issue),
              totalAmount: fee,
              paidAmount: 0,
              dueDate: '',
              status: 'Açık',
              createdAt: now,
              updatedAt: now,
            };
          }
        } else if (existingCredit && existingCredit.paidAmount === 0) {
          creditIdToDelete = autoCreditId;
          recordDeletedTombstone(autoCreditId, now);
        }
      } else {
        // Already delivered: keep linked Kasa entry synchronized if fee/description changed
        const paidViaCredit = existingCredit?.paidAmount ?? 0;
        const cashAmount = Math.max(0, fee - (existingCredit ? Math.min(paidViaCredit, fee) : 0));
        if (cashAmount > 0) {
          if (existingCash) {
            cashToUpdate = {
              ...existingCash,
              amount: cashAmount,
              description: buildRepairCashDescription(
                updatedTicket.customerName,
                updatedTicket.issue
              ),
              updatedAt: now,
            };
          } else {
            clearDeletedTombstone(autoCashId);
            cashToCreate = {
              id: autoCashId,
              ownerId: activeOwnerId,
              ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
              type: 'Gelir',
              category: 'Teknik Servis',
              description: buildRepairCashDescription(
                updatedTicket.customerName,
                updatedTicket.issue
              ),
              amount: cashAmount,
              paymentMethod: 'Nakit',
              createdAt: existing.deliveredAt || now,
              updatedAt: now,
            };
          }
        } else if (existingCash) {
          cashIdToDelete = autoCashId;
          recordDeletedTombstone(autoCashId, now);
        }
      }

      updateState((prev) => {
        let nextCredits = prev.credits;
        if (creditToCreate) {
          nextCredits = [creditToCreate, ...nextCredits.filter((c) => c.id !== creditToCreate!.id)];
        } else if (creditToUpdate) {
          nextCredits = nextCredits.map((c) => (c.id === creditToUpdate!.id ? creditToUpdate! : c));
        } else if (creditIdToDelete) {
          nextCredits = nextCredits.filter((c) => c.id !== creditIdToDelete);
        }

        let nextCash = prev.cashEntries;
        if (cashToCreate) {
          nextCash = [cashToCreate, ...nextCash.filter((e) => e.id !== cashToCreate!.id)];
        } else if (cashToUpdate) {
          nextCash = nextCash.map((e) => (e.id === cashToUpdate!.id ? cashToUpdate! : e));
        } else if (cashIdToDelete) {
          nextCash = nextCash.filter((e) => e.id !== cashIdToDelete);
        }

        return {
          ...prev,
          repairs: prev.repairs.map((r) => (r.id === existing.id ? updatedTicket : r)),
          credits: nextCredits,
          cashEntries: nextCash,
        };
      });

      let finalUpdatedTicket = updatedTicket;
      if (isCloudVerified && user) {
        let cloudPhotos = preparedPhotos;
        if (preparedPhotos.some((p) => isInlineDataImageUrl(p))) {
          const uploaded = await uploadRepairPhotosToCloud(user.uid, existing.id, preparedPhotos);
          cloudPhotos = uploaded.urls;
        }
        finalUpdatedTicket = { ...updatedTicket, photos: cloudPhotos };
        if (accountScope) {
          const nextPhotos =
            cloudPhotos.length > 0
              ? saveRepairPhotos(accountScope, existing.id, cloudPhotos)
              : removeRepairPhotos(accountScope, existing.id);
          repairPhotosRef.current = nextPhotos;
          setRepairPhotos(nextPhotos);
        }
        updateState((prev) => ({
          ...prev,
          repairs: prev.repairs.map((r) => (r.id === existing.id ? finalUpdatedTicket : r)),
        }));

        await updateRepairInFirestore(finalUpdatedTicket);
        if (creditToCreate) await createCreditInFirestore(creditToCreate);
        if (creditToUpdate) await updateCreditInFirestore(creditToUpdate);
        if (creditIdToDelete) await deleteDocFromFirestore('credits', creditIdToDelete);
        if (cashToCreate) await createCashEntryInFirestore(cashToCreate);
        if (cashToUpdate) await updateCashEntryInFirestore(cashToUpdate);
        if (cashIdToDelete) await deleteDocFromFirestore('cash_entries', cashIdToDelete);

        const removedStorageUrls = getRemovedStoragePhotoUrls(previousPhotos, cloudPhotos);
        if (removedStorageUrls.length > 0) {
          void deleteRepairPhotosFromStorage(removedStorageUrls);
        }
      }

      showNotice(
        preparedPhotos.length > 0
          ? 'Servis kaydı ve fotoğraflar buluta yedeklendi'
          : 'Servis kaydı güncellendi'
      );
      return finalUpdatedTicket;
    },
    [
      accountScope,
      activeOwnerId,
      cleanDealerId,
      clearDeletedTombstone,
      isCloudVerified,
      recordDeletedTombstone,
      showNotice,
      updateState,
      user,
    ]
  );

  const deliverRepair = useCallback(
    async (ticket: RepairTicket, paymentMethod: PaymentMethod = 'Nakit') => {
      if (ticket.status === 'Teslim Edildi') return;
      const now = new Date().toISOString();
      const warrantyEndsAt = calculateWarrantyEndDate(now, ticket.warrantyMonths);
      const deliveredTicket: RepairTicket = {
        ...ticket,
        status: 'Teslim Edildi',
        deliveredAt: now,
        deposit: ticket.estimatedPrice,
        warrantyEndsAt,
        updatedAt: now,
      };

      const autoCreditId = getRepairAutoCreditId(ticket.id);
      const autoCashId = getRepairAutoCashId(ticket.id);
      const linkedCredit = dataRef.current.credits.find((c) => c.id === autoCreditId);

      const alreadyPaid = linkedCredit?.paidAmount ?? 0;
      const remainingToCollect = Math.max(0, ticket.estimatedPrice - alreadyPaid);

      let deleteLinkedCredit = false;
      let closeLinkedCredit: CreditRecord | null = null;
      if (linkedCredit) {
        if (alreadyPaid === 0) {
          deleteLinkedCredit = true;
          recordDeletedTombstone(autoCreditId, now);
        } else if (linkedCredit.status !== 'Kapandı') {
          closeLinkedCredit = {
            ...linkedCredit,
            paidAmount: linkedCredit.totalAmount,
            status: 'Kapandı',
            updatedAt: now,
          };
        }
      }

      const cashEntry: CashEntry | null =
        remainingToCollect > 0
          ? {
              id: autoCashId,
              ownerId: activeOwnerId,
              ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
              type: 'Gelir',
              category: 'Teknik Servis',
              description: buildRepairCashDescription(ticket.customerName, ticket.issue),
              amount: remainingToCollect,
              paymentMethod,
              createdAt: now,
              updatedAt: now,
            }
          : null;

      if (cashEntry) {
        clearDeletedTombstone(cashEntry.id);
      }

      updateState((prev) => {
        let nextCredits = prev.credits;
        if (deleteLinkedCredit) {
          nextCredits = nextCredits.filter((c) => c.id !== autoCreditId);
        } else if (closeLinkedCredit) {
          nextCredits = nextCredits.map((c) =>
            c.id === closeLinkedCredit!.id ? closeLinkedCredit! : c
          );
        }

        const nextCash = cashEntry
          ? [cashEntry, ...prev.cashEntries.filter((e) => e.id !== cashEntry.id)]
          : prev.cashEntries;

        return {
          ...prev,
          repairs: prev.repairs.map((r) => (r.id === ticket.id ? deliveredTicket : r)),
          credits: nextCredits,
          cashEntries: nextCash,
        };
      });

      if (isCloudVerified) {
        await updateRepairStatusInFirestore(
          ticket.id,
          'Teslim Edildi',
          now,
          ticket.estimatedPrice,
          warrantyEndsAt
        );
        if (deleteLinkedCredit) {
          await deleteDocFromFirestore('credits', autoCreditId);
        } else if (closeLinkedCredit) {
          await updateCreditPaymentInFirestore(
            closeLinkedCredit.id,
            closeLinkedCredit.paidAmount,
            closeLinkedCredit.status
          );
        }
        if (cashEntry) {
          await createCashEntryInFirestore(cashEntry);
        }
      }

      showNotice(
        remainingToCollect > 0
          ? 'Teslim edildi · Ücret Veresiyeden düşülüp Kasaya işlendi'
          : 'Cihaz teslim edildi olarak işaretlendi'
      );
    },
    [
      activeOwnerId,
      cleanDealerId,
      clearDeletedTombstone,
      isCloudVerified,
      recordDeletedTombstone,
      showNotice,
      updateState,
    ]
  );

  const updateRepairStatus = useCallback(
    async (
      ticket: RepairTicket,
      nextStatus: RepairStatus,
      options?: { recordBalanceToCash?: boolean; paymentMethod?: PaymentMethod }
    ) => {
      if (ticket.status === 'Teslim Edildi') return;
      if (nextStatus === 'Teslim Edildi') {
        await deliverRepair(ticket, options?.paymentMethod ?? 'Nakit');
        return;
      }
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
      if (options?.recordBalanceToCash) {
        const remaining = getRepairRemainingBalance(ticket);
        if (remaining > 0) {
          await addCashEntry({
            type: 'Gelir',
            category: 'Teknik Servis',
            description: buildRepairCashDescription(ticket.customerName, ticket.issue),
            amount: remaining,
            paymentMethod: options.paymentMethod ?? 'Nakit',
          });
        }
      }
      showNotice(`Servis durumu "${nextStatus}" olarak güncellendi`);
    },
    [addCashEntry, deliverRepair, isCloudVerified, showNotice, updateState]
  );

  const deleteRepair = useCallback(
    async (id: string) => {
      const now = new Date().toISOString();
      const target = dataRef.current.repairs.find((r) => r.id === id);
      const photosToDelete = resolveRepairPhotosForTicket(target, repairPhotosRef.current);
      const autoCreditId = getRepairAutoCreditId(id);
      const linkedCredit = dataRef.current.credits.find((c) => c.id === autoCreditId);
      const shouldDeleteAutoCredit =
        target?.status !== 'Teslim Edildi' && linkedCredit && linkedCredit.paidAmount === 0;

      if (accountScope) {
        const nextPhotos = removeRepairPhotos(accountScope, id);
        repairPhotosRef.current = nextPhotos;
        setRepairPhotos(nextPhotos);
      }
      recordDeletedTombstone(id, now);
      if (shouldDeleteAutoCredit) {
        recordDeletedTombstone(autoCreditId, now);
      }

      updateState((prev) => ({
        ...prev,
        repairs: prev.repairs.filter((r) => r.id !== id),
        credits: shouldDeleteAutoCredit
          ? prev.credits.filter((c) => c.id !== autoCreditId)
          : prev.credits,
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('repairs', id);
        if (photosToDelete.length > 0) {
          void deleteRepairPhotosFromStorage(photosToDelete);
        }
        if (shouldDeleteAutoCredit) {
          await deleteDocFromFirestore('credits', autoCreditId);
        }
      }
      showNotice(
        photosToDelete.length > 0 ? 'Servis kaydı ve fotoğrafları silindi' : 'Servis kaydı silindi'
      );
    },
    [accountScope, isCloudVerified, recordDeletedTombstone, showNotice, updateState]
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
        ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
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
    [accountScope, activeOwnerId, cleanDealerId, isCloudVerified, showNotice, updateState]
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
      recordDeletedTombstone(id);
      updateState((prev) => ({
        ...prev,
        accessories: prev.accessories.filter((a) => a.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('accessories', id);
      }
      showNotice('Aksesuar silindi');
    },
    [accountScope, isCloudVerified, recordDeletedTombstone, showNotice, updateState]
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
        ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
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
    [activeOwnerId, cleanDealerId, isCloudVerified, showNotice, updateState]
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
      recordDeletedTombstone(id);
      updateState((prev) => ({
        ...prev,
        devices: prev.devices.filter((d) => d.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('devices', id);
      }
      showNotice('Cihaz silindi');
    },
    [isCloudVerified, recordDeletedTombstone, showNotice, updateState]
  );

  // --- Legacy Shared Device Pool Helpers ---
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
      showNotice('Kayıt eklendi');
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
      showNotice(`Kayıt "${nextStatus}" oldu`);
    },
    [isCloudVerified, showNotice, updateState]
  );

  const deleteSharedDevice = useCallback(
    async (id: string) => {
      recordDeletedTombstone(id);
      updateState((prev) => ({
        ...prev,
        sharedDevices: prev.sharedDevices.filter((s) => s.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('shared_devices', id);
      }
      showNotice('Kayıt silindi');
    },
    [isCloudVerified, recordDeletedTombstone, showNotice, updateState]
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
        ...(cleanDealerId ? { dealerId: cleanDealerId } : {}),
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
    [activeOwnerId, cleanDealerId, isCloudVerified, showNotice, updateState]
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
      recordDeletedTombstone(id);
      updateState((prev) => ({
        ...prev,
        credits: prev.credits.filter((c) => c.id !== id),
      }));
      if (isCloudVerified) {
        await deleteDocFromFirestore('credits', id);
      }
      showNotice('Veresiye kaydı silindi');
    },
    [isCloudVerified, recordDeletedTombstone, showNotice, updateState]
  );

  const isLiveSynced = isCloudVerified || isServerVaultSynced;

  return {
    user,
    authReady,
    isCloudVerified,
    isLiveSynced,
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
    updateRepair,
    deliverRepair,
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
    updateCashEntry,
    deleteCashEntry,
  };
}
