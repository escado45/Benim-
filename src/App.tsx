import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, WifiOff } from 'lucide-react';
import {
  AppEntryAuthGate,
  type AppLockdownState,
} from './components/AppEntryAuthGate';
import { AppHeader } from './components/AppHeader';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeDashboard } from './components/HomeDashboard';
import { AksesuarView } from './components/modules/AksesuarView';
import { CihazlarView } from './components/modules/CihazlarView';
import { KasaView } from './components/modules/KasaView';
import { OrtakHavuzView } from './components/modules/OrtakHavuzView';
import { TeknikServisView } from './components/modules/TeknikServisView';
import { VeresiyeView } from './components/modules/VeresiyeView';
import { AdminControlView } from './components/modules/dealer/AdminControlView';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useShopData } from './hooks/useShopData';
import {
  DealerApiError,
  checkDealerSession,
  executeClientRemoteWipe,
  fetchNetworkStatus,
  resetGatewayBackendDetection,
} from './services/dealerNetworkApi';
import { signOutUser } from './firebase';
import type {
  DealerSessionProfile,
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
  deviceBanned: false,
};

function CaddeGsmShell() {
  const [activeModule, setActiveModule] = useState<ModuleKey>('home');
  const isOnline = useOnlineStatus();

  // App-wide authentication tokens & bound emails kept strictly in React memory (never localStorage/sessionStorage)
  const [sessionRole, setSessionRole] = useState<'admin' | 'dealer' | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [dealerToken, setDealerToken] = useState<string | null>(null);
  const [dealerProfile, setDealerProfile] = useState<DealerSessionProfile | null>(null);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatusSummary>(DEFAULT_NETWORK_STATUS);
  const [isStatusLoading, setIsStatusLoading] = useState(true);
  const [lockdownState, setLockdownState] = useState<AppLockdownState | null>(null);

  // Strict per-account sync target: Admin -> Admin's own Gmail, Dealer -> Dealer's own Gmail
  const activeSyncEmail =
    sessionRole === 'admin'
      ? adminEmail
      : sessionRole === 'dealer'
        ? dealerProfile?.email ?? null
        : null;

  const shop = useShopData(activeSyncEmail);

  const loadStatus = useCallback(async () => {
    try {
      const st = await fetchNetworkStatus();
      setNetworkStatus(st);
      if (st.deviceBanned) {
        setSessionRole(null);
        setAdminToken(null);
        setAdminEmail(null);
        setDealerToken(null);
        setDealerProfile(null);
        await executeClientRemoteWipe();
        try {
          await signOutUser();
        } catch {
          // Ignore auth sign-out errors
        }
        setLockdownState({
          type: 'wiped',
          message:
            'Bu cihazın APK erişimi yönetici tarafından uzaktan imha edildi ve kalıcı olarak engellendi.',
        });
      }
    } catch {
      // Keep last known status when offline
    } finally {
      setIsStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSecurityEnforced = useCallback(
    async (type: 'wiped' | 'locked' | 'kicked', message: string) => {
      setSessionRole(null);
      setAdminToken(null);
      setAdminEmail(null);
      setDealerToken(null);
      setDealerProfile(null);
      setActiveModule('home');
      try {
        await signOutUser();
      } catch {
        // Ignore sign-out errors
      }
      if (type === 'wiped') {
        await executeClientRemoteWipe();
        setNetworkStatus((prev) => ({ ...prev, deviceBanned: true }));
      }
      setLockdownState({ type, message });
    },
    []
  );

  // App-wide live security guard for active dealers across ALL modules
  useEffect(() => {
    if (sessionRole !== 'dealer' || !dealerToken) return;

    const verifyActiveDealer = async () => {
      try {
        const res = await checkDealerSession(dealerToken);
        setDealerProfile(res.dealer);
      } catch (err) {
        if (err instanceof DealerApiError) {
          if (err.code === 'REMOTE_WIPED') {
            await handleSecurityEnforced('wiped', err.message);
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
    };

    const interval = window.setInterval(() => {
      void verifyActiveDealer();
    }, 8000);

    const onFocusOrOnline = () => {
      void verifyActiveDealer();
    };
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
    };
  }, [dealerToken, handleSecurityEnforced, sessionRole]);

  const handleLogoutSession = useCallback(() => {
    setSessionRole(null);
    setAdminToken(null);
    setAdminEmail(null);
    setDealerToken(null);
    setDealerProfile(null);
    setActiveModule('home');
    // Sign out Firebase Google Auth on logout so the next user on this device never inherits a previous Gmail session
    void signOutUser().catch(() => undefined);
    void loadStatus();
  }, [loadStatus]);

  // --- App-Launch 2-Tab Entry Gate (Yönetici Girişi & Bayi Girişi) ---
  if (!sessionRole) {
    return (
      <AppEntryAuthGate
        networkStatus={networkStatus}
        isStatusLoading={isStatusLoading}
        googleUser={shop.user}
        isCloudVerified={shop.isCloudVerified}
        lockdownState={lockdownState}
        onClearLockdown={() => setLockdownState(null)}
        onGoogleSignIn={(expectedEmail) => shop.handleGoogleSignIn(expectedEmail)}
        onAdminAuthenticated={(token, verifiedAdminEmail) => {
          setAdminToken(token);
          setAdminEmail(verifiedAdminEmail);
          setDealerToken(null);
          setDealerProfile(null);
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
          setLockdownState(null);
          setSessionRole('dealer');
          setActiveModule('home');
        }}
        onSecurityEnforced={handleSecurityEnforced}
        onGatewayChanged={() => {
          resetGatewayBackendDetection();
          setIsStatusLoading(true);
          void loadStatus();
        }}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-[#0F172A] flex flex-col pb-[env(safe-area-inset-bottom)]">
      <AppHeader
        activeModule={activeModule}
        isSyncing={shop.isSyncing}
        onNavigateHome={() => setActiveModule('home')}
        onRefresh={() => void shop.refreshData()}
      />

      {/* Strict Cross-Account Gmail Mismatch Guard Banner */}
      {shop.syncStatus === 'email-mismatch' && shop.mismatchedGoogleEmail && (
        <div role="alert" className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-3">
          <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-extrabold">Gmail Hesabı Eşleşmiyor — Bulut Eşitlemesi Durduruldu</div>
                <p className="mt-0.5 text-amber-900">
                  Açık Google hesabı (<strong>{shop.mismatchedGoogleEmail}</strong>) ile giriş yapılan hesap (
                  <strong>{shop.boundEmail}</strong>) farklı. Verilerin karışmaması için eşitleme engellendi.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void shop.handleGoogleSignIn(shop.boundEmail)}
              className="min-h-[36px] px-3.5 rounded-xl bg-amber-900 text-white text-xs font-bold hover:bg-amber-950 transition whitespace-nowrap"
            >
              {shop.boundEmail} ile Bağlan
            </button>
          </div>
        </div>
      )}

      {shop.errorBanner && (
        <div
          role="alert"
          className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-3"
        >
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700">
            {shop.errorBanner}
          </div>
        </div>
      )}

      <div className="flex-1">
        {activeModule === 'home' && (
          <HomeDashboard
            onSelectModule={(mod) => setActiveModule(mod)}
            sessionRole={sessionRole}
            boundEmail={shop.boundEmail}
            syncStatus={shop.syncStatus}
            mismatchedGoogleEmail={shop.mismatchedGoogleEmail}
            dealerProfile={dealerProfile}
            user={shop.user}
            isCloudVerified={shop.isCloudVerified}
            onGoogleSignIn={() => void shop.handleGoogleSignIn(shop.boundEmail)}
            onSignOutGoogle={() => void shop.handleSignOut()}
            onExportBackup={shop.exportAccountBackup}
            onImportBackup={shop.importAccountBackup}
            onLogoutSession={handleLogoutSession}
          />
        )}

        {activeModule === 'admin-panel' && sessionRole === 'admin' && (
          <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-14">
            <AdminControlView
              networkStatus={networkStatus}
              initialToken={adminToken}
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
            onAddRepair={shop.addRepair}
            onDeleteRepair={shop.deleteRepair}
          />
        )}

        {activeModule === 'aksesuar' && (
          <AksesuarView
            accessories={shop.data.accessories}
            accessoryPhotos={shop.accessoryPhotos}
            onAddAccessory={shop.addAccessory}
            onSellAccessory={shop.sellAccessory}
            onAdjustStock={shop.adjustAccessoryStock}
            onDeleteAccessory={shop.deleteAccessory}
          />
        )}

        {activeModule === 'cihazlar' && (
          <CihazlarView
            devices={shop.data.devices}
            onAddDevice={shop.addDevice}
            onUpdateStatus={shop.updateDeviceStatus}
            onShareToPool={shop.shareDeviceToPool}
            onDeleteDevice={shop.deleteDevice}
          />
        )}

        {activeModule === 'ortak-havuz' && (
          <OrtakHavuzView
            googleUser={shop.user}
            onGoogleSignIn={() => void shop.handleGoogleSignIn(shop.boundEmail)}
            sessionRole={sessionRole}
            adminToken={adminToken}
            dealerToken={dealerToken}
            dealerProfile={dealerProfile}
            onSecurityEnforced={handleSecurityEnforced}
          />
        )}

        {activeModule === 'veresiye' && (
          <VeresiyeView
            credits={shop.data.credits}
            onAddCredit={shop.addCredit}
            onCollectPayment={shop.collectCreditPayment}
            onDeleteCredit={shop.deleteCredit}
          />
        )}

        {activeModule === 'kasa' && (
          <KasaView
            entries={shop.data.cashEntries}
            onAddEntry={shop.addCashEntry}
            onDeleteEntry={shop.deleteCashEntry}
          />
        )}
      </div>

      {/* Subtle transient action notice */}
      {shop.statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold shadow-lg whitespace-nowrap"
        >
          {shop.statusMessage}
        </div>
      )}

      {/* Offline indicator when network drops */}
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
