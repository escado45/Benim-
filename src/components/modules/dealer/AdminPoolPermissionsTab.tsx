import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  Lock,
  MapPin,
  Plus,
  Search,
  Share2,
  Smartphone,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { PoolProduct } from '../../../types/shop';
import type { CentralDealerProfile } from '../../../utils/dealerDirectory';
import { formatTRY } from '../../../utils/shopLogic';
import {
  SUPER_ADMIN_POOL_CITY,
  SUPER_ADMIN_POOL_DEALER_ID,
  SUPER_ADMIN_POOL_NAME,
  SUPER_ADMIN_POOL_PHONE,
  deletePoolProduct,
} from '../../../services/poolService';
import { setCentralDealerPoolPermission } from '../../../services/firebaseDealerService';
import { PoolProductFormModal } from '../pool/PoolProductFormModal';

interface AdminPoolPermissionsTabProps {
  adminUid: string;
  adminEmail: string;
  dealers: CentralDealerProfile[];
  poolProducts: PoolProduct[];
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

export const AdminPoolPermissionsTab: React.FC<AdminPoolPermissionsTabProps> = ({
  adminUid,
  adminEmail,
  dealers,
  poolProducts,
  onNotice,
  onError,
}) => {
  const [dealerSearch, setDealerSearch] = useState('');
  const [selectedDealerUid, setSelectedDealerUid] = useState<string>('ALL');
  const [busyDealerUid, setBusyDealerUid] = useState<string | null>(null);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);

  // Admin Create / Edit pool product modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<PoolProduct | null>(null);

