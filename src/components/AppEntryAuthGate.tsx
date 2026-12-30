import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Cloud,
  FileText,
  KeyRound,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { CaddeGsmLogo } from './CaddeGsmLogo';
import { KvkkModal } from './KvkkModal';
import {
  mapFirebaseAuthError,
  reloadCurrentUser,
  sendCurrentUserEmailVerification,
  sendDealerPasswordReset,
  signInWithEmailPassword,
  signOutUser,
} from '../firebase';
import {
  DealerApiError,
  getOrCreateDeviceId,
  loginAdmin,
  loginDealer,
} from '../services/dealerNetworkApi';
import {
  checkCentralDeviceRevoked,
  getDealerProfileByUid,
  getOrInitSuperAdminProfile,
  recordDealerActivity,
  upsertCentralDevice,
  upsertDealerCredential,
} from '../services/firebaseDealerService';
import { collectClientDeviceInfo } from '../utils/deviceIdentity';
import { canDealerAccessSystem } from '../utils/dealerDirectory';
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
  lockdownState: AppLockdownState | null;
  onClearLockdown: () => void;
  onGoogleSignIn: (
    expectedEmail?: string
  ) => Promise<{ ok: boolean; email?: string; error?: string }>;
  onAdminAuthenticated: (
    token: string | null,
    adminEmail: string,
    options?: { uid?: string; requirePasswordChange?: boolean }
  ) => void;
  onDealerAuthenticated: (token: string | null, dealer: DealerSessionProfile) => void;
  onSecurityEnforced: (
    type: 'wiped' | 'banned' | 'locked' | 'kicked',
    message: string
  ) => Promise<void>;
}

function buildDeviceIdentityCode(deviceId: string): string {
  const clean = deviceId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `CGM-${clean.slice(-6).padStart(6, '0')}`;
}

