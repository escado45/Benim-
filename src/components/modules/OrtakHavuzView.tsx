import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Image as ImageIcon,
  Lock,
  Phone,
  Shield,
  Store,
} from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import { GatewayConnectionBar } from '../GatewayConnectionBar';
import { AdminControlView } from './dealer/AdminControlView';
import { DealerPortalView } from './dealer/DealerPortalView';
import {
  fetchNetworkStatus,
  fetchPublicListings,
} from '../../services/dealerNetworkApi';
import { formatTRY } from '../../utils/shopLogic';
import type {
  DealerSessionProfile,
  NetworkStatusSummary,
  PublicDealerListing,
} from '../../types/dealerNetwork';

interface OrtakHavuzViewProps {
  googleUser: User | null;
  onGoogleSignIn: () => void;
  sessionRole: 'admin' | 'dealer';
  adminToken: string | null;
  dealerToken: string | null;
  dealerProfile: DealerSessionProfile | null;
  onSecurityEnforced: (type: 'wiped' | 'locked' | 'kicked', message: string) => Promise<void>;
}

type ActivePanel = 'hub' | 'dealer' | 'admin';

export const OrtakHavuzView: React.FC<OrtakHavuzViewProps> = ({
  googleUser,
  onGoogleSignIn,
  sessionRole,
  adminToken,
  dealerToken,
  dealerProfile,
  onSecurityEnforced,
}) => {
  const [panel, setPanel] = useState<ActivePanel>('hub');
  const [status, setStatus] = useState<NetworkStatusSummary>({
    adminConfigured: false,
    adminUsesEnv: false,
    globalLock: false,
    globalLockMessage: '',
    dealerCount: 0,
    maxDealers: 25,
  });
  const [listings, setListings] = useState<PublicDealerListing[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedListing, setSelectedListing] = useState<PublicDealerListing | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  const loadNetworkData = useCallback(async () => {
    try {
      const [st, items] = await Promise.all([
        fetchNetworkStatus(),
        fetchPublicListings(),
      ]);
      setStatus(st);
      setListings(items);
    } catch {
      // Keep current state cleanly
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNetworkData();
  }, [loadNetworkData]);

  if (panel === 'dealer') {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-14">
        <DealerPortalView
          googleUser={googleUser}
          onGoogleSignIn={onGoogleSignIn}
          initialToken={dealerToken}
          initialDealer={dealerProfile}
          onAppSecurityEnforced={onSecurityEnforced}
          onBack={() => {
            setPanel('hub');
            void loadNetworkData();
          }}
          onListingChanged={() => void loadNetworkData()}
        />
      </main>
    );
  }

  if (panel === 'admin' && sessionRole === 'admin') {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-14">
        <AdminControlView
          networkStatus={status}
          initialToken={adminToken}
          onBack={() => {
            setPanel('hub');
            void loadNetworkData();
          }}
          onDataChanged={() => void loadNetworkData()}
        />
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 pb-14 space-y-5">
      <GatewayConnectionBar
        onGatewayChanged={() => {
          setIsLoading(true);
          void loadNetworkData();
        }}
      />

      {status.globalLock && (
        <div
          role="alert"
          className="mb-5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-semibold text-amber-900 flex items-center gap-2.5"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700" />
          <span>{status.globalLockMessage || 'Bayi ağı yönetici tarafından geçici olarak kilitlenmiştir.'}</span>
        </div>
      )}

      {/* Clean Role-Aware Action Entry */}
      <section aria-label="Bayi Ağı Giriş Seçimi">
        <div
          className={`grid gap-4 sm:gap-5 ${
            sessionRole === 'admin' ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          <button
            type="button"
            onClick={() => setPanel('dealer')}
            className="group flex flex-col items-center justify-center text-center min-h-[168px] sm:min-h-[190px] px-4 py-6 rounded-[24px] bg-white border border-[#A7F3D0] hover:border-emerald-300 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_8px_22px_rgba(15,23,42,0.07)] active:scale-[0.985] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <span className="w-[58px] h-[58px] rounded-[18px] bg-[#ECFDF5] flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
              <Store className="w-7 h-7 text-[#047857]" strokeWidth={2.2} />
            </span>
            <span className="mt-3.5 text-[17px] sm:text-[18px] font-bold text-[#0F172A] tracking-[-0.01em]">
              {sessionRole === 'dealer' ? 'Ürün Paylaş (Bayi Panelim)' : 'Bayi Girişi'}
            </span>
            <span className="mt-1 text-xs font-medium text-slate-500">
              4 Fotoğraf · Kısa Açıklama · Onaya Gönder
            </span>
          </button>

          {sessionRole === 'admin' && (
            <button
              type="button"
              onClick={() => setPanel('admin')}
              className="group flex flex-col items-center justify-center text-center min-h-[168px] sm:min-h-[190px] px-4 py-6 rounded-[24px] bg-white border border-[#EEF2F6] hover:border-slate-300 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_8px_22px_rgba(15,23,42,0.07)] active:scale-[0.985] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-800 focus-visible:ring-offset-2"
            >
              <span className="w-[58px] h-[58px] rounded-[18px] bg-[#F1F5F9] flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
                <Shield className="w-7 h-7 text-[#0F172A]" strokeWidth={2.2} />
              </span>
              <span className="mt-3.5 text-[17px] sm:text-[18px] font-bold text-[#0F172A] tracking-[-0.01em]">
                Yönetici Kontrolü
              </span>
              <span className="mt-1 text-xs font-medium text-slate-500">
                Onay · {status.dealerCount}/{status.maxDealers} Bayi · Uzaktan İmha
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Public Approved Products Showcase (Visible to Everyone AFTER Admin Approval) */}
      <section aria-label="Onaylı Ortak Paylaşım Vitrini" className="mt-7">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-700">
            Onaylı Ortak Paylaşım ({listings.length})
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Yönetici Onaylı
          </span>
        </div>

        {isLoading ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center text-xs text-slate-500">
            Ortak paylaşım ürünleri yükleniyor...
          </div>
        ) : listings.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">Henüz onaylı paylaşım yok</p>
            <p className="mt-1 text-xs text-slate-500">
              Bayiler ürün yükleyip yönetici onayından geçtikten sonra burada herkes tarafından görülebilir.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {listings.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedListing(item);
                    setActivePhotoIndex(0);
                  }}
                  aria-label={`${item.title} detayını gör`}
                  className="relative w-full aspect-[4/3] bg-slate-100 overflow-hidden text-left"
                >
                  {item.photos[0] ? (
                    <img
                      src={item.photos[0]}
                      alt={item.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300">
                      <ImageIcon className="w-8 h-8" />
                    </div>
                  )}
                  {item.photos.length > 1 && (
                    <span className="absolute bottom-2 right-2 rounded-lg bg-slate-900/75 text-white text-[11px] font-bold px-2 py-0.5 tabular-nums">
                      1/{item.photos.length} Foto
                    </span>
                  )}
                  {item.sold && (
                    <span className="absolute top-2 left-2 rounded-lg bg-slate-900 text-white text-[11px] font-bold px-2.5 py-0.5">
                      Satıldı
                    </span>
                  )}
                </button>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900 leading-snug line-clamp-1">
                        {item.title}
                      </h3>
                      <span className="text-sm font-extrabold text-emerald-700 tabular-nums shrink-0">
                        {formatTRY(item.price)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2">{item.description}</p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 truncate">{item.dealerName}</span>
                    {item.contactPhone && (
                      <a
                        href={`tel:${item.contactPhone.replace(/[^\d+]/g, '')}`}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-700 hover:underline shrink-0"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Ara
                      </a>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Public Approved Listing Photo Gallery Modal */}
      <ModalSheet
        open={Boolean(selectedListing)}
        title={selectedListing?.title ?? 'Ürün Detayı'}
        onClose={() => setSelectedListing(null)}
      >
        {selectedListing && (
          <div className="space-y-4">
            {selectedListing.photos.length > 0 && (
              <div className="space-y-2.5">
                <div className="w-full aspect-[4/3] rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
                  <img
                    src={selectedListing.photos[activePhotoIndex] ?? selectedListing.photos[0]}
                    alt={`${selectedListing.title} fotoğraf ${activePhotoIndex + 1}`}
                    className="w-full h-full object-contain bg-slate-50"
                  />
                </div>
                {selectedListing.photos.length > 1 && (
                  <div className="grid grid-cols-4 gap-2">
                    {selectedListing.photos.map((photo, idx) => (
                      <button
                        key={`${selectedListing.id}-thumb-${idx}`}
                        type="button"
                        onClick={() => setActivePhotoIndex(idx)}
                        className={`aspect-square rounded-xl overflow-hidden border-2 transition ${
                          idx === activePhotoIndex
                            ? 'border-emerald-600'
                            : 'border-slate-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={photo}
                          alt={`Küçük görsel ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-emerald-700">
                  {selectedListing.dealerName}
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {selectedListing.title}
                </h3>
              </div>
              <div className="text-lg font-extrabold text-slate-900 tabular-nums shrink-0">
                {formatTRY(selectedListing.price)}
              </div>
            </div>

            <p className="text-sm text-slate-700 leading-relaxed">{selectedListing.description}</p>

            {selectedListing.contactPhone && (
              <a
                href={`tel:${selectedListing.contactPhone.replace(/[^\d+]/g, '')}`}
                className="w-full min-h-[46px] rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 inline-flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4" />
                Bayiyi Ara ({selectedListing.contactPhone})
              </a>
            )}
          </div>
        )}
      </ModalSheet>
    </main>
  );
};
