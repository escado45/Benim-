import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Layers,
  Minus,
  Package,
  Plus,
  QrCode,
  ScanBarcode,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { AccessoryCategory, AccessoryItem, PaymentMethod } from '../../types/shop';
import {
  filterAccessoriesLocally,
  findAccessoryByQrCode,
  formatTRY,
  generateAccessoryQrCode,
} from '../../utils/shopLogic';
import { compressImageFile } from '../../utils/photoStore';
import {
  decodeBarcodeOrQrFromDataUrl,
  playScanSuccessFeedback,
} from '../../utils/offlineBarcode';
import {
  matchAccessoryPhotoLocally,
  type LocalVisualCandidate,
  type LocalVisualMatchAlternative,
} from '../../utils/localVisualMatch';
import { CameraQrCapture } from './CameraQrCapture';

interface AksesuarViewProps {
  accessories: AccessoryItem[];
  accessoryPhotos: Record<string, string>;
  accessoryPhotoGalleries: Record<string, string[]>;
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
    photoDataUrls?: string[];
  }) => Promise<AccessoryItem>;
  onUpdateAccessoryPhotos: (id: string, photos: string[]) => Promise<void>;
  onSellAccessory: (item: AccessoryItem, paymentMethod?: PaymentMethod) => Promise<void>;
  onAdjustStock: (item: AccessoryItem, delta: number) => Promise<void>;
  onDeleteAccessory: (id: string) => Promise<void>;
}

const CATEGORIES: AccessoryCategory[] = [
  'Kılıf',
  'Ekran Koruyucu',
  'Şarj & Kablo',
  'Kulaklık',
  'Diğer',
];

const MAX_REFERENCE_PHOTOS = 3;

type FindResultState =
  | { kind: 'idle' }
  | { kind: 'matching'; capturedPhoto: string }
  | {
      kind: 'matched';
      item: AccessoryItem;
      via: 'barcode' | 'visual';
      badgeText: string;
      reason: string;
      elapsedMs: number;
      capturedPhoto?: string;
      scannedCode?: string;
      alternatives?: LocalVisualMatchAlternative[];
    }
  | {
      kind: 'not-found';
      via: 'barcode' | 'visual';
      message: string;
      capturedPhoto?: string;
      scannedCode?: string;
      alternatives?: LocalVisualMatchAlternative[];
    };

