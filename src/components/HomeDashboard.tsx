import React, { useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Cloud,
  Download,
  Headphones,
  LogOut,
  ShieldCheck,
  Smartphone,
  Upload,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { CaddeGsmLogo } from './CaddeGsmLogo';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isAndroidNativeApk } from '../utils/runtimeEnv';
import type {
  DealerSessionProfile,
  DeviceRestrictionPolicy,
} from '../types/dealerNetwork';
import type { ModuleKey } from '../types/shop';
import type { GmailSyncStatus } from '../utils/accountIsolation';

interface HomeDashboardProps {
  onSelectModule: (module: Exclude<ModuleKey, 'home'>) => void;
  sessionRole: 'admin' | 'dealer';
  boundEmail: string;
  syncStatus: GmailSyncStatus;
  mismatchedGoogleEmail: string | null;
  dealerProfile: DealerSessionProfile | null;
  deviceCount?: number;
  onlineDeviceCount?: number;
  activeRestriction?: DeviceRestrictionPolicy | null;
  user: User | null;
  isCloudVerified: boolean;
  onGoogleSignIn: () => void;
  onSignOutGoogle: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
  onLogoutSession: () => void;
}

interface HomeCardConfig {
  key: Exclude<ModuleKey, 'home' | 'admin-panel'>;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  iconBg: string;
  iconColor: string;
  cardBorder: string;
  hoverBorder: string;
}

