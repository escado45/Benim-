import React, { useEffect, useId, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Phone,
  Trash2,
  X,
} from 'lucide-react';
import { CameraQrCapture } from '../CameraQrCapture';
import type { PoolProduct, PoolProductCondition } from '../../../types/shop';
import {
  MAX_POOL_IMAGES,
  POOL_PRODUCT_CONDITIONS,
  POOL_STORAGE_PRESETS,
  validatePoolProductInput,
} from '../../../utils/sharedPool';
import {
  SUPER_ADMIN_POOL_CITY,
  SUPER_ADMIN_POOL_DEALER_ID,
  SUPER_ADMIN_POOL_NAME,
  SUPER_ADMIN_POOL_PHONE,
  createPoolProduct,
  generatePoolProductId,
  preparePoolImageDraft,
  updatePoolProduct,
  uploadPoolProductDrafts,
  type PoolImageDraft,
  type PoolUploadProgress,
} from '../../../services/poolService';

export interface PoolAuthorInfo {
  uid: string;
  isSuperAdmin: boolean;
  ownerName: string;
  ownerPhone: string;
  ownerCity: string;
  ownerDealerId: string;
}

interface PoolProductFormModalProps {
  isOpen: boolean;
  author: PoolAuthorInfo;
  editingProduct?: PoolProduct | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function isLikelyImageFile(file: File): boolean {
  if (!file) return false;
  // Android WebView content:// URIs often return an empty file.type!
  if (!file.type || file.type === 'application/octet-stream') return true;
  if (file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i.test(file.name);
}

export const PoolProductFormModal: React.FC<PoolProductFormModalProps> = ({
  isOpen,
  author,
  editingProduct = null,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(editingProduct);
  const galleryInputId = useId();
  const nativeCameraInputId = useId();

  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [storage, setStorage] = useState('128 GB');
  const [color, setColor] = useState('');
  const [condition, setCondition] = useState<PoolProductCondition>('İkinci El');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [pendingDrafts, setPendingDrafts] = useState<PoolImageDraft[]>([]);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isProcessingPhotos, setIsProcessingPhotos] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<PoolUploadProgress | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setUploadProgress(null);
    setIsSaving(false);
    setIsCameraOpen(false);
    setIsProcessingPhotos(false);

    if (editingProduct) {
      setBrand(editingProduct.brand);
      setModel(editingProduct.model);
      setStorage(editingProduct.storage);
      setColor(editingProduct.color);
      setCondition(editingProduct.condition);
      setPrice(String(editingProduct.price));
      setDescription(editingProduct.description);
      setContactPhone(editingProduct.ownerPhone || author.ownerPhone || '');
      setExistingImages(editingProduct.images);
    } else {
      setBrand('');
      setModel('');
      setStorage('128 GB');
      setColor('');
      setCondition('İkinci El');
      setPrice('');
      setDescription('');
      setContactPhone(
        author.isSuperAdmin ? SUPER_ADMIN_POOL_PHONE : author.ownerPhone || ''
      );
      setExistingImages([]);
    }
    setPendingDrafts([]);
  }, [author.isSuperAdmin, author.ownerPhone, editingProduct, isOpen]);

  if (!isOpen) return null;

