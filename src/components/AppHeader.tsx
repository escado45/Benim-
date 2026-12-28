import React from 'react';
import { ArrowLeft, Cloud, RefreshCw } from 'lucide-react';
import { CaddeGsmLogo } from './CaddeGsmLogo';
import type { ModuleKey } from '../types/shop';

const MODULE_TITLES: Record<Exclude<ModuleKey, 'home'>, string> = {
  'teknik-servis': 'Teknik Servis',
  aksesuar: 'Aksesuar',
  cihazlar: 'Cihazlar',
  'ortak-havuz': 'Ortak Cihaz Havuzu',
  veresiye: 'Veresiye',
  kasa: 'Kasa',
  'admin-panel': 'Yönetici Cihaz & Güvenlik Merkezi',
};

interface AppHeaderProps {
  activeModule: ModuleKey;
  isSyncing: boolean;
  onNavigateHome: () => void;
  onRefresh: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  activeModule,
  isSyncing,
  onNavigateHome,
  onRefresh,
}) => {
  const isHome = activeModule === 'home';

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E8EDF3] pt-[env(safe-area-inset-top)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-[68px] flex items-center justify-between gap-3">
        {isHome ? (
          <div className="flex items-center gap-3 min-w-0">
            <CaddeGsmLogo size="sm" />
            <div className="min-w-0 leading-tight">
              <div className="text-[19px] font-bold tracking-tight text-[#0F172A] truncate">
                Cadde GSM
              </div>
              <div className="text-[13px] font-semibold text-[#059669] truncate">
                Android Servis · Turgutlu
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onNavigateHome}
              aria-label="Ana ekrana dön"
              className="min-w-[44px] min-h-[44px] -ml-1.5 inline-flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 active:scale-95 transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0 leading-tight">
              <h1 className="text-[18px] font-bold tracking-tight text-[#0F172A] truncate">
                {MODULE_TITLES[activeModule]}
              </h1>
              <div className="text-[12px] font-semibold text-[#059669] truncate">
                Cadde GSM · Turgutlu
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isSyncing}
          aria-label="Verileri Yenile"
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-[16px] bg-[#FEFCE8] border border-[#FACC15] text-[#854D0E] text-[14px] font-bold shadow-[0_1px_2px_rgba(234,179,8,0.12)] hover:bg-[#FEF9C3] active:scale-[0.98] transition whitespace-nowrap shrink-0 disabled:opacity-70"
        >
          {isSyncing ? (
            <RefreshCw className="w-[18px] h-[18px] animate-spin text-[#A16207]" />
          ) : (
            <Cloud className="w-[18px] h-[18px] text-[#A16207]" strokeWidth={2.2} />
          )}
          <span>Yenile</span>
        </button>
      </div>
    </header>
  );
};
