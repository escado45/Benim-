import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Images,
  Lock,
  MapPin,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Store,
  X,
  XCircle,
} from 'lucide-react';
import type { PoolApprovalStatus, PoolProduct } from '../../../types/shop';
import {
  canUserCreatePoolProduct,
  canUserManagePoolProduct,
  filterAndSortPoolProducts,
  type PoolSortOption,
  type PoolUserContext,
} from '../../../utils/sharedPool';
import { formatTRY } from '../../../utils/shopLogic';
import {
  SUPER_ADMIN_POOL_CITY,
  SUPER_ADMIN_POOL_DEALER_ID,
  SUPER_ADMIN_POOL_NAME,
  SUPER_ADMIN_POOL_PHONE,
  approvePoolProduct,
  deletePoolProduct,
  rejectPoolProduct,
  subscribePoolProducts,
} from '../../../services/poolService';
import { PoolProductDetailModal } from './PoolProductDetailModal';
import { PoolProductFormModal, type PoolAuthorInfo } from './PoolProductFormModal';

interface OrtakCihazHavuzuViewProps {
  currentUid: string;
  adminEmail?: string;
  isSuperAdmin: boolean;
  isActiveDealer: boolean;
  canSharePool: boolean;
  dealerName?: string;
  dealerPhone?: string;
  dealerCity?: string;
  dealerId?: string;
  isReadOnlyRestricted?: boolean;
}

type DealerPoolViewTab = 'pool' | 'mine';
type AdminPoolFilterTab = 'all' | PoolApprovalStatus;

