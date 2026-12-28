import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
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
  updatePoolProduct,
  uploadPoolProductImages,
  type PoolUploadProgress,
} from '../../../services/poolService';

interface PendingLocalPhoto {
  id: string;
  file: File;
  previewUrl: string;
}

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

export const PoolProductFormModal: React.FC<PoolProductFormModalProps> = ({
  isOpen,
  author,
  editingProduct = null,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(editingProduct);

  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [storage, setStorage] = useState('128 GB');
  const [color, setColor] = useState('');
  const [condition, setCondition] = useState<PoolProductCondition>('İkinci El');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');

  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [pendingPhotos, setPendingPhotos] = useState<PendingLocalPhoto[]>([]);
  const [uploadProgress, setUploadProgress] = useState<PoolUploadProgress | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setUploadProgress(null);
    setIsSaving(false);

    if (editingProduct) {
      setBrand(editingProduct.brand);
      setModel(editingProduct.model);
      setStorage(editingProduct.storage);
      setColor(editingProduct.color);
      setCondition(editingProduct.condition);
      setPrice(String(editingProduct.price));
      setDescription(editingProduct.description);
      setExistingImages(editingProduct.images);
    } else {
      setBrand('');
      setModel('');
      setStorage('128 GB');
      setColor('');
      setCondition('İkinci El');
      setPrice('');
      setDescription('');
      setExistingImages([]);
    }
    setPendingPhotos([]);
  }, [editingProduct, isOpen]);

  useEffect(() => {
    return () => {
      pendingPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, [pendingPhotos]);

  if (!isOpen) return null;

  const totalPhotoCount = existingImages.length + pendingPhotos.length;
  const remainingSlots = Math.max(0, MAX_POOL_IMAGES - totalPhotoCount);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    setError(null);

    const allowed = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setError(`En fazla ${MAX_POOL_IMAGES} adet fotoğraf eklenebilir.`);
    }

    const nextItems: PendingLocalPhoto[] = allowed
      .filter((f) => f.type.startsWith('image/'))
      .map((file) => ({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));

    if (nextItems.length > 0) {
      setPendingPhotos((prev) => [...prev, ...nextItems].slice(0, MAX_POOL_IMAGES - existingImages.length));
    }
  };

  const handleRemoveExistingImage = (url: string) => {
    setExistingImages((prev) => prev.filter((item) => item !== url));
  };

  const handleRemovePendingPhoto = (id: string) => {
    setPendingPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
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
      pendingPhotos.length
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
    try {
      const productId = editingProduct?.productId ?? generatePoolProductId();
      const storageOwnerUid = editingProduct?.ownerUid || author.uid;

      let uploadedUrls: string[] = [];
      if (pendingPhotos.length > 0) {
        uploadedUrls = await uploadPoolProductImages(
          storageOwnerUid,
          productId,
          pendingPhotos.map((p) => p.file),
          (progress) => setUploadProgress(progress)
        );
      }

      const finalImages = [...validation.normalized.images, ...uploadedUrls].slice(0, MAX_POOL_IMAGES);

      if (editingProduct) {
        const removedImages = editingProduct.images.filter((url) => !finalImages.includes(url));
        await updatePoolProduct(
          editingProduct.productId,
          {
            ownerName: editingProduct.ownerName || author.ownerName || SUPER_ADMIN_POOL_NAME,
            ownerPhone: editingProduct.ownerPhone || author.ownerPhone || SUPER_ADMIN_POOL_PHONE,
            ownerCity: editingProduct.ownerCity || author.ownerCity || SUPER_ADMIN_POOL_CITY,
            brand: validation.normalized.brand,
            model: validation.normalized.model,
            storage: validation.normalized.storage,
            color: validation.normalized.color,
            condition: validation.normalized.condition,
            price: validation.normalized.price,
            description: validation.normalized.description,
            images: finalImages,
          },
          removedImages
        );
        onSaved('Ortak havuz ilanı güncellendi.');
      } else {
        const resolvedName = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_NAME
          : author.ownerName || 'Cadde GSM Bayisi';
        const resolvedPhone = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_PHONE
          : author.ownerPhone || '';
        const resolvedCity = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_CITY
          : author.ownerCity || '';
        const resolvedDealerId = author.isSuperAdmin
          ? SUPER_ADMIN_POOL_DEALER_ID
          : author.ownerDealerId || '';

        await createPoolProduct({
          productId,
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
        onSaved('Cihaz ortak havuzda paylaşıldı.');
      }
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ürün kaydedilirken hata oluştu.';
      if (msg.includes('Missing or insufficient permissions')) {
        setError(
          'Ürün paylaşım yetkiniz bulunmuyor veya oturumunuz doğrulamadı. Baş yönetici ile iletişime geçin.'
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
              Tüm Cadde GSM bayileri ürünü anlık görebilir ve WhatsApp üzerinden iletişime geçebilir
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

          {/* Photo Uploader (Up to 4 compressed photos to Firebase Storage) */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Ürün Fotoğrafları ({totalPhotoCount}/{MAX_POOL_IMAGES})
                </div>
                <p className="text-[11px] text-slate-500">
                  En fazla 4 fotoğraf · Otomatik sıkıştırılarak hızlı yüklenir
                </p>
              </div>
              {remainingSlots > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => cameraInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 inline-flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Kamera
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-xl bg-white border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-50 inline-flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    Galeri
                  </button>
                </div>
              )}
            </div>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFilesSelected}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />

            {totalPhotoCount > 0 ? (
              <div className="grid grid-cols-4 gap-2">
                {existingImages.map((url, idx) => (
                  <div
                    key={url}
                    className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-white group"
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
                      aria-label={`Fotoğraf ${idx + 1} kaldır`}
                      className="absolute top-1 right-1 w-7 h-7 rounded-lg bg-slate-900/80 text-white hover:bg-red-600 inline-flex items-center justify-center transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {pendingPhotos.map((photo, idx) => (
                  <div
                    key={photo.id}
                    className="relative aspect-square rounded-xl overflow-hidden border-2 border-blue-300 bg-white"
                  >
                    <img
                      src={photo.previewUrl}
                      alt={`Yeni ürün fotoğrafı ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRemovePendingPhoto(photo.id)}
                      aria-label={`Yeni fotoğraf ${idx + 1} kaldır`}
                      className="absolute top-1 right-1 w-7 h-7 rounded-lg bg-slate-900/80 text-white hover:bg-red-600 inline-flex items-center justify-center transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => galleryInputRef.current?.click()}
                className="w-full py-5 rounded-xl border border-dashed border-blue-300 bg-white text-blue-700 hover:bg-blue-50/50 text-xs font-bold inline-flex flex-col items-center justify-center gap-1 transition"
              >
                <ImagePlus className="w-5 h-5" />
                <span>Fotoğraf eklemek için dokunun (en fazla 4 adet)</span>
              </button>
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
                    {uploadProgress.phase === 'compressing'
                      ? `Fotoğraf sıkıştırılıyor (${uploadProgress.currentFile}/${uploadProgress.totalFiles})...`
                      : `Fotoğraf yükleniyor (${uploadProgress.currentFile}/${uploadProgress.totalFiles})...`}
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

          {/* Dealer Contact Preview */}
          <div className="rounded-xl bg-blue-50/70 border border-blue-100 px-3.5 py-2.5 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-2">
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
            <div className="font-mono font-semibold text-blue-800">
              WhatsApp:{' '}
              {(editingProduct
                ? editingProduct.ownerPhone
                : author.isSuperAdmin
                  ? SUPER_ADMIN_POOL_PHONE
                  : author.ownerPhone) || 'Tanımlı değil'}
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
              disabled={isSaving}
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
                  {isEdit ? 'Değişiklikleri Kaydet' : 'Havuzda Paylaş'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
