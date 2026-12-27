import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  UserX,
  X,
} from 'lucide-react';
import {
  type AdminDashboardPayload,
  approveListing,
  clearBannedDevices,
  createDealerAccount,
  deleteAdminListing,
  deleteDealerAccount,
  fetchAdminDashboard,
  kickAllDealers,
  kickDealerSession,
  lockDealerAccount,
  loginAdmin,
  rejectListing,
  resetDealerPassword,
  setGlobalNetworkLock,
  setupAdminPasscode,
  toggleListingSold,
  unlockDealerAccount,
  wipeDealerApkAccess,
} from '../../../services/dealerNetworkApi';
import { formatTRY } from '../../../utils/shopLogic';
import type { NetworkStatusSummary } from '../../../types/dealerNetwork';

interface AdminControlViewProps {
  networkStatus: NetworkStatusSummary;
  initialToken?: string | null;
  onBack: () => void;
  onDataChanged: () => void;
  onSessionExpired?: () => void;
}

type AdminTab = 'pending' | 'dealers' | 'published' | 'security';

export const AdminControlView: React.FC<AdminControlViewProps> = ({
  networkStatus,
  initialToken = null,
  onBack,
  onDataChanged,
  onSessionExpired,
}) => {
  // Token kept strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(initialToken);
  const [isConfigured, setIsConfigured] = useState(networkStatus.adminConfigured);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthBusy, setIsAuthBusy] = useState(false);

  const [dashboard, setDashboard] = useState<AdminDashboardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('pending');
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Add dealer form
  const [showAddDealer, setShowAddDealer] = useState(false);
  const [dealerName, setDealerName] = useState('');
  const [dealerEmail, setDealerEmail] = useState('');
  const [dealerPhone, setDealerPhone] = useState('');
  const [dealerUsername, setDealerUsername] = useState('');
  const [dealerPassword, setDealerPassword] = useState('');

  // Inline password reset & delete confirmation
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetNewPass, setResetNewPass] = useState('');
  const [deleteDealerId, setDeleteDealerId] = useState<string | null>(null);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [globalLockMsg, setGlobalLockMsg] = useState(networkStatus.globalLockMessage);

  useEffect(() => {
    setIsConfigured(networkStatus.adminConfigured);
    setGlobalLockMsg(networkStatus.globalLockMessage);
  }, [networkStatus]);

  const loadDashboard = useCallback(
    async (activeToken: string) => {
      try {
        const data = await fetchAdminDashboard(activeToken);
        setDashboard(data);
        setGlobalLockMsg(data.settings.globalLockMessage);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Yönetici verileri alınamadı.');
        setToken(null);
        onSessionExpired?.();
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

  const flashNotice = (msg: string) => {
    setActionError(null);
    setActionNotice(msg);
    window.setTimeout(() => setActionNotice(null), 3500);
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
          Ortak Paylaşıma Dön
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
                  ? 'Tüm bayi ağı, onaylar ve uzaktan güvenlik kontrolü'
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

  const pendingListings = dashboard.listings.filter((l) => l.approvalStatus === 'pending');
  const publishedListings = dashboard.listings.filter((l) => l.approvalStatus !== 'pending');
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
            <h2 className="text-base font-extrabold truncate">Yönetici Kontrol Merkezi</h2>
            <p className="text-xs text-slate-300 truncate">
              {dashboard.adminEmail ? `${dashboard.adminEmail} · ` : ''}
              Bayiler: {dashboard.dealers.length}/{maxDealers} · Onay Bekleyen: {pendingListings.length}
              {dashboard.settings.globalLock ? ' · SİSTEM KİLİTLİ' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard(token)}
            aria-label="Yönetici panelini yenile"
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Yenile
          </button>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setDashboard(null);
              onBack();
            }}
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-red-500/80 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Çıkış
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

      {/* Navigation Tabs */}
      <div role="tablist" aria-label="Yönetici Bölümleri" className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'pending', label: `Onay Bekleyen (${pendingListings.length})` },
            { id: 'dealers', label: `Bayiler (${dashboard.dealers.length}/${maxDealers})` },
            { id: 'published', label: `Ürünler (${publishedListings.length})` },
            { id: 'security', label: 'Güvenlik & Kilitleme' },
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
              className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 ${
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
          TAB 1: ONAY BEKLEYEN ÜRÜNLER
      ============================================================ */}
      {activeTab === 'pending' && (
        <section aria-label="Onay Bekleyen Ürünler" className="space-y-3">
          {pendingListings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center">
              <p className="text-sm font-bold text-slate-700">Onay bekleyen ürün yok</p>
              <p className="mt-1 text-xs text-slate-500">
                Bayiler yeni ürün yüklediğinde inceleme ve onay için burada görünecektir.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {pendingListings.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white border border-amber-200 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                      <div className="text-xs text-slate-500">
                        {item.dealerName} · {item.dealerEmail}
                      </div>
                    </div>
                    <span className="text-base font-extrabold text-slate-900 tabular-nums shrink-0">
                      {formatTRY(item.price)}
                    </span>
                  </div>

                  {item.photos.length > 0 && (
                    <div className="grid grid-cols-4 gap-2">
                      {item.photos.map((src, i) => (
                        <img
                          key={`${item.id}-p-${i}`}
                          src={src}
                          alt={`${item.title} fotoğraf ${i + 1}`}
                          className="aspect-square rounded-xl object-cover border border-slate-200"
                        />
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-slate-700 leading-relaxed">{item.description}</p>

                  {rejectTargetId === item.id ? (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Red nedeni (opsiyonel)"
                        className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const r = rejectReason;
                          setRejectTargetId(null);
                          setRejectReason('');
                          void runAdminAction(
                            () => rejectListing(token, item.id, r),
                            'Ürün reddedildi.'
                          );
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                      >
                        Reddet
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectTargetId(null)}
                        className="min-h-[38px] px-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () => approveListing(token, item.id),
                            'Ürün onaylandı ve ortak vitrinde yayınlandı!'
                          )
                        }
                        className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        Onayla ve Yayınla
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTargetId(item.id);
                          setRejectReason('');
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 inline-flex items-center gap-1"
                      >
                        <X className="w-4 h-4" />
                        Reddet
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
          TAB 2: BAYİLER (MAX 25 BAYİ + UZAKTAN KONTROL)
      ============================================================ */}
      {activeTab === 'dealers' && (
        <section aria-label="Bayi Yönetimi" className="space-y-4">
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
                    Bayi E-posta Adresi *
                  </label>
                  <input
                    id="nd-email"
                    type="email"
                    value={dealerEmail}
                    onChange={(e) => setDealerEmail(e.target.value)}
                    placeholder="bayi@mail.com"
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
                    Paylaşım Kullanıcı Adı *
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
                  Paylaşım Şifresi *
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
                          ? 'Uzaktan Kilitli'
                          : 'APK Sıfırlandı'}
                    </span>
                  </div>

                  {/* Remote Security Controls per Dealer */}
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
                        Uzaktan Kilitle
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () => unlockDealerAccount(token, d.id),
                            `${d.dealerName} kilidi açıldı.`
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
                          `${d.dealerName} için uzaktan APK imha ve kalıcı cihaz engelleme uygulandı.`
                        )
                      }
                      className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-red-600 text-white hover:bg-red-700 text-xs font-bold"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      Uzaktan İmha / Engelle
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
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteDealerId(null);
                            void runAdminAction(
                              () => deleteDealerAccount(token, d.id, true),
                              `${d.dealerName} ve ilanları silindi.`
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
          TAB 3: YAYINDAKİ / İNCELENMİŞ ÜRÜNLER
      ============================================================ */}
      {activeTab === 'published' && (
        <section aria-label="Yayındaki Ürünler" className="space-y-3">
          {publishedListings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center text-xs text-slate-500">
              Henüz onaylanmış veya reddedilmiş ürün yok.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {publishedListings.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white border border-slate-200/80 p-3.5 flex gap-3 items-start"
                >
                  {item.photos[0] && (
                    <img
                      src={item.photos[0]}
                      alt={item.title}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 truncate">{item.title}</h4>
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatTRY(item.price)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {item.dealerName} ·{' '}
                      <span
                        className={
                          item.approvalStatus === 'approved'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-red-600 font-semibold'
                        }
                      >
                        {item.approvalStatus === 'approved'
                          ? item.sold
                            ? 'Yayında (Satıldı)'
                            : 'Yayında'
                          : 'Reddedildi'}
                      </span>
                    </div>
                    <div className="pt-1.5 flex flex-wrap gap-2">
                      {item.approvalStatus === 'approved' ? (
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminAction(
                              () => toggleListingSold(token, item.id),
                              item.sold ? 'Ürün tekrar satışa açıldı.' : 'Ürün satıldı olarak işaretlendi.'
                            )
                          }
                          className="min-h-[34px] px-3 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200"
                        >
                          {item.sold ? 'Müsait Yap' : 'Satıldı İşaretle'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminAction(
                              () => approveListing(token, item.id),
                              'Ürün onaylandı ve yayına alındı.'
                            )
                          }
                          className="min-h-[34px] px-3 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-semibold"
                        >
                          Onayla
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void runAdminAction(
                            () => deleteAdminListing(token, item.id),
                            'Ürün kalıcı olarak silindi.'
                          )
                        }
                        className="min-h-[34px] px-3 rounded-lg bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                      >
                        Sil
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ============================================================
          TAB 4: GÜVENLİK, ACİL KİLİTLEME & DENETİM GÜNLÜĞÜ
      ============================================================ */}
      {activeTab === 'security' && (
        <section aria-label="Güvenlik ve Uzaktan Kilitleme" className="space-y-4">
          <div className="rounded-2xl bg-white border border-red-200 p-4 space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Acil Durum & Genel Sistem Kilidi
                </h3>
                <p className="text-xs text-slate-500">
                  Tüm bayi ağını tek tuşla kilitleyebilir veya aktif tüm bayileri sistemden anında atabilirsiniz.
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
                      : 'Tüm bayi ağı uzaktan kilitlendi ve aktif oturumlar kapatıldı!'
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
                    Tüm Bayi Ağını Kilitle
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  void runAdminAction(
                    () => kickAllDealers(token),
                    'Tüm aktif bayiler sistemden anında atıldı.'
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <UserX className="w-4 h-4" />
                Tüm Bayileri Sistemden At
              </button>
            </div>

            {(dashboard.bannedDeviceCount ?? 0) > 0 && (
              <div className="pt-2 border-t border-red-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-red-800">
                  APK Erişimi Kalıcı Engellenen Cihaz Sayısı: {dashboard.bannedDeviceCount}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void runAdminAction(
                      () => clearBannedDevices(token),
                      'Engelli cihaz kayıtları temizlendi.'
                    )
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-700 font-bold hover:bg-slate-200"
                >
                  Cihaz Engellerini Temizle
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
                {dashboard.auditLogs.slice(0, 30).map((log) => (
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
                      {new Date(log.createdAt).toLocaleString('tr-TR')}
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
