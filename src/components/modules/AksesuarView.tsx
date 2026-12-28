import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import { CameraQrCapture } from './CameraQrCapture';
import {
  ACCESSORY_CATEGORIES,
  findAccessoryByQrCode,
  formatTRY,
  generateAccessoryQrCode,
  validateAccessoryInput,
} from '../../utils/shopLogic';
import { compressImageFile } from '../../utils/photoStore';
import { buildGatewayEndpoint } from '../../utils/gatewayConfig';
import { matchAccessoryPhotoLocally } from '../../utils/localVisualMatch';
import type { AccessoryCategory, AccessoryItem } from '../../types/shop';

interface AksesuarViewProps {
  accessories: AccessoryItem[];
  accessoryPhotos: Record<string, string>;
  onAddAccessory: (input: {
    name: string;
    category: AccessoryCategory;
    costPrice: number;
    salePrice: number;
    stock: number;
    minStock: number;
    qrCode?: string;
    visualNotes?: string;
    photoDataUrl?: string;
  }) => Promise<unknown>;
  onSellAccessory: (item: AccessoryItem) => Promise<void>;
  onAdjustStock: (item: AccessoryItem, delta: number) => Promise<void>;
  onDeleteAccessory: (id: string) => Promise<void>;
}

type ActiveFlow =
  | null
  | 'find-choice'
  | 'find-camera'
  | 'find-qr'
  | 'add-choice'
  | 'add-camera'
  | 'add-qr';

interface VisualMatchState {
  status: 'idle' | 'matching' | 'matched' | 'not-found' | 'error';
  queryPhoto?: string;
  matchedItem?: AccessoryItem | null;
  confidence?: number;
  reason?: string;
  alternatives?: AccessoryItem[];
  errorMessage?: string;
}

interface QrLookupState {
  status: 'scanning' | 'matched' | 'not-found';
  scannedCode?: string;
  matchedItem?: AccessoryItem | null;
}

