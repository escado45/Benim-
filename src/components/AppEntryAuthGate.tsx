import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Lock,
  Mail,
  Shield,
  ShieldAlert,
  Store,
} from 'lucide-react';
import { CaddeGsmLogo } from './CaddeGsmLogo';
import { GatewayConnectionBar } from './GatewayConnectionBar';
import {
  DealerApiError,
  loginAdmin,
  loginDealer,
  setupAdminPasscode,
} from '../services/dealerNetworkApi';
import {
  isAndroidNativeApk,
  loadSavedGmails,
  rememberGmail,
} from '../utils/runtimeEnv';
import type {
  DealerSessionProfile,
  NetworkStatusSummary,
} from '../types/dealerNetwork';

export interface AppLockdownState {
  type: 'wiped' | 'banned' | 'locked' | 'kicked';
  message: string;
}

interface AppEntryAuthGateProps {
  networkStatus: NetworkStatusSummary;
  isStatusLoading: boolean;
  googleUser: User | null;
  isCloudVerified: boolean;
  lockdownState: AppLockdownState | null;
  onClearLockdown: () => void;
  onGoogleSignIn: (
    expectedEmail?: string
  ) => Promise<{ ok: boolean; email?: string; error?: string }>;
  onAdminAuthenticated: (token: string, adminEmail: string) => void;
  onDealerAuthenticated: (token: string, dealer: DealerSessionProfile) => void;
  onSecurityEnforced: (
    type: 'wiped' | 'banned' | 'locked' | 'kicked',
    message: string
  ) => Promise<void>;
  onGatewayChanged: () => void;
}

type EntryTab = 'admin' | 'dealer';