export const AksesuarView: React.FC<AksesuarViewProps> = ({
  accessories,
  accessoryPhotos,
  accessoryPhotoGalleries,
  onAddAccessory,
  onUpdateAccessoryPhotos,
  onSellAccessory,
  onAdjustStock,
  onDeleteAccessory,
}) => {
  const addGalleryInputId = useId();
  const detailGalleryInputId = useId();

  // Hub search
  const [searchQuery, setSearchQuery] = useState('');

  // Active modals
  const [showFindModal, setShowFindModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Find modal state (100% offline)
  const [findResult, setFindResult] = useState<FindResultState>({ kind: 'idle' });
  const [scannerSessionKey, setScannerSessionKey] = useState(1);
  const [autoVisualEnabled, setAutoVisualEnabled] = useState(false);
  const [liveVisualHint, setLiveVisualHint] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const liveLockStreakRef = useRef<{ id: string; count: number }>({ id: '', count: 0 });

  // Add modal state (100% offline)
  const [addPhotos, setAddPhotos] = useState<string[]>([]);
  const [showAddCamera, setShowAddCamera] = useState(false);
  const [showAddBarcodeScanner, setShowAddBarcodeScanner] = useState(false);
  const [busyAddGallery, setBusyAddGallery] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AccessoryCategory>('Şarj & Kablo');
  const [costPrice, setCostPrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [stock, setStock] = useState('1');
  const [qrCode, setQrCode] = useState('');
  const [visualNotes, setVisualNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Detail modal extra photo capture state
  const [showDetailCamera, setShowDetailCamera] = useState(false);
  const [busyDetailPhoto, setBusyDetailPhoto] = useState(false);
  const [activeDetailPhotoIndex, setActiveDetailPhotoIndex] = useState(0);

  const getProductPhotos = useCallback(
    (id: string): string[] => {
      const gallery = accessoryPhotoGalleries[id];
      if (Array.isArray(gallery) && gallery.length > 0) return gallery;
      const single = accessoryPhotos[id];
      return single ? [single] : [];
    },
    [accessoryPhotoGalleries, accessoryPhotos]
  );

  const accessoryById = useMemo(() => {
    const map = new Map<string, AccessoryItem>();
    for (const item of accessories) {
      map.set(item.id, item);
    }
    return map;
  }, [accessories]);

  const visualCandidates = useMemo<LocalVisualCandidate[]>(() => {
    const list: LocalVisualCandidate[] = [];
    for (const item of accessories) {
      const photos = getProductPhotos(item.id);
      if (photos.length > 0) {
        list.push({
          id: item.id,
          name: item.name,
          photoDataUrl: photos[0],
          photoDataUrls: photos,
        });
      }
    }
    return list;
  }, [accessories, getProductPhotos]);

  const filteredAccessories = useMemo(
    () => filterAccessoriesLocally(accessories, searchQuery),
    [accessories, searchQuery]
  );

  const selectedItem = useMemo(
    () => (selectedItemId ? accessoryById.get(selectedItemId) ?? null : null),
    [accessoryById, selectedItemId]
  );

  const duplicateBarcodeMatch = useMemo(() => {
    const trimmed = qrCode.trim();
    if (!trimmed) return null;
    return findAccessoryByQrCode(accessories, trimmed);
  }, [accessories, qrCode]);

  const resetFindModal = useCallback(() => {
    liveLockStreakRef.current = { id: '', count: 0 };
    setLiveVisualHint(null);
    setFindResult({ kind: 'idle' });
    setScannerSessionKey((k) => k + 1);
  }, []);

  const openFindModal = () => {
    resetFindModal();
    setShowFindModal(true);
  };

  const openAddModal = (prefill?: { photoDataUrl?: string; qrCode?: string }) => {
    setFormError(null);
    setShowAddCamera(false);
    setShowAddBarcodeScanner(false);
    setName('');
    setCategory('Şarj & Kablo');
    setCostPrice('');
    setSalePrice('');
    setStock('1');
    setVisualNotes('');
    setAddPhotos(prefill?.photoDataUrl ? [prefill.photoDataUrl] : []);
    setQrCode(prefill?.qrCode ?? '');
    setShowFindModal(false);
    setShowAddModal(true);
  };

  // --- OFFLINE BARCODE / QR LOOKUP ---
  const handleBarcodeDetectedInFind = useCallback(
    (code: string, format?: string) => {
      const started = performance.now();
      const cleaned = code.trim();
      const matched = findAccessoryByQrCode(accessories, cleaned);
      const elapsedMs = Math.max(1, Math.round(performance.now() - started));

      if (matched) {
        setFindResult({
          kind: 'matched',
          item: matched,
          via: 'barcode',
          badgeText: format && format !== 'MANUAL' ? `${format} · %100` : 'Barkod / QR · %100',
          reason: `Kayıtlı ürün barkodu (${cleaned}) anında çevrimdışı eşleşti.`,
          elapsedMs,
          scannedCode: cleaned,
        });
      } else {
        setFindResult({
          kind: 'not-found',
          via: 'barcode',
          scannedCode: cleaned,
          message: `"${cleaned}" kodu kayıtlı ürünleriniz arasında bulunamadı.`,
        });
      }
    },
    [accessories]
  );

  // --- OFFLINE CAPTURED PHOTO LOOKUP (Barcode first, then 4-signal Visual Match) ---
  const handlePhotoCapturedInFind = useCallback(
    async (capturedPhoto: string) => {
      const started = performance.now();
      setFindResult({ kind: 'matching', capturedPhoto });

      // Step 1: Check if the captured photo contains a readable 1D Barcode or QR code (100% offline)
      const decoded = await decodeBarcodeOrQrFromDataUrl(capturedPhoto);
      if (decoded?.code) {
        const barcodeHit = findAccessoryByQrCode(accessories, decoded.code);
        if (barcodeHit) {
          playScanSuccessFeedback();
          const elapsedMs = Math.max(1, Math.round(performance.now() - started));
          setFindResult({
            kind: 'matched',
            item: barcodeHit,
            via: 'barcode',
            badgeText: `${decoded.format} · %100`,
            reason: `Fotoğraftaki barkod (${decoded.code}) çevrimdışı okundu ve eşleşti.`,
            elapsedMs,
            capturedPhoto,
            scannedCode: decoded.code,
          });
          return;
        }
      }

      // Step 2: Run 100% offline multi-angle 4-signal visual matching exclusively on our saved products
      if (visualCandidates.length === 0) {
        setFindResult({
          kind: 'not-found',
          via: 'visual',
          capturedPhoto,
          scannedCode: decoded?.code,
          message:
            'Kayıtlı ürünlerinizin hiçbirinde referans fotoğraf yok. Önce Ürün Ekle bölümünden ürün fotoğrafı kaydedin.',
        });
        return;
      }

      const visual = await matchAccessoryPhotoLocally(capturedPhoto, visualCandidates);
      const elapsedMs = Math.max(1, Math.round(performance.now() - started));

      if (visual.matchedId) {
        const matchedItem = accessoryById.get(visual.matchedId);
        if (matchedItem) {
          playScanSuccessFeedback();
          setFindResult({
            kind: 'matched',
            item: matchedItem,
            via: 'visual',
            badgeText: `Görsel Eşleşme · %${visual.confidence}`,
            reason: visual.reason,
            elapsedMs,
            capturedPhoto,
            alternatives: visual.alternatives,
          });
          return;
        }
      }

      setFindResult({
        kind: 'not-found',
        via: 'visual',
        capturedPhoto,
        scannedCode: decoded?.code,
        alternatives: visual.alternatives,
        message: visual.reason,
      });
    },
    [accessories, accessoryById, visualCandidates]
  );

  // --- OPTIONAL LIVE AUTO-VISUAL LOCK (Requires 2 consecutive high-confidence frames) ---
  const handleLiveVisualFrame = useCallback(
    async (frameDataUrl: string): Promise<boolean> => {
      if (visualCandidates.length === 0) {
        setLiveVisualHint('Önce fotoğraflı ürün kaydedin (Canlı Görsel için)');
        return false;
      }

      const started = performance.now();
      const result = await matchAccessoryPhotoLocally(frameDataUrl, visualCandidates, {
        strictThreshold: true,
      });
      const elapsedMs = Math.max(1, Math.round(performance.now() - started));

      if (result.matchedId && result.confidence >= 72) {
        const prev = liveLockStreakRef.current;
        const nextCount = prev.id === result.matchedId ? prev.count + 1 : 1;
        liveLockStreakRef.current = { id: result.matchedId, count: nextCount };

        const candidate = accessoryById.get(result.matchedId);
        if (candidate && nextCount >= 2) {
          setLiveVisualHint(null);
          setFindResult({
            kind: 'matched',
            item: candidate,
            via: 'visual',
            badgeText: `Otomatik Görsel · %${result.confidence}`,
            reason: `${candidate.name} canlı kamerada 2 kare üst üste doğrulandı.`,
            elapsedMs,
            capturedPhoto: frameDataUrl,
            alternatives: result.alternatives,
          });
          return true;
        }
        if (candidate) {
          setLiveVisualHint(`Doğrulanıyor: ${candidate.name} (%${result.confidence}) — sabit tutun`);
        }
      } else {
        liveLockStreakRef.current = { id: '', count: 0 };
        setLiveVisualHint(
          result.confidence > 0
            ? `Taranıyor... En yakın benzerlik %${result.confidence}`
            : 'Ürünü yeşil çerçeveye yaklaştırın'
        );
      }

      return false;
    },
    [accessoryById, visualCandidates]
  );

  // --- STOCK & SALE QUICK ACTIONS ---
  const handleQuickSell = async (item: AccessoryItem) => {
    if (item.stock <= 0 || busyActionId) return;
    setBusyActionId(item.id);
    try {
      await onSellAccessory(item, 'Nakit');
      setFindResult((prev) =>
        prev.kind === 'matched' && prev.item.id === item.id
          ? { ...prev, item: { ...prev.item, stock: Math.max(0, prev.item.stock - 1) } }
          : prev
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleQuickRestock = async (item: AccessoryItem) => {
    if (busyActionId) return;
    setBusyActionId(item.id);
    try {
      await onAdjustStock(item, 1);
      setFindResult((prev) =>
        prev.kind === 'matched' && prev.item.id === item.id
          ? { ...prev, item: { ...prev.item, stock: prev.item.stock + 1 } }
          : prev
      );
    } finally {
      setBusyActionId(null);
    }
  };

  // --- ADD PRODUCT HANDLERS ---
  const appendAddPhoto = (dataUrl: string) => {
    setAddPhotos((prev) => {
      if (prev.length >= MAX_REFERENCE_PHOTOS) return prev;
      return [...prev, dataUrl];
    });
    setShowAddCamera(false);
  };

  const handleAddGalleryFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const slotsLeft = MAX_REFERENCE_PHOTOS - addPhotos.length;
    if (slotsLeft <= 0) return;

    setBusyAddGallery(true);
    try {
      const compressedList: string[] = [];
      for (const file of files.slice(0, slotsLeft)) {
        const compressed = await compressImageFile(file, 640);
        compressedList.push(compressed);
      }
      setAddPhotos((prev) => [...prev, ...compressedList].slice(0, MAX_REFERENCE_PHOTOS));
    } catch {
      setFormError('Fotoğraf işlenemedi, lütfen tekrar deneyin.');
    } finally {
      setBusyAddGallery(false);
    }
  };

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Lütfen ürün adını yazın.');
      return;
    }

    const parsedSale = Number(salePrice);
    if (!salePrice.trim() || !Number.isFinite(parsedSale) || parsedSale < 0) {
      setFormError('Lütfen geçerli bir satış fiyatı girin.');
      return;
    }

    const parsedCost = costPrice.trim() ? Number(costPrice) : 0;
    const parsedStock = Math.max(0, Math.round(Number(stock) || 0));

    setSaving(true);
    try {
      await onAddAccessory({
        name: trimmedName,
        category,
        costPrice: Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0,
        salePrice: parsedSale,
        stock: parsedStock,
        minStock: 2,
        qrCode: qrCode.trim(),
        visualNotes: visualNotes.trim(),
        photoDataUrl: addPhotos[0],
        photoDataUrls: addPhotos,
      });
      playScanSuccessFeedback();
      setShowAddModal(false);
    } finally {
      setSaving(false);
    }
  };

  // --- DETAIL VIEW EXTRA PHOTOS ---
  const handleAddPhotoToSelected = async (newPhotoDataUrl: string) => {
    if (!selectedItem) return;
    const current = getProductPhotos(selectedItem.id);
    if (current.length >= MAX_REFERENCE_PHOTOS) return;
    const next = [...current, newPhotoDataUrl].slice(0, MAX_REFERENCE_PHOTOS);
    await onUpdateAccessoryPhotos(selectedItem.id, next);
    setActiveDetailPhotoIndex(next.length - 1);
    setShowDetailCamera(false);
  };

  const handleDetailGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedItem) return;
    setBusyDetailPhoto(true);
    try {
      const compressed = await compressImageFile(file, 640);
      await handleAddPhotoToSelected(compressed);
    } finally {
      setBusyDetailPhoto(false);
    }
  };

  const handleRemovePhotoFromSelected = async (indexToRemove: number) => {
    if (!selectedItem) return;
    const current = getProductPhotos(selectedItem.id);
    const next = current.filter((_, idx) => idx !== indexToRemove);
    await onUpdateAccessoryPhotos(selectedItem.id, next);
    setActiveDetailPhotoIndex((prev) => Math.max(0, Math.min(prev, next.length - 1)));
  };

  const selectedPhotos = selectedItem ? getProductPhotos(selectedItem.id) : [];

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-14 space-y-6">
      {/* Main 2-Box Action Hub (Preserving Clean Cadde GSM Aksesuar Layout) */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-5">
        <button
          type="button"
          onClick={openFindModal}
          className="group bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-7 flex flex-col items-center justify-center text-center shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-sky-300 hover:shadow-[0_12px_26px_rgba(2,132,199,0.12)] active:scale-[0.98] transition-all min-h-[168px] sm:min-h-[192px]"
        >
          <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-sky-50 text-sky-700 flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
            <Search className="w-7 h-7 sm:w-8 sm:h-8" />
          </span>
          <span className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Ürün Bul
          </span>
          <span className="mt-1 text-xs sm:text-sm text-slate-500 font-medium">
            Kamera · Barkod · QR
          </span>
          <span className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
            <WifiOff className="w-3 h-3" />
            Çevrimdışı Anında
          </span>
        </button>

        <button
          type="button"
          onClick={() => openAddModal()}
          className="group bg-white rounded-3xl border border-emerald-200/90 p-5 sm:p-7 flex flex-col items-center justify-center text-center shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:border-emerald-400 hover:shadow-[0_12px_26px_rgba(5,150,105,0.12)] active:scale-[0.98] transition-all min-h-[168px] sm:min-h-[192px]"
        >
          <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
            <Plus className="w-7 h-7 sm:w-8 sm:h-8" />
          </span>
          <span className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Ürün Ekle
          </span>
          <span className="mt-1 text-xs sm:text-sm text-slate-500 font-medium">
            Kamera · Barkod · 3 Açı
          </span>
          <span className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
            İnternetsiz Kayıt
          </span>
        </button>
      </div>

      {/* Saved Products Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Kayıtlı Ürünler ({accessories.length})
          </h2>
          {visualCandidates.length > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2.5 py-1 rounded-full">
              <Camera className="w-3.5 h-3.5" />
              {visualCandidates.length} görsel hazır
            </span>
          )}
        </div>

        {/* Instant Offline Search Input */}
        {accessories.length > 0 && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Kayıtlı ürünlerde ara (ad, kategori, barkod)..."
              aria-label="Kayıtlı ürünlerde ara"
              className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Aramayı temizle"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {accessories.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200/90 px-6 py-10 text-center space-y-2">
            <p className="text-base font-bold text-slate-900">Henüz kayıtlı ürün yok</p>
            <p className="text-sm text-slate-500 max-w-sm mx-auto leading-relaxed">
              Yukarıdaki <span className="font-semibold text-slate-700">Ürün Ekle</span> kutusundan
              ürün fotoğrafı ve barkod/QR ekleyerek çevrimdışı arşivinizi oluşturun.
            </p>
          </div>
        ) : filteredAccessories.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 px-5 py-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              &ldquo;{searchQuery}&rdquo; ile eşleşen kayıtlı ürün bulunamadı.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredAccessories.map((item) => {
              const photos = getProductPhotos(item.id);
              const cover = photos[0];
              const isOut = item.stock <= 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveDetailPhotoIndex(0);
                    setShowDetailCamera(false);
                    setSelectedItemId(item.id);
                  }}
                  className="w-full text-left bg-white rounded-2xl border border-slate-200/90 p-3.5 flex items-center gap-3.5 hover:border-sky-300 hover:shadow-sm active:scale-[0.995] transition"
                >
                  <div className="relative w-16 h-16 rounded-xl bg-slate-100 border border-slate-200/80 overflow-hidden shrink-0 flex items-center justify-center">
                    {cover ? (
                      <img
                        src={cover}
                        alt={item.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-slate-400" />
                    )}
                    {photos.length > 1 && (
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-slate-950/75 text-white text-[10px] font-bold inline-flex items-center gap-0.5">
                        <Layers className="w-2.5 h-2.5" />
                        {photos.length}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {item.name}
                      </p>
                      <span className="text-sm sm:text-base font-extrabold text-sky-700 whitespace-nowrap shrink-0">
                        {formatTRY(item.salePrice)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                        {item.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          isOut
                            ? 'bg-red-50 text-red-700'
                            : item.stock <= item.minStock
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isOut ? 'Stok Tükendi' : `Stok: ${item.stock}`}
                      </span>
                      {item.qrCode && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 font-mono text-[11px] max-w-[165px] truncate">
                          <ScanBarcode className="w-3 h-3 shrink-0" />
                          {item.qrCode}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ==================== MODAL 1: 100% OFFLINE ÜRÜN BUL ==================== */}
      {showFindModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Çevrimdışı Ürün Bul"
        >
          <div className="bg-white w-full sm:max-w-lg sm:rounded-3xl rounded-t-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                  <ScanBarcode className="w-5 h-5 text-sky-700 shrink-0" />
                  Çevrimdışı Ürün Bul
                </h3>
                <p className="text-xs text-slate-500">
                  Sadece kayıtlı {accessories.length} ürününüzde internetsiz anında arar
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFindModal(false)}
                aria-label="Kapat"
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {findResult.kind === 'idle' && (
                <>
                  <CameraQrCapture
                    key={scannerSessionKey}
                    mode="hybrid"
                    actionLabel="Fotoğraf Çek ve Bul"
                    onQrDetected={handleBarcodeDetectedInFind}
                    onPhotoCaptured={(photo) => void handlePhotoCapturedInFind(photo)}
                    onLiveVisualFrame={handleLiveVisualFrame}
                    autoVisualEnabled={autoVisualEnabled}
                    onToggleAutoVisual={() => {
                      liveLockStreakRef.current = { id: '', count: 0 };
                      setLiveVisualHint(null);
                      setAutoVisualEnabled((v) => !v);
                    }}
                    liveStatusHint={liveVisualHint}
                  />

                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
                    <span className="font-semibold text-slate-800">Nasıl çalışır?</span> Barkod veya
                    QR kodu tuttuğunuzda <span className="font-semibold">anında</span> okur. Barkod
                    yoksa <span className="font-semibold">Fotoğraf Çek ve Bul</span> ile sadece
                    kaydettiğiniz ürünler arasından milisaniyeler içinde eşleştirir.
                  </div>
                </>
              )}

              {findResult.kind === 'matching' && (
                <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
                  <img
                    src={findResult.capturedPhoto}
                    alt="Taranan ürün"
                    className="w-28 h-28 rounded-2xl object-cover border border-slate-200 shadow-sm"
                  />
                  <p className="text-sm font-bold text-slate-900">
                    Kayıtlı ürünler taranıyor...
                  </p>
                  <p className="text-xs text-slate-500">
                    Çevrimdışı barkod ve görsel parmak izi karşılaştırılıyor
                  </p>
                </div>
              )}

              {findResult.kind === 'matched' && (
                <div className="space-y-4">
                  {/* Instant Match Success Banner */}
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-800">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        Ürün Bulundu!
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-700 text-white text-[11px] font-bold">
                        {findResult.badgeText} · {findResult.elapsedMs}ms
                      </span>
                    </div>

                    <div className="flex items-center gap-3.5 bg-white rounded-2xl p-3 border border-emerald-100">
                      {getProductPhotos(findResult.item.id)[0] ? (
                        <img
                          src={getProductPhotos(findResult.item.id)[0]}
                          alt={findResult.item.name}
                          className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                          <Package className="w-7 h-7 text-slate-400" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-base font-extrabold text-slate-900 leading-snug">
                          {findResult.item.name}
                        </p>
                        <p className="text-xl font-black text-sky-700">
                          {formatTRY(findResult.item.salePrice)}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                            {findResult.item.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold ${
                              findResult.item.stock > 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            Stok: {findResult.item.stock} adet
                          </span>
                          {findResult.item.qrCode && (
                            <span className="font-mono text-[11px] text-slate-600">
                              {findResult.item.qrCode}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-emerald-800/90">{findResult.reason}</p>

                    {/* Instant 1-Tap Counter Actions */}
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={
                          findResult.item.stock <= 0 || busyActionId === findResult.item.id
                        }
                        onClick={() => void handleQuickSell(findResult.item)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3 rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-50 transition"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        Satış Yap (-1)
                      </button>
                      <button
                        type="button"
                        disabled={busyActionId === findResult.item.id}
                        onClick={() => void handleQuickRestock(findResult.item)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-sm font-bold hover:bg-emerald-50 disabled:opacity-50 transition"
                      >
                        <Plus className="w-4 h-4" />
                        +1 Stok Ekle
                      </button>
                    </div>
                  </div>

                  {/* Other close matches if visual search found runners-up */}
                  {findResult.alternatives &&
                    findResult.alternatives.filter((a) => a.id !== findResult.item.id).length >
                      0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                          Diğer Yakın Kayıtlı Ürünler
                        </p>
                        <div className="space-y-1.5">
                          {findResult.alternatives
                            .filter((a) => a.id !== findResult.item.id)
                            .slice(0, 2)
                            .map((alt) => {
                              const item = accessoryById.get(alt.id);
                              if (!item) return null;
                              const thumb = getProductPhotos(item.id)[0];
                              return (
                                <button
                                  key={alt.id}
                                  type="button"
                                  onClick={() =>
                                    setFindResult({
                                      kind: 'matched',
                                      item,
                                      via: 'visual',
                                      badgeText: `Seçilen · %${alt.score}`,
                                      reason: 'Kayıtlı ürünler arasından seçildi.',
                                      elapsedMs: findResult.elapsedMs,
                                      capturedPhoto: findResult.capturedPhoto,
                                      alternatives: findResult.alternatives,
                                    })
                                  }
                                  className="w-full flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:border-sky-300 bg-white text-left transition"
                                >
                                  {thumb ? (
                                    <img
                                      src={thumb}
                                      alt={item.name}
                                      className="w-11 h-11 rounded-lg object-cover shrink-0"
                                    />
                                  ) : (
                                    <div className="w-11 h-11 rounded-lg bg-slate-100 shrink-0" />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-slate-900 truncate">
                                      {item.name}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                      {formatTRY(item.salePrice)} · Stok: {item.stock}
                                    </p>
                                  </div>
                                  <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2 py-1 rounded-lg">
                                    %{alt.score}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}

                  <button
                    type="button"
                    onClick={resetFindModal}
                    className="w-full min-h-[46px] rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition"
                  >
                    Yeni Ürün Tara
                  </button>
                </div>
              )}

              {findResult.kind === 'not-found' && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2.5">
                    <div className="flex items-start gap-3">
                      {findResult.capturedPhoto && (
                        <img
                          src={findResult.capturedPhoto}
                          alt="Taranan görsel"
                          className="w-16 h-16 rounded-xl object-cover border border-amber-200 shrink-0"
                        />
                      )}
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-amber-900">
                          Kesin Eşleşme Bulunamadı
                        </p>
                        <p className="text-xs text-amber-800 leading-relaxed">
                          {findResult.message}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Close saved candidates user can still tap */}
                  {findResult.alternatives && findResult.alternatives.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-600">
                        En Yakın Kayıtlı Ürünleriniz (Dokunup Açın)
                      </p>
                      <div className="space-y-2">
                        {findResult.alternatives.map((alt) => {
                          const item = accessoryById.get(alt.id);
                          if (!item) return null;
                          const thumb = getProductPhotos(item.id)[0];
                          return (
                            <button
                              key={alt.id}
                              type="button"
                              onClick={() =>
                                setFindResult({
                                  kind: 'matched',
                                  item,
                                  via: 'visual',
                                  badgeText: `Yakın Eşleşme · %${alt.score}`,
                                  reason: 'En yakın kayıtlı ürünlerden seçildi.',
                                  elapsedMs: 1,
                                  capturedPhoto: findResult.capturedPhoto,
                                  alternatives: findResult.alternatives,
                                })
                              }
                              className="w-full flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:border-sky-400 bg-white text-left transition"
                            >
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={item.name}
                                  className="w-12 h-12 rounded-lg object-cover shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-lg bg-slate-100 shrink-0 flex items-center justify-center">
                                  <Package className="w-5 h-5 text-slate-400" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {item.name}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {formatTRY(item.salePrice)} · Stok: {item.stock}
                                </p>
                              </div>
                              <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2.5 py-1 rounded-lg">
                                %{alt.score}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        openAddModal({
                          photoDataUrl: findResult.capturedPhoto,
                          qrCode: findResult.scannedCode,
                        })
                      }
                      className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 transition"
                    >
                      <Plus className="w-4 h-4" />
                      Bu Bilgilerle Ürün Ekle
                    </button>
                    <button
                      type="button"
                      onClick={resetFindModal}
                      className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-slate-100 text-slate-800 text-sm font-bold hover:bg-slate-200 transition"
                    >
                      Tekrar Tara
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 2: 100% OFFLINE ÜRÜN EKLE ==================== */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Yeni Ürün Ekle"
        >
          <div className="bg-white w-full sm:max-w-lg sm:rounded-3xl rounded-t-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Plus className="w-5 h-5 text-emerald-700" />
                  Yeni Ürün Ekle
                </h3>
                <p className="text-xs text-slate-500">
                  İnternetsiz anında kaydeder · En fazla {MAX_REFERENCE_PHOTOS} açı fotoğrafı
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Kapat"
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdd} className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Multi-angle Reference Photos (Up to 3 for near-100% offline visual accuracy) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                    Ürün Fotoğrafları ({addPhotos.length}/{MAX_REFERENCE_PHOTOS})
                  </label>
                  <span className="text-[11px] font-medium text-emerald-700">
                    2-3 açı = kusursuz tanıma
                  </span>
                </div>

                {addPhotos.length > 0 && (
                  <div className="grid grid-cols-3 gap-2.5">
                    {addPhotos.map((src, idx) => (
                      <div
                        key={idx}
                        className="relative aspect-square rounded-2xl overflow-hidden border border-slate-200 bg-slate-50"
                      >
                        <img
                          src={src}
                          alt={`Ürün açısı ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-slate-950/75 text-white text-[10px] font-bold">
                          Açı {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAddPhotos((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Fotoğraf ${idx + 1} kaldır`}
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center shadow"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {showAddCamera ? (
                  <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sky-900">
                        Ürün Fotoğrafı Çek (Açı {addPhotos.length + 1})
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddCamera(false)}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                      >
                        Kapat
                      </button>
                    </div>
                    <CameraQrCapture
                      mode="photo"
                      actionLabel="Bu Açıyı Kaydet"
                      onPhotoCaptured={appendAddPhoto}
                    />
                  </div>
                ) : (
                  addPhotos.length < MAX_REFERENCE_PHOTOS && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddBarcodeScanner(false);
                          setShowAddCamera(true);
                        }}
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl bg-sky-700 text-white text-xs sm:text-sm font-semibold hover:bg-sky-800 transition"
                      >
                        <Camera className="w-4 h-4" />
                        Kamera ile Çek
                      </button>

                      <input
                        id={addGalleryInputId}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleAddGalleryFiles}
                        disabled={busyAddGallery}
                        className="sr-only"
                      />
                      <label
                        htmlFor={addGalleryInputId}
                        className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-200 transition cursor-pointer select-none ${
                          busyAddGallery ? 'opacity-60 pointer-events-none' : ''
                        }`}
                      >
                        <ImagePlus className="w-4 h-4" />
                        {busyAddGallery ? 'Ekleniyor...' : 'Galeriden Seç'}
                      </label>
                    </div>
                  )
                )}
              </div>

              {/* Barcode / QR Code Input + Offline Scanner */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                  Barkod / QR Kodu (İsteğe Bağlı)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={qrCode}
                    onChange={(e) => setQrCode(e.target.value)}
                    placeholder="Örn. 8691234567890 veya CGSM-01"
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCamera(false);
                      setShowAddBarcodeScanner((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition shrink-0"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    Okut
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrCode(generateAccessoryQrCode())}
                    className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition shrink-0"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Üret
                  </button>
                </div>

                {duplicateBarcodeMatch && (
                  <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    Uyarı: Bu barkod zaten &ldquo;{duplicateBarcodeMatch.name}&rdquo; ürününde
                    kayıtlı!
                  </p>
                )}

                {showAddBarcodeScanner && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-900">
                        Ürün Barkodunu veya QR Kodunu Okutun
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddBarcodeScanner(false)}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                      >
                        Kapat
                      </button>
                    </div>
                    <CameraQrCapture
                      mode="qr"
                      actionLabel="Kodu Al"
                      onQrDetected={(code) => {
                        setQrCode(code);
                        setShowAddBarcodeScanner(false);
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Product Name & Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Ürün Adı *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Örn. Samsung 25W Hızlı Şarj Başlığı"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Kategori</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AccessoryCategory)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Stok Adedi</label>
                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Satış Fiyatı (₺) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    inputMode="numeric"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    placeholder="Örn. 450"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Alış Fiyatı (₺)
                  </label>
                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    placeholder="İsteğe bağlı"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Kısa Not / Raf Bilgisi
                  </label>
                  <input
                    type="text"
                    value={visualNotes}
                    onChange={(e) => setVisualNotes(e.target.value)}
                    placeholder="Örn. Beyaz kutu, üst raf sol"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
                >
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[48px] rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-60 transition"
              >
                {saving ? 'Kaydediliyor...' : 'Ürünü Kaydet (Çevrimdışı)'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL 3: PRODUCT DETAIL & MULTI-ANGLE PHOTOS ==================== */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedItem.name}
        >
          <div className="bg-white w-full sm:max-w-lg sm:rounded-3xl rounded-t-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  {selectedItem.name}
                </h3>
                <p className="text-xs text-slate-500">{selectedItem.category}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowDetailCamera(false);
                  setSelectedItemId(null);
                }}
                aria-label="Kapat"
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Main Photo + Thumbnails */}
              {selectedPhotos.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
                    <img
                      src={selectedPhotos[activeDetailPhotoIndex] || selectedPhotos[0]}
                      alt={selectedItem.name}
                      className="w-full h-full object-contain bg-slate-950/5"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedPhotos.map((src, idx) => (
                      <div key={idx} className="relative">
                        <button
                          type="button"
                          onClick={() => setActiveDetailPhotoIndex(idx)}
                          className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition ${
                            idx === activeDetailPhotoIndex
                              ? 'border-sky-600'
                              : 'border-slate-200 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img src={src} alt={`Açı ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemovePhotoFromSelected(idx)}
                          aria-label={`Fotoğraf ${idx + 1} sil`}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 p-5 text-center space-y-1">
                  <Camera className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">
                    Henüz referans fotoğraf eklenmemiş
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Aşağıdan fotoğraf ekleyerek kamera ile anında tanınmasını sağlayın.
                  </p>
                </div>
              )}

              {/* Add extra angle photo right from detail view */}
              {selectedPhotos.length < MAX_REFERENCE_PHOTOS && (
                <div className="space-y-2">
                  {showDetailCamera ? (
                    <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-sky-900 inline-flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5" />
                          Yeni Açı Ekle ({selectedPhotos.length + 1}/{MAX_REFERENCE_PHOTOS})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowDetailCamera(false)}
                          className="text-xs font-semibold text-slate-600"
                        >
                          Kapat
                        </button>
                      </div>
                      <CameraQrCapture
                        mode="photo"
                        actionLabel="Bu Açıyı Ekle"
                        onPhotoCaptured={(dataUrl) => void handleAddPhotoToSelected(dataUrl)}
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setShowDetailCamera(true)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs font-bold hover:bg-sky-100 transition"
                      >
                        <Camera className="w-4 h-4" />
                        Yeni Açı Çek ({selectedPhotos.length}/{MAX_REFERENCE_PHOTOS})
                      </button>

                      <input
                        id={detailGalleryInputId}
                        type="file"
                        accept="image/*"
                        onChange={handleDetailGalleryUpload}
                        disabled={busyDetailPhoto}
                        className="sr-only"
                      />
                      <label
                        htmlFor={detailGalleryInputId}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold hover:bg-slate-200 transition cursor-pointer select-none"
                      >
                        <ImagePlus className="w-4 h-4" />
                        {busyDetailPhoto ? 'Ekleniyor...' : 'Galeriden Açı Ekle'}
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Price, Stock, Barcode Info */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3">
                  <p className="text-[11px] font-semibold text-slate-500">Satış Fiyatı</p>
                  <p className="text-lg font-extrabold text-sky-700">
                    {formatTRY(selectedItem.salePrice)}
                  </p>
                  {selectedItem.costPrice > 0 && (
                    <p className="text-[11px] text-slate-500">
                      Alış: {formatTRY(selectedItem.costPrice)}
                    </p>
                  )}
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3">
                  <p className="text-[11px] font-semibold text-slate-500">Mevcut Stok</p>
                  <p className="text-lg font-extrabold text-slate-900">
                    {selectedItem.stock} adet
                  </p>
                  {selectedItem.qrCode && (
                    <p className="text-[11px] font-mono text-slate-600 truncate">
                      {selectedItem.qrCode}
                    </p>
                  )}
                </div>
              </div>

              {selectedItem.visualNotes && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5 text-xs text-slate-700">
                  <span className="font-bold text-slate-800">Not:</span> {selectedItem.visualNotes}
                </div>
              )}

              {/* Quick Stock & Delete Controls */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={selectedItem.stock <= 0 || busyActionId === selectedItem.id}
                  onClick={() => void handleQuickSell(selectedItem)}
                  className="col-span-2 inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-50 transition"
                >
                  <ShoppingBag className="w-4 h-4" />
                  Satış Yap (-1)
                </button>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={selectedItem.stock <= 0}
                    onClick={() => void onAdjustStock(selectedItem, -1)}
                    aria-label="Stok azalt"
                    className="flex-1 min-h-[46px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center disabled:opacity-40"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onAdjustStock(selectedItem, 1)}
                    aria-label="Stok artır"
                    className="flex-1 min-h-[46px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  await onDeleteAccessory(selectedItem.id);
                  setSelectedItemId(null);
                }}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold transition"
              >
                <Trash2 className="w-4 h-4" />
                Ürünü Sil
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
