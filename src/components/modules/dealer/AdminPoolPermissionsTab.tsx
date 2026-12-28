import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Images,
  Lock,
  MapPin,
  Plus,
  Search,
  Share2,
  Smartphone,
  Trash2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import type { PoolApprovalStatus, PoolProduct } from '../../../types/shop';
import type { CentralDealerProfile } from '../../../utils/dealerDirectory';
import { normalizeTurkishText } from '../../../utils/sharedPool';
import { formatTRY } from '../../../utils/shopLogic';
import {
  SUPER_ADMIN_POOL_CITY,
  SUPER_ADMIN_POOL_DEALER_ID,
  SUPER_ADMIN_POOL_NAME,
  SUPER_ADMIN_POOL_PHONE,
  approvePoolProduct,
  deletePoolProduct,
  rejectPoolProduct,
} from '../../../services/poolService';
import { setCentralDealerPoolPermission } from '../../../services/firebaseDealerService';
import { PoolProductDetailModal } from '../pool/PoolProductDetailModal';
import { PoolProductFormModal } from '../pool/PoolProductFormModal';

interface AdminPoolPermissionsTabProps {
  adminUid: string;
  adminEmail: string;
  dealers: CentralDealerProfile[];
  poolProducts: PoolProduct[];
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

type AdminStatusFilter = 'all' | PoolApprovalStatus;

export const AdminPoolPermissionsTab: React.FC<AdminPoolPermissionsTabProps> = ({
  adminUid,
  adminEmail,
  dealers,
  poolProducts,
  onNotice,
  onError,
}) => {
  const [dealerSearch, setDealerSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [selectedDealerUid, setSelectedDealerUid] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>('all');
  const [busyDealerUid, setBusyDealerUid] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [rejectingProductId, setRejectingProductId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);

  // Admin Create / Edit / Inspect modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<PoolProduct | null>(null);
  const [inspectProductId, setInspectProductId] = useState<string | null>(null);

  const productCountByOwner = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of poolProducts) {
      counts[p.ownerUid] = (counts[p.ownerUid] ?? 0) + 1;
    }
    return counts;
  }, [poolProducts]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const p of poolProducts) {
      if (p.approvalStatus === 'pending') pending += 1;
      else if (p.approvalStatus === 'approved') approved += 1;
      else if (p.approvalStatus === 'rejected') rejected += 1;
    }
    return { pending, approved, rejected, total: poolProducts.length };
  }, [poolProducts]);

  const authorizedCount = useMemo(
    () => dealers.filter((d) => d.canSharePool).length,
    [dealers]
  );

  const filteredDealers = useMemo(() => {
    const q = normalizeTurkishText(dealerSearch);
    if (!q) return dealers;
    return dealers.filter((d) =>
      normalizeTurkishText(`${d.dealerName} ${d.dealerId} ${d.city} ${d.email}`).includes(q)
    );
  }, [dealerSearch, dealers]);

  const visibleProducts = useMemo(() => {
    const q = normalizeTurkishText(productSearch);
    return poolProducts.filter((p) => {
      if (selectedDealerUid !== 'ALL' && p.ownerUid !== selectedDealerUid) return false;
      if (statusFilter !== 'all' && p.approvalStatus !== statusFilter) return false;
      if (!q) return true;
      return normalizeTurkishText(
        `${p.brand} ${p.model} ${p.ownerName} ${p.ownerCity} ${p.storage} ${p.color} ${p.description}`
      ).includes(q);
    });
  }, [poolProducts, productSearch, selectedDealerUid, statusFilter]);

  const selectedDealerObj = useMemo(
    () => dealers.find((d) => d.uid === selectedDealerUid) ?? null,
    [dealers, selectedDealerUid]
  );

  const inspectProduct = useMemo(
    () => poolProducts.find((p) => p.productId === inspectProductId) ?? null,
    [inspectProductId, poolProducts]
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

  const handleApproveProduct = async (product: PoolProduct) => {
    setBusyProductId(product.productId);
    try {
      await approvePoolProduct(adminUid, adminEmail, product);
      setRejectingProductId(null);
      setRejectReason('');
      onNotice(
        `${product.brand} ${product.model} onaylandı ve tüm bayilerin ortak cihaz havuzunda yayınlandı.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ürün onaylanamadı.');
    } finally {
      setBusyProductId(null);
    }
  };

  const handleRejectProduct = async (product: PoolProduct, reason: string) => {
    setBusyProductId(product.productId);
    try {
      await rejectPoolProduct(adminUid, adminEmail, product, reason);
      setRejectingProductId(null);
      setRejectReason('');
      onNotice(`${product.brand} ${product.model} ilanı reddedildi.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ürün reddedilemedi.');
    } finally {
      setBusyProductId(null);
    }
  };

  const handleDeleteProduct = async (product: PoolProduct) => {
    setIsDeletingProduct(true);
    try {
      await deletePoolProduct(product);
      setConfirmDeleteProductId(null);
      setInspectProductId(null);
      onNotice(`${product.brand} ${product.model} ilanı ortak havuzdan silindi.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ürün silinemedi.');
    } finally {
      setIsDeletingProduct(false);
    }
  };

  return (
    <section aria-label="Bayi Ürün Paylaşım Yetkisi ve Onay Yönetimi" className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className={`text-left rounded-2xl border p-3.5 transition ${
            statusCounts.pending > 0
              ? 'bg-amber-50 border-amber-300 hover:bg-amber-100/80'
              : 'bg-white border-slate-200/90 hover:bg-slate-50'
          }`}
        >
          <div className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            Onay Bekleyen
          </div>
          <div className="mt-1 text-2xl font-extrabold text-amber-900 tabular-nums">
            {statusCounts.pending}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('approved')}
          className="text-left rounded-2xl bg-white border border-emerald-200/90 hover:bg-emerald-50/40 p-3.5 transition"
        >
          <div className="text-[11px] font-semibold text-emerald-700">Yayında (Onaylı)</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {statusCounts.approved}
          </div>
        </button>

        <div className="rounded-2xl bg-white border border-blue-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-blue-700">Paylaşım Yetkili Bayi</div>
          <div className="mt-1 text-2xl font-extrabold text-blue-900 tabular-nums">
            {authorizedCount} / {dealers.length}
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

      {/* Pending Approvals Alert Strip */}
      {statusCounts.pending > 0 && statusFilter !== 'pending' && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              {statusCounts.pending} adet bayi ürünü yönetici onayınızı bekliyor. Onaylanan ürünler tüm bayilerde yayınlanır.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className="min-h-[34px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold transition"
          >
            Bekleyenleri Göster
          </button>
        </div>
      )}

      {/* Pool Products Approval & Full Admin Management */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-extrabold text-slate-900">
              {selectedDealerObj
                ? `${selectedDealerObj.dealerName} · Havuz Ürünleri (${visibleProducts.length})`
                : `Ortak Havuz Ürün Onayları ve Yönetimi (${visibleProducts.length})`}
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

        {/* Status Filter Pills + Product Search */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                {
                  id: 'pending',
                  label: `Onay Bekleyenler (${statusCounts.pending})`,
                  urgent: statusCounts.pending > 0,
                },
                { id: 'approved', label: `Yayında (${statusCounts.approved})`, urgent: false },
                { id: 'rejected', label: `Reddedilenler (${statusCounts.rejected})`, urgent: false },
                { id: 'all', label: `Tümü (${statusCounts.total})`, urgent: false },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition shrink-0 ${
                    active
                      ? 'bg-blue-700 text-white'
                      : tab.urgent
                        ? 'bg-amber-100 text-amber-950 border border-amber-300 hover:bg-amber-200'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Marka, model veya bayi ara..."
              aria-label="Havuz ürünlerinde ara"
              className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        </div>

        {visibleProducts.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <Smartphone className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs font-semibold text-slate-500">
              {statusFilter === 'pending'
                ? 'Onay bekleyen bayi ürünü bulunmuyor.'
                : selectedDealerObj
                  ? 'Bu bayinin seçili filtrede ürünü bulunmuyor.'
                  : 'Seçili filtreye uygun havuz ürünü yok.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleProducts.map((product) => {
              const isProductBusy = busyProductId === product.productId;
              const isRejectingThis = rejectingProductId === product.productId;

              return (
                <article
                  key={product.productId}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    product.approvalStatus === 'pending'
                      ? 'border-amber-300 bg-amber-50/40'
                      : product.approvalStatus === 'rejected'
                        ? 'border-red-200 bg-red-50/30'
                        : 'border-slate-200/90 bg-slate-50/40'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setInspectProductId(product.productId)}
                        aria-label={`${product.brand} ${product.model} fotoğraflarını incele`}
                        className="relative w-16 h-16 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center hover:opacity-90 transition"
                      >
                        {product.images[0] ? (
                          <img
                            src={product.images[0]}
                            alt={`${product.brand} ${product.model}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Smartphone className="w-6 h-6 text-blue-300" />
                        )}
                        {product.images.length > 0 && (
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[9px] font-bold inline-flex items-center gap-0.5 tabular-nums">
                            <Images className="w-2.5 h-2.5" />
                            {product.images.length}
                          </span>
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate">
                            {product.brand} {product.model}
                          </h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                            {product.condition}
                          </span>
                          {product.approvalStatus === 'pending' && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-500 text-white inline-flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" />
                              Onay Bekliyor
                            </span>
                          )}
                          {product.approvalStatus === 'approved' && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-emerald-700 text-white inline-flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Yayında
                            </span>
                          )}
                          {product.approvalStatus === 'rejected' && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-red-600 text-white inline-flex items-center gap-1">
                              <XCircle className="w-2.5 h-2.5" />
                              Reddedildi
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {product.storage} · {product.color} ·{' '}
                          <strong className="text-blue-800 tabular-nums">
                            {formatTRY(product.price)}
                          </strong>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-700">{product.ownerName}</span>
                          {product.ownerCity && <span>({product.ownerCity})</span>}
                          {product.ownerPhone && <span>· {product.ownerPhone}</span>}
                        </div>
                        {product.approvalStatus === 'rejected' && product.rejectionReason && (
                          <div className="mt-1 text-[11px] font-semibold text-red-700">
                            Red nedeni: {product.rejectionReason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setInspectProductId(product.productId)}
                        className="min-h-[36px] px-3 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        İncele
                      </button>

                      {product.approvalStatus !== 'approved' && (
                        <button
                          type="button"
                          disabled={isProductBusy}
                          onClick={() => void handleApproveProduct(product)}
                          className="min-h-[36px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isProductBusy ? 'Onaylanıyor...' : 'Onayla'}
                        </button>
                      )}

                      {product.approvalStatus !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isProductBusy}
                          onClick={() => {
                            setRejectingProductId(isRejectingThis ? null : product.productId);
                            setRejectReason('');
                          }}
                          className="min-h-[36px] px-3 rounded-xl bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reddet
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingProduct(product);
                          setFormOpen(true);
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 hover:bg-blue-100 text-xs font-bold inline-flex items-center gap-1.5"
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
                  </div>

                  {/* Inline Reject Reason Drawer */}
                  {isRejectingThis && (
                    <div className="pt-2.5 border-t border-red-200/80 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Red nedeni (opsiyonel, bayiye görünür)..."
                        maxLength={200}
                        className="flex-1 min-h-[38px] px-3 rounded-xl border border-red-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-red-500/20"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isProductBusy}
                          onClick={() => void handleRejectProduct(product, rejectReason)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                        >
                          {isProductBusy ? 'Kaydediliyor...' : 'Reddi Onayla'}
                        </button>
                        <button
                          type="button"
                          disabled={isProductBusy}
                          onClick={() => {
                            setRejectingProductId(null);
                            setRejectReason('');
                          }}
                          className="min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold"
                        >
                          Vazgeç
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Dealer Sharing Permission Controls */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Bayi Ürün Paylaşım Yetkisi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tüm aktif bayiler onay için ürün ekleyebilir; gönderilen ürünler yönetici onayınızdan sonra havuzda yayınlanır. Dilediğiniz bayinin paylaşım iznini buradan kapatıp açabilirsiniz.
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

      {/* Super Admin Product Detail + Photo Review Modal */}
      <PoolProductDetailModal
        product={inspectProduct}
        canManage={true}
        isSuperAdmin={true}
        isDeleting={isDeletingProduct}
        isModerating={Boolean(inspectProduct && busyProductId === inspectProduct.productId)}
        onClose={() => setInspectProductId(null)}
        onEdit={(p) => {
          setInspectProductId(null);
          setEditingProduct(p);
          setFormOpen(true);
        }}
        onDelete={handleDeleteProduct}
        onApprove={handleApproveProduct}
        onReject={handleRejectProduct}
      />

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