export const AppEntryAuthGate: React.FC<AppEntryAuthGateProps> = ({
  networkStatus,
  isStatusLoading,
  googleUser,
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
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminVerifyPending, setAdminVerifyPending] = useState(false);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const [isAdminBusy, setIsAdminBusy] = useState(false);

  // Public Dealer login state (Email + Password via real Firebase Auth)
  const [dealerEmail, setDealerEmail] = useState('');
  const [dealerPassword, setDealerPassword] = useState('');
  const [dealerError, setDealerError] = useState<string | null>(null);
  const [isDealerBusy, setIsDealerBusy] = useState(false);
  const [isGoogleBusy, setIsGoogleBusy] = useState(false);
  const [showKvkkModal, setShowKvkkModal] = useState(false);

  useEffect(() => {
    if (!googleUser?.email) return;
    const clean = googleUser.email.trim().toLowerCase();
    if (hiddenAdminOpen && isSuperAdminEmail(clean)) {
      setAdminEmail(clean);
    }
  }, [googleUser, hiddenAdminOpen]);

  const handleLogoTap = () => {
    const { nextState, unlocked } = advanceSecretTapState(secretTapRef.current, Date.now());
    secretTapRef.current = nextState;
    if (unlocked) {
      setAdminError(null);
      setAdminNotice(null);
      setAdminVerifyPending(false);
      setAdminPassword('');
      setHiddenAdminOpen(true);
    }
  };

  const handleCloseHiddenAdmin = () => {
    setHiddenAdminOpen(false);
    setAdminPassword('');
    setAdminError(null);
    setAdminNotice(null);
    setAdminVerifyPending(false);
    secretTapRef.current = createInitialSecretTapState();
  };

  const completeSuperAdminFirebaseLogin = async (
    uid: string,
    email: string,
    providerId: 'password' | 'google.com',
    enteredPassword?: string
  ) => {
    const profile = await getOrInitSuperAdminProfile(uid, email, providerId);
    const rawDeviceId = getOrCreateDeviceId();
    const clientInfo = collectClientDeviceInfo(email);
    await upsertCentralDevice({
      deviceId: rawDeviceId,
      identityCode: buildDeviceIdentityCode(rawDeviceId),
      dealerUid: uid,
      dealerId: 'SUPER-ADMIN',
      dealerName: 'Cadde GSM Baş Yönetici',
      email,
      city: 'Merkez',
      role: 'admin',
      platform: clientInfo.platform,
      deviceModel: clientInfo.deviceModel,
      osVersion: clientInfo.osVersion,
      appVersion: clientInfo.appVersion,
    });

    // Silently sync Express admin session if available (non-blocking)
    let expressToken: string | null = null;
    if (enteredPassword) {
      try {
        const res = await loginAdmin(email, enteredPassword);
        expressToken = res.token;
      } catch {
        // Firebase Auth is primary source of truth; Express token is optional
      }
    }

    setSavedGmails(rememberGmail(email));
    setAdminPassword('');
    setAdminVerifyPending(false);
    setHiddenAdminOpen(false);
    onAdminAuthenticated(expressToken, email, {
      uid,
      requirePasswordChange: providerId === 'password' && !profile.passwordChanged,
    });
  };

  const handleAdminEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setAdminNotice(null);
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!isSuperAdminEmail(cleanEmail)) {
      setAdminError('Yetkisiz hesap. Yalnızca baş yönetici e-posta adresi ile giriş yapılabilir.');
      return;
    }
    if (!adminPassword.trim()) {
      setAdminError('Baş yönetici şifresini girin.');
      return;
    }

    setIsAdminBusy(true);
    try {
      const cred = await signInWithEmailPassword(cleanEmail, adminPassword.trim());
      try {
        await completeSuperAdminFirebaseLogin(
          cred.user.uid,
          cleanEmail,
          'password',
          adminPassword.trim()
        );
      } catch (firestoreErr) {
        const errText = firestoreErr instanceof Error ? firestoreErr.message : '';
        if (errText.includes('Missing or insufficient permissions') && !cred.user.emailVerified) {
          try {
            await sendCurrentUserEmailVerification();
          } catch {
            // Ignore rate-limit if already sent recently
          }
          setAdminVerifyPending(true);
          setAdminNotice(
            `${cleanEmail} adresine güvenlik doğrulama bağlantısı gönderildi. E-postadaki bağlantıya tıkladıktan sonra "Doğrulamayı Kontrol Et" butonuna basın veya Google ile anında doğrulayın.`
          );
          return;
        }
        throw firestoreErr;
      }
    } catch (err) {
      setAdminError(mapFirebaseAuthError(err));
    } finally {
      setIsAdminBusy(false);
    }
  };

  const handleCheckAdminVerification = async () => {
    setAdminError(null);
    setIsAdminBusy(true);
    try {
      const verified = await reloadCurrentUser();
      if (!verified) {
        setAdminError('E-posta doğrulaması henüz tamamlanmamış. Gelen kutunuzdaki bağlantıya tıklayın.');
        return;
      }
      const { auth } = await import('../firebase');
      const uid = auth.currentUser?.uid || googleUser?.uid || '';
      const cleanEmail =
        auth.currentUser?.email?.trim().toLowerCase() ||
        adminEmail.trim().toLowerCase() ||
        SUPER_ADMIN_EMAIL;
      if (!uid) {
        setAdminError('Firebase oturumu yenilenemedi. Şifrenizle tekrar giriş yapın.');
        return;
      }
      await completeSuperAdminFirebaseLogin(uid, cleanEmail, 'password', adminPassword.trim());
    } catch (err) {
      setAdminError(mapFirebaseAuthError(err));
    } finally {
      setIsAdminBusy(false);
    }
  };

  const handleAdminGoogleSignIn = async () => {
    setAdminError(null);
    setAdminNotice(null);
    setIsGoogleBusy(true);
    try {
      const result = await onGoogleSignIn(SUPER_ADMIN_EMAIL);
      if (!result.ok) {
        setAdminError(
          result.error || 'Google doğrulama penceresi açılamadı. E-posta ve şifre ile giriş yapın.'
        );
        return;
      }
      const signedEmail = (result.email ?? '').trim().toLowerCase();
      if (!isSuperAdminEmail(signedEmail)) {
        await signOutUser().catch(() => undefined);
        setAdminError('Bu Google hesabı baş yönetici yetkisine sahip değil.');
        return;
      }
      const { auth } = await import('../firebase');
      if (!auth.currentUser) {
        setAdminError('Firebase oturumu başlatılamadı.');
        return;
      }
      await completeSuperAdminFirebaseLogin(auth.currentUser.uid, signedEmail, 'google.com');
    } catch (err) {
      setAdminError(mapFirebaseAuthError(err));
    } finally {
      setIsGoogleBusy(false);
    }
  };

  const handleSendAdminPasswordReset = async () => {
    setAdminError(null);
    setAdminNotice(null);
    setIsAdminBusy(true);
    try {
      await sendDealerPasswordReset(SUPER_ADMIN_EMAIL);
      setAdminNotice(
        `${SUPER_ADMIN_EMAIL} adresine Firebase şifre belirleme / sıfırlama bağlantısı gönderildi. Gelen kutunuzdaki (veya Spam) bağlantıya tıklayıp şifrenizi belirledikten sonra giriş yapabilirsiniz.`
      );
    } catch (err) {
      setAdminError(mapFirebaseAuthError(err));
    } finally {
      setIsAdminBusy(false);
    }
  };

  const handleDealerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setDealerError(null);
    const cleanEmail = dealerEmail.trim().toLowerCase();
    const cleanPassword = dealerPassword;

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setDealerError('Geçerli bir bayi e-posta adresi girin.');
      return;
    }
    if (isSuperAdminEmail(cleanEmail)) {
      setDealerError('Bu ekran yalnızca yetkili bayi girişleri içindir.');
      return;
    }
    if (!cleanPassword || cleanPassword.length < 4) {
      setDealerError('Bayi şifrenizi eksiksiz girin.');
      return;
    }

    setIsDealerBusy(true);
    try {
      // 1. Primary path: Real Firebase Authentication + Centralized Firestore dealers/{uid}
      const cred = await signInWithEmailPassword(cleanEmail, cleanPassword);
      const dealerProfile = await getDealerProfileByUid(cred.user.uid);
      const accessCheck = canDealerAccessSystem(dealerProfile);
      if (!accessCheck.allowed || !dealerProfile) {
        await signOutUser().catch(() => undefined);
        setDealerError(accessCheck.allowed ? 'Bayi profili doğrulanamadı.' : accessCheck.reason);
        return;
      }

      // Check centralized device revocation before letting dealer in
      const rawDeviceId = getOrCreateDeviceId();
      const deviceCheck = await checkCentralDeviceRevoked(cred.user.uid, rawDeviceId);
      if (deviceCheck.revoked) {
        await signOutUser().catch(() => undefined);
        await onSecurityEnforced(
          'banned',
          deviceCheck.reason || 'Bu cihazın erişimi baş yönetici tarafından iptal edilmiştir.'
        );
        return;
      }

      // Update lastLoginAt / lastActiveAt, sync active credential for Super Admin, & register device centrally
      const clientInfo = collectClientDeviceInfo(cleanEmail);
      await Promise.allSettled([
        recordDealerActivity(cred.user.uid, { isLogin: true }),
        upsertDealerCredential(cred.user.uid, dealerProfile.email, cleanPassword, 'dealer'),
        upsertCentralDevice({
          deviceId: rawDeviceId,
          identityCode: buildDeviceIdentityCode(rawDeviceId),
          dealerUid: cred.user.uid,
          dealerId: dealerProfile.dealerId,
          dealerName: dealerProfile.dealerName,
          email: dealerProfile.email,
          city: dealerProfile.city,
          role: 'dealer',
          platform: clientInfo.platform,
          deviceModel: clientInfo.deviceModel,
          osVersion: clientInfo.osVersion,
          appVersion: clientInfo.appVersion,
        }),
      ]);

      setSavedGmails(rememberGmail(dealerProfile.email));
      setDealerPassword('');
      onDealerAuthenticated(null, {
        id: dealerProfile.uid,
        uid: dealerProfile.uid,
        dealerId: dealerProfile.dealerId,
        dealerName: dealerProfile.dealerName,
        city: dealerProfile.city,
        email: dealerProfile.email,
        phone: dealerProfile.phone,
        username: dealerProfile.username,
        status: dealerProfile.status === 'active' ? 'active' : 'locked',
        canSharePool: dealerProfile.canSharePool,
        mustChangePassword: dealerProfile.mustChangePassword,
        authSource: 'firebase',
      });
    } catch (firebaseErr) {
      // Optional legacy fallback for existing Express-only dealers created prior to Firebase Auth migration
      const code =
        typeof firebaseErr === 'object' && firebaseErr !== null && 'code' in firebaseErr
          ? String((firebaseErr as { code?: unknown }).code ?? '')
          : '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password'
      ) {
        try {
          const usernameGuess = cleanEmail.split('@')[0] || cleanEmail;
          const legacyRes = await loginDealer({
            email: cleanEmail,
            username: usernameGuess,
            password: cleanPassword,
          });
          setSavedGmails(rememberGmail(cleanEmail));
          setDealerPassword('');
          onDealerAuthenticated(legacyRes.token, {
            ...legacyRes.dealer,
            authSource: 'express',
          });
          return;
        } catch (legacyErr) {
          if (legacyErr instanceof DealerApiError) {
            if (legacyErr.code === 'REMOTE_WIPED') {
              await onSecurityEnforced('wiped', legacyErr.message);
              return;
            }
            if (legacyErr.code === 'DEVICE_BANNED') {
              await onSecurityEnforced('banned', legacyErr.message);
              return;
            }
            if (legacyErr.code === 'DEALER_LOCKED' || legacyErr.code === 'GLOBAL_LOCKED') {
              await onSecurityEnforced('locked', legacyErr.message);
              return;
            }
          }
        }
      }
      setDealerError(mapFirebaseAuthError(firebaseErr));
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

  const dealerSavedGmails = savedGmails.filter((mail) => !isSuperAdminEmail(mail));

  // --- Permanent Remote APK Destruction or Device Ban Screen ---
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
      <div className="w-full max-w-[430px] mx-auto space-y-6">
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
          <h1 className="mt-5 text-[26px] sm:text-[29px] font-extrabold tracking-[-0.02em] text-[#0F172A] leading-tight">
            CADDE GSM
          </h1>
          <p className="mt-1 text-xs sm:text-sm font-medium text-slate-500">
            {hiddenAdminOpen ? 'Baş Yönetici Güvenli Doğrulama' : 'Yetkili Bayi Girişi'}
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
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-blue-950 text-white inline-flex items-center justify-center shrink-0">
                      <Shield className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">
                        Baş Yönetici Girişi
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Firebase Authentication ile korumalı merkezi erişim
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

                {adminNotice && (
                  <div
                    role="status"
                    className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-3 text-xs font-medium text-blue-900 space-y-2.5"
                  >
                    <p className="leading-relaxed">{adminNotice}</p>
                    {adminVerifyPending && (
                      <button
                        type="button"
                        disabled={isAdminBusy}
                        onClick={() => void handleCheckAdminVerification()}
                        className="w-full min-h-[38px] rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 transition inline-flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isAdminBusy ? 'animate-spin' : ''}`} />
                        Doğrulamayı Kontrol Et ve Giriş Yap
                      </button>
                    )}
                  </div>
                )}

                <form onSubmit={handleAdminEmailPasswordLogin} className="space-y-3.5" noValidate>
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
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="entry-admin-pin"
                        type="password"
                        autoComplete="current-password"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Şifrenizi girin"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isAdminBusy}
                    className="w-full min-h-[46px] rounded-xl bg-blue-950 text-white text-sm font-bold hover:bg-slate-900 active:scale-[0.99] transition disabled:opacity-50"
                  >
                    {isAdminBusy ? 'Firebase ile Doğrulanıyor...' : 'Baş Yönetici Girişi Yap'}
                  </button>
                  <button
                    type="button"
                    disabled={isAdminBusy}
                    onClick={() => void handleSendAdminPasswordReset()}
                    className="w-full py-1.5 text-center text-[11px] font-bold text-blue-700 hover:text-blue-900 hover:underline transition disabled:opacity-50"
                  >
                    Şifremi Unuttum / E-posta ile İlk Şifre Belirle
                  </button>
                </form>

                {!isAndroidApk && (
                  <>
                    <div className="relative flex items-center justify-center">
                      <span className="h-px w-full bg-slate-200" aria-hidden="true" />
                      <span className="bg-white px-3 text-[11px] font-semibold text-slate-400">
                        veya
                      </span>
                      <span className="h-px w-full bg-slate-200" aria-hidden="true" />
                    </div>
                    <button
                      type="button"
                      disabled={isGoogleBusy}
                      onClick={() => void handleAdminGoogleSignIn()}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-100 active:scale-[0.99] transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      <Cloud className="w-4 h-4 shrink-0" />
                      {isGoogleBusy
                        ? 'Google Hesabı Doğrulanıyor...'
                        : 'Google Hesabı ile Baş Yönetici Girişi'}
                    </button>
                  </>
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
                    Size tanımlanan bayi e-posta ve şifre bilgileri ile giriş yapın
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

                {dealerError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
                  >
                    {dealerError}
                  </div>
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

                <form onSubmit={handleDealerLogin} className="space-y-3.5" noValidate>
                  <div>
                    <label
                      htmlFor="entry-dealer-email"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Bayi E-posta Adresi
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

                  <div>
                    <label
                      htmlFor="entry-dealer-password"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Şifre
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="entry-dealer-password"
                        type="password"
                        autoComplete="current-password"
                        value={dealerPassword}
                        onChange={(e) => setDealerPassword(e.target.value)}
                        placeholder="Bayi şifreniz"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isDealerBusy || networkStatus.globalLock}
                    className="w-full min-h-[46px] rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 active:scale-[0.99] transition disabled:opacity-50 shadow-xs"
                  >
                    {isDealerBusy ? 'Doğrulanıyor...' : 'Bayi Girişi Yap'}
                  </button>
                </form>
              </div>
            )}
          </div>
        </main>

        <footer className="pt-2 text-center space-y-2.5">
          <p className="text-[11px] font-semibold text-slate-500 leading-relaxed px-2">
            Osman Gökdemir tarafından kişisel kullanım için tasarlanmıştır. Dağıtımı ve paylaşımı
            yasaktır.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setShowKvkkModal(true)}
              className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 hover:underline py-1 transition"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              KVKK Metni
            </button>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <a
              href="https://wa.me/905313885590"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 hover:underline py-1 transition"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              WhatsApp Destek: 0531 388 55 90
            </a>
          </div>
        </footer>
      </div>

      <KvkkModal isOpen={showKvkkModal} onClose={() => setShowKvkkModal(false)} />
    </div>
  );
};
