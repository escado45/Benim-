import { useCallback, useEffect, useState } from 'react';
import { Lock, ShieldAlert, WifiOff } from 'lucide-react';
import {
  AppEntryAuthGate,
  type AppLockdownState,
} from './components/AppEntryAuthGate';
import { AppHeader } from './components/AppHeader';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeDashboard } from './components/HomeDashboard';
import { PasswordChangeModal } from './components/PasswordChangeModal';
import { AksesuarView } from './components/modules/AksesuarView';
import { CihazlarView } from './components/modules/CihazlarView';
import { KasaView } from './components/modules/KasaView';
import { TeknikServisView } from './components/modules/TeknikServisView';
import { VeresiyeView } from './components/modules/VeresiyeView';
import { AdminControlView } from './components/modules/dealer/AdminControlView';
import { OrtakCihazHavuzuView } from './components/modules/pool/OrtakCihazHavuzuView';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useShopData } from './hooks/useShopData';
import {
  DealerApiError,
  checkDealerSession,
  checkinDevice,
  clearLocalWipeTombstone,
  executeClientRemoteWipe,
  fetchNetworkStatus,
  getOrCreateDeviceId,
  isLocalWipeTombstoneActive,
} from './services/dealerNetworkApi';
import {
  checkCentralDeviceRevoked,
  getDealerProfileByUid,
  getOrInitSuperAdminProfile,
  markDealerAndDeviceOffline,
  markDealerPasswordChanged,
  markSuperAdminPasswordChanged,
  recordDealerActivity,
  touchCentralDeviceHeartbeat,
} from './services/firebaseDealerService';
import { auth, signOutUser } from './firebase';
import { canDealerAccessSystem } from './utils/dealerDirectory';
import { isSuperAdminEmail } from './utils/secretAdminGesture';
import type {
  DealerSessionProfile,
  DeviceRestrictionPolicy,
  DeviceSecurityDirective,
  NetworkStatusSummary,
} from './types/dealerNetwork';
import type { ModuleKey } from './types/shop';

const DEFAULT_NETWORK_STATUS: NetworkStatusSummary = {
  adminConfigured: false,
  adminEmailConfigured: false,
  adminUsesEnv: false,
  globalLock: false,
  globalLockMessage: '',
  dealerCount: 0,
  maxDealers: 25,
  deviceCount: 0,
  onlineDeviceCount: 0,
  deviceBanned: false,
  deviceStatus: 'active',
  deviceRestriction: null,
};