  const totalPhotoCount = existingImages.length + pendingDrafts.length;
  const remainingSlots = Math.max(0, MAX_POOL_IMAGES - totalPhotoCount);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!rawFiles.length) return;
    setError(null);

    if (remainingSlots <= 0) {
      setError(`En fazla ${MAX_POOL_IMAGES} adet fotoğraf ekleyebilirsiniz.`);
      return;
    }

    const candidates = rawFiles.filter(isLikelyImageFile).slice(0, remainingSlots);
    if (rawFiles.length > remainingSlots) {
      setError(`En fazla ${MAX_POOL_IMAGES} adet fotoğraf eklenebilir.`);
    }
    if (candidates.length === 0) {
      setError('Lütfen geçerli bir görsel dosyası seçin.');
      return;
    }

    setIsProcessingPhotos(true);
    try {
      const prepared: PoolImageDraft[] = [];
      for (const file of candidates) {
        try {
          const draft = await preparePoolImageDraft(file);
          prepared.push(draft);
        } catch {
          // Skip unreadable file and notify user below if none succeeded
        }
      }
      if (prepared.length === 0) {
        setError('Seçilen fotoğraf okunamadı. Lütfen başka bir fotoğraf deneyin.');
      } else {
        setPendingDrafts((prev) =>
          [...prev, ...prepared].slice(0, MAX_POOL_IMAGES - existingImages.length)
        );
      }
    } finally {
      setIsProcessingPhotos(false);
    }
  };

  const handleCameraPhotoCaptured = async (dataUrl: string) => {
    setError(null);
    if (remainingSlots <= 0) {
      setIsCameraOpen(false);
      setError(`En fazla ${MAX_POOL_IMAGES} adet fotoğraf ekleyebilirsiniz.`);
      return;
    }
    setIsProcessingPhotos(true);
    try {
      const draft = await preparePoolImageDraft(dataUrl);
      setPendingDrafts((prev) =>
        [...prev, draft].slice(0, MAX_POOL_IMAGES - existingImages.length)
      );
      setIsCameraOpen(false);
    } catch {
      setError('Kamera görüntüsü işlenemedi. Lütfen tekrar çekin veya galeriden seçin.');
    } finally {
      setIsProcessingPhotos(false);
    }
  };

  const handleRemoveExistingImage = (url: string) => {
    setExistingImages((prev) => prev.filter((item) => item !== url));
  };

  const handleRemovePendingDraft = (id: string) => {
    setPendingDrafts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validation = validatePoolProductInput(
      {
        brand,
        model,
        storage,
        color,
        condition,
        price,
        description,
        images: existingImages,
      },
      pendingDrafts.length
    );

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (!author.uid) {
      setError('Aktif Firebase oturumu bulunamadı. Lütfen tekrar giriş yapın.');
      return;
    }

    setIsSaving(true);
    setIsCameraOpen(false);
    try {
      const productId = editingProduct?.productId ?? generatePoolProductId();
      const storageOwnerUid = editingProduct?.ownerUid || author.uid;

      let uploadedUrls: string[] = [];
      if (pendingDrafts.length > 0) {
        const uploadRes = await uploadPoolProductDrafts(
          storageOwnerUid,
          productId,
          pendingDrafts,
          (progress) => setUploadProgress(progress)
        );
        uploadedUrls = uploadRes.urls;
      }

      const finalImages = [...validation.normalized.images, ...uploadedUrls].slice(
        0,
        MAX_POOL_IMAGES
      );
      const resolvedPhone =
        contactPhone.trim() ||
        (author.isSuperAdmin ? SUPER_ADMIN_POOL_PHONE : author.ownerPhone || '');

      if (editingProduct) {
        const removedImages = editingProduct.images.filter((url) => !finalImages.includes(url));
        // If a dealer edits a rejected listing, automatically send it back to Admin approval
        const nextApprovalStatus = author.isSuperAdmin
          ? editingProduct.approvalStatus
          : editingProduct.approvalStatus === 'rejected'
            ? 'pending'
            : editingProduct.approvalStatus;

        await updatePoolProduct(
          editingProduct.productId,
          {
            ownerName: editingProduct.ownerName || author.ownerName || SUPER_ADMIN_POOL_NAME,
            ownerPhone: resolvedPhone || editingProduct.ownerPhone || SUPER_ADMIN_POOL_PHONE,
            ownerCity: editingProduct.ownerCity || author.ownerCity || SUPER_ADMIN_POOL_CITY,
            brand: validation.normalized.brand,
            model: validation.normalized.model,
            storage: validation.normalized.storage,
            color: validation.normalized.color,
            condition: validation.normalized.condition,
            price: validation.normalized.price,
            description: validation.normalized.description,
            images: finalImages,
            approvalStatus: nextApprovalStatus,
            rejectionReason: '',
          },
          removedImages
        );
        onSaved(
          !author.isSuperAdmin && editingProduct.approvalStatus === 'rejected'
            ? 'Ürününüz güncellendi ve tekrar yönetici onayına gönderildi.'
            : 'Ortak havuz ilanı güncellendi.'
        );
      } else {
        const resolvedName = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_NAME
          : author.ownerName || 'Cadde GSM Bayisi';
        const resolvedCity = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_CITY
          : author.ownerCity || '';
        const resolvedDealerId = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_DEALER_ID
          : author.ownerDealerId || '';

        const status = await createPoolProduct({
          productId,
          isSuperAdmin: author.isSuperAdmin,
          ownerUid: author.uid,
          ownerName: resolvedName,
          ownerPhone: resolvedPhone,
          ownerCity: resolvedCity,
          ownerDealerId: resolvedDealerId,
          brand: validation.normalized.brand,
          model: validation.normalized.model,
          storage: validation.normalized.storage,
          color: validation.normalized.color,
          condition: validation.normalized.condition,
          price: validation.normalized.price,
          description: validation.normalized.description,
          images: finalImages,
        });

        onSaved(
          status === 'pending'
            ? 'Ürününüz yönetici onayına gönderildi. Onaylandıktan sonra ortak cihaz havuzunda yayınlanacaktır.'
            : 'Cihaz ortak cihaz havuzunda yayınlandı.'
        );
      }
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ürün kaydedilirken hata oluştu.';
      if (msg.includes('Missing or insufficient permissions')) {
        setError(
          'Ürün paylaşım yetkiniz bulunmuyor veya oturumunuz doğrulanamadı. Baş yönetici ile iletişime geçin.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setIsSaving(false);
      setUploadProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? 'Havuz Ürününü Düzenle' : 'Ortak Havuzda Ürün Paylaş'}
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-t-3xl sm:rounded-3xl bg-white border border-blue-100 shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-blue-950 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-extrabold">
              {isEdit ? 'Havuz Ürününü Düzenle' : 'Ortak Havuzda Ürün Paylaş'}
            </h2>
            <p className="text-[11px] text-blue-200 mt-0.5">
              {author.isSuperAdmin
                ? 'Yönetici paylaşımları anında ortak cihaz havuzunda yayınlanır'
                : 'Paylaştığınız ürün önce yönetici onayına gönderilir, onay sonrası tüm bayilere açılır'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Formu kapat"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/10 hover:bg-white/20 inline-flex items-center justify-center transition disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
            >
              {error}
            </div>
          )}

          {/* Photo Picker & Live Camera (Android APK WebView-Safe Native Labels + CameraQrCapture) */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Ürün Fotoğrafları ({totalPhotoCount} / {MAX_POOL_IMAGES})
                </div>
                <p className="text-[11px] text-slate-500">
                  Kamera veya galeriden en fazla 4 fotoğraf ekleyebilirsiniz
                </p>
              </div>
              {isProcessingPhotos && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Hazırlanıyor...
                </span>
              )}
            </div>

            {/* Native non-display:none file inputs bound via htmlFor labels for 100% Android WebView compatibility */}
            <input
              id={galleryInputId}
              type="file"
              accept="image/*"
              multiple
              disabled={isSaving || isProcessingPhotos || remainingSlots <= 0}
              onChange={(e) => void handleFilesSelected(e)}
              className="sr-only"
              aria-label="Galeriden ürün fotoğrafı seç"
            />
            <input
              id={nativeCameraInputId}
              type="file"
              accept="image/*"
              capture="environment"
              disabled={isSaving || isProcessingPhotos || remainingSlots <= 0}
              onChange={(e) => void handleFilesSelected(e)}
              className="sr-only"
              aria-label="Telefon kamerası ile fotoğraf çek"
            />

            {remainingSlots > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isSaving || isProcessingPhotos}
                  onClick={() => setIsCameraOpen((prev) => !prev)}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 ${
                    isCameraOpen
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                  }`}
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  {isCameraOpen ? 'Kamerayı Kapat' : 'Canlı Kamera'}
                </button>

                <label
                  htmlFor={galleryInputId}
                  className={`min-h-[44px] px-3 rounded-xl bg-white border border-blue-200 text-blue-800 hover:bg-blue-50 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer select-none transition ${
                    isSaving || isProcessingPhotos ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <ImagePlus className="w-4 h-4 shrink-0" />
                  Galeriden Seç
                </label>

                <label
                  htmlFor={nativeCameraInputId}
                  className={`col-span-2 sm:col-span-1 min-h-[44px] px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 hover:bg-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer select-none transition ${
                    isSaving || isProcessingPhotos ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <Camera className="w-4 h-4 shrink-0 text-blue-700" />
                  Telefon Kamerası
                </label>
              </div>
            )}

            {/* Embedded Live Camera (Proven working inside Cadde GSM Android APK) */}
            {isCameraOpen && remainingSlots > 0 && (
              <div className="rounded-2xl border border-blue-200 bg-white p-2.5">
                <CameraQrCapture
                  mode="photo"
                  actionLabel="Fotoğraf Çek ve Ekle"
                  onPhotoCaptured={(dataUrl) => void handleCameraPhotoCaptured(dataUrl)}
                />
              </div>
            )}

            {totalPhotoCount > 0 ? (
              <div className="grid grid-cols-4 gap-2">
                {existingImages.map((url, idx) => (
                  <div
                    key={`existing_${idx}_${url.slice(0, 24)}`}
                    className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-white"
                  >
                    <img
                      src={url}
                      alt={`Mevcut ürün fotoğrafı ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRemoveExistingImage(url)}
                      aria-label={`Mevcut fotoğraf ${idx + 1} kaldır`}
                      className="absolute top-1 right-1 w-7 h-7 rounded-lg bg-slate-900/80 text-white hover:bg-red-600 inline-flex items-center justify-center transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {pendingDrafts.map((draft, idx) => (
                  <div
                    key={draft.id}
                    className="relative aspect-square rounded-xl overflow-hidden border-2 border-blue-400 bg-white"
                  >
                    <img
                      src={draft.previewDataUrl}
                      alt={`Seçilen ürün fotoğrafı ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRemovePendingDraft(draft.id)}
                      aria-label={`Seçilen fotoğraf ${idx + 1} kaldır`}
                      className="absolute top-1 right-1 w-7 h-7 rounded-lg bg-slate-900/80 text-white hover:bg-red-600 inline-flex items-center justify-center transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <label
                htmlFor={galleryInputId}
                className="w-full py-5 rounded-xl border border-dashed border-blue-300 bg-white text-blue-700 hover:bg-blue-50/50 text-xs font-bold inline-flex flex-col items-center justify-center gap-1 cursor-pointer select-none transition"
              >
                <ImagePlus className="w-5 h-5" />
                <span>Fotoğraf seçmek için buraya dokunun (en fazla 4 adet)</span>
              </label>
            )}

            {/* Live Upload Progress Indicator */}
            {uploadProgress && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl bg-blue-50 border border-blue-200 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs font-bold text-blue-900">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                    Fotoğraflar kaydediliyor ({uploadProgress.currentFile}/{uploadProgress.totalFiles})...
                  </span>
                  <span className="tabular-nums">%{uploadProgress.percent}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-blue-200/80 overflow-hidden">
                  <div
                    className="h-full bg-blue-700 transition-all duration-150"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Core Device Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pool-brand" className="block text-xs font-bold text-slate-700 mb-1">
                Marka *
              </label>
              <input
                id="pool-brand"
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Örn: Apple, Samsung, Xiaomi"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="pool-model" className="block text-xs font-bold text-slate-700 mb-1">
                Model *
              </label>
              <input
                id="pool-model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Örn: iPhone 15 Pro Max"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="pool-storage" className="block text-xs font-bold text-slate-700 mb-1">
                Depolama Kapasitesi *
              </label>
              <input
                id="pool-storage"
                type="text"
                value={storage}
                onChange={(e) => setStorage(e.target.value)}
                placeholder="Örn: 256 GB"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {POOL_STORAGE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setStorage(preset)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition ${
                      storage === preset
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="pool-color" className="block text-xs font-bold text-slate-700 mb-1">
                Renk *
              </label>
              <input
                id="pool-color"
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Örn: Natürel Titanyum, Siyah"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="pool-condition" className="block text-xs font-bold text-slate-700 mb-1">
                Cihazın Durumu *
              </label>
              <select
                id="pool-condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value as PoolProductCondition)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {POOL_PRODUCT_CONDITIONS.map((cond) => (
                  <option key={cond} value={cond}>
                    {cond}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pool-price" className="block text-xs font-bold text-slate-700 mb-1">
                Fiyat (TL) *
              </label>
              <input
                id="pool-price"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Örn: 48500"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-bold text-blue-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pool-description" className="block text-xs font-bold text-slate-700 mb-1">
              Ürün Açıklaması
            </label>
            <textarea
              id="pool-description"
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Pil sağlığı, kutu/fatura durumu, garanti, kozmetik veya takas notları..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* WhatsApp Contact Phone (Auto-filled from dealer profile; editable if missing) */}
          <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-blue-950">
              <div>
                <span className="font-bold">Paylaşan Bayi: </span>
                <span>
                  {editingProduct
                    ? editingProduct.ownerName
                    : author.isSuperAdmin
                      ? SUPER_ADMIN_POOL_NAME
                      : author.ownerName}
                </span>
              </div>
              <span className="text-[11px] font-semibold text-blue-700">
                WhatsApp İletişim Numarası
              </span>
            </div>
            <div className="relative">
              <Phone className="w-3.5 h-3.5 text-emerald-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                aria-label="WhatsApp iletişim telefon numarası"
                className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-blue-200 bg-white text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition disabled:opacity-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isSaving || isProcessingPhotos}
              className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 active:scale-[0.99] transition inline-flex items-center gap-2 disabled:opacity-60"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Kaydediliyor...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  {isEdit
                    ? 'Değişiklikleri Kaydet'
                    : author.isSuperAdmin
                      ? 'Havuzda Yayınla'
                      : 'Yönetici Onayına Gönder'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
