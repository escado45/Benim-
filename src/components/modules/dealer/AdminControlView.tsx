import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Flame,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  Unlock,
  UserX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { GatewayConnectionBar } from '../../GatewayConnectionBar';
import {
  type AdminDashboardPayload,
  banConnectedDevice,
  clearBannedDevices,
  createDealerAccount,
  deleteConnectedDeviceRecord,
  deleteDealerAccount,
  fetchAdminDashboard,
  kickAllDealers,
  kickConnectedDevice,
  kickDealerSession,
  lockDealerAccount,
  loginAdmin,
  resetDealerPassword,
  restrictConnectedDevice,
  setGlobalNetworkLock,
  setupAdminPasscode,
  unbanConnectedDevice,
  unlockDealerAccount,
  unrestrictConnectedDevice,
  wipeConnectedDeviceApk,
  wipeDealerApkAccess,
} from '../../../services/dealerNetworkApi';
import type {
  NetworkStatusSummary,
  RegisteredDeviceIdentity,
} from '../../../types/dealerNetwork';

interface AdminControlViewProps {
  networkStatus: NetworkStatusSummary;
  initialToken?: string | null;
  onBack: () => void;
  onDataChanged: () => void;
  onSessionExpired?: () => void;
}

type AdminTab = 'devices' | 'dealers' | 'security';
type DeviceFilter = 'all' | 'online' | 'restricted' | 'blocked';

const RESTRICT_MODULE_OPTIONS = [
  { key: 'teknik-servis', label: 'Teknik Servis' },
  { key: 'aksesuar', label: 'Aksesuar' },
  { key: 'cihazlar', label: 'Cihazlar' },
  { key: 'veresiye', label: 'Veresiye' },
  { key: 'kasa', label: 'Kasa' },
] as const;

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPlatformLabel(platform: RegisteredDeviceIdentity['platform']): string {
  if (platform === 'android-apk') return 'Android APK';
  if (platform === 'web-mobile') return 'Mobil Web';
  return 'Masaüstü Web';
}