  const productCountByOwner = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of poolProducts) {
      counts[p.ownerUid] = (counts[p.ownerUid] ?? 0) + 1;
    }
    return counts;
  }, [poolProducts]);

  const authorizedCount = useMemo(
    () => dealers.filter((d) => d.canSharePool).length,
    [dealers]
  );

  const filteredDealers = useMemo(() => {
    const q = dealerSearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return dealers;
    return dealers.filter(
      (d) =>
        d.dealerName.toLocaleLowerCase('tr-TR').includes(q) ||
        d.dealerId.toLocaleLowerCase('tr-TR').includes(q) ||
        d.city.toLocaleLowerCase('tr-TR').includes(q) ||
        d.email.toLocaleLowerCase('tr-TR').includes(q)
    );
  }, [dealerSearch, dealers]);

  const visibleProducts = useMemo(() => {
    if (selectedDealerUid === 'ALL') return poolProducts;
    return poolProducts.filter((p) => p.ownerUid === selectedDealerUid);
  }, [poolProducts, selectedDealerUid]);

  const selectedDealerObj = useMemo(
    () => dealers.find((d) => d.uid === selectedDealerUid) ?? null,
    [dealers, selectedDealerUid]
  );

  const handleTogglePermission = async (dealer: CentralDealerProfile) => {
    const nextValue = !dealer.canSharePool;
    setBusyDealerUid(dealer.uid);
    try {
      await setCentralDealerPoolPermission(adminUid, adminEmail, dealer, nextValue);
      onNotice(
        nextValue
          ? `${dealer.dealerName} bayisine Ortak Cihaz Havuzu ürün paylaşım yetkisi verildi.`
          : `${dealer.dealerName} bayisinin ürün paylaşım yetkisi kaldırıldı.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Paylaşım yetkisi güncellenemedi.');
    } finally {
      setBusyDealerUid(null);
    }
  };

  const handleDeleteProduct = async (product: PoolProduct) => {
    setIsDeletingProduct(true);
    try {
      await deletePoolProduct(product);
      setConfirmDeleteProductId(null);
      onNotice(`${product.brand} ${product.model} ilanı ortak havuzdan silindi.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ürün silinemedi.');
    } finally {
      setIsDeletingProduct(false);
    }
  };

  return (
    <section aria-label="Bayi Ürün Paylaşım Yetkisi" className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white border border-blue-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-blue-700">Paylaşım Yetkili Bayi</div>
          <div className="mt-1 text-2xl font-extrabold text-blue-900 tabular-nums">
            {authorizedCount} / {dealers.length}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-emerald-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-emerald-700">Havuzdaki Ürün</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {poolProducts.length}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5 flex flex-col justify-between">
          <div className="text-[11px] font-semibold text-slate-500">Yönetici Hızlı İşlem</div>
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setFormOpen(true);
            }}
            className="mt-1.5 min-h-[36px] px-3 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 inline-flex items-center justify-center gap-1.5 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Havuzda Paylaş
          </button>
        </div>
      </div>

      {/* Dealer Sharing Permission Controls */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Bayi Ürün Paylaşım Yetkisi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Yeni açılan bayilerde paylaşım izni varsayılan olarak kapalıdır. Buradan tek dokunuşla açıp kapatabilirsiniz.
            </p>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={dealerSearch}
            onChange={(e) => setDealerSearch(e.target.value)}
            placeholder="Bayi adı, şehir, bayi kodu veya e-posta ara..."
            aria-label="Paylaşım yetkisi için bayi ara"
            className="w-full min-h-[42px] pl-10 pr-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {filteredDealers.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            Kayıtlı bayi bulunamadı.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredDealers.map((dealer) => {
              const count = productCountByOwner[dealer.uid] ?? 0;
              const isBusy = busyDealerUid === dealer.uid;
              const isSelected = selectedDealerUid === dealer.uid;
              return (
                <div
                  key={dealer.uid}
                  className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 transition ${
                    dealer.canSharePool
                      ? 'bg-blue-50/40 border-blue-200'
                      : 'bg-white border-slate-200/80'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">
                        {dealer.dealerName}
                      </span>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {dealer.dealerId}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                          dealer.canSharePool
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {dealer.canSharePool ? 'Paylaşım Yetkili' : 'Paylaşım Kapalı'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-blue-600" />
                        {dealer.city}
                      </span>
                      <span>·</span>
                      <span>{dealer.email}</span>
                      <span>·</span>
                      <span className="font-bold text-blue-800">{count} havuz ürünü</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedDealerUid((prev) => (prev === dealer.uid ? 'ALL' : dealer.uid))
                      }
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                        isSelected
                          ? 'bg-blue-950 text-white border-blue-950'
                          : 'bg-white text-blue-800 border-blue-200 hover:bg-blue-50'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Ürünleri Gör ({count})
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleTogglePermission(dealer)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50 ${
                        dealer.canSharePool
                          ? 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100'
                          : 'bg-emerald-700 text-white hover:bg-emerald-800'
                      }`}
                    >
                      {dealer.canSharePool ? (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          {isBusy ? 'Güncelleniyor...' : 'Paylaşım İznini Kaldır'}
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3.5 h-3.5" />
                          {isBusy ? 'Güncelleniyor...' : 'Paylaşım İzni Ver'}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* All / Selected Dealer Pool Products Management */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-extrabold text-slate-900">
              {selectedDealerObj
                ? `${selectedDealerObj.dealerName} · Havuz Ürünleri (${visibleProducts.length})`
                : `Tüm Ortak Havuz Ürünleri (${visibleProducts.length})`}
            </h2>
          </div>

          {selectedDealerUid !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedDealerUid('ALL')}
              className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Tüm Bayileri Göster
            </button>
          )}
        </div>

        {visibleProducts.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <Smartphone className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs font-semibold text-slate-500">
              {selectedDealerObj
                ? 'Bu bayinin ortak havuzda paylaştığı ürün bulunmuyor.'
                : 'Ortak cihaz havuzunda henüz paylaşılmış ürün yok.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleProducts.map((product) => (
              <article
                key={product.productId}
                className="rounded-xl border border-slate-200/90 p-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/40"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                    {product.images[0] ? (
                      <img
                        src={product.images[0]}
                        alt={`${product.brand} ${product.model}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Smartphone className="w-6 h-6 text-blue-300" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        {product.brand} {product.model}
                      </h3>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                        {product.condition}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {product.storage} · {product.color} ·{' '}
                      <strong className="text-blue-800 tabular-nums">
                        {formatTRY(product.price)}
                      </strong>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span className="font-semibold text-slate-700">{product.ownerName}</span>
                      {product.ownerCity && <span>({product.ownerCity})</span>}
                      {product.ownerPhone && <span>· {product.ownerPhone}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(product);
                      setFormOpen(true);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Düzenle
                  </button>

                  {confirmDeleteProductId === product.productId ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isDeletingProduct}
                        onClick={() => void handleDeleteProduct(product)}
                        className="min-h-[36px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50"
                      >
                        Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProductId(null)}
                        className="min-h-[36px] px-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteProductId(product.productId)}
                      aria-label={`${product.brand} ${product.model} ilanını sil`}
                      className="min-h-[36px] px-3 rounded-xl bg-amber-400/20 text-amber-950 hover:bg-red-50 hover:text-red-700 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Sil
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Super Admin Create / Edit Pool Product Modal */}
      <PoolProductFormModal
        isOpen={formOpen}
        author={{
          uid: adminUid,
          isSuperAdmin: true,
          ownerName: SUPER_ADMIN_POOL_NAME,
          ownerPhone: SUPER_ADMIN_POOL_PHONE,
          ownerCity: SUPER_ADMIN_POOL_CITY,
          ownerDealerId: SUPER_ADMIN_POOL_DEALER_ID,
        }}
        editingProduct={editingProduct}
        onClose={() => {
          setFormOpen(false);
          setEditingProduct(null);
        }}
        onSaved={(msg) => onNotice(msg)}
      />
    </section>
  );
};
