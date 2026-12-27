import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ImagePlus,
  Lock,
  LogOut,
  Mail,
  Plus,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  DealerApiError,
  checkDealerSession,
  deleteDealerOwnListing,
  executeClientRemoteWipe,
  fetchDealerOwnListings,
  loginDealer,
  submitDealerListing,
} from '../../../services/dealerNetworkApi';
import { compressImageFile } from '../../../utils/photoStore';
import { isAndroidNativeApk } from '../../../utils/runtimeEnv';
import { formatTRY } from '../../../utils/shopLogic';
import type {
  DealerSessionProfile,
  PublicDealerListing,
} from '../../../types/dealerNetwork';

interface DealerPortalViewProps {
  googleUser: User | null;
  onGoogleSignIn: () => void;
  initialToken?: string | null;
  initialDealer?: DealerSessionProfile | null;
  onAppSecurityEnforced?: (type: 'wiped' | 'locked' | 'kicked', message: string) => Promise<void>;
  onBack: () => void;
  onListingChanged: () => void;
}

const MAX_PHOTOS = 4;

export const DealerPortalView: React.FC<DealerPortalViewProps> = ({
  googleUser,
  onGoogleSignIn,
  initialToken = null,
  initialDealer = null,
  onAppSecurityEnforced,
  onBack,
  onListingChanged,
}) => {
  // Token kept strictly in React memory (never persisted to localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(initialToken);
  const [dealer, setDealer] = useState<DealerSessionProfile | null>(initialDealer);
  const [myListings, setMyListings] = useState<PublicDealerListing[]>([]);

  // Login form state
  const [email, setEmail] = useState(googleUser?.email ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Remote lockdown / wipe screen state
  const [lockdownState, setLockdownState] = useState<{
    type: 'locked' | 'wiped' | 'kicked';
    message: string;
  } | null>(null);

  // Add product form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (googleUser?.email && !email) {
      setEmail(googleUser.email);
    }
  }, [email, googleUser]);

  const handleSecurityEnforcement = useCallback(
    async (err: unknown) => {
      if (!(err instanceof DealerApiError)) return false;
      if (err.code === 'REMOTE_WIPED') {
        setToken(null);
        setDealer(null);
        setMyListings([]);
        if (onAppSecurityEnforced) {
          await onAppSecurityEnforced('wiped', err.message);
          return true;
        }
        await executeClientRemoteWipe();
        setLockdownState({
          type: 'wiped',
          message: err.message,
        });
        return true;
      }
      if (err.code === 'DEALER_LOCKED' || err.code === 'GLOBAL_LOCKED') {
        setToken(null);
        setDealer(null);
        if (onAppSecurityEnforced) {
          await onAppSecurityEnforced('locked', err.message);
          return true;
        }
        setLockdownState({
          type: 'locked',
          message: err.message,
        });
        return true;
      }
      if (err.code === 'SESSION_REVOKED' || err.status === 401) {
        setToken(null);
        setDealer(null);
        if (onAppSecurityEnforced) {
          await onAppSecurityEnforced(
            'kicked',
            err.message || 'Oturumunuz yönetici tarafından sonlandırıldı.'
          );
          return true;
        }
        setLockdownState({
          type: 'kicked',
          message: err.message || 'Oturumunuz yönetici tarafından sonlandırıldı.',
        });
        return true;
      }
      return false;
    },
    [onAppSecurityEnforced]
  );

  const refreshOwnListings = useCallback(
    async (activeToken: string) => {
      try {
        const items = await fetchDealerOwnListings(activeToken);
        setMyListings(items);
      } catch (err) {
        await handleSecurityEnforcement(err);
      }
    },
    [handleSecurityEnforcement]
  );

  useEffect(() => {
    if (initialToken && initialDealer) {
      setToken(initialToken);
      setDealer(initialDealer);
      setContactPhone(initialDealer.phone || '');
      void refreshOwnListings(initialToken);
    }
  }, [initialDealer, initialToken, refreshOwnListings]);

  // Live security heartbeat so remote lock / kick / APK wipe takes effect immediately
  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await checkDealerSession(token);
        setDealer(res.dealer);
      } catch (err) {
        await handleSecurityEnforcement(err);
      }
    }, 12000);
    return () => window.clearInterval(timer);
  }, [handleSecurityEnforcement, token]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLockdownState(null);

    if (!email.trim() || !username.trim() || !password) {
      setLoginError('E-posta adresinizi, kullanıcı adınızı ve şifrenizi eksiksiz girin.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const res = await loginDealer({
        email: email.trim(),
        username: username.trim(),
        password,
      });
      setToken(res.token);
      setDealer(res.dealer);
      setContactPhone(res.dealer.phone || '');
      setPassword('');
      await refreshOwnListings(res.token);
    } catch (err) {
      const enforced = await handleSecurityEnforcement(err);
      if (!enforced) {
        setLoginError(
          err instanceof Error ? err.message : 'Giriş yapılamadı. Bilgilerinizi kontrol edin.'
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      setFormError(`En fazla ${MAX_PHOTOS} adet fotoğraf yükleyebilirsiniz.`);
      return;
    }

    setFormError(null);
    const chosen = files.slice(0, remaining);
    try {
      const compressed = await Promise.all(chosen.map((f) => compressImageFile(f, 720)));
      setPhotos((prev) => [...prev, ...compressed].slice(0, MAX_PHOTOS));
    } catch {
      setFormError('Seçilen fotoğraf işlenemedi. Lütfen JPEG veya PNG deneyin.');
    }
  };

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setFormError(null);
    setSubmitNotice(null);

    const parsedPrice = Number(price);
    if (title.trim().length < 2) {
      setFormError('Kısa ve anlaşılır bir ürün adı / modeli girin.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError('Geçerli bir fiyat girin.');
      return;
    }
    if (description.trim().length < 3 || description.trim().length > 240) {
      setFormError('Ürün açıklaması kısa ve öz olmalıdır (3-240 karakter).');
      return;
    }
    if (photos.length === 0) {
      setFormError('En az 1 adet ürün fotoğrafı ekleyin (en fazla 4).');
      return;
    }

    setIsSubmitting(true);
    try {
      await submitDealerListing(token, {
        title: title.trim(),
        price: parsedPrice,
        description: description.trim(),
        contactPhone: contactPhone.trim() || dealer?.phone || '',
        photos,
      });
      setTitle('');
      setPrice('');
      setDescription('');
      setPhotos([]);
      setShowAddForm(false);
      setSubmitNotice('Ürününüz kaydedildi. Yönetici onayından sonra herkes görebilecek.');
      await refreshOwnListings(token);
      onListingChanged();
    } catch (err) {
      const enforced = await handleSecurityEnforcement(err);
      if (!enforced) {
        setFormError(err instanceof Error ? err.message : 'Ürün gönderilemedi.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteOwn = async (id: string) => {
    if (!token) return;
    try {
      await deleteDealerOwnListing(token, id);
      setConfirmDeleteId(null);
      await refreshOwnListings(token);
      onListingChanged();
    } catch (err) {
      await handleSecurityEnforcement(err);
    }
  };

  // --- Remote Lock / Wipe / Kick Full Enforcement Screen ---
  if (lockdownState) {
    const isWiped = lockdownState.type === 'wiped';
    return (
      <div className="max-w-lg mx-auto py-4">
        <div
          role="alert"
          className={`rounded-3xl border p-6 text-center space-y-4 ${
            isWiped
              ? 'bg-red-50 border-red-200'
              : lockdownState.type === 'locked'
                ? 'bg-amber-50 border-amber-200'
                : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div
            className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
              isWiped
                ? 'bg-red-600 text-white'
                : lockdownState.type === 'locked'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-900 text-white'
            }`}
          >
            {isWiped ? <ShieldAlert className="w-7 h-7" /> : <Lock className="w-7 h-7" />}
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">
            {isWiped
              ? 'Uygulama Erişimi Uzaktan Sıfırlandı'
              : lockdownState.type === 'locked'
                ? 'Bayi Hesabı Kilitlendi'
                : 'Oturum Sonlandırıldı'}
          </h2>
          <p className="text-sm text-slate-700 leading-relaxed">{lockdownState.message}</p>
          <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
            {!isWiped && (
              <button
                type="button"
                onClick={() => setLockdownState(null)}
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold"
              >
                Tekrar Giriş Ekranı
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-5 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-semibold"
            >
              Ortak Paylaşım Ekranına Dön
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Step 1 & 2: Dealer Login Screen (Own Email + Admin-Issued Username & Password) ---
  if (!token || !dealer) {
    return (
      <div className="max-w-lg mx-auto space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 min-h-[36px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Ortak Paylaşıma Dön
        </button>

        <div className="rounded-3xl bg-white border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-5">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Bayi Girişi</h2>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Kendi e-posta adresiniz ve yöneticinin size tanımladığı kullanıcı adı / şifre ile giriş yapıp ürün paylaşabilirsiniz.
            </p>
          </div>

          {!isAndroidNativeApk() && !googleUser?.email && (
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold hover:bg-slate-100 inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Mail className="w-4 h-4 text-sky-700" />
              Google Mail Hesabım ile E-postamı Doğrula
            </button>
          )}

          {googleUser?.email && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800 font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Mail doğrulandı: {googleUser.email}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-3.5" noValidate>
            {loginError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
              >
                {loginError}
              </div>
            )}

            <div>
              <label htmlFor="dealer-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Bayi E-posta Adresi *
              </label>
              <input
                id="dealer-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="bayi@ornekmail.com"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="dealer-username" className="block text-xs font-semibold text-slate-700 mb-1">
                Paylaşım Kullanıcı Adı *
              </label>
              <input
                id="dealer-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Yöneticinin verdiği kullanıcı adı"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="dealer-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Paylaşım Şifresi *
              </label>
              <input
                id="dealer-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Yöneticinin verdiği şifre"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full min-h-[46px] rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-50 transition-colors"
            >
              {isLoggingIn ? 'Giriş Yapılıyor...' : 'Bayi Panelini Aç'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // --- Logged-In Dealer Dashboard ---
  return (
    <div className="space-y-5">
      {/* Dealer Header Bar */}
      <div className="rounded-2xl bg-white border border-emerald-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-emerald-700">Aktif Bayi Oturumu</div>
          <h2 className="text-base font-extrabold text-slate-900 truncate">{dealer.dealerName}</h2>
          <div className="text-xs text-slate-500 truncate">
            {dealer.email} · @{dealer.username}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setSubmitNotice(null);
              setShowAddForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {showAddForm ? 'Formu Kapat' : 'Ürün Paylaş'}
          </button>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setDealer(null);
              setMyListings([]);
            }}
            aria-label="Bayi oturumundan çık"
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
          >
            <LogOut className="w-4 h-4" />
            Çıkış
          </button>
        </div>
      </div>

      {submitNotice && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{submitNotice}</span>
        </div>
      )}

      {/* Concise 4-Photo Product Upload Form */}
      {showAddForm && (
        <section
          aria-label="Yeni Bayi Ürünü Paylaş"
          className="rounded-3xl bg-white border border-slate-200/80 p-5 space-y-4 shadow-sm"
        >
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Yeni Ürün Ekle</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              En fazla 4 fotoğraf ve kısa ürün açıklaması ekleyin. Ürün yönetici onayından sonra yayınlanır.
            </p>
          </div>

          <form onSubmit={handleCreateListing} className="space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
              >
                {formError}
              </div>
            )}

            {/* Up to 4 Photos Uploader */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  Ürün Fotoğrafları ({photos.length} / {MAX_PHOTOS}) *
                </span>
                {photos.length < MAX_PHOTOS && (
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-sky-50 text-sky-800 text-xs font-semibold hover:bg-sky-100"
                  >
                    <ImagePlus className="w-4 h-4" />
                    Fotoğraf Seç
                  </button>
                )}
              </div>

              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleAddPhotos}
                aria-label="Bayi ürün fotoğrafı yükle"
                className="hidden"
              />

              <div className="grid grid-cols-4 gap-2.5">
                {photos.map((src, idx) => (
                  <div
                    key={`${idx}-${src.slice(-16)}`}
                    className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={src}
                      alt={`Ürün fotoğrafı ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Fotoğraf ${idx + 1} kaldır`}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {Array.from({ length: MAX_PHOTOS - photos.length }).map((_, idx) => (
                  <button
                    key={`empty-${idx}`}
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="aspect-square rounded-xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100 flex flex-col items-center justify-center text-slate-400 gap-1 transition-colors"
                  >
                    <ImagePlus className="w-5 h-5" />
                    <span className="text-[10px] font-semibold">Ekle</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="dp-title" className="block text-xs font-semibold text-slate-700 mb-1">
                  Ürün Adı / Model *
                </label>
                <input
                  id="dp-title"
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Örn. iPhone 15 Pro 256 GB"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label htmlFor="dp-price" className="block text-xs font-semibold text-slate-700 mb-1">
                  Fiyat (₺) *
                </label>
                <input
                  id="dp-price"
                  type="number"
                  min="1"
                  step="1"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="dp-desc" className="text-xs font-semibold text-slate-700">
                  Kısa Ürün Açıklaması *
                </label>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {description.length}/240
                </span>
              </div>
              <textarea
                id="dp-desc"
                rows={2}
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Pil durumu, kozmetik, kutu/fatura bilgisini kısa ve öz yazın..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm resize-none"
              />
            </div>

            <div>
              <label htmlFor="dp-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                İletişim Telefonu
              </label>
              <input
                id="dp-phone"
                type="tel"
                maxLength={30}
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 disabled:opacity-50"
              >
                {isSubmitting ? 'Gönderiliyor...' : 'Onaya Gönder'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Dealer's Own Submissions */}
      <section aria-label="Paylaşımlarım" className="space-y-3">
        <h3 className="text-sm font-bold text-slate-700">
          Gönderdiğim Ürünler ({myListings.length})
        </h3>

        {myListings.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-7 text-center">
            <p className="text-sm font-semibold text-slate-700">Henüz gönderilmiş ürününüz yok</p>
            <p className="mt-1 text-xs text-slate-500">
              Yukarıdaki Ürün Paylaş butonundan 4 adete kadar fotoğrafla ürün ekleyebilirsiniz.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {myListings.map((item) => {
              const isDeleting = confirmDeleteId === item.id;
              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white border border-slate-200/80 p-3.5 flex gap-3.5 items-start"
                >
                  {item.photos[0] && (
                    <img
                      src={item.photos[0]}
                      alt={item.title}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 truncate">{item.title}</h4>
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatTRY(item.price)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                          item.approvalStatus === 'approved'
                            ? 'text-emerald-700'
                            : item.approvalStatus === 'rejected'
                              ? 'text-red-600'
                              : 'text-amber-700'
                        }`}
                      >
                        {item.approvalStatus === 'approved' ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Yayında (Onaylandı)
                          </>
                        ) : item.approvalStatus === 'rejected' ? (
                          <>
                            <XCircle className="w-3.5 h-3.5" />
                            Reddedildi{item.rejectionReason ? `: ${item.rejectionReason}` : ''}
                          </>
                        ) : (
                          <>
                            <Clock className="w-3.5 h-3.5" />
                            Yönetici Onayı Bekliyor
                          </>
                        )}
                      </span>

                      {isDeleting ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteOwn(item.id)}
                            className="min-h-[32px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                          >
                            Sil
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[32px] px-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                          >
                            İptal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`${item.title} ilanını sil`}
                          className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
