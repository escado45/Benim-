import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImagePlus,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
} from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import { CameraQrCapture } from './CameraQrCapture';
import {
  WARRANTY_MONTH_OPTIONS,
  calculateWarrantyEndDate,
  computeRepairGroupCounts,
  formatTRY,
  getWarrantyStatus,
  matchesRepairGroup,
  validateRepairInput,
  type RepairGroupFilter,
} from '../../utils/shopLogic';
import { compressRepairPhotoDataUrl } from '../../services/repairPhotoService';
import { resolveRepairPhotosForTicket } from '../../utils/repairPhotos';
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
  }) => Promise<unknown>;
  onUpdateRepair: (
    existing: RepairTicket,
    input: {
      customerName: string;
      phone: string;
      issue: string;
      fee: number;
      warrantyMonths: WarrantyMonths;
      photos: string[];
    }
  ) => Promise<unknown>;
  onDeliverRepair: (ticket: RepairTicket) => Promise<void>;
  onDeleteRepair: (id: string) => Promise<void>;
}

function sanitizeTelHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '#';
}

function formatShortDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatDateTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = d.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} ${timePart}`;
}

export const TeknikServisView: React.FC<TeknikServisViewProps> = ({
  repairs,
  repairPhotos,
  onAddRepair,
  onUpdateRepair,
  onDeliverRepair,
  onDeleteRepair,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<RepairGroupFilter>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTicket, setEditingTicket] = useState<RepairTicket | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deliveringId, setDeliveringId] = useState<string | null>(null);

  // Lightbox gallery state
  const [gallery, setGallery] = useState<{
    title: string;
    photos: string[];
    index: number;
  } | null>(null);

  // Form state (all text/fee fields optional)
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [issue, setIssue] = useState('');
  const [fee, setFee] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState<WarrantyMonths>(3);
  const [photos, setPhotos] = useState<string[]>([]);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const enrichedRepairs = useMemo(() => {
    const now = new Date();
    return repairs.map((ticket) => ({
      ticket,
      warranty: getWarrantyStatus(ticket, now),
      photos: resolveRepairPhotosForTicket(ticket, repairPhotos),
    }));
  }, [repairs, repairPhotos]);

  const counts = useMemo(() => computeRepairGroupCounts(repairs), [repairs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    return enrichedRepairs.filter(({ ticket }) => {
      if (!matchesRepairGroup(ticket, groupFilter, now)) return false;
      if (!q) return true;
      return (
        ticket.customerName.toLowerCase().includes(q) ||
        ticket.phone.toLowerCase().includes(q) ||
        ticket.issue.toLowerCase().includes(q)
      );
    });
  }, [enrichedRepairs, search, groupFilter]);

  const previewEndDate = useMemo(() => {
    if (warrantyMonths === 0) return 'Garantisiz';
    const baseIso = editingTicket?.deliveredAt || editingTicket?.createdAt || new Date().toISOString();
    const endIso = calculateWarrantyEndDate(baseIso, warrantyMonths);
    return `Bitiş: ${formatShortDate(endIso)}`;
  }, [editingTicket, warrantyMonths]);

  const openNewModal = () => {
    setEditingTicket(null);
    setCustomerName('');
    setPhone('');
    setIssue('');
    setFee('');
    setWarrantyMonths(3);
    setPhotos([]);
    setIsCameraOpen(false);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (ticket: RepairTicket) => {
    setEditingTicket(ticket);
    setCustomerName(ticket.customerName);
    setPhone(ticket.phone);
    setIssue(ticket.issue);
    setFee(ticket.estimatedPrice > 0 ? String(ticket.estimatedPrice) : '');
    setWarrantyMonths(ticket.warrantyMonths);
    setPhotos(resolveRepairPhotosForTicket(ticket, repairPhotos));
    setIsCameraOpen(false);
    setFormError(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsCameraOpen(false);
    setIsModalOpen(false);
    setEditingTicket(null);
  };

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const remainingSlots = 4 - photos.length;
    if (remainingSlots <= 0) {
      setFormError('En fazla 4 fotoğraf ekleyebilirsiniz.');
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
        const dataUrl = await compressRepairPhotoDataUrl(file);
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

  const handleCameraPhotoCaptured = (dataUrl: string) => {
    void (async () => {
      try {
        const compressed = await compressRepairPhotoDataUrl(dataUrl);
        setPhotos((prev) => [...prev, compressed].slice(0, 4));
      } catch {
        setPhotos((prev) => [...prev, dataUrl].slice(0, 4));
      } finally {
        setIsCameraOpen(false);
      }
    })();
  };

  const removeDraftPhoto = (idx: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFee = fee.trim() === '' ? 0 : Number(fee);
    const check = validateRepairInput({
      customerName,
      phone,
      issue,
      estimatedPrice: parsedFee,
      warrantyMonths,
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Girilen değerleri kontrol edin.');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        customerName,
        phone,
        issue,
        fee: parsedFee,
        warrantyMonths,
        photos,
      };
      if (editingTicket) {
        await onUpdateRepair(editingTicket, payload);
      } else {
        await onAddRepair(payload);
      }
      closeModal();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeliverClick = async (ticket: RepairTicket) => {
    if (ticket.status === 'Teslim Edildi') return;
    setDeliveringId(ticket.id);
    try {
      await onDeliverRepair(ticket);
    } finally {
      setDeliveringId(null);
    }
  };

  const parsedFeeNum = Number(fee) || 0;
  const showVeresiyeHint =
    parsedFeeNum > 0 && (!editingTicket || editingTicket.status !== 'Teslim Edildi');

  const groupTabs: Array<{
    key: RepairGroupFilter;
    label: string;
    count: number;
    activeClass: string;
    idleClass: string;
    dotClass?: string;
  }> = [
    {
      key: 'all',
      label: 'Tümü',
      count: counts.all,
      activeClass: 'bg-slate-900 text-white border-slate-900',
      idleClass: 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
    },
    {
      key: 'in-progress',
      label: 'İşlemi Devam Edenler',
      count: counts.inProgress,
      activeClass: 'bg-amber-600 text-white border-amber-600',
      idleClass: 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50/70',
      dotClass: 'bg-amber-500',
    },
    {
      key: 'delivered',
      label: 'Teslim Edilenler',
      count: counts.delivered,
      activeClass: 'bg-blue-600 text-white border-blue-600',
      idleClass: 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50/70',
      dotClass: 'bg-blue-500',
    },
    {
      key: 'warranty-active',
      label: 'Garantisi Devam Edenler',
      count: counts.warrantyActive,
      activeClass: 'bg-emerald-700 text-white border-emerald-700',
      idleClass: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50/70',
      dotClass: 'bg-emerald-500',
    },
    {
      key: 'warranty-expired',
      label: 'Garantisi Bitenler',
      count: counts.warrantyExpired,
      activeClass: 'bg-red-600 text-white border-red-600',
      idleClass: 'bg-white text-red-700 border-red-200 hover:bg-red-50/70',
      dotClass: 'bg-red-500',
    },
  ];

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-4 pb-16">
      {/* Toolbar: Search + Yeni Kayıt */}
      <section className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ad soyad, telefon veya açıklama ara..."
            aria-label="Teknik servis kayıtlarında ara"
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 shadow-xs"
          />
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 active:scale-[0.98] transition whitespace-nowrap shrink-0 shadow-xs"
        >
          <Plus className="w-4 h-4" />
          Yeni Kayıt
        </button>
      </section>

      {/* Auto-Grouped Status & Warranty Menu directly below Toolbar */}
      <div
        role="tablist"
        aria-label="Teknik servis grupları"
        className="mt-3 flex flex-wrap gap-1.5"
      >
        {groupTabs.map((tab) => {
          const isSelected = groupFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setGroupFilter(tab.key)}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 border ${
                isSelected ? tab.activeClass : tab.idleClass
              }`}
            >
              {tab.dotClass && (
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isSelected ? 'bg-white/90' : tab.dotClass
                  }`}
                />
              )}
              <span className="whitespace-nowrap">{tab.label}</span>
              <span
                className={`text-[11px] font-bold tabular-nums ${
                  isSelected ? 'opacity-90' : 'opacity-70'
                }`}
              >
                ({tab.count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact Service Record Cards */}
      <section
        aria-label="Teknik Servis Kayıtları"
        className="mt-3.5 grid grid-cols-1 md:grid-cols-2 items-start gap-3"
      >
        {filtered.length === 0 ? (
          <div className="col-span-full rounded-2xl bg-white border border-slate-200 p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">Bu grupta servis kaydı yok</p>
            <p className="mt-1 text-xs text-slate-500">
              Başka bir grup seçin veya Yeni Kayıt butonundan servis ekleyin.
            </p>
          </div>
        ) : (
          filtered.map(({ ticket, warranty, photos: ticketPhotos }) => {
            const isDeleting = confirmDeleteId === ticket.id;
            const isDelivered = ticket.status === 'Teslim Edildi';
            const displayName = ticket.customerName.trim() || 'İsimsiz Müşteri';
            const borderTone = warranty.isNoWarranty
              ? 'border-slate-200 border-l-slate-400'
              : warranty.isActive
                ? 'border-emerald-200/90 border-l-emerald-600'
                : 'border-red-200/90 border-l-red-600';

            const headerTone = warranty.isNoWarranty
              ? 'bg-slate-50 text-slate-700 border-b border-slate-100'
              : warranty.isActive
                ? 'bg-emerald-50/80 text-emerald-800 border-b border-emerald-100'
                : 'bg-red-50/80 text-red-700 border-b border-red-100';

            return (
              <article
                key={ticket.id}
                data-repair-status={isDelivered ? 'delivered' : 'in-progress'}
                data-warranty-state={
                  warranty.isNoWarranty ? 'none' : warranty.isActive ? 'active' : 'expired'
                }
                className={`rounded-xl bg-white border border-l-4 overflow-hidden flex flex-col justify-between transition-shadow hover:shadow-xs ${borderTone}`}
              >
                {/* Compact Header Strip */}
                <div
                  className={`px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold ${headerTone}`}
                >
                  <div className="inline-flex items-center gap-1.5 min-w-0">
                    {warranty.isNoWarranty ? (
                      <ShieldOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    ) : warranty.isActive ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    )}
                    <span className="truncate">
                      {warranty.isNoWarranty
                        ? 'Garantisiz'
                        : warranty.isActive
                          ? `${warranty.warrantyMonths} Ay Garanti · ${warranty.remainingDays}g kaldı`
                          : `${warranty.warrantyMonths} Ay · Garanti Bitti`}
                    </span>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap shrink-0 ${
                      isDelivered
                        ? 'bg-blue-600 text-white'
                        : 'bg-amber-100 text-amber-900 border border-amber-200'
                    }`}
                  >
                    {isDelivered ? 'Teslim Edildi' : 'İşlemde'}
                  </span>
                </div>

                {/* Compact Card Body */}
                <div className="p-3 flex-1 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 truncate leading-snug">
                        {displayName}
                      </h2>
                      {ticket.phone ? (
                        <a
                          href={sanitizeTelHref(ticket.phone)}
                          className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-mono font-medium text-slate-600 hover:text-blue-700 transition-colors"
                        >
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{ticket.phone}</span>
                        </a>
                      ) : (
                        <span className="mt-0.5 block text-[11px] text-slate-400">
                          Telefon girilmedi
                        </span>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[10px] font-medium text-slate-400 leading-none">
                        İşlem Ücreti
                      </div>
                      <div className="mt-0.5 text-[15px] font-extrabold text-slate-900 tabular-nums leading-tight">
                        {formatTRY(ticket.estimatedPrice)}
                      </div>
                      {!isDelivered && ticket.estimatedPrice > 0 && (
                        <div className="text-[10px] font-semibold text-amber-700 leading-tight">
                          Veresiye Defterinde
                        </div>
                      )}
                    </div>
                  </div>

                  {ticket.issue && (
                    <div className="text-xs text-slate-700 leading-snug bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400 block mb-0.5">
                        Açıklamalar
                      </span>
                      <p className="line-clamp-3 whitespace-pre-wrap">{ticket.issue}</p>
                    </div>
                  )}

                  {/* Compact Photo Thumbnails */}
                  {ticketPhotos.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ticketPhotos.map((src, idx) => (
                        <button
                          key={`${ticket.id}_ph_${idx}`}
                          type="button"
                          onClick={() =>
                            setGallery({
                              title: displayName,
                              photos: ticketPhotos,
                              index: idx,
                            })
                          }
                          aria-label={`${displayName} fotoğraf ${idx + 1} büyüt`}
                          className="w-11 h-11 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 hover:opacity-90 transition focus:outline-none focus:ring-2 focus:ring-blue-600 shrink-0"
                        >
                          <img
                            src={src}
                            alt={`${displayName} servis fotoğrafı ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Compact Dates Strip (includes auto-stamped delivery date & time) */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      Kayıt: {formatShortDate(ticket.createdAt)}
                    </span>
                    {!warranty.isNoWarranty && (
                      <span
                        className={`font-semibold ${
                          warranty.isActive ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        Bitiş: {warranty.formattedEndDate}
                      </span>
                    )}
                    {isDelivered && ticket.deliveredAt && (
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                        <Clock className="w-3 h-3 text-blue-600" />
                        Teslim: {formatDateTime(ticket.deliveredAt)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Colored Action Bar: Silme = Sarı, Düzenleme = Yeşil, Teslim Edildi = Mavi */}
                <div className="px-3 py-2 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                  {isDeleting ? (
                    <div className="flex items-center gap-1.5 w-full justify-end">
                      <span className="text-[11px] font-semibold text-slate-700 mr-auto">
                        {ticketPhotos.length > 0
                          ? 'Kayıt ve fotoğraflar silinsin mi?'
                          : 'Kayıt silinsin mi?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteRepair(ticket.id);
                        }}
                        className="min-h-[32px] px-2.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-500 transition"
                      >
                        Silmeyi Onayla
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-300 transition"
                      >
                        Vazgeç
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        {/* Sil — Sarı */}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ticket.id)}
                          aria-label={`${displayName} servis kaydını sil`}
                          className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-500 active:scale-[0.98] transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Sil
                        </button>

                        {/* Düzenle — Yeşil */}
                        <button
                          type="button"
                          onClick={() => openEditModal(ticket)}
                          aria-label={`${displayName} servis kaydını düzenle`}
                          className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 active:scale-[0.98] transition"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Düzenle
                        </button>
                      </div>

                      {/* Teslim Edildi — Mavi */}
                      {isDelivered ? (
                        <span className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-blue-100 text-blue-800 text-xs font-bold border border-blue-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                          Teslim Edildi
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={deliveringId === ticket.id}
                          onClick={() => void handleDeliverClick(ticket)}
                          aria-label={`${displayName} kaydını teslim edildi yap`}
                          className="inline-flex items-center gap-1 min-h-[32px] px-3 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 active:scale-[0.98] transition disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Teslim Edildi
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* New / Edit Service Record Modal */}
      <ModalSheet
        open={isModalOpen}
        title={editingTicket ? 'Servis Kaydını Düzenle' : 'Yeni Servis Kaydı'}
        onClose={closeModal}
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

          {/* Photo Capture: Phone Camera + Gallery (Up to 4) */}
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
              accept="image/*"
              multiple
              onChange={(e) => void handlePhotoFiles(e)}
              className="sr-only"
              aria-label="Galeriden fotoğraf seç"
            />

            {photos.length < 4 && (
              <div className="grid grid-cols-2 gap-2 mb-2.5">
                <button
                  type="button"
                  onClick={() => setIsCameraOpen((prev) => !prev)}
                  className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-xl text-xs font-bold border transition ${
                    isCameraOpen
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  {isCameraOpen ? 'Kamerayı Kapat' : 'Kamera ile Çek'}
                </button>

                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-xl bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold hover:bg-slate-200 transition disabled:opacity-60"
                >
                  <ImagePlus className="w-4 h-4" />
                  {isCompressing ? 'Ekleniyor...' : 'Galeriden Seç'}
                </button>
              </div>
            )}

            {isCameraOpen && photos.length < 4 && (
              <div className="mb-3 rounded-2xl border border-slate-200 bg-slate-50 p-2.5">
                <CameraQrCapture
                  mode="photo"
                  actionLabel="Fotoğraf Çek ve Ekle"
                  onPhotoCaptured={handleCameraPhotoCaptured}
                />
              </div>
            )}

            {photos.length > 0 && (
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
              </div>
            )}
          </div>

          {/* Customer Name & Phone (All Optional) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="rep-customer"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Adı Soyadı
              </label>
              <input
                id="rep-customer"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Örn. Burak Şen"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="rep-phone"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Telefon Numarası
              </label>
              <input
                id="rep-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Açıklamalar (Optional) */}
          <div>
            <label
              htmlFor="rep-issue"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Açıklamalar
            </label>
            <textarea
              id="rep-issue"
              rows={2}
              value={issue}
              onChange={(e) => setIssue(e.target.value)}
              placeholder="Cihaz arızası, yapılacak işlemler veya notlar..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* İşlem Ücreti (Optional) */}
          <div>
            <label
              htmlFor="rep-fee"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              İşlem Ücreti (₺)
            </label>
            <input
              id="rep-fee"
              type="number"
              min="0"
              step="1"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="0"
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            {showVeresiyeHint && (
              <p className="mt-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Teslim Edildi butonuna basılana kadar {formatTRY(parsedFeeNum)} otomatik olarak
                Veresiye Defterinde tutulur, Kasaya kazanç olarak işlenmez.
              </p>
            )}
          </div>

          {/* Warranty Duration Selector: Garantisiz, 1, 3, 6, 9 Ay */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-700">Garanti Süresi</span>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  warrantyMonths === 0 ? 'text-slate-500' : 'text-emerald-700'
                }`}
              >
                {previewEndDate}
              </span>
            </div>
            <div
              className="grid grid-cols-3 sm:grid-cols-5 gap-1.5"
              role="radiogroup"
              aria-label="Garanti Süresi"
            >
              {WARRANTY_MONTH_OPTIONS.map((months) => {
                const selected = warrantyMonths === months;
                const label = months === 0 ? 'Garantisiz' : `${months} Ay`;
                return (
                  <button
                    key={months}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setWarrantyMonths(months)}
                    className={`min-h-[42px] px-2 rounded-xl text-xs sm:text-sm font-bold border transition ${
                      selected
                        ? months === 0
                          ? 'bg-slate-800 text-white border-slate-800 shadow-xs'
                          : 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={closeModal}
              className="min-h-[42px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isCompressing}
              className={`min-h-[42px] px-5 rounded-xl text-white text-sm font-semibold transition-colors disabled:opacity-60 ${
                editingTicket
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              {isSubmitting
                ? photos.length > 0
                  ? 'Buluta Yedekleniyor...'
                  : 'Kaydediliyor...'
                : editingTicket
                  ? 'Değişiklikleri Kaydet'
                  : 'Kaydı Kaydet'}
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
