import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  HardDrive,
  MapPin,
  MessageCircle,
  Palette,
  Phone,
  ShieldCheck,
  Smartphone,
  Store,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { PoolProduct } from '../../../types/shop';
import { buildPoolWhatsAppUrl } from '../../../utils/sharedPool';
import { formatTRY } from '../../../utils/shopLogic';

interface PoolProductDetailModalProps {
  product: PoolProduct | null;
  canManage: boolean;
  isSuperAdmin?: boolean;
  isDeleting?: boolean;
  isModerating?: boolean;
  onClose: () => void;
  onEdit: (product: PoolProduct) => void;
  onDelete: (product: PoolProduct) => Promise<void>;
  onApprove?: (product: PoolProduct) => Promise<void>;
  onReject?: (product: PoolProduct, reason: string) => Promise<void>;
}

function formatDate(iso: string): string {
  if (!iso) return 'Az önce';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Az önce';
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const PoolProductDetailModal: React.FC<PoolProductDetailModalProps> = ({
  product,
  canManage,
  isSuperAdmin = false,
  isDeleting = false,
  isModerating = false,
  onClose,
  onEdit,
  onDelete,
  onApprove,
  onReject,
}) => {
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    setActivePhotoIndex(0);
    setConfirmDelete(false);
    setShowRejectBox(false);
    setRejectReason('');
  }, [product?.productId]);

  if (!product) return null;

  const images = product.images;
  const activePhoto = images[activePhotoIndex] ?? images[0] ?? null;
  const whatsappUrl = buildPoolWhatsAppUrl(product);

  const handlePrevPhoto = () => {
    if (images.length <= 1) return;
    setActivePhotoIndex((idx) => (idx - 1 + images.length) % images.length);
  };

  const handleNextPhoto = () => {
    if (images.length <= 1) return;
    setActivePhotoIndex((idx) => (idx + 1) % images.length);
  };

  const handleConfirmReject = async () => {
    if (!onReject) return;
    await onReject(product, rejectReason);
    setShowRejectBox(false);
    setRejectReason('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`${product.brand} ${product.model} ürün detayı`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-t-3xl sm:rounded-3xl bg-white border border-blue-100 shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="px-5 py-3.5 bg-white border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-block text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                {product.condition}
              </span>
              {product.approvalStatus === 'pending' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                  <Clock className="w-3 h-3" />
                  Yönetici Onayı Bekliyor
                </span>
              )}
              {product.approvalStatus === 'rejected' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-200">
                  <XCircle className="w-3 h-3" />
                  Reddedildi
                </span>
              )}
              {product.approvalStatus === 'approved' && (isSuperAdmin || canManage) && (
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" />
                  Onaylı · Yayında
                </span>
              )}
            </div>
            <h2 className="mt-1 text-base sm:text-lg font-extrabold text-slate-900 truncate">
              {product.brand} {product.model}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Detayı kapat"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 inline-flex items-center justify-center transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto p-5 space-y-5">
          {/* Approval Status Info / Super Admin Quick Moderation */}
          {product.approvalStatus === 'pending' && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2.5 text-xs text-amber-950">
                <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold">Yönetici Onayı Bekliyor</div>
                  <p className="mt-0.5 text-amber-900/90 leading-relaxed">
                    {isSuperAdmin
                      ? 'Bu ilan bayi tarafından paylaşıldı. Onayladığınız anda tüm bayilerin ortak cihaz havuzunda yayınlanır.'
                      : 'Ürününüz yönetici onayına gönderildi. Onaylandığında tüm bayilerin ortak havuzunda otomatik olarak görüntülenecektir.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {product.approvalStatus === 'rejected' && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 flex items-start gap-2.5 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">İlan Yönetici Tarafından Reddedildi</div>
                {product.rejectionReason && (
                  <p className="mt-0.5 font-semibold">{product.rejectionReason}</p>
                )}
                {!isSuperAdmin && canManage && (
                  <p className="mt-1 text-red-800/80">
                    Bilgileri veya fotoğrafları &ldquo;Ürünü Düzenle&rdquo; ile güncelleyerek yeniden onaya gönderebilirsiniz.
                  </p>
                )}
              </div>
            </div>
          )}

          {isSuperAdmin && (onApprove || onReject) && (
            <div className="rounded-2xl bg-slate-900 text-white p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-blue-100">
                  Baş Yönetici Onay İşlemleri
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onApprove && product.approvalStatus !== 'approved' && (
                    <button
                      type="button"
                      disabled={isModerating}
                      onClick={() => void onApprove(product)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {isModerating ? 'İşleniyor...' : 'Onayla ve Yayınla'}
                    </button>
                  )}
                  {onReject && product.approvalStatus !== 'rejected' && (
                    <button
                      type="button"
                      disabled={isModerating}
                      onClick={() => setShowRejectBox((v) => !v)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      Reddet
                    </button>
                  )}
                </div>
              </div>

              {showRejectBox && onReject && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Red nedeni (opsiyonel, ör. Eksik fotoğraf veya fiyat kontrolü)..."
                    maxLength={200}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-white text-slate-900 text-xs focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={isModerating}
                      onClick={() => setShowRejectBox(false)}
                      className="min-h-[34px] px-3 rounded-lg bg-white/10 text-xs font-semibold text-white"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      disabled={isModerating}
                      onClick={() => void handleConfirmReject()}
                      className="min-h-[34px] px-3.5 rounded-lg bg-red-600 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {isModerating ? 'Kaydediliyor...' : 'Reddi Onayla'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Interactive Photo Gallery */}
          <div className="space-y-2.5">
            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-100 border border-slate-200/80 flex items-center justify-center">
              {activePhoto ? (
                <img
                  src={activePhoto}
                  alt={`${product.brand} ${product.model} fotoğraf ${activePhotoIndex + 1}`}
                  className="w-full h-full object-contain bg-slate-950/5"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-400 gap-2">
                  <Smartphone className="w-12 h-12 text-blue-300" />
                  <span className="text-xs font-semibold">Fotoğraf eklenmemiş</span>
                </div>
              )}

              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevPhoto}
                    aria-label="Önceki fotoğraf"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-900/70 text-white hover:bg-slate-900 inline-flex items-center justify-center transition"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextPhoto}
                    aria-label="Sonraki fotoğraf"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-900/70 text-white hover:bg-slate-900 inline-flex items-center justify-center transition"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <span className="absolute bottom-2.5 right-3 px-2.5 py-0.5 rounded-lg bg-slate-900/75 text-white text-[11px] font-bold tabular-nums">
                    {activePhotoIndex + 1} / {images.length}
                  </span>
                </>
              )}
            </div>

            {images.length > 1 && (
              <div className="grid grid-cols-4 gap-2">
                {images.map((url, idx) => (
                  <button
                    key={`${product.productId}-thumb-${idx}`}
                    type="button"
                    onClick={() => setActivePhotoIndex(idx)}
                    aria-label={`Fotoğraf ${idx + 1} göster`}
                    className={`aspect-square rounded-xl overflow-hidden border-2 transition ${
                      idx === activePhotoIndex
                        ? 'border-blue-700 ring-2 ring-blue-600/20'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={url}
                      alt={`${product.brand} ${product.model} küçük görsel ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Price & Dealer Strip */}
          <div className="rounded-2xl bg-gradient-to-r from-[#EFF6FF] to-white border border-blue-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-blue-700">
                Bayi Havuz Fiyatı
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-blue-950 tabular-nums mt-0.5">
                {formatTRY(product.price)}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                <Store className="w-4 h-4 text-blue-700" />
                {product.ownerName}
              </div>
              <div className="mt-0.5 flex flex-wrap sm:justify-end items-center gap-2 text-xs text-slate-500">
                {product.ownerCity && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-blue-600" />
                    {product.ownerCity}
                  </span>
                )}
                {product.ownerPhone && (
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700">
                    <Phone className="w-3 h-3 text-emerald-700" />
                    {product.ownerPhone}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Specifications Grid */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
              <dt className="text-[11px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5 text-blue-600" />
                Marka
              </dt>
              <dd className="mt-1 text-xs font-extrabold text-slate-900">{product.brand}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
              <dt className="text-[11px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <HardDrive className="w-3.5 h-3.5 text-blue-600" />
                Depolama
              </dt>
              <dd className="mt-1 text-xs font-extrabold text-slate-900">{product.storage}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
              <dt className="text-[11px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <Palette className="w-3.5 h-3.5 text-blue-600" />
                Renk
              </dt>
              <dd className="mt-1 text-xs font-extrabold text-slate-900">{product.color}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
              <dt className="text-[11px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                Durum
              </dt>
              <dd className="mt-1 text-xs font-extrabold text-slate-900">{product.condition}</dd>
            </div>
          </dl>

          {/* Description */}
          <div className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-1.5">
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
              Ürün Açıklaması
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
              {product.description.trim() || 'Satıcı tarafından ek açıklama girilmemiştir.'}
            </p>
            <div className="pt-2 text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Paylaşım Tarihi: {formatDate(product.createdAt)}
            </div>
          </div>

          {/* Primary WhatsApp Contact CTA */}
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[50px] px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2.5 shadow-sm transition"
            >
              <MessageCircle className="w-5 h-5 shrink-0" />
              WHATSAPP İLE İLETİŞİM ({product.ownerPhone})
            </a>
          ) : (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-semibold text-amber-900 text-center">
              Bu ilanda geçerli WhatsApp telefon numarası bulunmamaktadır.
            </div>
          )}

          {/* Owner / Super Admin Edit & Delete Controls */}
          {canManage && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => onEdit(product)}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <Edit3 className="w-4 h-4" />
                Ürünü Düzenle
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void onDelete(product)}
                    className="min-h-[40px] px-4 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition disabled:opacity-50"
                  >
                    {isDeleting ? 'Siliniyor...' : 'Evet, İlanı Sil'}
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                  >
                    Vazgeç
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[42px] px-4 rounded-xl bg-amber-400/20 text-amber-950 hover:bg-red-50 hover:text-red-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
                >
                  <Trash2 className="w-4 h-4" />
                  Ürünü Sil
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