export const AksesuarView: React.FC<AksesuarViewProps> = ({
  accessories,
  accessoryPhotos,
  onAddAccessory,
  onSellAccessory,
  onAdjustStock,
  onDeleteAccessory,
}) => {
  const [flow, setFlow] = useState<ActiveFlow>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Visual AI Match State (Ürün Bul -> Kamera)
  const [visualState, setVisualState] = useState<VisualMatchState>({ status: 'idle' });

  // QR Lookup State (Ürün Bul -> QR)
  const [qrLookup, setQrLookup] = useState<QrLookupState>({ status: 'scanning' });

  // Add Product Form State (Kamera ile Ekle & QR ile Ekle)
  const [addStep, setAddStep] = useState<'capture' | 'form'>('capture');
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [qrCode, setQrCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AccessoryCategory>('Şarj & Kablo');
  const [costPrice, setCostPrice] = useState('0');
  const [salePrice, setSalePrice] = useState('');
  const [stock, setStock] = useState('1');
  const [minStock, setMinStock] = useState('2');
  const [visualNotes, setVisualNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [aiAnalyzeNotice, setAiAnalyzeNotice] = useState<string | null>(null);
  const [showInlinePhotoCamera, setShowInlinePhotoCamera] = useState(false);

  const formPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);

  const resetAddForm = () => {
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setPhotoDataUrl('');
    setQrCode('');
    setName('');
    setCategory('Şarj & Kablo');
    setCostPrice('0');
    setSalePrice('');
    setStock('1');
    setMinStock('2');
    setVisualNotes('');
    setFormError(null);
    setIsAnalyzingPhoto(false);
    setAiAnalyzeNotice(null);
    setShowInlinePhotoCamera(false);
  };

  const closeFlow = () => {
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setFlow(null);
    setVisualState({ status: 'idle' });
    setQrLookup({ status: 'scanning' });
    setShowInlinePhotoCamera(false);
  };

  // --- Visual AI Matching (Ürün Bul -> Kamera ile Bul) ---
  const runVisualMatch = async (capturedDataUrl: string) => {
    setVisualState({ status: 'matching', queryPhoto: capturedDataUrl });
    try {
      const candidates = accessories.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        visualNotes: item.visualNotes || '',
        qrCode: item.qrCode || '',
        photoDataUrl: accessoryPhotos[item.id] || undefined,
      }));

      let payload: {
        matchedId?: string | null;
        confidence?: number;
        reason?: string;
        alternativeIds?: string[];
        error?: string;
      } | null = null;

      try {
        const res = await fetch(buildGatewayEndpoint('/api/accessories/match-visual'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            queryPhotoDataUrl: capturedDataUrl,
            candidates,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          payload = (await res.json()) as {
            matchedId?: string | null;
            confidence?: number;
            reason?: string;
            alternativeIds?: string[];
            error?: string;
          };
        }
      } catch {
        // Standalone APK / offline: fall through to on-device visual matcher
      }

      if (!payload) {
        payload = await matchAccessoryPhotoLocally(capturedDataUrl, candidates);
      }

      const matchedItem = payload.matchedId
        ? accessories.find((a) => a.id === payload.matchedId) ?? null
        : null;
      const alternatives = (payload.alternativeIds ?? [])
        .map((id) => accessories.find((a) => a.id === id))
        .filter((item): item is AccessoryItem => Boolean(item));

      if (matchedItem) {
        setVisualState({
          status: 'matched',
          queryPhoto: capturedDataUrl,
          matchedItem,
          confidence: payload.confidence ?? 0,
          reason: payload.reason,
          alternatives,
        });
      } else {
        setVisualState({
          status: 'not-found',
          queryPhoto: capturedDataUrl,
          confidence: payload.confidence ?? 0,
          reason: payload.reason || 'Bu fotoğrafa uygun kayıtlı ürün bulunamadı.',
          alternatives,
        });
      }
    } catch {
      setVisualState({
        status: 'error',
        queryPhoto: capturedDataUrl,
        errorMessage: 'Görsel eşleştirme sırasında beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.',
      });
    }
  };

  // --- Optional AI Photo Analysis when adding a product ---
  const analyzeProductPhoto = async (dataUrl: string) => {
    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setIsAnalyzingPhoto(true);
    setAiAnalyzeNotice(null);
    try {
      const res = await fetch(buildGatewayEndpoint('/api/accessories/analyze-photo'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoDataUrl: dataUrl }),
        signal: controller.signal,
      });
      if (!res.ok) return;
      const payload = (await res.json()) as {
        suggestedName?: string;
        suggestedCategory?: AccessoryCategory;
        visualNotes?: string;
      };
      if (payload.suggestedName) {
        setName((prev) => (prev.trim() ? prev : payload.suggestedName || ''));
      }
      if (payload.suggestedCategory && ACCESSORY_CATEGORIES.includes(payload.suggestedCategory)) {
        setCategory(payload.suggestedCategory);
      }
      if (payload.visualNotes) {
        setVisualNotes((prev) => (prev.trim() ? prev : payload.visualNotes || ''));
      }
      setAiAnalyzeNotice('Görsel yapay zeka ürün özelliklerini analiz etti.');
    } catch {
      // Non-blocking: user can still fill fields manually
    } finally {
      setIsAnalyzingPhoto(false);
    }
  };

  // --- QR Lookup Handler (Ürün Bul -> QR Kod ile Bul) ---
  const handleQrFoundForLookup = (code: string) => {
    const found = findAccessoryByQrCode(accessories, code);
    if (found) {
      setQrLookup({ status: 'matched', scannedCode: code, matchedItem: found });
    } else {
      setQrLookup({ status: 'not-found', scannedCode: code, matchedItem: null });
    }
  };

  // --- Add Product Form Photo Picker (Works inside BOTH Kamera ile Ekle and QR ile Ekle) ---
  const handleFormPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 640);
      setPhotoDataUrl(compressed);
      void analyzeProductPhoto(compressed);
    } catch {
      setFormError('Fotoğraf yüklenemedi, lütfen tekrar deneyin.');
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedCost = Number(costPrice || '0');
    const parsedSale = Number(salePrice);
    const parsedStock = Number(stock);
    const parsedMin = Number(minStock || '2');

    const check = validateAccessoryInput({
      name,
      costPrice: parsedCost,
      salePrice: parsedSale,
      stock: parsedStock,
      minStock: parsedMin,
      qrCode,
      visualNotes,
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Lütfen zorunlu alanları kontrol edin.');
      return;
    }

    await onAddAccessory({
      name,
      category,
      costPrice: parsedCost,
      salePrice: parsedSale,
      stock: parsedStock,
      minStock: parsedMin,
      qrCode,
      visualNotes,
      photoDataUrl: photoDataUrl || undefined,
    });

    resetAddForm();
    closeFlow();
  };

  // Keep matched item synced with latest stock from accessories array
  const liveVisualMatchedItem = visualState.matchedItem
    ? accessories.find((a) => a.id === visualState.matchedItem?.id) ?? visualState.matchedItem
    : null;

  const liveQrMatchedItem = qrLookup.matchedItem
    ? accessories.find((a) => a.id === qrLookup.matchedItem?.id) ?? qrLookup.matchedItem
    : null;

  const selectedDetailItem = selectedItemId
    ? accessories.find((a) => a.id === selectedItemId) ?? null
    : null;

  const renderMatchedProductCard = (
    item: AccessoryItem,
    metaLabel: string,
    onSecondaryAction: () => void,
    secondaryLabel = 'Yeni Tarama Yap'
  ) => {
    const photo = accessoryPhotos[item.id];
    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{metaLabel}</span>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          {photo ? (
            <div className="w-full h-48 bg-slate-100 flex items-center justify-center overflow-hidden">
              <img
                src={photo}
                alt={item.name}
                className="w-full h-full object-contain bg-slate-50"
              />
            </div>
          ) : (
            <div className="w-full h-28 bg-sky-50/70 flex flex-col items-center justify-center text-sky-700 gap-1">
              <Package className="w-7 h-7" />
              <span className="text-xs font-medium text-sky-800">Kayıtlı Ürün Fotoğrafı Yok</span>
            </div>
          )}

          <div className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 leading-snug">{item.name}</h3>
                <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                  <span>{item.category}</span>
                  {item.qrCode && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-700">QR: {item.qrCode}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                  {formatTRY(item.salePrice)}
                </div>
                <div
                  className={`text-xs font-semibold tabular-nums ${
                    item.stock === 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  Stok: {item.stock} adet
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={item.stock <= 0}
                onClick={() => void onSellAccessory(item)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-40 transition-colors"
              >
                <ShoppingBag className="w-4 h-4" />
                Satış Yap (-1)
              </button>
              <button
                type="button"
                onClick={() => void onAdjustStock(item, 1)}
                className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 text-slate-800 text-sm font-semibold hover:bg-slate-200 transition-colors"
              >
                +1 Stok
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSecondaryAction}
          className="w-full min-h-[44px] rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 transition-colors"
        >
          {secondaryLabel}
        </button>
      </div>
    );
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 pb-14">
      {/* Primary 2-Box Aksesuar Hub: Ürün Bul & Ürün Ekle */}
      <section aria-label="Aksesuar İşlemleri">
        <div className="grid grid-cols-2 gap-4 sm:gap-5">
          <button
            type="button"
            onClick={() => {
              setVisualState({ status: 'idle' });
              setQrLookup({ status: 'scanning' });
              setFlow('find-choice');
            }}
            className="group flex flex-col items-center justify-center text-center min-h-[188px] sm:min-h-[210px] px-4 py-6 rounded-[24px] bg-white border border-[#EEF2F6] hover:border-sky-200 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_8px_22px_rgba(15,23,42,0.07)] active:scale-[0.985] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2"
          >
            <span className="w-[62px] h-[62px] rounded-[20px] bg-[#F0F9FF] flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
              <Search className="w-7 h-7 text-[#0369A1]" strokeWidth={2.2} />
            </span>
            <span className="mt-4 text-[17px] sm:text-[18px] font-bold text-[#0F172A] tracking-[-0.01em]">
              Ürün Bul
            </span>
            <span className="mt-1 text-xs font-medium text-slate-500">
              Kamera AI · QR Kod
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              resetAddForm();
              setFlow('add-choice');
            }}
            className="group flex flex-col items-center justify-center text-center min-h-[188px] sm:min-h-[210px] px-4 py-6 rounded-[24px] bg-white border border-[#A7F3D0] hover:border-emerald-300 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_8px_22px_rgba(15,23,42,0.07)] active:scale-[0.985] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <span className="w-[62px] h-[62px] rounded-[20px] bg-[#ECFDF5] flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
              <Plus className="w-7 h-7 text-[#047857]" strokeWidth={2.4} />
            </span>
            <span className="mt-4 text-[17px] sm:text-[18px] font-bold text-[#0F172A] tracking-[-0.01em]">
              Ürün Ekle
            </span>
            <span className="mt-1 text-xs font-medium text-slate-500">
              Kamera · QR · Fotoğraf
            </span>
          </button>
        </div>
      </section>

      {/* Clean Minimal Registered Accessories List */}
      <section aria-label="Kayıtlı Aksesuarlar" className="mt-7">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-700">
            Kayıtlı Ürünler ({accessories.length})
          </h2>
        </div>

        {accessories.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">Henüz kayıtlı ürün yok</p>
            <p className="mt-1 text-xs text-slate-500">
              Yukarıdaki Ürün Ekle kutusundan kamera veya QR kod ile ilk ürünü ekleyin.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {accessories.map((item) => {
              const photo = accessoryPhotos[item.id];
              const isDeleting = confirmDeleteId === item.id;
              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white border border-slate-200/80 p-3.5 flex items-center gap-3.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedItemId(item.id)}
                    aria-label={`${item.name} detayını aç`}
                    className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200/70 overflow-hidden shrink-0 flex items-center justify-center"
                  >
                    {photo ? (
                      <img
                        src={photo}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-slate-400" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setSelectedItemId(item.id)}
                      className="text-left block w-full"
                    >
                      <h3 className="text-sm font-bold text-slate-900 truncate">{item.name}</h3>
                    </button>
                    <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatTRY(item.salePrice)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          item.stock === 0 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        Stok: {item.stock}
                      </span>
                      {item.qrCode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {item.qrCode}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDeleting ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteAccessory(item.id);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                        >
                          Sil
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                        >
                          İptal
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={item.stock <= 0}
                          onClick={() => void onSellAccessory(item)}
                          aria-label={`${item.name} satış yap`}
                          className="min-h-[38px] px-3 rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold disabled:opacity-40 transition-colors whitespace-nowrap"
                        >
                          Sat (-1)
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`${item.name} ürününü sil`}
                          className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ============================================================
          MODAL 1: ÜRÜN BUL — YÖNTEM SEÇİMİ (Kamera ile Bul / QR Kod ile Bul)
      ============================================================ */}
      <ModalSheet
        open={flow === 'find-choice'}
        title="Ürün Bul — Yöntem Seçin"
        onClose={closeFlow}
      >
        <div className="grid grid-cols-2 gap-3.5 py-1">
          <button
            type="button"
            onClick={() => {
              setVisualState({ status: 'idle' });
              setFlow('find-camera');
            }}
            className="flex flex-col items-center justify-center text-center min-h-[156px] p-4 rounded-2xl bg-sky-50/70 border border-sky-200 hover:bg-sky-50 active:scale-[0.98] transition"
          >
            <span className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-sky-700">
              <Camera className="w-6 h-6" />
            </span>
            <span className="mt-3 text-sm font-bold text-slate-900">Kamera ile Bul</span>
            <span className="mt-1 text-[11px] text-slate-500">Görsel Yapay Zeka</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setQrLookup({ status: 'scanning' });
              setFlow('find-qr');
            }}
            className="flex flex-col items-center justify-center text-center min-h-[156px] p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 hover:bg-emerald-50 active:scale-[0.98] transition"
          >
            <span className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-emerald-700">
              <QrCode className="w-6 h-6" />
            </span>
            <span className="mt-3 text-sm font-bold text-slate-900">QR Kod ile Bul</span>
            <span className="mt-1 text-[11px] text-slate-500">QR Kodu Tara</span>
          </button>
        </div>
      </ModalSheet>

      {/* ============================================================
          MODAL 2: ÜRÜN BUL — KAMERA İLE GÖRSEL YAPAY ZEKA
      ============================================================ */}
      <ModalSheet
        open={flow === 'find-camera'}
        title="Kamera ile Ürün Bul (Görsel AI)"
        onClose={closeFlow}
      >
        {visualState.status === 'idle' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Ürünü kameraya gösterip fotoğraf çekin; görsel yapay zeka kayıtlı fotoğraflarla karşılaştırıp ürünü otomatik bulsun.
            </p>
            <CameraQrCapture
              mode="photo"
              actionLabel="Fotoğraf Çek ve Bul"
              onPhotoCaptured={(dataUrl) => void runVisualMatch(dataUrl)}
            />
          </div>
        )}

        {visualState.status === 'matching' && (
          <div className="py-6 flex flex-col items-center text-center gap-3">
            {visualState.queryPhoto && (
              <img
                src={visualState.queryPhoto}
                alt="Taranan ürün"
                className="w-36 h-36 rounded-2xl object-cover border border-slate-200"
              />
            )}
            <div className="inline-flex items-center gap-2 text-sm font-bold text-sky-800">
              <Loader2 className="w-4 h-4 animate-spin" />
              Görsel yapay zeka ürünü tanıyor...
            </div>
            <p className="text-xs text-slate-500">
              Kayıtlı {accessories.length} ürün fotoğrafı ve detayıyla karşılaştırılıyor.
            </p>
          </div>
        )}

        {visualState.status === 'matched' && liveVisualMatchedItem && (
          <div className="space-y-3.5">
            {renderMatchedProductCard(
              liveVisualMatchedItem,
              `Görsel AI Eşleşti (%${visualState.confidence ?? 0})${visualState.reason ? ` — ${visualState.reason}` : ''}`,
              () => setVisualState({ status: 'idle' })
            )}

            {visualState.alternatives && visualState.alternatives.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-500 mb-2">Diğer Benzer Ürünler</div>
                <div className="space-y-2">
                  {visualState.alternatives.map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() =>
                        setVisualState((prev) => ({
                          ...prev,
                          matchedItem: alt,
                        }))
                      }
                      className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-slate-800 truncate">{alt.name}</span>
                      <span className="font-bold text-slate-900 tabular-nums shrink-0 ml-2">
                        {formatTRY(alt.salePrice)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {visualState.status === 'not-found' && (
          <div className="space-y-4 text-center py-2">
            {visualState.queryPhoto && (
              <img
                src={visualState.queryPhoto}
                alt="Eşleşmeyen ürün"
                className="w-32 h-32 rounded-2xl object-cover border border-slate-200 mx-auto"
              />
            )}
            <div>
              <h3 className="text-sm font-bold text-slate-900">Eşleşen ürün bulunamadı</h3>
              <p className="mt-1 text-xs text-slate-600">{visualState.reason}</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setVisualState({ status: 'idle' })}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 text-slate-800 text-sm font-semibold hover:bg-slate-200"
              >
                Tekrar Tara
              </button>
              <button
                type="button"
                onClick={() => {
                  const carriedPhoto = visualState.queryPhoto || '';
                  resetAddForm();
                  setPhotoDataUrl(carriedPhoto);
                  setAddStep('form');
                  setFlow('add-camera');
                  if (carriedPhoto) void analyzeProductPhoto(carriedPhoto);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
              >
                Bu Fotoğrafla Ürün Ekle
              </button>
            </div>
          </div>
        )}

        {visualState.status === 'error' && (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs font-medium text-red-700"
            >
              {visualState.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => setVisualState({ status: 'idle' })}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold"
            >
              Tekrar Dene
            </button>
          </div>
        )}
      </ModalSheet>

      {/* ============================================================
          MODAL 3: ÜRÜN BUL — QR KOD İLE BUL
      ============================================================ */}
      <ModalSheet
        open={flow === 'find-qr'}
        title="QR Kod ile Ürün Bul"
        onClose={closeFlow}
      >
        {qrLookup.status === 'scanning' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Ürün etiketindeki QR kodu kameraya gösterin veya aşağıya okutun; ürün otomatik açılır.
            </p>
            <CameraQrCapture
              mode="qr"
              actionLabel="Bul"
              onQrDetected={handleQrFoundForLookup}
            />
          </div>
        )}

        {qrLookup.status === 'matched' && liveQrMatchedItem && (
          renderMatchedProductCard(
            liveQrMatchedItem,
            `QR Eşleşti · ${qrLookup.scannedCode}`,
            () => setQrLookup({ status: 'scanning' })
          )
        )}

        {qrLookup.status === 'not-found' && (
          <div className="space-y-4 text-center py-2">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Bu QR koda ait ürün bulunamadı</h3>
              <p className="mt-1 text-xs font-mono text-slate-600">{qrLookup.scannedCode}</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setQrLookup({ status: 'scanning' })}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 text-slate-800 text-sm font-semibold hover:bg-slate-200"
              >
                Tekrar Tara
              </button>
              <button
                type="button"
                onClick={() => {
                  const code = qrLookup.scannedCode || '';
                  resetAddForm();
                  setQrCode(code);
                  setAddStep('form');
                  setFlow('add-qr');
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
              >
                Bu QR Kod ile Ekle
              </button>
            </div>
          </div>
        )}
      </ModalSheet>

      {/* ============================================================
          MODAL 4: ÜRÜN EKLE — YÖNTEM SEÇİMİ (Kamera ile Ekle / QR ile Ekle)
      ============================================================ */}
      <ModalSheet
        open={flow === 'add-choice'}
        title="Ürün Ekle — Yöntem Seçin"
        onClose={closeFlow}
      >
        <div className="grid grid-cols-2 gap-3.5 py-1">
          <button
            type="button"
            onClick={() => {
              resetAddForm();
              setAddStep('capture');
              setFlow('add-camera');
            }}
            className="flex flex-col items-center justify-center text-center min-h-[156px] p-4 rounded-2xl bg-sky-50/70 border border-sky-200 hover:bg-sky-50 active:scale-[0.98] transition"
          >
            <span className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-sky-700">
              <Camera className="w-6 h-6" />
            </span>
            <span className="mt-3 text-sm font-bold text-slate-900">Kamera ile Ekle</span>
            <span className="mt-1 text-[11px] text-slate-500">Fotoğraf Çek & Kaydet</span>
          </button>

          <button
            type="button"
            onClick={() => {
              resetAddForm();
              setAddStep('capture');
              setFlow('add-qr');
            }}
            className="flex flex-col items-center justify-center text-center min-h-[156px] p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 hover:bg-emerald-50 active:scale-[0.98] transition"
          >
            <span className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-emerald-700">
              <QrCode className="w-6 h-6" />
            </span>
            <span className="mt-3 text-sm font-bold text-slate-900">QR ile Ekle</span>
            <span className="mt-1 text-[11px] text-slate-500">QR Tara + Fotoğraf Ekle</span>
          </button>
        </div>
      </ModalSheet>

      {/* ============================================================
          MODAL 5: ÜRÜN EKLE — KAMERA İLE EKLE & QR İLE EKLE
      ============================================================ */}
      <ModalSheet
        open={flow === 'add-camera' || flow === 'add-qr'}
        title={flow === 'add-camera' ? 'Kamera ile Ürün Ekle' : 'QR ile Ürün Ekle'}
        onClose={closeFlow}
      >
        {addStep === 'capture' && flow === 'add-camera' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Ürünün fotoğrafını çekin veya galeriden seçin; bu fotoğraf görsel yapay zeka aramasında otomatik eşleştirme için kaydedilir.
            </p>
            <CameraQrCapture
              mode="photo"
              actionLabel="Ürün Fotoğrafını Çek"
              onPhotoCaptured={(dataUrl) => {
                setPhotoDataUrl(dataUrl);
                setAddStep('form');
                void analyzeProductPhoto(dataUrl);
              }}
            />
          </div>
        )}

        {addStep === 'capture' && flow === 'add-qr' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Ürünün QR kodunu tarayın veya yazın; bir sonraki adımda ürün fotoğrafını da ekleyebilirsiniz.
            </p>
            <CameraQrCapture
              mode="qr"
              actionLabel="QR Kodu Kullan"
              onQrDetected={(code) => {
                setQrCode(code);
                setAddStep('form');
              }}
            />
            <button
              type="button"
              onClick={() => {
                setQrCode(generateAccessoryQrCode());
                setAddStep('form');
              }}
              className="w-full min-h-[42px] rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 transition-colors"
            >
              Otomatik Yeni QR Kodu Üret
            </button>
          </div>
        )}

        {addStep === 'form' && (
          <form onSubmit={handleSaveProduct} className="space-y-3.5" noValidate>
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                {formError}
              </div>
            )}

            {/* Photo attachment section available in BOTH Kamera ile Ekle and QR ile Ekle */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Ürün Fotoğrafı (Görsel AI)</span>
                {isAnalyzingPhoto && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    AI analiz ediyor...
                  </span>
                )}
              </div>

              {showInlinePhotoCamera ? (
                <div className="space-y-2">
                  <CameraQrCapture
                    mode="photo"
                    actionLabel="Fotoğrafı Kaydet"
                    onPhotoCaptured={(dataUrl) => {
                      setPhotoDataUrl(dataUrl);
                      setShowInlinePhotoCamera(false);
                      void analyzeProductPhoto(dataUrl);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowInlinePhotoCamera(false)}
                    className="w-full min-h-[38px] rounded-xl bg-slate-200/70 text-slate-700 text-xs font-semibold"
                  >
                    Kamerayı Kapat
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    {photoDataUrl ? (
                      <img
                        src={photoDataUrl}
                        alt="Ürün önizleme"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Camera className="w-6 h-6 text-slate-300" />
                    )}
                  </div>

                  <div className="flex-1 flex flex-col gap-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowInlinePhotoCamera(true)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        <Camera className="w-3.5 h-3.5 text-sky-700" />
                        {photoDataUrl ? 'Yeniden Çek' : 'Fotoğraf Çek'}
                      </button>

                      <input
                        ref={formPhotoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFormPhotoUpload}
                        aria-label="Ürün fotoğrafı ekle"
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => formPhotoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-emerald-700" />
                        Fotoğraf Ekle
                      </button>
                    </div>

                    {aiAnalyzeNotice && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                        <Sparkles className="w-3 h-3" />
                        {aiAnalyzeNotice}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* QR Code Field */}
            <div>
              <label htmlFor="acc-qr" className="block text-xs font-semibold text-slate-700 mb-1">
                QR Kodu {flow === 'add-qr' ? '*' : '(Opsiyonel)'}
              </label>
              <div className="flex gap-2">
                <input
                  id="acc-qr"
                  type="text"
                  value={qrCode}
                  onChange={(e) => setQrCode(e.target.value)}
                  placeholder="Örn. CGSM-1042"
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setQrCode(generateAccessoryQrCode())}
                  aria-label="Otomatik QR kodu üret"
                  className="min-h-[44px] px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4 inline mr-1" />
                  Üret
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Ürün Adı *
              </label>
              <input
                id="acc-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Örn. 25W Type-C Hızlı Şarj Adaptörü"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="acc-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                  Kategori
                </label>
                <select
                  id="acc-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AccessoryCategory)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  {ACCESSORY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="acc-stock" className="block text-xs font-semibold text-slate-700 mb-1">
                  Stok Adedi *
                </label>
                <input
                  id="acc-stock"
                  type="number"
                  min="0"
                  step="1"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="acc-sale" className="block text-xs font-semibold text-slate-700 mb-1">
                  Satış Fiyatı (₺) *
                </label>
                <input
                  id="acc-sale"
                  type="number"
                  min="0"
                  step="1"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="acc-cost" className="block text-xs font-semibold text-slate-700 mb-1">
                  Alış Fiyatı (₺)
                </label>
                <input
                  id="acc-cost"
                  type="number"
                  min="0"
                  step="1"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={closeFlow}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200"
              >
                İptal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
              >
                Ürünü Kaydet
              </button>
            </div>
          </form>
        )}
      </ModalSheet>

      {/* Product Detail Quick Modal */}
      <ModalSheet
        open={Boolean(selectedDetailItem)}
        title="Ürün Detayı"
        onClose={() => setSelectedItemId(null)}
      >
        {selectedDetailItem &&
          renderMatchedProductCard(
            selectedDetailItem,
            selectedDetailItem.qrCode
              ? `Kayıtlı Ürün · QR: ${selectedDetailItem.qrCode}`
              : 'Kayıtlı Aksesuar',
            () => setSelectedItemId(null),
            'Kapat'
          )}
      </ModalSheet>
    </main>
  );
};