export const AdminControlView: React.FC<AdminControlViewProps> = ({
  networkStatus,
  initialToken = null,
  onBack,
  onDataChanged,
  onSessionExpired,
}) => {
  const [token, setToken] = useState<string | null>(initialToken);
  const [isConfigured, setIsConfigured] = useState(networkStatus.adminConfigured);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthBusy, setIsAuthBusy] = useState(false);

  const [dashboard, setDashboard] = useState<AdminDashboardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('devices');
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Device roster filters & inline control drawers
  const [deviceSearch, setDeviceSearch] = useState('');
  const [deviceFilter, setDeviceFilter] = useState<DeviceFilter>('all');
  const [restrictTargetId, setRestrictTargetId] = useState<string | null>(null);
  const [restrictReadOnly, setRestrictReadOnly] = useState(true);
  const [restrictBlockedModules, setRestrictBlockedModules] = useState<string[]>([]);
  const [restrictReason, setRestrictReason] = useState('');
  const [confirmWipeDeviceId, setConfirmWipeDeviceId] = useState<string | null>(null);
  const [confirmBanDeviceId, setConfirmBanDeviceId] = useState<string | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('');
  const [confirmDeleteDeviceId, setConfirmDeleteDeviceId] = useState<string | null>(null);

  // Dealer management state
  const [showAddDealer, setShowAddDealer] = useState(false);
  const [dealerName, setDealerName] = useState('');
  const [dealerEmail, setDealerEmail] = useState('');
  const [dealerPhone, setDealerPhone] = useState('');
  const [dealerUsername, setDealerUsername] = useState('');
  const [dealerPassword, setDealerPassword] = useState('');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetNewPass, setResetNewPass] = useState('');
  const [deleteDealerId, setDeleteDealerId] = useState<string | null>(null);

  const [globalLockMsg, setGlobalLockMsg] = useState(networkStatus.globalLockMessage);

  useEffect(() => {
    setIsConfigured(networkStatus.adminConfigured);
    setGlobalLockMsg(networkStatus.globalLockMessage);
  }, [networkStatus]);

  const loadDashboard = useCallback(
    async (activeToken: string, silent = false) => {
      if (!silent) setIsRefreshing(true);
      try {
        const data = await fetchAdminDashboard(activeToken);
        setDashboard(data);
        setGlobalLockMsg(data.settings.globalLockMessage);
      } catch (err) {
        if (!silent) {
          setActionError(err instanceof Error ? err.message : 'Yönetici verileri alınamadı.');
          setToken(null);
          onSessionExpired?.();
        }
      } finally {
        if (!silent) setIsRefreshing(false);
      }
    },
    [onSessionExpired]
  );

  useEffect(() => {
    if (initialToken) {
      setToken(initialToken);
      void loadDashboard(initialToken);
    }
  }, [initialToken, loadDashboard]);

  // Live auto-refresh every 8 seconds so newly connected APK phones appear immediately
  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadDashboard(token, true);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [loadDashboard, token]);

  const flashNotice = (msg: string) => {
    setActionError(null);
    setActionNotice(msg);
    window.setTimeout(() => setActionNotice(null), 4000);
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanEmail = adminEmailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError('Geçerli bir yönetici Gmail adresi girin.');
      return;
    }
    if (passcode.trim().length < 4) {
      setAuthError('Yönetici şifresi en az 4 karakter olmalıdır.');
      return;
    }
    if (passcode.trim() !== confirmPasscode.trim()) {
      setAuthError('Girilen iki şifre eşleşmiyor.');
      return;
    }
    setIsAuthBusy(true);
    try {
      const res = await setupAdminPasscode(cleanEmail, passcode.trim());
      setToken(res.token);
      setIsConfigured(true);
      setPasscode('');
      setConfirmPasscode('');
      await loadDashboard(res.token);
      onDataChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'İlk kurulum tamamlanamadı.');
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanEmail = adminEmailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError('Yönetici Gmail adresinizi girin.');
      return;
    }
    if (!passcode.trim()) {
      setAuthError('Yönetici şifresini girin.');
      return;
    }
    setIsAuthBusy(true);
    try {
      const res = await loginAdmin(cleanEmail, passcode.trim());
      setToken(res.token);
      setPasscode('');
      await loadDashboard(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Yönetici girişi başarısız.');
    } finally {
      setIsAuthBusy(false);
    }
  };

  const runAdminAction = async (fn: () => Promise<void>, successMessage: string) => {
    if (!token) return;
    setActionError(null);
    try {
      await fn();
      await loadDashboard(token);
      onDataChanged();
      flashNotice(successMessage);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'İşlem başarısız.');
    }
  };

  const handleCreateDealer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setActionError(null);
    try {
      await createDealerAccount(token, {
        dealerName: dealerName.trim(),
        email: dealerEmail.trim(),
        phone: dealerPhone.trim(),
        username: dealerUsername.trim(),
        password: dealerPassword,
      });
      setDealerName('');
      setDealerEmail('');
      setDealerPhone('');
      setDealerUsername('');
      setDealerPassword('');
      setShowAddDealer(false);
      await loadDashboard(token);
      onDataChanged();
      flashNotice('Yeni bayi hesabı oluşturuldu.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bayi eklenemedi.');
    }
  };

  const devices = dashboard?.devices ?? [];
  const deviceStats = useMemo(() => {
    let online = 0;
    let restricted = 0;
    let blocked = 0;
    for (const d of devices) {
      if (d.isOnline) online += 1;
      if (d.status === 'restricted') restricted += 1;
      if (d.status === 'banned' || d.status === 'wiped') blocked += 1;
    }
    return { total: devices.length, online, restricted, blocked };
  }, [devices]);

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    return devices.filter((d) => {
      if (deviceFilter === 'online' && !d.isOnline) return false;
      if (deviceFilter === 'restricted' && d.status !== 'restricted') return false;
      if (deviceFilter === 'blocked' && d.status !== 'banned' && d.status !== 'wiped') {
        return false;
      }
      if (!q) return true;
      return (
        d.identityCode.toLowerCase().includes(q) ||
        d.deviceId.toLowerCase().includes(q) ||
        d.displayName.toLowerCase().includes(q) ||
        (d.email ?? '').toLowerCase().includes(q) ||
        (d.username ?? '').toLowerCase().includes(q) ||
        d.deviceModel.toLowerCase().includes(q) ||
        d.ipAddress.toLowerCase().includes(q)
      );
    });
  }, [deviceFilter, deviceSearch, devices]);

  // --- First-Run Admin Setup or Passcode Login ---
  if (!token || !dashboard) {
    return (
      <div className="max-w-md mx-auto space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 min-h-[36px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Ana Ekrana Dön
        </button>

        <div className="rounded-3xl bg-white border border-slate-200/80 p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                {isConfigured ? 'Yönetici Girişi' : 'Yönetici Şifresi Oluştur'}
              </h2>
              <p className="text-xs text-slate-500">
                {isConfigured
                  ? 'Bağlı APK kimlik listesi ve tam uzaktan güvenlik kontrolü'
                  : 'İlk kurulum — belirlediğiniz şifre sunucuda şifrelenerek kilitlenir'}
              </p>
            </div>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
            >
              {authError}
            </div>
          )}

          {!isConfigured ? (
            <form onSubmit={handleSetupSubmit} className="space-y-3.5" noValidate>
              <div>
                <label htmlFor="admin-setup-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Yönetici Gmail Adresi *
                </label>
                <input
                  id="admin-setup-email"
                  type="email"
                  value={adminEmailInput}
                  onChange={(e) => setAdminEmailInput(e.target.value)}
                  placeholder="yonetici@gmail.com"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="admin-setup-pin" className="block text-xs font-semibold text-slate-700 mb-1">
                  Yönetici Giriş Şifresi *
                </label>
                <input
                  id="admin-setup-pin"
                  type="password"
                  inputMode="numeric"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Belirlemek istediğiniz şifre"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest"
                />
              </div>
              <div>
                <label htmlFor="admin-setup-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                  Şifreyi Tekrar Girin *
                </label>
                <input
                  id="admin-setup-confirm"
                  type="password"
                  inputMode="numeric"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Şifreyi doğrulayın"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest"
                />
              </div>
              <button
                type="submit"
                disabled={isAuthBusy}
                className="w-full min-h-[46px] rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50"
              >
                {isAuthBusy ? 'Kaydediliyor...' : 'Yönetici Hesabını Tanımla ve Gir'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5" noValidate>
              <div>
                <label htmlFor="admin-login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Yönetici Gmail Adresi *
                </label>
                <input
                  id="admin-login-email"
                  type="email"
                  value={adminEmailInput}
                  onChange={(e) => setAdminEmailInput(e.target.value)}
                  placeholder="yonetici@gmail.com"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="admin-login-pin" className="block text-xs font-semibold text-slate-700 mb-1">
                  Yönetici Şifresi *
                </label>
                <input
                  id="admin-login-pin"
                  type="password"
                  inputMode="numeric"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Yönetici şifrenizi girin"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest"
                />
              </div>
              <button
                type="submit"
                disabled={isAuthBusy}
                className="w-full min-h-[46px] rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50"
              >
                {isAuthBusy ? 'Doğrulanıyor...' : 'Yönetici Paneline Gir'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const maxDealers = dashboard.settings.maxDealers;
  const dealerQuotaFull = dashboard.dealers.length >= maxDealers;

  return (
    <div className="space-y-5">
      {/* Top Admin Command Header */}
      <div className="rounded-2xl bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold truncate">
              Yönetici Cihaz Kimlik &amp; Güvenlik Merkezi
            </h2>
            <p className="text-xs text-slate-300 truncate">
              {dashboard.adminEmail ? `${dashboard.adminEmail} · ` : ''}
              {deviceStats.online} Çevrimiçi / {deviceStats.total} Kayıtlı Cihaz
              {dashboard.settings.globalLock ? ' · SİSTEM KİLİTLİ' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard(token)}
            disabled={isRefreshing}
            aria-label="Cihaz listesini yenile"
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Yenile
          </button>
          <button
            type="button"
            onClick={onBack}
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Ana Ekran
          </button>
        </div>
      </div>

      {actionNotice && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800"
        >
          {actionNotice}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700"
        >
          {actionError}
        </div>
      )}

      {/* Navigation Tabs: Cihaz Kimlikleri | Bayi Hesapları | Genel Güvenlik */}
      <div
        role="tablist"
        aria-label="Yönetici Bölümleri"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {(
          [
            {
              id: 'devices',
              label: `Bağlı APK Cihazları (${deviceStats.total})`,
            },
            {
              id: 'dealers',
              label: `Bayi Hesapları (${dashboard.dealers.length}/${maxDealers})`,
            },
            {
              id: 'security',
              label: 'Genel Güvenlik & Günlük',
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ============================================================
          TAB 1: BAĞLI APK CİHAZLARI — OTOMATİK KİMLİK LİSTESİ & TAM KONTROL
      ============================================================ */}
      {activeTab === 'devices' && (
        <section aria-label="Bağlı APK Cihaz Kimlikleri" className="space-y-4">
          {/* 4 Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Toplam APK / Cihaz</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {deviceStats.total}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-emerald-200/80 p-3.5">
              <div className="text-[11px] font-semibold text-emerald-700">Şu An Çevrimiçi</div>
              <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {deviceStats.online}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-amber-200/80 p-3.5">
              <div className="text-[11px] font-semibold text-amber-700">Kısıtlı Cihaz</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
                {deviceStats.restricted}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-red-200/80 p-3.5">
              <div className="text-[11px] font-semibold text-red-700">Banlı / İmha</div>
              <div className="mt-1 text-2xl font-extrabold text-red-700 tabular-nums">
                {deviceStats.blocked}
              </div>
            </div>
          </div>

          {/* Search & Status Filter */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={deviceSearch}
                onChange={(e) => setDeviceSearch(e.target.value)}
                placeholder="Kimlik kodu (CGM-...), cihaz modeli, Gmail veya IP ara..."
                aria-label="Cihaz kimliği ara"
                className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Tümü' },
                  { id: 'online', label: 'Çevrimiçi' },
                  { id: 'restricted', label: 'Kısıtlı' },
                  { id: 'blocked', label: 'Banlı / İmha' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDeviceFilter(f.id)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    deviceFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Device Identity Roster */}
          {filteredDevices.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center">
              <Smartphone className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="mt-2 text-sm font-bold text-slate-700">Kayıtlı cihaz bulunamadı</p>
              <p className="mt-1 text-xs text-slate-500">
                Bu APK herhangi bir telefonda açılıp internete bağlandığı anda kimlik kartı otomatik olarak burada listelenir.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredDevices.map((dev) => {
                const isSelfAdmin = dev.deviceId === dashboard.currentAdminDeviceId;
                const isBlocked = dev.status === 'banned' || dev.status === 'wiped';
                const isRestricted = dev.status === 'restricted';

                return (
                  <article
                    key={dev.deviceId}
                    data-device-id={dev.deviceId}
                    className={`rounded-2xl bg-white border p-4 space-y-3.5 shadow-[0_1px_4px_rgba(15,23,42,0.03)] ${
                      dev.status === 'wiped'
                        ? 'border-red-400 bg-red-50/35'
                        : dev.status === 'banned'
                          ? 'border-red-300 bg-red-50/20'
                          : isRestricted
                            ? 'border-amber-300 bg-amber-50/25'
                            : dev.isOnline
                              ? 'border-emerald-200'
                              : 'border-slate-200/90'
                    }`}
                  >
                    {/* Identity Card Header */}
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                            dev.status === 'wiped' || dev.status === 'banned'
                              ? 'bg-red-100 text-red-700'
                              : isRestricted
                                ? 'bg-amber-100 text-amber-800'
                                : dev.role === 'admin'
                                  ? 'bg-slate-900 text-emerald-400'
                                  : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {dev.platform === 'web-desktop' ? (
                            <Monitor className="w-5 h-5" />
                          ) : (
                            <Smartphone className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-extrabold text-slate-900 truncate">
                              {dev.displayName}
                            </h3>
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                              {dev.identityCode}
                            </span>
                            {isSelfAdmin && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-slate-900 text-emerald-300">
                                Bu Cihaz (Yönetici)
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{dev.deviceModel}</span>
                            <span>·</span>
                            <span>{dev.osVersion}</span>
                            <span>·</span>
                            <span className="font-semibold text-slate-700">
                              {getPlatformLabel(dev.platform)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Live Connection + Control Status Badges */}
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                            dev.isOnline
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {dev.isOnline ? (
                            <Wifi className="w-3 h-3" />
                          ) : (
                            <WifiOff className="w-3 h-3" />
                          )}
                          {dev.isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}
                        </span>

                        <span
                          className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${
                            dev.status === 'active'
                              ? 'bg-emerald-700 text-white'
                              : dev.status === 'restricted'
                                ? 'bg-amber-600 text-white'
                                : dev.status === 'banned'
                                  ? 'bg-red-600 text-white'
                                  : 'bg-red-900 text-white'
                          }`}
                        >
                          {dev.status === 'active'
                            ? 'Aktif Yetkili'
                            : dev.status === 'restricted'
                              ? 'Kısıtlı'
                              : dev.status === 'banned'
                                ? 'Banlı'
                                : 'APK İmha Edildi'}
                        </span>
                      </div>
                    </div>

                    {/* Structured Identity Data Grid (Kimlik Verisi) */}
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 rounded-xl bg-slate-50/90 border border-slate-200/70 p-3 text-xs">
                      <div className="min-w-0">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Gmail / Hesap
                        </dt>
                        <dd className="font-semibold text-slate-800 truncate">
                          {dev.email || 'Giriş yapılmadı'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Kullanıcı / Rol
                        </dt>
                        <dd className="font-semibold text-slate-800 truncate">
                          {dev.username ? `@${dev.username}` : 'Misafir'} ·{' '}
                          {dev.role === 'admin'
                            ? 'Yönetici'
                            : dev.role === 'dealer'
                              ? 'Bayi'
                              : 'Girişsiz'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          IP Adresi
                        </dt>
                        <dd className="font-mono font-semibold text-slate-800 truncate">
                          {dev.ipAddress}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Ekran / Bölge
                        </dt>
                        <dd className="font-medium text-slate-700 truncate">
                          {dev.screenResolution} · {dev.timezone}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          İlk Bağlantı
                        </dt>
                        <dd className="font-mono text-[11px] text-slate-700 truncate">
                          {formatDateTime(dev.firstSeenAt)}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Son Sinyal ({dev.checkinCount}x)
                        </dt>
                        <dd className="font-mono text-[11px] text-slate-700 truncate">
                          {formatDateTime(dev.lastSeenAt)}
                        </dd>
                      </div>
                    </dl>

                    {/* Active Restriction / Ban Note */}
                    {(dev.statusReason || dev.restriction) && dev.status !== 'active' && (
                      <div
                        className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                          isRestricted
                            ? 'bg-amber-50 border border-amber-200 text-amber-900'
                            : 'bg-red-50 border border-red-200 text-red-800'
                        }`}
                      >
                        {dev.restriction?.reason || dev.statusReason}
                        {dev.restriction && dev.restriction.blockedModules.length > 0 && (
                          <span className="block mt-0.5 text-[11px] font-normal">
                            Engelli Modüller: {dev.restriction.blockedModules.join(', ')}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Full-Authority Remote Device Controls */}
                    {!isSelfAdmin && (
                      <div className="pt-2 border-t border-slate-100 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* 1. Restrict / Unrestrict */}
                          {isRestricted ? (
                            <button
                              type="button"
                              onClick={() =>
                                void runAdminAction(
                                  () => unrestrictConnectedDevice(token, dev.deviceId),
                                  `${dev.identityCode} üzerindeki kısıtlama kaldırıldı.`
                                )
                              }
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              Kısıtı Kaldır
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBlocked}
                              onClick={() => {
                                setConfirmBanDeviceId(null);
                                setConfirmWipeDeviceId(null);
                                if (restrictTargetId === dev.deviceId) {
                                  setRestrictTargetId(null);
                                } else {
                                  setRestrictTargetId(dev.deviceId);
                                  setRestrictReadOnly(true);
                                  setRestrictBlockedModules([]);
                                  setRestrictReason('');
                                }
                              }}
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 text-xs font-bold disabled:opacity-40"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Kısıtla
                            </button>
                          )}

                          {/* 2. Kick */}
                          <button
                            type="button"
                            disabled={isBlocked}
                            onClick={() =>
                              void runAdminAction(
                                () => kickConnectedDevice(token, dev.deviceId),
                                `${dev.identityCode} cihazı anında sistemden atıldı.`
                              )
                            }
                            className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 text-xs font-bold disabled:opacity-40"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            Sistemden At
                          </button>

                          {/* 3. Ban / Unban */}
                          {isBlocked ? (
                            <button
                              type="button"
                              onClick={() =>
                                void runAdminAction(
                                  () => unbanConnectedDevice(token, dev.deviceId),
                                  `${dev.identityCode} banı ve engeli kaldırıldı.`
                                )
                              }
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 text-xs font-bold"
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              Banı / İmha Kilidini Kaldır
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setRestrictTargetId(null);
                                setConfirmWipeDeviceId(null);
                                setConfirmBanDeviceId(
                                  confirmBanDeviceId === dev.deviceId ? null : dev.deviceId
                                );
                                setBanReasonInput('');
                              }}
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-orange-50 text-orange-800 border border-orange-200 hover:bg-orange-100 text-xs font-bold"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              Banla
                            </button>
                          )}

                          {/* 4. Remote APK Wipe / Self-Destruct */}
                          {dev.status !== 'wiped' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRestrictTargetId(null);
                                setConfirmBanDeviceId(null);
                                setConfirmWipeDeviceId(
                                  confirmWipeDeviceId === dev.deviceId ? null : dev.deviceId
                                );
                              }}
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-red-600 text-white hover:bg-red-700 text-xs font-bold"
                            >
                              <Flame className="w-3.5 h-3.5" />
                              APK Sil / İmha Et
                            </button>
                          )}

                          {/* 5. Delete Record */}
                          {confirmDeleteDeviceId === dev.deviceId ? (
                            <div className="flex items-center gap-1.5 ml-auto">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteDeviceId(null);
                                  void runAdminAction(
                                    () => deleteConnectedDeviceRecord(token, dev.deviceId, true),
                                    `${dev.identityCode} kimlik kaydı listeden silindi.`
                                  );
                                }}
                                className="min-h-[36px] px-3 rounded-xl bg-slate-900 text-white text-xs font-bold"
                              >
                                Kaydı Sil
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDeviceId(null)}
                                className="min-h-[36px] px-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold"
                              >
                                İptal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDeviceId(dev.deviceId)}
                              aria-label={`${dev.identityCode} kaydını listeden sil`}
                              className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 ml-auto"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {/* Inline Drawer: Restrict Options */}
                        {restrictTargetId === dev.deviceId && (
                          <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-3.5 space-y-3">
                            <div className="text-xs font-extrabold text-amber-950">
                              Kısıtlama Ayarları · {dev.identityCode}
                            </div>
                            <label className="flex items-center gap-2 text-xs font-semibold text-amber-950 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={restrictReadOnly}
                                onChange={(e) => setRestrictReadOnly(e.target.checked)}
                                className="w-4 h-4 rounded border-amber-400 text-amber-700"
                              />
                              Salt Okunur Mod (Yeni kayıt ekleme, düzenleme ve silme tamamen engellensin)
                            </label>
                            <div>
                              <div className="text-[11px] font-bold text-amber-900 mb-1.5">
                                Kapatılacak Modüller (İsteğe bağlı):
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {RESTRICT_MODULE_OPTIONS.map((mod) => {
                                  const selected = restrictBlockedModules.includes(mod.key);
                                  return (
                                    <button
                                      key={mod.key}
                                      type="button"
                                      onClick={() =>
                                        setRestrictBlockedModules((prev) =>
                                          selected
                                            ? prev.filter((k) => k !== mod.key)
                                            : [...prev, mod.key]
                                        )
                                      }
                                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold border transition ${
                                        selected
                                          ? 'bg-amber-800 text-white border-amber-800'
                                          : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100'
                                      }`}
                                    >
                                      {mod.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            <input
                              type="text"
                              value={restrictReason}
                              onChange={(e) => setRestrictReason(e.target.value)}
                              placeholder="Kısıtlama nedeni (isteğe bağlı, cihaz ekranında görünür)"
                              className="w-full min-h-[38px] px-3 rounded-xl border border-amber-200 bg-white text-xs"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setRestrictTargetId(null)}
                                className="min-h-[36px] px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold"
                              >
                                Vazgeç
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const payload = {
                                    readOnly: restrictReadOnly,
                                    blockedModules: restrictBlockedModules,
                                    reason: restrictReason.trim() || undefined,
                                  };
                                  setRestrictTargetId(null);
                                  void runAdminAction(
                                    () => restrictConnectedDevice(token, dev.deviceId, payload),
                                    `${dev.identityCode} cihazına kısıtlama uygulandı.`
                                  );
                                }}
                                className="min-h-[36px] px-4 rounded-xl bg-amber-700 text-white text-xs font-bold hover:bg-amber-800"
                              >
                                Kısıtlamayı Uygula
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Inline Drawer: Ban Confirmation */}
                        {confirmBanDeviceId === dev.deviceId && (
                          <div className="rounded-xl bg-orange-50 border border-orange-200 p-3.5 space-y-2.5">
                            <div className="text-xs font-extrabold text-orange-950">
                              Cihazı Kalıcı Banla · {dev.identityCode}
                            </div>
                            <input
                              type="text"
                              value={banReasonInput}
                              onChange={(e) => setBanReasonInput(e.target.value)}
                              placeholder="Ban nedeni (isteğe bağlı)"
                              className="w-full min-h-[38px] px-3 rounded-xl border border-orange-200 bg-white text-xs"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmBanDeviceId(null)}
                                className="min-h-[36px] px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold"
                              >
                                İptal
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const reason = banReasonInput.trim() || undefined;
                                  setConfirmBanDeviceId(null);
                                  void runAdminAction(
                                    () => banConnectedDevice(token, dev.deviceId, reason),
                                    `${dev.identityCode} cihazı kalıcı olarak banlandı.`
                                  );
                                }}
                                className="min-h-[36px] px-4 rounded-xl bg-orange-700 text-white text-xs font-bold hover:bg-orange-800"
                              >
                                Banlamayı Onayla
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Inline Drawer: Remote APK Self-Destruct Confirmation */}
                        {confirmWipeDeviceId === dev.deviceId && (
                          <div className="rounded-xl bg-red-50 border border-red-300 p-3.5 space-y-2.5">
                            <div className="text-xs font-extrabold text-red-900">
                              Dikkat: Uzaktan APK İmha &amp; Veri Temizliği ({dev.identityCode})
                            </div>
                            <p className="text-[11px] text-red-800 leading-relaxed">
                              Bu komut cihaz internete bağlı olduğu anda APK içindeki tüm yerel verileri,
                              önbelleği ve oturumları kalıcı olarak siler ve APK&apos;yı bu telefonda kullanılamaz hale getirir.
                            </p>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmWipeDeviceId(null)}
                                className="min-h-[36px] px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold"
                              >
                                Vazgeç
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmWipeDeviceId(null);
                                  void runAdminAction(
                                    () => wipeConnectedDeviceApk(token, dev.deviceId),
                                    `${dev.identityCode} için uzaktan APK imha komutu gönderildi!`
                                  );
                                }}
                                className="min-h-[36px] px-4 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800 inline-flex items-center gap-1.5"
                              >
                                <Flame className="w-3.5 h-3.5" />
                                APK&apos;yı Uzaktan İmha Et
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ============================================================
          TAB 2: BAYİ HESAPLARI (GİRİŞ YETKİSİ TANIMLAMA — MAX 25)
      ============================================================ */}
      {activeTab === 'dealers' && (
        <section aria-label="Bayi Hesapları Yönetimi" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-bold text-slate-600">
              Kayıtlı Bayi Kontenjanı: {dashboard.dealers.length} / {maxDealers}
            </div>
            <button
              type="button"
              disabled={dealerQuotaFull}
              onClick={() => setShowAddDealer((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              {dealerQuotaFull
                ? '25 Bayi Sınırına Ulaşıldı'
                : showAddDealer
                  ? 'Formu Kapat'
                  : 'Yeni Bayi Ekle'}
            </button>
          </div>

          {showAddDealer && !dealerQuotaFull && (
            <form
              onSubmit={handleCreateDealer}
              className="rounded-2xl bg-white border border-emerald-200 p-4 space-y-3"
              noValidate
            >
              <h3 className="text-sm font-extrabold text-slate-900">
                Yeni Bayi Hesabı Oluştur ({dashboard.dealers.length + 1}/{maxDealers})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="nd-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bayi / Mağaza Adı *
                  </label>
                  <input
                    id="nd-name"
                    type="text"
                    value={dealerName}
                    onChange={(e) => setDealerName(e.target.value)}
                    placeholder="Örn. Turgutlu İletişim"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="nd-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bayi Gmail Adresi *
                  </label>
                  <input
                    id="nd-email"
                    type="email"
                    value={dealerEmail}
                    onChange={(e) => setDealerEmail(e.target.value)}
                    placeholder="bayi@gmail.com"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="nd-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Telefon
                  </label>
                  <input
                    id="nd-phone"
                    type="tel"
                    value={dealerPhone}
                    onChange={(e) => setDealerPhone(e.target.value)}
                    placeholder="05XX XXX XX XX"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="nd-user" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kullanıcı Adı *
                  </label>
                  <input
                    id="nd-user"
                    type="text"
                    value={dealerUsername}
                    onChange={(e) => setDealerUsername(e.target.value)}
                    placeholder="turgutlu01"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="nd-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                  Giriş Şifresi *
                </label>
                <input
                  id="nd-pass"
                  type="text"
                  value={dealerPassword}
                  onChange={(e) => setDealerPassword(e.target.value)}
                  placeholder="Bayiye vereceğiniz giriş şifresi (en az 4 karakter)"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDealer(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                >
                  Bayiyi Kaydet
                </button>
              </div>
            </form>
          )}

          {dashboard.dealers.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center">
              <p className="text-sm font-bold text-slate-700">Henüz kayıtlı bayi yok</p>
              <p className="mt-1 text-xs text-slate-500">
                25 bayiye kadar hesap oluşturup kullanıcı adı ve şifre tanımlayabilirsiniz.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {dashboard.dealers.map((d) => (
                <article
                  key={d.id}
                  className={`rounded-2xl bg-white border p-4 space-y-3 ${
                    d.status === 'wiped'
                      ? 'border-red-300 bg-red-50/30'
                      : d.status === 'locked'
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200/80'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">{d.dealerName}</h4>
                      <div className="text-xs text-slate-500">
                        <span className="font-mono text-slate-700">@{d.username}</span> · {d.email}
                        {d.phone ? ` · ${d.phone}` : ''}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-extrabold px-2.5 py-1 rounded-lg ${
                        d.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : d.status === 'locked'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {d.status === 'active'
                        ? 'Aktif'
                        : d.status === 'locked'
                          ? 'Kilitli / Banlı'
                          : 'APK İmha Edildi'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    {d.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () => lockDealerAccount(token, d.id),
                            `${d.dealerName} uzaktan kilitlendi.`
                          )
                        }
                        className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-bold"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Kilitle / Banla
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () => unlockDealerAccount(token, d.id),
                            `${d.dealerName} erişimi tekrar açıldı.`
                          )
                        }
                        className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        Kilidi Aç
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        void runAdminAction(
                          () => kickDealerSession(token, d.id),
                          `${d.dealerName} sistemden anında atıldı.`
                        )
                      }
                      className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 text-xs font-bold"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      Sistemden At
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void runAdminAction(
                          () => wipeDealerApkAccess(token, d.id),
                          `${d.dealerName} için uzaktan APK imha uygulandı.`
                        )
                      }
                      className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-red-600 text-white hover:bg-red-700 text-xs font-bold"
                    >
                      <Flame className="w-3.5 h-3.5" />
                      APK İmha Et
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setResetTargetId(resetTargetId === d.id ? null : d.id);
                        setResetNewPass('');
                      }}
                      className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-sky-50 text-sky-800 hover:bg-sky-100 text-xs font-bold"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Şifre Yenile
                    </button>

                    {deleteDealerId === d.id ? (
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteDealerId(null);
                            void runAdminAction(
                              () => deleteDealerAccount(token, d.id),
                              `${d.dealerName} kalıcı olarak silindi.`
                            );
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                        >
                          Silmeyi Onayla
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteDealerId(null)}
                          className="min-h-[36px] px-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                        >
                          İptal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteDealerId(d.id)}
                        aria-label={`${d.dealerName} bayisini sil`}
                        className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 ml-auto"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {resetTargetId === d.id && (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={resetNewPass}
                        onChange={(e) => setResetNewPass(e.target.value)}
                        placeholder="Yeni bayi şifresi (en az 4 karakter)"
                        className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const p = resetNewPass;
                          setResetTargetId(null);
                          setResetNewPass('');
                          void runAdminAction(
                            () => resetDealerPassword(token, d.id, p),
                            `${d.dealerName} şifresi güncellendi.`
                          );
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
                      >
                        Kaydet
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ============================================================
          TAB 3: GENEL GÜVENLİK, MERKEZ SUNUCU & DENETİM GÜNLÜĞÜ
      ============================================================ */}
      {activeTab === 'security' && (
        <section aria-label="Genel Güvenlik ve Denetim Günlüğü" className="space-y-4">
          <GatewayConnectionBar
            onGatewayChanged={() => {
              onDataChanged();
              void loadDashboard(token);
            }}
          />

          <div className="rounded-2xl bg-white border border-red-200 p-4 space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Acil Durum &amp; Tüm APK&apos;ları Kilitle
                </h3>
                <p className="text-xs text-slate-500">
                  Tek tuşla tüm bağlı telefonların erişimini kilitleyebilir veya tüm aktif oturumları anında sistemden atabilirsiniz.
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="global-lock-msg" className="block text-xs font-semibold text-slate-700 mb-1">
                Kilit Ekranı Mesajı
              </label>
              <input
                id="global-lock-msg"
                type="text"
                value={globalLockMsg}
                onChange={(e) => setGlobalLockMsg(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() =>
                  void runAdminAction(
                    () => setGlobalNetworkLock(token, !dashboard.settings.globalLock, globalLockMsg),
                    dashboard.settings.globalLock
                      ? 'Genel sistem kilidi kaldırıldı.'
                      : 'Tüm APK cihazları uzaktan kilitlendi!'
                  )
                }
                className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
                  dashboard.settings.globalLock
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-red-600 text-white hover:bg-red-700'
                }`}
              >
                {dashboard.settings.globalLock ? (
                  <>
                    <Unlock className="w-4 h-4" />
                    Tüm Sistem Kilidini Aç
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    Tüm APK Cihazlarını Kilitle
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  void runAdminAction(
                    () => kickAllDealers(token),
                    'Tüm aktif cihazlar anında sistemden atıldı.'
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <UserX className="w-4 h-4" />
                Tüm Cihazları Sistemden At
              </button>
            </div>

            {(dashboard.bannedDeviceCount ?? 0) > 0 && (
              <div className="pt-2 border-t border-red-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-red-800 inline-flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  Kalıcı Engelli / İmha Edilen Cihaz Sayısı: {dashboard.bannedDeviceCount}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void runAdminAction(
                      () => clearBannedDevices(token),
                      'Tüm cihaz engelleri temizlendi.'
                    )
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-700 font-bold hover:bg-slate-200"
                >
                  Tüm Engelleri Temizle
                </button>
              </div>
            )}
          </div>

          {/* Audit Log */}
          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Güvenlik Denetim Kayıtları ({dashboard.auditLogs.length})
            </h3>
            {dashboard.auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Henüz güvenlik kaydı bulunmuyor.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {dashboard.auditLogs.slice(0, 40).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-slate-50 border border-slate-200/60 px-3 py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900">{log.actor}</span>
                      <span className="text-slate-400"> · </span>
                      <span className="font-semibold text-slate-700">{log.target}</span>
                      <div className="text-[11px] text-slate-600">{log.details}</div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