function CaddeGsmShell() {
  const [activeModule, setActiveModule] = useState<ModuleKey>('home');
  const isOnline = useOnlineStatus();

  const [sessionRole, setSessionRole] = useState<'admin' | 'dealer' | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [adminUid, setAdminUid] = useState<string | null>(null);
  const [mustChangeAdminPassword, setMustChangeAdminPassword] = useState(false);

  const [dealerToken, setDealerToken] = useState<string | null>(null);
  const [dealerProfile, setDealerProfile] = useState<DealerSessionProfile | null>(null);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [sessionHydrated, setSessionHydrated] = useState(false);

  const [networkStatus, setNetworkStatus] = useState<NetworkStatusSummary>(DEFAULT_NETWORK_STATUS);
  const [isStatusLoading, setIsStatusLoading] = useState(true);
  const [lockdownState, setLockdownState] = useState<AppLockdownState | null>(() =>
    isLocalWipeTombstoneActive()
      ? {
          type: 'wiped',
          message:
            'Bu cihazın APK erişimi yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.',
        }
      : null
  );
  const [activeRestriction, setActiveRestriction] = useState<DeviceRestrictionPolicy | null>(null);
  const [restrictionAlert, setRestrictionAlert] = useState<string | null>(null);

  const activeSyncEmail =
    sessionRole === 'admin'
      ? adminEmail
      : sessionRole === 'dealer'
        ? dealerProfile?.email ?? null
        : null;

  const activeSessionToken =
    sessionRole === 'admin'
      ? adminToken
      : sessionRole === 'dealer'
        ? dealerToken
        : null;

  const activeDealerId =
    sessionRole === 'dealer' ? dealerProfile?.dealerId ?? null : sessionRole === 'admin' ? 'SUPER-ADMIN' : null;

  const shop = useShopData(activeSyncEmail, activeSessionToken, activeDealerId);

  const handleSecurityEnforced = useCallback(
    async (type: 'wiped' | 'banned' | 'locked' | 'kicked', message: string) => {
      setSessionRole(null);
      setAdminToken(null);
      setAdminEmail(null);
      setAdminUid(null);
      setMustChangeAdminPassword(false);
      setDealerToken(null);
      setDealerProfile(null);
      setShowPasswordModal(false);
      setActiveRestriction(null);
      setActiveModule('home');
      try {
        await signOutUser();
      } catch {
        // Ignore sign-out errors
      }
      if (type === 'wiped') {
        await executeClientRemoteWipe(message);
        setNetworkStatus((prev) => ({
          ...prev,
          deviceBanned: true,
          deviceStatus: 'wiped',
          deviceReason: message,
        }));
      } else if (type === 'banned') {
        setNetworkStatus((prev) => ({
          ...prev,
          deviceBanned: true,
          deviceStatus: 'banned',
          deviceReason: message,
        }));
      }
      setLockdownState({ type, message });
    },
    []
  );

  // Restore persisted Firebase Auth session on reload (Super Admin or Active Dealer)
  useEffect(() => {
    if (!shop.authReady || sessionHydrated) return;
    let cancelled = false;

    const hydrate = async () => {
      const fbUser = shop.user;
      if (!fbUser || !fbUser.email) {
        if (!cancelled) setSessionHydrated(true);
        return;
      }
      const cleanEmail = fbUser.email.trim().toLowerCase();
      try {
        if (isSuperAdminEmail(cleanEmail)) {
          const isPassword = fbUser.providerData.some((p) => p.providerId === 'password');
          const profile = await getOrInitSuperAdminProfile(
            fbUser.uid,
            cleanEmail,
            isPassword ? 'password' : 'google.com'
          );
          if (cancelled) return;
          setAdminEmail(cleanEmail);
          setAdminUid(fbUser.uid);
          setMustChangeAdminPassword(isPassword && !profile.passwordChanged);
          setSessionRole('admin');
        } else {
          const dealer = await getDealerProfileByUid(fbUser.uid);
          const access = canDealerAccessSystem(dealer);
          if (cancelled) return;
          if (!access.allowed || !dealer) {
            await signOutUser().catch(() => undefined);
          } else {
            const devCheck = await checkCentralDeviceRevoked(fbUser.uid, getOrCreateDeviceId());
            if (cancelled) return;
            if (devCheck.revoked) {
              await handleSecurityEnforced(
                'banned',
                devCheck.reason || 'Bu cihazın erişimi baş yönetici tarafından iptal edilmiştir.'
              );
            } else {
              setDealerProfile({
                id: dealer.uid,
                uid: dealer.uid,
                dealerId: dealer.dealerId,
                dealerName: dealer.dealerName,
                city: dealer.city,
                email: dealer.email,
                phone: dealer.phone,
                username: dealer.username,
                status: 'active',
                canSharePool: dealer.canSharePool,
                mustChangePassword: dealer.mustChangePassword,
                authSource: 'firebase',
              });
              setSessionRole('dealer');
            }
          }
        }
      } catch {
        // Leave user at login screen if verification fails
      } finally {
        if (!cancelled) setSessionHydrated(true);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [handleSecurityEnforced, sessionHydrated, shop.authReady, shop.user]);

  const applyDirective = useCallback(
    async (directive: DeviceSecurityDirective, currentRole: 'admin' | 'dealer' | null) => {
      if (currentRole === 'admin') {
        setActiveRestriction(null);
        return;
      }

      if (directive.status === 'wiped' || directive.wipeRequested) {
        await handleSecurityEnforced(
          'wiped',
          directive.reason ||
            'Bu APK yönetici tarafından uzaktan imha edildi, yerel veriler silindi ve kalıcı olarak engellendi.'
        );
        return;
      }

      if (directive.status === 'banned') {
        await handleSecurityEnforced(
          'banned',
          directive.reason ||
            'Bu cihaz yönetici tarafından kalıcı olarak banlandı. Uygulamaya giriş engellendi.'
        );
        return;
      }

      if (isLocalWipeTombstoneActive()) {
        clearLocalWipeTombstone();
        setLockdownState((prev) =>
          prev?.type === 'wiped' || prev?.type === 'banned' ? null : prev
        );
      }

      if (directive.globalLock && currentRole === 'dealer') {
        await handleSecurityEnforced(
          'locked',
          directive.globalLockMessage || 'Sistem yönetici tarafından kilitlenmiştir.'
        );
        return;
      }

      if (directive.forceLogout && currentRole === 'dealer') {
        await handleSecurityEnforced(
          'kicked',
          directive.reason || 'Oturumunuz yönetici tarafından sonlandırıldı.'
        );
        return;
      }

      if (directive.status === 'restricted' && directive.restriction) {
        setActiveRestriction(directive.restriction);
      } else {
        setActiveRestriction(null);
      }
    },
    [handleSecurityEnforced]
  );

  const loadStatus = useCallback(async () => {
    try {
      const st = await fetchNetworkStatus();
      setNetworkStatus(st);
      if (sessionRole !== 'admin') {
        if (st.deviceStatus === 'wiped') {
          await handleSecurityEnforced(
            'wiped',
            st.deviceReason ||
              'Bu cihazın APK erişimi yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.'
          );
        } else if (st.deviceStatus === 'banned' || st.deviceBanned) {
          await handleSecurityEnforced(
            'banned',
            st.deviceReason || 'Bu cihaz yönetici tarafından banlandı.'
          );
        } else {
          if (isLocalWipeTombstoneActive()) {
            clearLocalWipeTombstone();
            setLockdownState((prev) =>
              prev?.type === 'wiped' || prev?.type === 'banned' ? null : prev
            );
          }
          setActiveRestriction(
            st.deviceStatus === 'restricted' ? st.deviceRestriction ?? null : null
          );
        }
      }
    } catch {
      // Keep last known status when offline
    } finally {
      setIsStatusLoading(false);
    }
  }, [handleSecurityEnforced, sessionRole]);

  const performAutoCheckin = useCallback(async () => {
    const activeToken =
      sessionRole === 'admin' ? adminToken : sessionRole === 'dealer' ? dealerToken : null;
    try {
      const res = await checkinDevice(activeToken, activeSyncEmail);
      if (res?.directive) {
        await applyDirective(res.directive, sessionRole);
      }
    } catch {
      // Offline or unreachable
    }
  }, [activeSyncEmail, adminToken, applyDirective, dealerToken, sessionRole]);

  useEffect(() => {
    void loadStatus();
    void performAutoCheckin();
  }, [loadStatus, performAutoCheckin]);

  // Live security heartbeat: verifies centralized Firestore dealer status + device revocation + Express directives
  useEffect(() => {
    const tick = async () => {
      await performAutoCheckin();

      const isBrowserOnline =
        typeof navigator === 'undefined' || navigator.onLine !== false;

      // Centralized Firestore active dealer & device check (works across ALL phones in Turkey!)
      if (sessionRole === 'dealer' && dealerProfile?.uid && auth.currentUser && isBrowserOnline) {
        const rawDeviceId = getOrCreateDeviceId();
        try {
          const freshDealer = await getDealerProfileByUid(dealerProfile.uid);
          const check = canDealerAccessSystem(freshDealer);
          if (!check.allowed) {
            await handleSecurityEnforced(
              'locked',
              check.reason || 'Bayi hesabınız yönetici tarafından donduruldu.'
            );
            return;
          }
          const devRevoked = await checkCentralDeviceRevoked(dealerProfile.uid, rawDeviceId);
          if (devRevoked.revoked) {
            await handleSecurityEnforced(
              'banned',
              devRevoked.reason || 'Bu cihazın erişimi baş yönetici tarafından iptal edildi.'
            );
            return;
          }
          if (freshDealer) {
            setDealerProfile((prev) =>
              prev
                ? {
                    ...prev,
                    dealerName: freshDealer.dealerName,
                    city: freshDealer.city,
                    phone: freshDealer.phone,
                    username: freshDealer.username,
                    canSharePool: freshDealer.canSharePool,
                  }
                : prev
            );
          }
          await Promise.all([
            recordDealerActivity(dealerProfile.uid),
            touchCentralDeviceHeartbeat(dealerProfile.uid, rawDeviceId),
          ]);
        } catch {
          // Offline — will re-check when connection returns
        }
      } else if (sessionRole === 'admin' && adminUid && auth.currentUser && isBrowserOnline) {
        await touchCentralDeviceHeartbeat(adminUid, getOrCreateDeviceId());
      }

      if (sessionRole === 'dealer' && dealerToken) {
        try {
          const res = await checkDealerSession(dealerToken);
          setDealerProfile((prev) => ({ ...(prev ?? res.dealer), ...res.dealer }));
          if (res.deviceStatus === 'restricted') {
            setActiveRestriction(res.restriction ?? null);
          } else {
            setActiveRestriction(null);
          }
        } catch (err) {
          if (err instanceof DealerApiError) {
            if (err.code === 'REMOTE_WIPED') {
              await handleSecurityEnforced('wiped', err.message);
              return;
            }
            if (err.code === 'DEVICE_BANNED') {
              await handleSecurityEnforced('banned', err.message);
              return;
            }
            if (err.code === 'DEALER_LOCKED' || err.code === 'GLOBAL_LOCKED') {
              await handleSecurityEnforced('locked', err.message);
              return;
            }
            if (err.code === 'SESSION_REVOKED' || err.status === 401) {
              await handleSecurityEnforced(
                'kicked',
                err.message || 'Oturumunuz yönetici tarafından sonlandırıldı.'
              );
            }
          }
        }
      }
    };

    if (sessionRole === 'dealer' || sessionRole === 'admin') {
      void tick();
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void tick();
    }, 25_000);

    const onTrigger = () => {
      if (document.visibilityState === 'hidden') return;
      void tick();
      void loadStatus();
    };
    window.addEventListener('focus', onTrigger);
    window.addEventListener('online', onTrigger);
    document.addEventListener('visibilitychange', onTrigger);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onTrigger);
      window.removeEventListener('online', onTrigger);
      document.removeEventListener('visibilitychange', onTrigger);
    };
  }, [
    adminUid,
    dealerProfile?.uid,
    dealerToken,
    handleSecurityEnforced,
    loadStatus,
    performAutoCheckin,
    sessionRole,
  ]);

  useEffect(() => {
    if (
      sessionRole === 'dealer' &&
      activeRestriction?.blockedModules?.includes(activeModule)
    ) {
      setActiveModule('home');
      setRestrictionAlert('Bu modüle erişiminiz yönetici tarafından kısıtlandı.');
      window.setTimeout(() => setRestrictionAlert(null), 4000);
    }
  }, [activeModule, activeRestriction, sessionRole]);

  const isReadOnlyRestricted =
    sessionRole === 'dealer' && Boolean(activeRestriction?.readOnly);

  const guardWrite = useCallback(
    <TArgs extends unknown[], TResult>(
      fn: (...args: TArgs) => Promise<TResult>
    ): ((...args: TArgs) => Promise<TResult>) => {
      return async (...args: TArgs) => {
        if (isReadOnlyRestricted) {
          setRestrictionAlert(
            activeRestriction?.reason ||
              'Cihazınız yönetici tarafından salt okunur moda kısıtlandı. İşlem yapılamaz.'
          );
          window.setTimeout(() => setRestrictionAlert(null), 4000);
          return undefined as TResult;
        }
        return fn(...args);
      };
    },
    [activeRestriction?.reason, isReadOnlyRestricted]
  );

  const handleLogoutSession = useCallback(() => {
    const outgoingUid = sessionRole === 'dealer' ? dealerProfile?.uid : adminUid;
    const wasDealer = sessionRole === 'dealer';
    const rawDevId = getOrCreateDeviceId();

    setSessionRole(null);
    setAdminToken(null);
    setAdminEmail(null);
    setAdminUid(null);
    setMustChangeAdminPassword(false);
    setDealerToken(null);
    setDealerProfile(null);
    setShowPasswordModal(false);
    setActiveRestriction(null);
    setActiveModule('home');

    const finalizeSignOut = async () => {
      if (outgoingUid) {
        await Promise.race([
          markDealerAndDeviceOffline(outgoingUid, rawDevId, wasDealer),
          new Promise((resolve) => window.setTimeout(resolve, 1200)),
        ]).catch(() => undefined);
      }
      await signOutUser().catch(() => undefined);
      void loadStatus();
    };
    void finalizeSignOut();
  }, [adminUid, dealerProfile?.uid, loadStatus, sessionRole]);

  // --- App-Launch Clean Bayi Gate (with invisible 9-tap Super Admin entry) ---
  if (!sessionRole) {
    return (
      <AppEntryAuthGate
        networkStatus={networkStatus}
        isStatusLoading={isStatusLoading && !sessionHydrated}
        googleUser={shop.user}
        lockdownState={lockdownState}
        onClearLockdown={() => setLockdownState(null)}
        onGoogleSignIn={(expectedEmail) => shop.handleGoogleSignIn(expectedEmail)}
        onAdminAuthenticated={(token, verifiedAdminEmail, opts) => {
          clearLocalWipeTombstone();
          setAdminToken(token);
          setAdminEmail(verifiedAdminEmail);
          setAdminUid(opts?.uid ?? auth.currentUser?.uid ?? null);
          setMustChangeAdminPassword(Boolean(opts?.requirePasswordChange));
          setDealerToken(null);
          setDealerProfile(null);
          setActiveRestriction(null);
          setLockdownState(null);
          setSessionRole('admin');
          setActiveModule('home');
          void loadStatus();
        }}
        onDealerAuthenticated={(token, profile) => {
          setDealerToken(token);
          setDealerProfile(profile);
          setAdminToken(null);
          setAdminEmail(null);
          setAdminUid(null);
          setMustChangeAdminPassword(false);
          setLockdownState(null);
          setSessionRole('dealer');
          setActiveModule('home');
          if (profile.mustChangePassword) {
            setShowPasswordModal(true);
          }
        }}
        onSecurityEnforced={handleSecurityEnforced}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-[#0F172A] flex flex-col pb-[env(safe-area-inset-bottom)]">
      <AppHeader
        activeModule={activeModule}
        isSyncing={shop.isSyncing}
        onNavigateHome={() => setActiveModule('home')}
        onRefresh={() => {
          void shop.refreshData();
          void loadStatus();
          void performAutoCheckin();
        }}
      />

      {sessionRole === 'dealer' && activeRestriction && (
        <div role="alert" className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-3">
          <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950">
            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-extrabold">
                Cihaz Yönetici Tarafından Kısıtlandı
                {activeRestriction.readOnly ? ' (Salt Okunur Mod)' : ''}
              </div>
              <p className="mt-0.5 text-amber-900">{activeRestriction.reason}</p>
            </div>
          </div>
        </div>
      )}

      {shop.syncStatus === 'email-mismatch' && shop.mismatchedGoogleEmail && (
        <div role="alert" className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-3">
          <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-extrabold">Hesap Eşleşmiyor — Bulut Eşitlemesi Durduruldu</div>
                <p className="mt-0.5 text-amber-900">
                  Açık Firebase hesabı (<strong>{shop.mismatchedGoogleEmail}</strong>) ile giriş yapılan hesap (
                  <strong>{shop.boundEmail}</strong>) farklı. Verilerin karışmaması için eşitleme engellendi.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {(shop.errorBanner || restrictionAlert) && (
        <div role="alert" className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-3">
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700">
            {restrictionAlert || shop.errorBanner}
          </div>
        </div>
      )}

      <div className="flex-1">
        {activeModule === 'home' && (
          <HomeDashboard
            onSelectModule={(mod) => {
              if (sessionRole === 'dealer' && activeRestriction?.blockedModules?.includes(mod)) {
                setRestrictionAlert('Bu modüle erişiminiz yönetici tarafından kısıtlandı.');
                window.setTimeout(() => setRestrictionAlert(null), 4000);
                return;
              }
              setActiveModule(mod);
            }}
            sessionRole={sessionRole}
            boundEmail={shop.boundEmail}
            syncStatus={shop.syncStatus}
            mismatchedGoogleEmail={shop.mismatchedGoogleEmail}
            dealerProfile={dealerProfile}
            deviceCount={networkStatus.deviceCount}
            onlineDeviceCount={networkStatus.onlineDeviceCount}
            activeRestriction={activeRestriction}
            user={shop.user}
            isCloudVerified={shop.isCloudVerified}
            isLiveSynced={shop.isLiveSynced}
            lastSyncedAt={shop.lastSyncedAt}
            onGoogleSignIn={() => void shop.handleGoogleSignIn(shop.boundEmail)}
            onSignOutGoogle={() => void shop.handleSignOut()}
            onExportBackup={shop.exportAccountBackup}
            onImportBackup={shop.importAccountBackup}
            onOpenPasswordChange={() => setShowPasswordModal(true)}
            onLogoutSession={handleLogoutSession}
          />
        )}

        {activeModule === 'admin-panel' && sessionRole === 'admin' && (
          <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-14">
            <AdminControlView
              networkStatus={networkStatus}
              initialToken={adminToken}
              adminUid={adminUid || auth.currentUser?.uid || ''}
              adminEmail={adminEmail || auth.currentUser?.email || ''}
              lastCloudSyncedAt={shop.lastSyncedAt}
              cloudSyncError={shop.errorBanner}
              onExportAdminBackup={shop.exportAccountBackup}
              onImportAdminBackup={shop.importAccountBackup}
              onBack={() => {
                setActiveModule('home');
                void loadStatus();
              }}
              onDataChanged={() => void loadStatus()}
              onSessionExpired={handleLogoutSession}
            />
          </main>
        )}

        {activeModule === 'teknik-servis' && (
          <TeknikServisView
            repairs={shop.data.repairs}
            repairPhotos={shop.repairPhotos}
            onAddRepair={guardWrite(shop.addRepair)}
            onUpdateRepair={guardWrite(shop.updateRepair)}
            onDeliverRepair={guardWrite(shop.deliverRepair)}
            onDeleteRepair={guardWrite(shop.deleteRepair)}
          />
        )}

        {activeModule === 'aksesuar' && (
          <AksesuarView
            accessories={shop.data.accessories}
            accessoryPhotos={shop.accessoryPhotos}
            onAddAccessory={guardWrite(shop.addAccessory)}
            onSellAccessory={guardWrite(shop.sellAccessory)}
            onAdjustStock={guardWrite(shop.adjustAccessoryStock)}
            onDeleteAccessory={guardWrite(shop.deleteAccessory)}
          />
        )}

        {activeModule === 'cihazlar' && (
          <CihazlarView
            devices={shop.data.devices}
            onAddDevice={guardWrite(shop.addDevice)}
            onUpdateStatus={guardWrite(shop.updateDeviceStatus)}
            onDeleteDevice={guardWrite(shop.deleteDevice)}
          />
        )}

        {activeModule === 'ortak-havuz' && (
          <OrtakCihazHavuzuView
            currentUid={
              sessionRole === 'admin'
                ? adminUid || auth.currentUser?.uid || ''
                : dealerProfile?.uid || auth.currentUser?.uid || ''
            }
            adminEmail={adminEmail || auth.currentUser?.email || ''}
            isSuperAdmin={sessionRole === 'admin'}
            isActiveDealer={sessionRole === 'dealer' && dealerProfile?.status === 'active'}
            canSharePool={sessionRole === 'admin' || dealerProfile?.canSharePool !== false}
            dealerName={dealerProfile?.dealerName}
            dealerPhone={dealerProfile?.phone}
            dealerCity={dealerProfile?.city}
            dealerId={dealerProfile?.dealerId}
            isReadOnlyRestricted={isReadOnlyRestricted}
          />
        )}

        {activeModule === 'veresiye' && (
          <VeresiyeView
            credits={shop.data.credits}
            onAddCredit={guardWrite(shop.addCredit)}
            onCollectPayment={guardWrite(shop.collectCreditPayment)}
            onDeleteCredit={guardWrite(shop.deleteCredit)}
          />
        )}

        {activeModule === 'kasa' && (
          <KasaView
            entries={shop.data.cashEntries}
            onAddEntry={guardWrite(shop.addCashEntry)}
            onUpdateEntry={guardWrite(shop.updateCashEntry)}
            onDeleteEntry={guardWrite(shop.deleteCashEntry)}
            onRefresh={shop.refreshData}
            isRefreshing={shop.isSyncing}
          />
        )}
      </div>

      {/* Mandatory First-Login Super Admin Password Change Modal */}
      <PasswordChangeModal
        isOpen={sessionRole === 'admin' && mustChangeAdminPassword}
        forced
        title="İlk Giriş Şifre Değişikliği Zorunlu"
        subtitle="Baş yönetici hesabınızın güvenliği için ilk giriş şifrenizi şimdi yeni bir şifre ile değiştirin."
        requireCurrentPassword
        onSuccess={async () => {
          const uid = adminUid || auth.currentUser?.uid;
          const email = adminEmail || auth.currentUser?.email || '';
          if (uid) {
            await markSuperAdminPasswordChanged(uid, email);
          }
          setMustChangeAdminPassword(false);
        }}
      />

      {/* Dealer & Admin Voluntary / First-Login Password Change Modal */}
      <PasswordChangeModal
        isOpen={showPasswordModal && !(sessionRole === 'admin' && mustChangeAdminPassword)}
        forced={false}
        title="Hesap Şifresini Değiştir"
        subtitle={
          dealerProfile?.mustChangePassword
            ? 'Yönetici tarafından verilen geçici şifrenizi kendi kişisel şifrenizle güncelleyin.'
            : 'Firebase hesabınızın giriş şifresini güvenli bir şekilde güncelleyin.'
        }
        requireCurrentPassword
        onSuccess={async (nextPassword) => {
          if (sessionRole === 'dealer' && dealerProfile?.uid) {
            await markDealerPasswordChanged(
              dealerProfile.uid,
              nextPassword,
              dealerProfile.email
            );
            setDealerProfile((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
          }
          setShowPasswordModal(false);
        }}
        onClose={() => setShowPasswordModal(false)}
      />

      {shop.statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold shadow-lg whitespace-nowrap"
        >
          {shop.statusMessage}
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-xl bg-amber-600 text-white px-3.5 py-2 text-xs font-semibold shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5" />
          Çevrimdışı Mod — Verileriniz güvenle saklanıyor
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CaddeGsmShell />
    </ErrorBoundary>
  );
}
