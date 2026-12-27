import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import {
  WARRANTY_MONTH_OPTIONS,
  calculateWarrantyEndDate,
  formatTRY,
  getWarrantyStatus,
  validateRepairInput,
} from '../../utils/shopLogic';
import { compressImageFile } from '../../utils/photoStore';
import type { RepairTicket, WarrantyMonths } from '../../types/shop';

interface TeknikServisViewProps {
  repairs: RepairTicket[];
  repairPhotos: Record<string, string[]>;
  onAddRepair: (input: {
    customerName: string;
    phone: string;
    issue: string;
    fee: number;
    warrantyMonths: WarrantyMonths;
    photos: string[];
    recordToCash: boolean;
  }) => Promise<unknown>;
  onDeleteRepair: (id: string) => Promise<void>;
}

type WarrantyFilter = 'all' | 'active' | 'expired';

function sanitizeTelHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '#';
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const TeknikServisView: React.FC<TeknikServisViewProps> = ({
  repairs,
  repairPhotos,
  onAddRepair,
  onDeleteRepair,
}) => {
  const [search, setSearch] = useState('');
  const [warrantyFilter, setWarrantyFilter] = useState<WarrantyFilter>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Lightbox gallery state
  const [gallery, setGallery] = useState<{
    title: string;
    photos: string[];
    index: number;
  } | null>(null);

  // Clean Pro form state
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [issue, setIssue] = useState('');
  const [fee, setFee] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState<WarrantyMonths>(3);
  const [photos, setPhotos] = useState<string[]>([]);
  const [recordToCash, setRecordToCash] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const enrichedRepairs = useMemo(() => {
    const now = new Date();
    return repairs.map((ticket) => ({
      ticket,
      warranty: getWarrantyStatus(ticket, now),
      photos: repairPhotos[ticket.id] ?? [],
    }));
  }, [repairs, repairPhotos]);

  const counts = useMemo(() => {
    let active = 0;
    let expired = 0;
    for (const item of enrichedRepairs) {
      if (item.warranty.isActive) active += 1;
      else expired += 1;
    }
    return { all: enrichedRepairs.length, active, expired };
  }, [enrichedRepairs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRepairs.filter(({ ticket, warranty }) => {
      if (warrantyFilter === 'active' && !warranty.isActive) return false;
      if (warrantyFilter === 'expired' && warranty.isActive) return false;
      if (!q) return true;
      return (
        ticket.customerName.toLowerCase().includes(q) ||
        ticket.phone.toLowerCase().includes(q) ||
        ticket.issue.toLowerCase().includes(q)
      );
    });
  }, [enrichedRepairs, search, warrantyFilter]);

  const previewEndDate = useMemo(() => {
    const endIso = calculateWarrantyEndDate(new Date().toISOString(), warrantyMonths);
    return formatShortDate(endIso);
  }, [warrantyMonths]);

  const resetForm = () => {
    setCustomerName('');
    setPhone('');
    setIssue('');
    setFee('');
    setWarrantyMonths(3);
    setPhotos([]);
    setRecordToCash(true);
    setFormError(null);
  };

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const remainingSlots = 4 - photos.length;
    if (remainingSlots <= 0) {
      setFormError('En fazla 4 fotoğraf yükleyebilirsiniz.');
      e.target.value = '';
      return;
    }

    setIsCompressing(true);
    setFormError(null);
    try {
      const selected = Array.from(fileList).slice(0, remainingSlots);
      const compressed: string[] = [];
      for (const file of selected) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await compressImageFile(file, 640);
        compressed.push(dataUrl);
      }
      if (compressed.length > 0) {
        setPhotos((prev) => [...prev, ...compressed].slice(0, 4));
      }
    } catch {
      setFormError('Fotoğraf işlenirken hata oluştu. Lütfen tekrar deneyin.');
    } finally {
      setIsCompressing(false);
      e.target.value = '';
    }
  };

  const removeDraftPhoto = (idx: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFee = fee.trim() === '' ? Number.NaN : Number(fee);
    const check = validateRepairInput({
      customerName,
      phone,
      issue,
      estimatedPrice: parsedFee,
      warrantyMonths,
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Lütfen zorunlu alanları eksiksiz doldurun.');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      await onAddRepair({
        customerName,
        phone,
        issue,
        fee: parsedFee,
        warrantyMonths,
        photos,
        recordToCash,
      });
      resetForm();
      setIsAddOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-16">
      {/* Clean Pro Toolbar: Search + New Record CTA */}
      <section className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ad soyad, telefon veya yapılan işlem ara..."
            aria-label="Teknik servis kayıtlarında ara"
            className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 shadow-xs"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setIsAddOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 active:scale-[0.98] transition whitespace-nowrap shrink-0 shadow-xs"
        >
          <Plus className="w-4 h-4" />
          Yeni Kayıt
        </button>
      </section>

      {/* Warranty Filter Bar */}
      <div
        role="tablist"
        aria-label="Garanti durumu filtresi"
        className="mt-4 flex items-center gap-1.5 sm:grid sm:grid-cols-3 sm:gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={warrantyFilter === 'all'}
          onClick={() => setWarrantyFilter('all')}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1 border shrink-0 ${
            warrantyFilter === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <span>Tümü</span>
          <span
            className={`text-[11px] font-bold tabular-nums ${
              warrantyFilter === 'all' ? 'text-slate-300' : 'text-slate-400'
            }`}
          >
            ({counts.all})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={warrantyFilter === 'active'}
          onClick={() => setWarrantyFilter('active')}
          className={`min-h-[42px] flex-1 px-2.5 sm:px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1.5 border ${
            warrantyFilter === 'active'
              ? 'bg-emerald-700 text-white border-emerald-700'
              : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50/70'
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full shrink-0 ${
              warrantyFilter === 'active' ? 'bg-emerald-200' : 'bg-emerald-500'
            }`}
          />
          <span className="whitespace-nowrap">
            <span className="sm:hidden">Devam Eden</span>
            <span className="hidden sm:inline">Garantisi Devam Eden</span>
          </span>
          <span
            className={`text-[11px] font-bold tabular-nums ${
              warrantyFilter === 'active' ? 'text-emerald-100' : 'text-emerald-600/80'
            }`}
          >
            ({counts.active})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={warrantyFilter === 'expired'}
          onClick={() => setWarrantyFilter('expired')}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1.5 border shrink-0 ${
            warrantyFilter === 'expired'
              ? 'bg-red-600 text-white border-red-600'
              : 'bg-white text-red-600 border-red-200 hover:bg-red-50/70'
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full shrink-0 ${
              warrantyFilter === 'expired' ? 'bg-red-200' : 'bg-red-500'
            }`}
          />
          <span className="whitespace-nowrap">
            <span className="sm:hidden">Biten</span>
            <span className="hidden sm:inline">Garantisi Biten</span>
          </span>
          <span
            className={`text-[11px] font-bold tabular-nums ${
              warrantyFilter === 'expired' ? 'text-red-100' : 'text-red-500/80'
            }`}
          >
            ({counts.expired})
          </span>
        </button>
      </div>

      {/* Pro Service Record Grid */}
      <section
        aria-label="Teknik Servis Kayıtları"
        className="mt-4 grid grid-cols-1 lg:grid-cols-2 items-start gap-3.5"
      >
        {filtered.length === 0 ? (
          <div className="col-span-full rounded-2xl bg-white border border-slate-200 p-10 text-center">
            <p className="text-sm font-semibold text-slate-700">Servis kaydı bulunamadı</p>
            <p className="mt-1 text-xs text-slate-500">
              Arama filtresini değiştirin veya Yeni Kayıt butonundan servis ekleyin.
            </p>
          </div>
        ) : (
          filtered.map(({ ticket, warranty, photos: ticketPhotos }) => {
            const isDeleting = confirmDeleteId === ticket.id;
            const isActive = warranty.isActive;

            return (
              <article
                key={ticket.id}
                data-warranty-state={isActive ? 'active' : 'expired'}
                className={`rounded-2xl bg-white border border-l-4 overflow-hidden flex flex-col justify-between transition-shadow hover:shadow-sm ${
                  isActive
                    ? 'border-emerald-200/90 border-l-emerald-600'
                    : 'border-red-200/90 border-l-red-600'
                }`}
              >
                {/* Warranty Status Header Strip */}
                <div
                  className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold ${
                    isActive
                      ? 'bg-emerald-50/85 text-emerald-800 border-b border-emerald-100'
                      : 'bg-red-50/85 text-red-700 border-b border-red-100'
                  }`}
                >
                  <div className="inline-flex items-center gap-1.5 min-w-0">
                    {isActive ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span className="truncate">
                      {isActive
                        ? `Garanti Devam Ediyor · ${warranty.remainingDays} gün kaldı`
                        : 'Garanti Bitti'}
                    </span>
                  </div>
                  <span className="font-bold tabular-nums whitespace-nowrap shrink-0">
                    {warranty.warrantyMonths} Ay Garanti
                  </span>
                </div>

                {/* Main Content */}
                <div className="p-4 flex-1 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-[16px] font-bold text-slate-900 truncate">
                        {ticket.customerName}
                      </h2>
                      <a
                        href={sanitizeTelHref(ticket.phone)}
                        className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono font-medium text-slate-600 hover:text-blue-700 transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{ticket.phone}</span>
                      </a>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-medium text-slate-400">Alınan Ücret</div>
                      <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                        {formatTRY(ticket.estimatedPrice)}
                      </div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-700 leading-relaxed bg-slate-50/80 rounded-xl px-3.5 py-2.5 border border-slate-100">
                    {ticket.issue}
                  </p>

                  {/* Photos Thumbnails (up to 4) */}
                  {ticketPhotos.length > 0 && (
                    <div className="grid grid-cols-4 gap-2">
                      {ticketPhotos.map((src, idx) => (
                        <button
                          key={`${ticket.id}_ph_${idx}`}
                          type="button"
                          onClick={() =>
                            setGallery({
                              title: ticket.customerName,
                              photos: ticketPhotos,
                              index: idx,
                            })
                          }
                          aria-label={`${ticket.customerName} fotoğraf ${idx + 1} büyüt`}
                          className="aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 hover:opacity-90 transition focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <img
                            src={src}
                            alt={`${ticket.customerName} servis fotoğrafı ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Footer Dates & Delete Action */}
                <div className="px-4 py-2.5 bg-slate-50/60 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Kayıt: {formatShortDate(ticket.createdAt)}
                    </span>
                    <span
                      className={`font-semibold ${
                        isActive ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      Bitiş: {warranty.formattedEndDate}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDeleting ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteRepair(ticket.id);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition"
                        >
                          Silmeyi Onayla
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-300 transition"
                        >
                          Vazgeç
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(ticket.id)}
                        aria-label={`${ticket.customerName} servis kaydını sil`}
                        className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Clean Pro New Service Record Modal */}
      <ModalSheet
        open={isAddOpen}
        title="Yeni Servis Kaydı"
        onClose={() => setIsAddOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
            >
              {formError}
            </div>
          )}

          {/* Photo Upload (Up to 4) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Cihaz Fotoğrafları (Opsiyonel)
              </span>
              <span className="text-xs font-bold text-slate-500 tabular-nums">
                {photos.length} / 4
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => void handlePhotoFiles(e)}
              className="sr-only"
              aria-label="Servis fotoğrafı yükle"
            />

            <div className="grid grid-cols-4 gap-2">
              {photos.map((src, idx) => (
                <div
                  key={`draft_photo_${idx}`}
                  className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                >
                  <img
                    src={src}
                    alt={`Yüklenen fotoğraf ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => removeDraftPhoto(idx)}
                    aria-label={`Fotoğraf ${idx + 1} kaldır`}
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/80 text-white inline-flex items-center justify-center hover:bg-red-600 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {photos.length < 4 && (
                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-square rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-blue-500 hover:bg-blue-50/40 text-slate-500 hover:text-blue-700 flex flex-col items-center justify-center gap-1 transition disabled:opacity-60"
                >
                  <Camera className="w-5 h-5" />
                  <span className="text-[11px] font-semibold">
                    {isCompressing ? 'Ekleniyor' : 'Foto Ekle'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Customer Name & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="rep-customer"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Adı Soyadı *
              </label>
              <input
                id="rep-customer"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Örn. Burak Şen"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="rep-phone"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Telefon Numarası *
              </label>
              <input
                id="rep-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Performed Action */}
          <div>
            <label
              htmlFor="rep-issue"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Yapılan İşlem *
            </label>
            <textarea
              id="rep-issue"
              rows={2}
              value={issue}
              onChange={(e) => setIssue(e.target.value)}
              placeholder="Örn. iPhone 14 orijinal ekran ve pil değişimi"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Fee */}
          <div>
            <label
              htmlFor="rep-fee"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Alınan Ücret (₺) *
            </label>
            <input
              id="rep-fee"
              type="number"
              min="0"
              step="1"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="0"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Warranty Duration Selector: 1, 3, 6, 9 Months */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-700">Garanti Süresi *</span>
              <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                Bitiş: {previewEndDate}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Garanti Süresi">
              {WARRANTY_MONTH_OPTIONS.map((months) => {
                const selected = warrantyMonths === months;
                return (
                  <button
                    key={months}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setWarrantyMonths(months)}
                    className={`min-h-[44px] rounded-xl text-sm font-bold border transition ${
                      selected
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50'
                    }`}
                  >
                    {months} Ay
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Record to Cash */}
          {Number(fee) > 0 && (
            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={recordToCash}
                onChange={(e) => setRecordToCash(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              Alınan ücreti ({formatTRY(Number(fee))}) Kasaya gelir olarak işle
            </label>
          )}

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isCompressing}
              className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors disabled:opacity-60"
            >
              Kaydı Kaydet
            </button>
          </div>
        </form>
      </ModalSheet>

      {/* Photo Lightbox Gallery Modal */}
      {gallery && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${gallery.title} servis fotoğrafları`}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setGallery(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-slate-900 rounded-2xl overflow-hidden border border-slate-700 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 flex items-center justify-between border-b border-slate-800 text-white">
              <div className="text-sm font-semibold truncate">
                {gallery.title} · {gallery.index + 1} / {gallery.photos.length}
              </div>
              <button
                type="button"
                onClick={() => setGallery(null)}
                aria-label="Galeriyi kapat"
                className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-slate-300 hover:bg-slate-800 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative bg-black flex items-center justify-center max-h-[75vh]">
              <img
                src={gallery.photos[gallery.index]}
                alt={`${gallery.title} fotoğraf ${gallery.index + 1}`}
                className="max-h-[75vh] w-auto object-contain"
              />
              {gallery.photos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setGallery((g) =>
                        g
                          ? {
                              ...g,
                              index: (g.index - 1 + g.photos.length) % g.photos.length,
                            }
                          : null
                      )
                    }
                    aria-label="Önceki fotoğraf"
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-900/80 text-white inline-flex items-center justify-center hover:bg-slate-800"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGallery((g) =>
                        g ? { ...g, index: (g.index + 1) % g.photos.length } : null
                      )
                    }
                    aria-label="Sonraki fotoğraf"
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-900/80 text-white inline-flex items-center justify-center hover:bg-slate-800"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