function formatShortDate(iso: string): string {
  if (!iso) return 'Yeni';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Yeni';
  return d.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const OrtakCihazHavuzuView: React.FC<OrtakCihazHavuzuViewProps> = ({
  currentUid,
  adminEmail = '',
  isSuperAdmin,
  isActiveDealer,
  canSharePool,
  dealerName = '',
  dealerPhone = '',
  dealerCity = '',
  dealerId = '',
  isReadOnlyRestricted = false,
}) => {
  const [products, setProducts] = useState<PoolProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // View tabs (Dealer: Ortak Havuz vs Benim İlanlarım; Admin: Approval Status filter)
  const [dealerTab, setDealerTab] = useState<DealerPoolViewTab>('pool');
  const [adminStatusTab, setAdminStatusTab] = useState<AdminPoolFilterTab>('all');

  // Active Search, Price Range Filter & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState<PoolSortOption>('newest');
  const [showFilters, setShowFilters] = useState(false);

  // Modals
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<PoolProduct | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isModerating, setIsModerating] = useState(false);

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    const unsub = subscribePoolProducts(
      { isSuperAdmin, currentUid },
      (list) => {
        setProducts(list);
        setIsLoading(false);
      },
      (err) => {
        setLoadError(
          err.message.includes('Missing or insufficient permissions')
            ? 'Ortak cihaz havuzuna erişim doğrulanamadı. Lütfen aktif oturumunuzu kontrol edin.'
            : 'Ortak cihaz havuzu verileri yüklenemedi. İnternet bağlantınızı kontrol edin.'
        );
        setIsLoading(false);
      }
    );
    return () => unsub();
  }, [currentUid, isSuperAdmin]);

  const userContext: PoolUserContext = useMemo(
    () => ({
      uid: currentUid,
      isSuperAdmin,
      isActiveDealer: isActiveDealer && !isReadOnlyRestricted,
      canSharePool: canSharePool && !isReadOnlyRestricted,
    }),
    [canSharePool, currentUid, isActiveDealer, isReadOnlyRestricted, isSuperAdmin]
  );

  const canCreate = canUserCreatePoolProduct(userContext);

  const authorInfo: PoolAuthorInfo = useMemo(
    () => ({
      uid: currentUid,
      isSuperAdmin,
      ownerName: isSuperAdmin ? SUPER_ADMIN_POOL_NAME : dealerName || 'Cadde GSM Bayisi',
      ownerPhone: isSuperAdmin ? SUPER_ADMIN_POOL_PHONE : dealerPhone,
      ownerCity: isSuperAdmin ? SUPER_ADMIN_POOL_CITY : dealerCity,
      ownerDealerId: isSuperAdmin ? SUPER_ADMIN_POOL_DEALER_ID : dealerId,
    }),
    [currentUid, dealerCity, dealerId, dealerName, dealerPhone, isSuperAdmin]
  );

  const counts = useMemo(() => {
    let approved = 0;
    let pending = 0;
    let rejected = 0;
    let mine = 0;
    let myPending = 0;
    for (const p of products) {
      if (p.approvalStatus === 'approved') approved += 1;
      else if (p.approvalStatus === 'pending') pending += 1;
      else if (p.approvalStatus === 'rejected') rejected += 1;

      if (p.ownerUid === currentUid) {
        mine += 1;
        if (p.approvalStatus === 'pending') myPending += 1;
      }
    }
    return { approved, pending, rejected, mine, myPending };
  }, [currentUid, products]);

  const filteredProducts = useMemo(() => {
    if (isSuperAdmin) {
      return filterAndSortPoolProducts(products, {
        search: searchQuery,
        minPrice,
        maxPrice,
        sort: sortBy,
        approvalStatus: adminStatusTab,
      });
    }

    if (dealerTab === 'mine') {
      return filterAndSortPoolProducts(products, {
        search: searchQuery,
        minPrice,
        maxPrice,
        sort: sortBy,
        ownerUid: currentUid,
        approvalStatus: 'all',
      });
    }

    return filterAndSortPoolProducts(products, {
      search: searchQuery,
      minPrice,
      maxPrice,
      sort: sortBy,
      approvalStatus: 'approved',
    });
  }, [adminStatusTab, currentUid, dealerTab, isSuperAdmin, maxPrice, minPrice, products, searchQuery, sortBy]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.productId === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() || minPrice.trim() || maxPrice.trim() || sortBy !== 'newest'
  );

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 5000);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('newest');
  };

  const handleOpenCreate = () => {
    setEditingProduct(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (product: PoolProduct) => {
    setSelectedProductId(null);
    setEditingProduct(product);
    setFormOpen(true);
  };

  const handleDelete = async (product: PoolProduct) => {
    setIsDeleting(true);
    try {
      await deletePoolProduct(product);
      setSelectedProductId(null);
      flashNotice('Ürün ortak havuzdan silindi.');
    } catch {
      setLoadError('Ürün silinemedi. Yetkinizi ve bağlantınızı kontrol edin.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleApprove = async (product: PoolProduct) => {
    if (!isSuperAdmin) return;
    setIsModerating(true);
    try {
      await approvePoolProduct(currentUid, adminEmail, product);
      flashNotice(`${product.brand} ${product.model} onaylandı ve tüm bayilerin ortak havuzunda yayınlandı.`);
    } catch {
      setLoadError('Ürün onaylanamadı. Yönetici oturumunuzu kontrol edin.');
    } finally {
      setIsModerating(false);
    }
  };

  const handleReject = async (product: PoolProduct, reason: string) => {
    if (!isSuperAdmin) return;
    setIsModerating(true);
    try {
      await rejectPoolProduct(currentUid, adminEmail, product, reason);
      flashNotice(`${product.brand} ${product.model} ilanı reddedildi.`);
    } catch {
      setLoadError('Ürün reddedilemedi. Yönetici oturumunuzu kontrol edin.');
    } finally {
      setIsModerating(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-14 space-y-4">
      {/* Top Corporate Blue Banner + Primary Share CTA */}
      <section className="rounded-2xl bg-gradient-to-r from-[#1D4ED8] to-[#1E3A8A] text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <Share2 className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
              Ortak Cihaz Havuzu
            </h2>
            <p className="text-xs text-blue-100 truncate">
              {counts.approved} onaylı aktif ilan
              {isSuperAdmin && counts.pending > 0
                ? ` · ${counts.pending} onay bekliyor`
                : !isSuperAdmin && counts.myPending > 0
                  ? ` · ${counts.myPending} ilanınız yönetici onayında`
                  : !isSuperAdmin
                    ? ' · Yeni eklenen ürünler yönetici onayından sonra yayınlanır'
                    : ''}
            </p>
          </div>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="min-h-[44px] px-4 rounded-xl bg-white text-blue-900 hover:bg-blue-50 active:scale-[0.98] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-sm transition shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            ÜRÜN PAYLAŞ
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-[11px] font-bold text-blue-100">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            Paylaşım İzniniz Yönetici Tarafından Kapatıldı
          </span>
        )}
      </section>

      {/* Role-Aware View / Approval Filter Tabs */}
      {isSuperAdmin ? (
        <div
          role="tablist"
          aria-label="Yönetici havuz onay filtreleri"
          className="flex items-center gap-2 overflow-x-auto pb-0.5"
        >
          {(
            [
              { id: 'all', label: `Tümü (${products.length})`, urgent: false },
              {
                id: 'pending',
                label: `Onay Bekleyenler (${counts.pending})`,
                urgent: counts.pending > 0,
              },
              { id: 'approved', label: `Yayında (${counts.approved})`, urgent: false },
              { id: 'rejected', label: `Reddedilenler (${counts.rejected})`, urgent: false },
            ] as const
          ).map((t) => {
            const active = adminStatusTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setAdminStatusTab(t.id)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition shrink-0 ${
                  active
                    ? 'bg-blue-700 text-white shadow-xs'
                    : t.urgent
                      ? 'bg-amber-100 text-amber-950 border border-amber-300 hover:bg-amber-200'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      ) : (
        <div
          role="tablist"
          aria-label="Ortak havuz görünüm sekmeleri"
          className="flex items-center gap-2 overflow-x-auto pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={dealerTab === 'pool'}
            onClick={() => setDealerTab('pool')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-extrabold whitespace-nowrap transition shrink-0 ${
              dealerTab === 'pool'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Ortak Havuz ({counts.approved})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dealerTab === 'mine'}
            onClick={() => setDealerTab('mine')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition shrink-0 ${
              dealerTab === 'mine'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Benim İlanlarım ({counts.mine})
            {counts.myPending > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                  dealerTab === 'mine'
                    ? 'bg-amber-300 text-amber-950'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {counts.myPending} Onayda
              </span>
            )}
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-700"
        >
          {loadError}
        </div>
      )}

      {/* Active Search, Price Range Filter & Sort Bar */}
      <section
        aria-label="Ürün Arama ve Filtreleme"
        className="rounded-2xl bg-white border border-blue-100/90 p-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Marka, model veya açıklamada ara (ör. iPhone 15, S24 Ultra, kutulu)..."
              aria-label="Ortak havuzda ürün ara"
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <ArrowUpDown className="w-3.5 h-3.5 text-blue-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as PoolSortOption)}
                aria-label="Sıralama seçeneği"
                className="w-full sm:w-auto min-h-[44px] pl-8 pr-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="newest">En Yeni Eklenenler</option>
                <option value="price-asc">Fiyat: Artan</option>
                <option value="price-desc">Fiyat: Azalan</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                showFilters || minPrice || maxPrice
                  ? 'bg-blue-50 border-blue-300 text-blue-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Fiyat Aralığı
            </button>
          </div>
        </div>

        {/* Price Range Drawer */}
        {showFilters && (
          <div className="pt-2.5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
            <div>
              <label htmlFor="pool-min-price" className="block text-[11px] font-bold text-slate-600 mb-1">
                En Az Fiyat (TL)
              </label>
              <input
                id="pool-min-price"
                type="number"
                inputMode="numeric"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="Örn: 10000"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="pool-max-price" className="block text-[11px] font-bold text-slate-600 mb-1">
                En Çok Fiyat (TL)
              </label>
              <input
                id="pool-max-price"
                type="number"
                inputMode="numeric"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Örn: 60000"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold tabular-nums"
              />
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="col-span-2 sm:col-span-1 min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1 transition"
              >
                <X className="w-3.5 h-3.5" />
                Filtreleri Temizle
              </button>
            )}
          </div>
        )}

        {hasActiveFilters && (
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>{filteredProducts.length} sonuç gösteriliyor</span>
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-blue-700 hover:underline font-bold"
            >
              Sıfırla
            </button>
          </div>
        )}
      </section>

      {/* Product Cards Feed */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-slate-100" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 w-2/3 bg-slate-100 rounded" />
                <div className="h-3 w-1/2 bg-slate-100 rounded" />
                <div className="h-6 w-1/3 bg-blue-50 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <section className="rounded-3xl bg-white border border-blue-100 p-10 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-700 mx-auto flex items-center justify-center">
            <Smartphone className="w-7 h-7" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">
            {hasActiveFilters
              ? 'Arama kriterlerinize uygun cihaz bulunamadı'
              : !isSuperAdmin && dealerTab === 'mine'
                ? 'Henüz paylaştığınız bir cihaz yok'
                : isSuperAdmin && adminStatusTab === 'pending'
                  ? 'Onay bekleyen ürün bulunmuyor'
                  : 'Ortak cihaz havuzunda henüz onaylı ürün yok'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {hasActiveFilters
              ? 'Farklı bir marka, model veya fiyat aralığı deneyebilirsiniz.'
              : canCreate
                ? isSuperAdmin
                  ? 'Yeni cihaz paylaşabilir veya bayilerin gönderdiği ilanları yönetici panelinden onaylayabilirsiniz.'
                  : 'ÜRÜN PAYLAŞ butonuyla fotoğraf ekleyip yeni ilan gönderebilirsiniz. İlanlarınız yönetici onayından sonra tüm bayilere açılır.'
                : 'Yetkili bayilerin paylaşımları yönetici onayından sonra burada gerçek zamanlı olarak listelenecektir.'}
          </p>
          {!hasActiveFilters && canCreate && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-2 min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-xs font-extrabold hover:bg-blue-800 inline-flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              Ürün Paylaş
            </button>
          )}
        </section>
      ) : (
        <section
          aria-label="Paylaşılan Cihazlar"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredProducts.map((item) => {
            const cover = item.images[0] ?? null;
            const isOwn = item.ownerUid === currentUid;
            return (
              <button
                key={item.productId}
                type="button"
                onClick={() => setSelectedProductId(item.productId)}
                className="group text-left rounded-2xl bg-white border border-slate-200/90 hover:border-blue-300 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_10px_24px_rgba(29,78,216,0.09)] overflow-hidden flex flex-col transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {/* Cover Photo */}
                <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                  {cover ? (
                    <img
                      src={cover}
                      alt={`${item.brand} ${item.model}`}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#EFF6FF] to-[#F8FAFC] text-blue-300">
                      <Smartphone className="w-10 h-10" />
                    </div>
                  )}

                  <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-white/95 backdrop-blur-xs text-[11px] font-extrabold text-blue-900 shadow-xs">
                    {item.condition}
                  </span>

                  {item.images.length > 1 && (
                    <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-slate-900/75 text-white text-[11px] font-bold inline-flex items-center gap-1 tabular-nums">
                      <Images className="w-3 h-3" />
                      {item.images.length}
                    </span>
                  )}

                  <div className="absolute bottom-2 left-2.5 right-2.5 flex flex-wrap items-center gap-1.5">
                    {item.approvalStatus === 'pending' && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-extrabold inline-flex items-center gap-1 shadow-xs">
                        <Clock className="w-3 h-3" />
                        Onay Bekliyor
                      </span>
                    )}
                    {item.approvalStatus === 'rejected' && (
                      <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-extrabold inline-flex items-center gap-1 shadow-xs">
                        <XCircle className="w-3 h-3" />
                        Reddedildi
                      </span>
                    )}
                    {isOwn && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-700/90 text-white text-[10px] font-bold">
                        Sizin İlanınız
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Details */}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-blue-700 truncate">
                      {item.brand}
                    </div>
                    <h3 className="text-sm sm:text-[15px] font-extrabold text-slate-900 leading-snug line-clamp-1">
                      {item.model}
                    </h3>
                    <div className="mt-1 text-xs text-slate-500 truncate">
                      {item.storage} · {item.color}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="text-lg font-extrabold text-blue-800 tabular-nums">
                      {formatTRY(item.price)}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700 truncate">
                        <Store className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span className="truncate">{item.ownerName}</span>
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1">
                        {item.ownerCity ? (
                          <>
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {item.ownerCity}
                          </>
                        ) : (
                          formatShortDate(item.createdAt)
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Detail Modal */}
      <PoolProductDetailModal
        product={selectedProduct}
        canManage={
          selectedProduct ? canUserManagePoolProduct(userContext, selectedProduct) : false
        }
        isSuperAdmin={isSuperAdmin}
        isDeleting={isDeleting}
        isModerating={isModerating}
        onClose={() => setSelectedProductId(null)}
        onEdit={handleOpenEdit}
        onDelete={handleDelete}
        onApprove={isSuperAdmin ? handleApprove : undefined}
        onReject={isSuperAdmin ? handleReject : undefined}
      />

      {/* Create / Edit Modal */}
      <PoolProductFormModal
        isOpen={formOpen}
        author={authorInfo}
        editingProduct={editingProduct}
        onClose={() => {
          setFormOpen(false);
          setEditingProduct(null);
        }}
        onSaved={(msg) => {
          flashNotice(msg);
          if (!isSuperAdmin && !editingProduct) {
            setDealerTab('mine');
          }
        }}
      />
    </main>
  );
};