const HOME_CARDS: HomeCardConfig[] = [
  {
    key: 'teknik-servis',
    label: 'Teknik Servis',
    icon: Wrench,
    iconBg: 'bg-[#EFF6FF]',
    iconColor: 'text-[#1D4ED8]',
    cardBorder: 'border-[#EEF2F6]',
    hoverBorder: 'hover:border-blue-200',
  },
  {
    key: 'aksesuar',
    label: 'Aksesuar',
    icon: Headphones,
    iconBg: 'bg-[#F0F9FF]',
    iconColor: 'text-[#0369A1]',
    cardBorder: 'border-[#EEF2F6]',
    hoverBorder: 'hover:border-sky-200',
  },
  {
    key: 'cihazlar',
    label: 'Cihazlar',
    icon: Smartphone,
    iconBg: 'bg-[#EEF2FF]',
    iconColor: 'text-[#4338CA]',
    cardBorder: 'border-[#EEF2F6]',
    hoverBorder: 'hover:border-indigo-200',
  },
  {
    key: 'veresiye',
    label: 'Veresiye',
    icon: BookOpen,
    iconBg: 'bg-[#FEF9E7]',
    iconColor: 'text-[#B45309]',
    cardBorder: 'border-[#EEF2F6]',
    hoverBorder: 'hover:border-amber-200',
  },
  {
    key: 'kasa',
    label: 'Kasa',
    icon: Wallet,
    iconBg: 'bg-[#ECFDF5]',
    iconColor: 'text-[#047857]',
    cardBorder: 'border-[#EEF2F6]',
    hoverBorder: 'hover:border-emerald-200',
  },
];

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  onSelectModule,
  sessionRole,
  boundEmail,
  syncStatus,
  mismatchedGoogleEmail,
  dealerProfile,
  deviceCount = 0,
  onlineDeviceCount = 0,
  activeRestriction = null,
  user,
  isCloudVerified,
  onGoogleSignIn,
  onSignOutGoogle,
  onExportBackup,
  onImportBackup,
  onLogoutSession,
}) => {
  const isAndroidApk = isAndroidNativeApk();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportBackup(file);
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-7 sm:pt-10 pb-10">
      {/* Hero Brand Mark & Heading */}
      <section className="flex flex-col items-center text-center">
        <CaddeGsmLogo size="lg" />
        <h1 className="mt-6 text-[26px] sm:text-[32px] font-extrabold tracking-[-0.02em] text-[#0F172A] leading-tight text-balance">
          Cadde GSM Android Servis
        </h1>
      </section>

      {/* Admin Direct Full-Authority Device Identity & Security Control Center */}
      {sessionRole === 'admin' && (
        <section aria-label="Yönetici Cihaz ve Güvenlik Paneli" className="mt-6 space-y-3">
          <button
            type="button"
            onClick={() => onSelectModule('admin-panel')}
            className="w-full rounded-2xl bg-slate-900 text-white px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-800 active:scale-[0.99] transition shadow-sm text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6 text-emerald-400" />
              </span>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-extrabold truncate flex items-center gap-2">
                  <span>Yönetici Cihaz &amp; Güvenlik Merkezi</span>
                  {deviceCount > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 tabular-nums">
                      {onlineDeviceCount > 0 ? `${onlineDeviceCount} Çevrimiçi · ` : ''}
                      {deviceCount} Cihaz
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-300 truncate">
                  Bağlı APK kimlikleri · Kısıtla · Sistemden at · Banla · Uzaktan APK imha
                </div>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
          </button>

          {boundEmail && (
            <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 truncate">
                  Yönetici Özel Alanı · {boundEmail}
                </div>
                <div className="text-[11px] text-slate-500">
                  Verileriniz yalnızca kendi Gmail hesabınıza özel olarak eşitlenir
                </div>
              </div>
              {syncStatus === 'synced' || isAndroidApk ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 whitespace-nowrap">
                  <Cloud className="w-4 h-4 shrink-0" />
                  {isAndroidApk ? 'Kişisel Gmail Kasa Aktif' : 'Kişisel Gmail Senkron Aktif'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 transition whitespace-nowrap"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  {syncStatus === 'email-mismatch'
                    ? 'Doğru Yönetici Gmail ile Bağlan'
                    : 'Yönetici Gmail Senkronunu Aç'}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Dealer Active Session & Isolated Per-Dealer Gmail Sync Strip */}
      {sessionRole === 'dealer' && dealerProfile && (
        <section
          aria-label="Bayi Oturum Bilgisi"
          className="mt-6 rounded-2xl bg-white border border-emerald-200 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900 truncate">
              {dealerProfile.dealerName}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {dealerProfile.email} · @{dealerProfile.username} · Kişisel İzole Alan
            </div>
          </div>
          {syncStatus === 'synced' || isAndroidApk ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 whitespace-nowrap">
              <Cloud className="w-4 h-4 shrink-0" />
              {isAndroidApk ? 'Kişisel Gmail Kasa Aktif' : 'Kişisel Gmail Senkron Aktif'}
            </span>
          ) : (
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 transition whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5" />
              {syncStatus === 'email-mismatch'
                ? 'Kendi Bayi Gmail Hesabınızla Bağlanın'
                : 'Gmail Bulut Senkronizasyonunu Aç'}
            </button>
          )}
        </section>
      )}

      {/* 5 Core Module Cards */}
      <section aria-label="Ana Modüller" className="mt-6 sm:mt-8">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {HOME_CARDS.map((card) => {
            const Icon = card.icon;
            const isBlocked =
              sessionRole !== 'admin' &&
              Boolean(activeRestriction?.blockedModules?.includes(card.key));
            return (
              <button
                key={card.key}
                type="button"
                disabled={isBlocked}
                onClick={() => onSelectModule(card.key)}
                className={`group flex flex-col items-center justify-center text-center min-h-[172px] sm:min-h-[188px] px-3 py-6 rounded-[24px] bg-white border ${
                  isBlocked
                    ? 'border-amber-200 opacity-55 cursor-not-allowed'
                    : `${card.cardBorder} ${card.hoverBorder} shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_8px_22px_rgba(15,23,42,0.07)] active:scale-[0.985]`
                } transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2`}
              >
                <span
                  className={`w-[58px] h-[58px] rounded-[18px] ${card.iconBg} flex items-center justify-center transition-transform duration-150 ${
                    isBlocked ? '' : 'group-hover:scale-105'
                  }`}
                >
                  <Icon className={`w-7 h-7 ${card.iconColor}`} strokeWidth={2} />
                </span>
                <span className="mt-4 text-[15.5px] sm:text-[16.5px] font-bold text-[#0F172A] tracking-[-0.01em] leading-snug">
                  {card.label}
                </span>
                {isBlocked && (
                  <span className="mt-1 text-[11px] font-bold text-amber-700">
                    Yönetici Kısıtlı
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Quiet Cloud Sync, Session Logout & Android App Install Strip below the fold */}
      <footer className="mt-8 pt-5 border-t border-slate-200/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
        <input
          ref={backupInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleBackupFileSelected}
          className="hidden"
        />
        <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-start">
          {!isAndroidApk && isCloudVerified && user ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <Cloud className="w-4 h-4" />
                Kişisel Bulut Aktif · {boundEmail || user.email}
              </span>
              <button
                type="button"
                onClick={onSignOutGoogle}
                className="text-slate-500 hover:text-slate-900 font-semibold min-h-[36px] px-2 rounded-lg hover:bg-slate-100 transition-colors"
              >
                Gmail Ayır
              </button>
            </>
          ) : !isAndroidApk && syncStatus === 'email-mismatch' && mismatchedGoogleEmail ? (
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 font-semibold transition-colors"
            >
              <Cloud className="w-4 h-4 text-amber-700" />
              Farklı Gmail ({mismatchedGoogleEmail}) — {boundEmail} ile Değiştir
            </button>
          ) : !isAndroidApk ? (
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900 font-semibold transition-colors"
            >
              <Cloud className="w-4 h-4 text-blue-700" />
              {boundEmail ? `${boundEmail} Senkronize Et` : 'Gmail Bulut Senkronizasyonu'}
            </button>
          ) : null}

          {boundEmail && (
            <>
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" />
                Yedek İndir
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-blue-700" />
                Yedek Yükle
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap justify-center">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-700 text-white font-semibold hover:bg-blue-800 transition-colors"
            >
              <Download className="w-4 h-4" />
              Android Uygulaması Kur
            </button>
          )}
          {!isInstalled && !isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 transition-colors"
            >
              <Download className="w-4 h-4" />
              Ana Ekrana Ekle
            </button>
          )}
          <button
            type="button"
            onClick={onLogoutSession}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200 font-semibold transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Oturumu Kapat
          </button>
        </div>
      </footer>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ana Ekrana Ekleme Rehberi"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-bold text-slate-900">Ana Ekrana Ekle</h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              1. Tarayıcı araç çubuğundaki <strong>Paylaş</strong> simgesine dokunun.
              <br />
              2. Aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğini seçin.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
            >
              Tamam
            </button>
          </div>
        </div>
      )}
    </main>
  );
};
