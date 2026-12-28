import React, { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import { CaddeGsmLogo } from './CaddeGsmLogo';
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
import {
  SUPER_ADMIN_EMAIL,
  advanceSecretTapState,
  createInitialSecretTapState,
  isSuperAdminEmail,
  type SecretTapState,
} from '../utils/secretAdminGesture';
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
}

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
}) => {
  const isAndroidApk = isAndroidNativeApk();
  const [savedGmails, setSavedGmails] = useState<string[]>(() => loadSavedGmails());

  // Hidden Super Admin entry: strictly invisible unless logo is tapped 9 times consecutively
  const [hiddenAdminOpen, setHiddenAdminOpen] = useState(false);
  const secretTapRef = useRef<SecretTapState>(createInitialSecretTapState());

  // Super Admin state (only visible after 9 consecutive logo taps)
  const [adminEmail, setAdminEmail] = useState(
    () => (isSuperAdminEmail(googleUser?.email) ? SUPER_ADMIN_EMAIL : '')
  );
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminConfirmPasscode, setAdminConfirmPasscode] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [isAdminBusy, setIsAdminBusy] = useState(false);

  // Dealer 2-step state: Step 1 Gmail -> Step 2 Admin-issued Username & Password
  const [dealerStep, setDealerStep] = useState<1 | 2>(
    googleUser?.email && !isSuperAdminEmail(googleUser.email) ? 2 : 1
  );
  const [dealerEmail, setDealerEmail] = useState(
    googleUser?.email && !isSuperAdminEmail(googleUser.email) ? googleUser.email : ''
  );
  const [dealerUsername, setDealerUsername] = useState('');
  const [dealerPassword, setDealerPassword] = useState('');
  const [dealerError, setDealerError] = useState<string | null>(null);
  const [isDealerBusy, setIsDealerBusy] = useState(false);
  const [isGoogleBusy, setIsGoogleBusy] = useState(false);

  useEffect(() => {
    if (!googleUser?.email) return;
    const cleanGoogleEmail = googleUser.email.trim().toLowerCase();
    if (hiddenAdminOpen) {
      if (isSuperAdminEmail(cleanGoogleEmail)) {
        setAdminEmail(cleanGoogleEmail);
        setAdminError(null);
      }
    } else if (!isSuperAdminEmail(cleanGoogleEmail)) {
      setDealerEmail(cleanGoogleEmail);
      setDealerStep(2);
      setDealerError(null);
    }
  }, [googleUser, hiddenAdminOpen]);

  const handleLogoTap = () => {
    const { nextState, unlocked } = advanceSecretTapState(secretTapRef.current, Date.now());
    secretTapRef.current = nextState;
    if (unlocked) {
      setAdminError(null);
      setAdminPasscode('');
      setAdminConfirmPasscode('');
      setHiddenAdminOpen(true);
    }
  };

  const handleCloseHiddenAdmin = () => {
    setHiddenAdminOpen(false);
    setAdminPasscode('');
    setAdminConfirmPasscode('');
    setAdminError(null);
    secretTapRef.current = createInitialSecretTapState();
  };

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!isSuperAdminEmail(cleanEmail)) {
      setAdminError('Bu alana yalnızca tanımlı baş yönetici hesabı ile erişilebilir.');
      return;
    }
    const clean = adminPasscode.trim();
    if (clean.length < 4) {
      setAdminError('Baş yönetici şifresi en az 4 karakter olmalıdır.');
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
      setHiddenAdminOpen(false);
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
    if (!isSuperAdminEmail(cleanEmail)) {
      setAdminError('Yetkisiz hesap. Yalnızca baş yönetici e-posta adresi ile giriş yapılabilir.');
      return;
    }
    if (!adminPasscode.trim()) {
      setAdminError('Baş yönetici şifresini girin.');
      return;
    }
    setIsAdminBusy(true);
    try {
      const res = await loginAdmin(cleanEmail, adminPasscode.trim());
      setSavedGmails(rememberGmail(res.adminEmail || cleanEmail));
      setAdminPasscode('');
      setHiddenAdminOpen(false);
      onAdminAuthenticated(res.token, res.adminEmail || cleanEmail);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Baş yönetici girişi başarısız.');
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
          if (!isSuperAdminEmail(result.email)) {
            setAdminError('Bu Google hesabı baş yönetici yetkisine sahip değil.');
          } else {
            setAdminEmail(result.email);
          }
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
      setDealerError('Geçerli bir e-posta adresi girin.');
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
      setDealerError('Önce bayi e-posta adresinizi girin.');
      return;
    }
    if (!cleanUser || !dealerPassword) {
      setDealerError('Size tanımlanan kullanıcı adı ve şifreyi eksiksiz girin.');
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
        err instanceof Error ? err.message : 'Giriş yapılamadı. Bayi bilgilerinizi kontrol edin.'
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

  // Filter out super admin email from dealer quick-select chips so it is never exposed on dealer screen
  const dealerSavedGmails = savedGmails.filter((mail) => !isSuperAdminEmail(mail));

  // --- Permanent Remote APK Destruction or Device Ban Screen (no visible admin link) ---
  if ((isPermanentlyWiped || isPermanentlyBanned) && !hiddenAdminOpen) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] flex items-center justify-center px-4 py-10">
        <div
          role="alert"
          data-lockdown-type={isPermanentlyWiped ? 'wiped' : 'banned'}
          className="w-full max-w-md rounded-3xl bg-white border border-red-200 p-7 text-center shadow-sm space-y-5"
        >
          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleLogoTap}
              aria-label="Cadde GSM"
              className="focus:outline-none select-none cursor-default"
            >
              <CaddeGsmLogo size="sm" />
            </button>
          </div>
          <div className="w-14 h-14 rounded-2xl bg-red-600 text-white mx-auto flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">
              {isPermanentlyWiped ? 'Uygulama Erişimi İptal Edildi' : 'Cihaz Erişimi Engellendi'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              {lockdownState?.message ||
                networkStatus.deviceReason ||
                (isPermanentlyWiped
                  ? 'Bu cihazın uygulama erişimi uzaktan sıfırlandı ve kalıcı olarak kapatıldı.'
                  : 'Bu cihazın sisteme erişimi güvenlik nedeniyle kapatılmıştır.')}
            </p>
          </div>
          <div className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-xs font-semibold text-red-700">
            {isPermanentlyWiped
              ? 'Yerel oturum ve önbellek kayıtları güvenlik amacıyla temizlendi.'
              : 'Erişim talebi için yetkili birimle iletişime geçiniz.'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFC] to-[#F8FAFC] text-[#0F172A] flex flex-col justify-center px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:py-12">
      <div className="w-full max-w-[440px] mx-auto space-y-6">
        {/* Clean Centered Brand Logo (9 consecutive taps silently opens hidden Super Admin gate) */}
        <header className="flex flex-col items-center text-center">
          <button
            type="button"
            onClick={handleLogoTap}
            aria-label="Cadde GSM"
            data-testid="cadde-gsm-logo-trigger"
            className="rounded-[24px] focus:outline-none select-none active:scale-[0.985] transition-transform"
          >
            <CaddeGsmLogo size="lg" />
          </button>
          <h1 className="mt-5 text-[25px] sm:text-[28px] font-extrabold tracking-[-0.02em] text-[#0F172A] leading-tight">
            CADDE GSM
          </h1>
          <p className="mt-1 text-xs sm:text-sm font-medium text-slate-500">
            {hiddenAdminOpen ? 'Baş Yönetici Güvenli Erişimi' : 'Yetkili Bayi Giriş Portalı'}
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
                    ? 'Erişim Geçici Olarak Durduruldu'
                    : 'Oturumunuz Sonlandırıldı'}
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

        {/* Main Corporate Blue Auth Card */}
        <main className="rounded-3xl bg-white border border-blue-100/90 shadow-[0_8px_30px_rgba(29,78,216,0.08)] overflow-hidden">
          <div className="p-5 sm:p-6">
            {isStatusLoading ? (
              <div className="py-8 text-center text-xs font-medium text-slate-500">
                Sistem bağlantısı hazırlanıyor...
              </div>
            ) : hiddenAdminOpen ? (
              /* ============================================================
                 HIDDEN SUPER ADMIN GATE (Opened ONLY via 9 taps on logo)
              ============================================================ */
              <div className="space-y-4" data-testid="hidden-super-admin-panel">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-blue-950 text-white inline-flex items-center justify-center shrink-0">
                      <Shield className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">
                        {networkStatus.adminConfigured
                          ? 'Baş Yönetici Girişi'
                          : 'Baş Yönetici İlk Kurulum'}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Tek yetkili merkezi yönetim doğrulaması
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseHiddenAdmin}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Kapat
                  </button>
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
                    onClick={() => void handleConnectGmail(SUPER_ADMIN_EMAIL, 'admin')}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-100 active:scale-[0.99] transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Cloud className="w-4 h-4 shrink-0" />
                    {isSuperAdminEmail(googleUser?.email)
                      ? `Firebase Google Doğrulandı: ${googleUser?.email}`
                      : isGoogleBusy
                        ? 'Google Hesabına Bağlanıyor...'
                        : 'Firebase Google Hesabı ile Doğrula'}
                  </button>
                )}

                {!networkStatus.adminConfigured ? (
                  <form onSubmit={handleAdminSetup} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="entry-admin-email"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Baş Yönetici E-posta
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="entry-admin-email"
                          type="email"
                          autoComplete="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="E-posta adresiniz"
                          className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="entry-admin-setup"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Baş Yönetici Şifresi
                      </label>
                      <input
                        id="entry-admin-setup"
                        type="password"
                        autoComplete="new-password"
                        value={adminPasscode}
                        onChange={(e) => setAdminPasscode(e.target.value)}
                        placeholder="Yeni şifrenizi belirleyin"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="entry-admin-confirm"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Şifre Tekrarı
                      </label>
                      <input
                        id="entry-admin-confirm"
                        type="password"
                        autoComplete="new-password"
                        value={adminConfirmPasscode}
                        onChange={(e) => setAdminConfirmPasscode(e.target.value)}
                        placeholder="Şifreyi tekrar girin"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isAdminBusy}
                      className="w-full min-h-[46px] rounded-xl bg-blue-950 text-white text-sm font-bold hover:bg-slate-900 active:scale-[0.99] transition disabled:opacity-50"
                    >
                      {isAdminBusy ? 'Kaydediliyor...' : 'Baş Yönetici Hesabını Oluştur'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleAdminLogin} className="space-y-3.5" noValidate>
                    <div>
                      <label
                        htmlFor="entry-admin-email"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Baş Yönetici E-posta
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="entry-admin-email"
                          type="email"
                          autoComplete="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="E-posta adresiniz"
                          className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="entry-admin-pin"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Şifre
                      </label>
                      <input
                        id="entry-admin-pin"
                        type="password"
                        autoComplete="current-password"
                        value={adminPasscode}
                        onChange={(e) => setAdminPasscode(e.target.value)}
                        placeholder="Şifrenizi girin"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isAdminBusy}
                      className="w-full min-h-[46px] rounded-xl bg-blue-950 text-white text-sm font-bold hover:bg-slate-900 active:scale-[0.99] transition disabled:opacity-50"
                    >
                      {isAdminBusy ? 'Doğrulanıyor...' : 'Baş Yönetici Girişi Yap'}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              /* ============================================================
                 PUBLIC LAUNCH SCREEN: BAYİ GİRİŞİ ONLY (CORPORATE BLUE)
              ============================================================ */
              <div className="space-y-4">
                <div className="text-center pb-1">
                  <h2 className="text-lg font-extrabold text-slate-900">Bayi Girişi</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Size tanımlanan bayi hesap bilgileri ile güvenli giriş yapın
                  </p>
                </div>

                {networkStatus.globalLock && (
                  <div
                    role="alert"
                    className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2"
                  >
                    <Lock className="w-4 h-4 shrink-0 text-amber-700" />
                    <span>
                      {networkStatus.globalLockMessage ||
                        'Sistem bakımda olduğu için girişler geçici olarak kapalıdır.'}
                    </span>
                  </div>
                )}

                {/* 2-Step Corporate Blue Indicator */}
                <div className="flex items-center gap-2 text-xs font-bold">
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      dealerStep === 1 ? 'text-blue-700' : 'text-slate-500'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] ${
                        dealerStep === 1
                          ? 'bg-blue-700 text-white'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      1
                    </span>
                    Bayi E-posta
                  </span>
                  <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      dealerStep === 2 ? 'text-blue-700' : 'text-slate-400'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] ${
                        dealerStep === 2
                          ? 'bg-blue-700 text-white'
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
                  <div className="space-y-3.5">
                    {!isAndroidApk && (
                      <>
                        <button
                          type="button"
                          disabled={isGoogleBusy}
                          onClick={() => void handleConnectGmail(dealerEmail, 'dealer')}
                          className="w-full min-h-[46px] px-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-100 active:scale-[0.99] transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          <Cloud className="w-4 h-4 shrink-0" />
                          {isGoogleBusy
                            ? 'Google Hesabına Bağlanıyor...'
                            : 'Google (Gmail) ile Otomatik Doldur'}
                        </button>

                        <div className="relative flex items-center justify-center">
                          <span className="h-px w-full bg-slate-200" aria-hidden="true" />
                          <span className="bg-white px-3 text-[11px] font-semibold text-slate-400 whitespace-nowrap">
                            veya bayi e-postanızı yazın
                          </span>
                          <span className="h-px w-full bg-slate-200" aria-hidden="true" />
                        </div>
                      </>
                    )}

                    {dealerSavedGmails.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {dealerSavedGmails.map((saved) => (
                          <button
                            key={saved}
                            type="button"
                            onClick={() => {
                              setDealerEmail(saved);
                              setDealerError(null);
                            }}
                            className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition ${
                              dealerEmail.trim().toLowerCase() === saved
                                ? 'bg-blue-700 text-white border-blue-700'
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
                          Bayi E-posta / Gmail Adresi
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
                            className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        className="w-full min-h-[46px] rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 active:scale-[0.99] transition inline-flex items-center justify-center gap-2 shadow-xs"
                      >
                        <span>Devam Et</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                ) : (
                  <form onSubmit={handleDealerLogin} className="space-y-3.5" noValidate>
                    {/* Active Dealer Email summary */}
                    <div className="rounded-xl bg-blue-50/90 border border-blue-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2 text-blue-950 font-semibold">
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate">{dealerEmail}</div>
                          <div className="text-[11px] font-medium text-blue-700">
                            {isCloudVerified &&
                            googleUser?.email?.trim().toLowerCase() === dealerEmail.trim().toLowerCase()
                              ? 'Kişisel Bulut Senkronizasyonu Hazır'
                              : 'Verileriniz yalnızca bu bayi hesabına özel saklanır'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDealerStep(1);
                          setDealerError(null);
                        }}
                        className="text-[11px] font-bold text-blue-800 hover:underline shrink-0 inline-flex items-center gap-0.5"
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
                          {dealerEmail} ile Google Bulutu Bağla
                        </button>
                      )}

                    <div>
                      <label
                        htmlFor="entry-dealer-username"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Kullanıcı Adı
                      </label>
                      <input
                        id="entry-dealer-username"
                        type="text"
                        autoComplete="username"
                        value={dealerUsername}
                        onChange={(e) => setDealerUsername(e.target.value)}
                        placeholder="Bayi kullanıcı adınız"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="entry-dealer-password"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Şifre
                      </label>
                      <input
                        id="entry-dealer-password"
                        type="password"
                        autoComplete="current-password"
                        value={dealerPassword}
                        onChange={(e) => setDealerPassword(e.target.value)}
                        placeholder="Bayi şifreniz"
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isDealerBusy || networkStatus.globalLock}
                      className="w-full min-h-[46px] rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 active:scale-[0.99] transition disabled:opacity-50 shadow-xs"
                    >
                      {isDealerBusy ? 'Doğrulanıyor...' : 'Bayi Girişi Yap'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </main>

        <footer className="text-center text-[11px] font-medium text-slate-400">
          Cadde GSM · Yetkili Bayi Sistemi
        </footer>
      </div>
    </div>
  );
};