export const AppEntryAuthGate: React.FC<AppEntryAuthGateProps> = ({
  networkStatus,
  isStatusLoading,
  googleUser,
  isCloudVerified,
  lockdownState,
  onClearLockdown,
  onGoogleSignIn,
  onAdminAuthenticated,
  onDealerAuthenticated,
  onSecurityEnforced,
  onGatewayChanged,
}) => {
  const isAndroidApk = isAndroidNativeApk();
  const [savedGmails, setSavedGmails] = useState<string[]>(() => loadSavedGmails());
  const [activeTab, setActiveTab] = useState<EntryTab>('admin');
  const [adminRecoveryOpen, setAdminRecoveryOpen] = useState(false);

  // Admin state (own Gmail + Passcode)
  const [adminEmail, setAdminEmail] = useState(
    () => googleUser?.email ?? loadSavedGmails()[0] ?? ''
  );
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminConfirmPasscode, setAdminConfirmPasscode] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [isAdminBusy, setIsAdminBusy] = useState(false);

  // Dealer 2-step state: Step 1 Gmail -> Step 2 Admin-issued Username & Password
  const [dealerStep, setDealerStep] = useState<1 | 2>(googleUser?.email ? 2 : 1);
  const [dealerEmail, setDealerEmail] = useState(googleUser?.email ?? '');
  const [dealerUsername, setDealerUsername] = useState('');
  const [dealerPassword, setDealerPassword] = useState('');
  const [dealerError, setDealerError] = useState<string | null>(null);
  const [isDealerBusy, setIsDealerBusy] = useState(false);
  const [isGoogleBusy, setIsGoogleBusy] = useState(false);

  useEffect(() => {
    if (googleUser?.email) {
      const cleanGoogleEmail = googleUser.email.trim().toLowerCase();
      if (activeTab === 'admin') {
        setAdminEmail(cleanGoogleEmail);
        setAdminError(null);
      } else {
        setDealerEmail(cleanGoogleEmail);
        setDealerStep(2);
        setDealerError(null);
      }
    }
  }, [activeTab, googleUser]);

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAdminError('Geçerli bir yönetici Gmail / e-posta adresi girin.');
      return;
    }
    const clean = adminPasscode.trim();
    if (clean.length < 4) {
      setAdminError('Yönetici şifresi en az 4 karakter olmalıdır.');
      return;
    }
    if (clean !== adminConfirmPasscode.trim()) {
      setAdminError('Girilen iki şifre eşleşmiyor.');
      return;
    }
    setIsAdminBusy(true);
    try {
      const res = await setupAdminPasscode(cleanEmail, clean);
      setSavedGmails(rememberGmail(res.adminEmail || cleanEmail));
      setAdminPasscode('');
      setAdminConfirmPasscode('');
      setAdminRecoveryOpen(false);
      onAdminAuthenticated(res.token, res.adminEmail || cleanEmail);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'İlk kurulum tamamlanamadı.');
    } finally {
      setIsAdminBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAdminError('Yönetici Gmail adresinizi girin.');
      return;
    }
    if (!adminPasscode.trim()) {
      setAdminError('Yönetici şifresini girin.');
      return;
    }
    setIsAdminBusy(true);
    try {
      const res = await loginAdmin(cleanEmail, adminPasscode.trim());
      setSavedGmails(rememberGmail(res.adminEmail || cleanEmail));
      setAdminPasscode('');
      setAdminRecoveryOpen(false);
      onAdminAuthenticated(res.token, res.adminEmail || cleanEmail);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Yönetici girişi başarısız.');
    } finally {
      setIsAdminBusy(false);
    }
  };

  const handleConnectGmail = async (expectedEmail?: string, target: 'admin' | 'dealer' = 'dealer') => {
    if (target === 'admin') {
      setAdminError(null);
    } else {
      setDealerError(null);
    }
    setIsGoogleBusy(true);
    try {
      const result = await onGoogleSignIn(expectedEmail);
      if (!result.ok) {
        const msg =
          result.error ||
          'Google penceresi açılamadı. Aşağıdan Gmail adresinizi yazarak devam edebilirsiniz.';
        if (target === 'admin') setAdminError(msg);
        else setDealerError(msg);
      } else if (result.email) {
        setSavedGmails(rememberGmail(result.email));
        if (target === 'admin') {
          setAdminEmail(result.email);
        } else {
          setDealerEmail(result.email);
          setDealerStep(2);
        }
      }
    } catch {
      const msg = 'Google penceresi açılamadı. Aşağıdan Gmail adresinizi yazarak devam edebilirsiniz.';
      if (target === 'admin') setAdminError(msg);
      else setDealerError(msg);
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const handleContinueWithEmail = (e: React.FormEvent) => {
    e.preventDefault();
    setDealerError(null);
    const clean = dealerEmail.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setDealerError('Geçerli bir Gmail / e-posta adresi girin.');
      return;
    }
    setSavedGmails(rememberGmail(clean));
    setDealerEmail(clean);
    setDealerStep(2);
  };

  const handleDealerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setDealerError(null);
    const cleanEmail = dealerEmail.trim().toLowerCase();
    const cleanUser = dealerUsername.trim();
    if (!cleanEmail) {
      setDealerStep(1);
      setDealerError('Önce Gmail adresinizi ekleyin.');
      return;
    }
    if (!cleanUser || !dealerPassword) {
      setDealerError('Yöneticinin verdiği kullanıcı adı ve şifreyi eksiksiz girin.');
      return;
    }

    setIsDealerBusy(true);
    try {
      const res = await loginDealer({
        email: cleanEmail,
        username: cleanUser,
        password: dealerPassword,
      });
      setDealerPassword('');
      onDealerAuthenticated(res.token, res.dealer);
    } catch (err) {
      if (err instanceof DealerApiError) {
        if (err.code === 'REMOTE_WIPED') {
          await onSecurityEnforced('wiped', err.message);
          return;
        }
        if (err.code === 'DEVICE_BANNED') {
          await onSecurityEnforced('banned', err.message);
          return;
        }
        if (err.code === 'DEALER_LOCKED' || err.code === 'GLOBAL_LOCKED') {
          await onSecurityEnforced('locked', err.message);
          return;
        }
      }
      setDealerError(
        err instanceof Error ? err.message : 'Giriş yapılamadı. Yönetici bilgilerinizi kontrol edin.'
      );
    } finally {
      setIsDealerBusy(false);
    }
  };

  const isPermanentlyWiped =
    lockdownState?.type === 'wiped' || networkStatus.deviceStatus === 'wiped';
  const isPermanentlyBanned =
    !isPermanentlyWiped &&
    (lockdownState?.type === 'banned' ||
      networkStatus.deviceStatus === 'banned' ||
      Boolean(networkStatus.deviceBanned));

  // --- Permanent Remote APK Destruction or Device Ban Screen ---
  if ((isPermanentlyWiped || isPermanentlyBanned) && !adminRecoveryOpen) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] flex items-center justify-center px-4 py-10">
        <div
          role="alert"
          data-lockdown-type={isPermanentlyWiped ? 'wiped' : 'banned'}
          className="w-full max-w-md rounded-3xl bg-white border border-red-200 p-7 text-center shadow-sm space-y-5"
        >
          <div className="w-16 h-16 rounded-2xl bg-red-600 text-white mx-auto flex items-center justify-center">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">
              {isPermanentlyWiped
                ? 'APK Erişimi Uzaktan İmha Edildi'
                : 'Cihaz Yönetici Tarafından Banlandı'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              {lockdownState?.message ||
                networkStatus.deviceReason ||
                (isPermanentlyWiped
                  ? 'Bu cihazın uygulama erişimi yönetici tarafından uzaktan sıfırlandı ve kalıcı olarak engellendi. Uygulama bu cihazda kullanılamaz.'
                  : 'Bu cihazın sisteme girişi yönetici tarafından banlandı. Yönetici izni olmadan uygulama kullanılamaz.')}
            </p>
          </div>
          <div className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-xs font-semibold text-red-700">
            {isPermanentlyWiped
              ? 'Yerel veriler, önbellek ve oturum anahtarları güvenlik nedeniyle kalıcı olarak temizlendi.'
              : 'Cihaz kimliğiniz yönetici güvenlik listesinde engelli durumdadır.'}
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                setAdminRecoveryOpen(true);
                setActiveTab('admin');
              }}
              className="text-xs font-semibold text-slate-400 hover:text-slate-700 underline underline-offset-4 transition-colors"
            >
              Yönetici Kurtarma Girişi
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-[#0F172A] flex flex-col justify-center px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:py-12">
      <div className="w-full max-w-[460px] mx-auto space-y-6">
        {/* Brand Header */}
        <header className="flex flex-col items-center text-center">
          <CaddeGsmLogo size="lg" />
          <h1 className="mt-5 text-[24px] sm:text-[28px] font-extrabold tracking-[-0.02em] text-[#0F172A] leading-tight text-balance">
            Cadde GSM Android Servis
          </h1>
          <p className="mt-1 text-xs sm:text-sm font-medium text-slate-500">
            Turgutlu · Yönetici ve Bayi Güvenli Giriş Portalı
          </p>
        </header>

        {/* Transient Locked / Kicked Banner */}
        {lockdownState &&
          lockdownState.type !== 'wiped' &&
          lockdownState.type !== 'banned' && (
          <div
            role="alert"
            data-lockdown-type={lockdownState.type}
            className={`rounded-2xl border p-4 flex items-start gap-3 text-xs font-semibold ${
              lockdownState.type === 'locked'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-100 border-slate-200 text-slate-800'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <div>
                {lockdownState.type === 'locked'
                  ? 'Erişim Yönetici Tarafından Kilitlendi'
                  : 'Oturum Yönetici Tarafından Sonlandırıldı'}
              </div>
              <p className="font-normal leading-relaxed">{lockdownState.message}</p>
            </div>
            <button
              type="button"
              onClick={onClearLockdown}
              className="text-[11px] font-bold underline shrink-0"
            >
              Kapat
            </button>
          </div>
        )}

        {/* Main 2-Tab Auth Card */}
        <main className="rounded-3xl bg-white border border-slate-200/90 shadow-[0_4px_24px_rgba(15,23,42,0.05)] overflow-hidden">
          {/* 2 Entry Tabs: Yönetici Girişi | Bayi Girişi */}
          <div
            role="tablist"
            aria-label="Giriş Türü Seçimi"
            className="grid grid-cols-2 p-2 bg-slate-100/80 border-b border-slate-200/70 gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'admin'}
              onClick={() => {
                setActiveTab('admin');
                setAdminError(null);
              }}
              className={`min-h-[48px] px-3 rounded-2xl text-sm font-bold transition flex items-center justify-center gap-2 whitespace-nowrap ${
                activeTab === 'admin'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Shield className="w-4 h-4 shrink-0" />
              <span>Yönetici Girişi</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dealer'}
              disabled={isPermanentlyWiped || isPermanentlyBanned}
              onClick={() => {
                setActiveTab('dealer');
                setDealerError(null);
              }}
              className={`min-h-[48px] px-3 rounded-2xl text-sm font-bold transition flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40 ${
                activeTab === 'dealer'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Store className="w-4 h-4 shrink-0" />
              <span>Bayi Girişi</span>
            </button>
          </div>

          <div className="p-5 sm:p-6">
            {isStatusLoading ? (
              <div className="py-8 text-center text-xs font-medium text-slate-500">
                Güvenlik durumu doğrulanıyor...
              </div>
            ) : activeTab === 'admin' ? (
              /* ============================================================
                 TAB 1: YÖNETİCİ GİRİŞİ (KENDİ GMAIL SENKRON + TAM YETKİ)
              ============================================================ */
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {networkStatus.adminConfigured
                      ? 'Tam Yetkili Yönetici Girişi'
                      : 'İlk Kurulum — Yönetici Gmail ve Şifre'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    {networkStatus.adminConfigured
                      ? 'Yönetici verileriniz yalnızca kendi Gmail hesabınızla senkronize olur; bayilerin verilerinden tamamen izoledir.'
                      : 'Kendi Gmail adresinizi ve yönetici şifrenizi bir kez tanımlayın; verileriniz yalnızca sizin Gmail hesabınıza eşitlenir.'}
                  </p>
                </div>

                {adminError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
                  >
                    {adminError}
                  </div>
                )}

                {!isAndroidApk && (
                  <button
                    type="button"
                    disabled={isGoogleBusy}
                    onClick={() => void handleConnectGmail(adminEmail, 'admin')}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-100 active:scale-[0.99] transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Cloud className="w-4 h-4 shrink-0" />
                    {googleUser?.email && adminEmail.trim().toLowerCase() === googleUser.email.toLowerCase()
                      ? `Google Bağlandı: ${googleUser.email}`
                      : isGoogleBusy
                        ? 'Google Hesabına Bağlanıyor...'
                        : 'Yönetici Gmail Hesabı ile Bağlan'}
                  </button>
                )}

                {savedGmails.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedGmails.map((saved) => (
                      <button
                        key={saved}
                        type="button"
                        onClick={() => {
                          setAdminEmail(saved);
                          setAdminError(null);
                        }}
                        className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition ${
                          adminEmail.trim().toLowerCase() === saved
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {saved}
                      </button>
                    ))}
                  </div>
                )}

                {!networkStatus.adminConfigured ? (
                  <form onSubmit={handleAdminSetup} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="entry-admin-email"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Yönetici Gmail Adresi *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="entry-admin-email"
                          type="email"
                          autoComplete="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="yonetici@gmail.com"
                          className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="entry-admin-setup"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Yönetici Şifresi *
                      </label>
                      <input
                        id="entry-admin-setup"
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        value={adminPasscode}
                        onChange={(e) => setAdminPasscode(e.target.value)}
                        placeholder="Yönetici şifrenizi belirleyin"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="entry-admin-confirm"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Şifreyi Doğrulayın *
                      </label>
                      <input
                        id="entry-admin-confirm"
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        value={adminConfirmPasscode}
                        onChange={(e) => setAdminConfirmPasscode(e.target.value)}
                        placeholder="Şifreyi tekrar girin"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isAdminBusy}
                      className="w-full min-h-[48px] rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 active:scale-[0.99] transition disabled:opacity-50"
                    >
                      {isAdminBusy ? 'Kaydediliyor...' : 'Yönetici Hesabını Kaydet ve Gir'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleAdminLogin} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="entry-admin-email"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Yönetici Gmail Adresi *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="entry-admin-email"
                          type="email"
                          autoComplete="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="yonetici@gmail.com"
                          className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="entry-admin-pin"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Yönetici Şifresi *
                      </label>
                      <input
                        id="entry-admin-pin"
                        type="password"
                        inputMode="numeric"
                        autoComplete="current-password"
                        value={adminPasscode}
                        onChange={(e) => setAdminPasscode(e.target.value)}
                        placeholder="Yönetici şifrenizi girin"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isAdminBusy}
                      className="w-full min-h-[48px] rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 active:scale-[0.99] transition disabled:opacity-50"
                    >
                      {isAdminBusy ? 'Doğrulanıyor...' : 'Tam Yetkili Yönetici Girişi'}
                    </button>
                  </form>
                )}

                {(isPermanentlyWiped || isPermanentlyBanned) && (
                  <button
                    type="button"
                    onClick={() => setAdminRecoveryOpen(false)}
                    className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-800 pt-1"
                  >
                    Geri Dön
                  </button>
                )}
              </div>
            ) : (
              /* ============================================================
                 TAB 2: BAYİ GİRİŞİ (ADIM 1: GMAIL -> ADIM 2: KULLANICI ADI & ŞİFRE)
              ============================================================ */
              <div className="space-y-4">
                {networkStatus.globalLock && (
                  <div
                    role="alert"
                    className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2"
                  >
                    <Lock className="w-4 h-4 shrink-0 text-amber-700" />
                    <span>
                      {networkStatus.globalLockMessage ||
                        'Sistem şu anda yönetici tarafından kilitlidir.'}
                    </span>
                  </div>
                )}

                {/* 2-Step Progress Indicator */}
                <div className="flex items-center gap-2 text-xs font-bold">
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      dealerStep === 1 ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] ${
                        dealerStep === 1
                          ? 'bg-emerald-700 text-white'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      1
                    </span>
                    Gmail Ekle
                  </span>
                  <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      dealerStep === 2 ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] ${
                        dealerStep === 2
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      2
                    </span>
                    Kullanıcı Adı &amp; Şifre
                  </span>
                </div>

                {dealerError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
                  >
                    {dealerError}
                  </div>
                )}

                {dealerStep === 1 ? (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        1. Adım: Gmail Hesabınızı Ekleyin
                      </h2>
                      <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                        Tüm servis, stok, veresiye ve kasa verileriniz Gmail bulut hesabınızla otomatik senkronize çalışır ve hiçbir veriniz kaybolmaz.
                      </p>
                    </div>

                    {!isAndroidApk && (
                      <>
                        <button
                          type="button"
                          disabled={isGoogleBusy}
                          onClick={() => void handleConnectGmail(dealerEmail, 'dealer')}
                          className="w-full min-h-[48px] px-4 rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 active:scale-[0.99] transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          <Cloud className="w-4 h-4 shrink-0" />
                          {isGoogleBusy
                            ? 'Google Hesabına Bağlanıyor...'
                            : 'Google (Gmail) Hesabı ile Bağlan'}
                        </button>

                        <div className="relative flex items-center justify-center">
                          <span className="h-px w-full bg-slate-200" aria-hidden="true" />
                          <span className="bg-white px-3 text-[11px] font-semibold text-slate-400 whitespace-nowrap">
                            veya Gmail adresinizi yazın
                          </span>
                          <span className="h-px w-full bg-slate-200" aria-hidden="true" />
                        </div>
                      </>
                    )}

                    {savedGmails.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {savedGmails.map((saved) => (
                          <button
                            key={saved}
                            type="button"
                            onClick={() => {
                              setDealerEmail(saved);
                              setDealerError(null);
                            }}
                            className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition ${
                              dealerEmail.trim().toLowerCase() === saved
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {saved}
                          </button>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleContinueWithEmail} className="space-y-3" noValidate>
                      <div>
                        <label
                          htmlFor="entry-dealer-email"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Bayi Gmail Adresi *
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="entry-dealer-email"
                            type="email"
                            autoComplete="email"
                            value={dealerEmail}
                            onChange={(e) => setDealerEmail(e.target.value)}
                            placeholder="bayiniz@gmail.com"
                            className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        className="w-full min-h-[46px] rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 active:scale-[0.99] transition inline-flex items-center justify-center gap-2"
                      >
                        <span>Gmail ile Devam Et</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                ) : (
                  <form onSubmit={handleDealerLogin} className="space-y-3.5" noValidate>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        2. Adım: Bayi Kullanıcı Adı ve Şifre
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">
                        Yöneticinin size tanımladığı kullanıcı adı ve şifre ile kendi özel alanınıza giriş yapın.
                      </p>
                    </div>

                    {/* Active Gmail summary */}
                    <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2 text-emerald-900 font-semibold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate">{dealerEmail}</div>
                          <div className="text-[11px] font-medium text-emerald-700">
                            {isCloudVerified &&
                            googleUser?.email?.trim().toLowerCase() === dealerEmail.trim().toLowerCase()
                              ? 'Kişisel Gmail Bulut Senkronizasyonu Aktif'
                              : 'Giriş sonrası yalnızca bu Gmail adresine eşitlenir'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDealerStep(1);
                          setDealerError(null);
                        }}
                        className="text-[11px] font-bold text-emerald-800 hover:underline shrink-0 inline-flex items-center gap-0.5"
                      >
                        <ArrowLeft className="w-3 h-3" />
                        Değiştir
                      </button>
                    </div>

                    {!isAndroidApk &&
                      googleUser?.email?.trim().toLowerCase() !== dealerEmail.trim().toLowerCase() && (
                        <button
                          type="button"
                          disabled={isGoogleBusy}
                          onClick={() => void handleConnectGmail(dealerEmail, 'dealer')}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-100 transition inline-flex items-center justify-center gap-1.5"
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          {dealerEmail} ile Google Senkronizasyonunu Bağla
                        </button>
                      )}

                    <div>
                      <label
                        htmlFor="entry-dealer-username"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Kullanıcı Adı *
                      </label>
                      <input
                        id="entry-dealer-username"
                        type="text"
                        autoComplete="username"
                        value={dealerUsername}
                        onChange={(e) => setDealerUsername(e.target.value)}
                        placeholder="Yöneticinin verdiği kullanıcı adı"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="entry-dealer-password"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Şifre *
                      </label>
                      <input
                        id="entry-dealer-password"
                        type="password"
                        autoComplete="current-password"
                        value={dealerPassword}
                        onChange={(e) => setDealerPassword(e.target.value)}
                        placeholder="Yöneticinin verdiği şifre"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isDealerBusy || networkStatus.globalLock}
                      className="w-full min-h-[48px] rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 active:scale-[0.99] transition disabled:opacity-50"
                    >
                      {isDealerBusy ? 'Doğrulanıyor...' : 'Bayi Olarak Giriş Yap'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </main>

        <GatewayConnectionBar onGatewayChanged={onGatewayChanged} compact />

        <footer className="text-center text-[11px] font-medium text-slate-400">
          Cadde GSM Turgutlu · Uçtan Uca Korumalı Yetkili Erişim
        </footer>
      </div>
    </div>
  );
};
