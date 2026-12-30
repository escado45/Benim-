import React, { useState } from 'react';
import { KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import {
  hasCurrentUserPasswordProvider,
  mapFirebaseAuthError,
  updateCurrentUserPassword,
} from '../firebase';
import { validatePasswordChangeInput } from '../utils/dealerDirectory';

interface PasswordChangeModalProps {
  isOpen: boolean;
  forced?: boolean;
  title: string;
  subtitle: string;
  requireCurrentPassword?: boolean;
  onSuccess: (newPassword?: string) => Promise<void> | void;
  onClose?: () => void;
}

export const PasswordChangeModal: React.FC<PasswordChangeModalProps> = ({
  isOpen,
  forced = false,
  title,
  subtitle,
  requireCurrentPassword = true,
  onSuccess,
  onClose,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  if (!isOpen) return null;

  const hasPasswordProvider = hasCurrentUserPasswordProvider();
  const needsCurrentPassword = requireCurrentPassword && hasPasswordProvider;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validatePasswordChangeInput(
      newPassword,
      confirmPassword,
      currentPassword,
      needsCurrentPassword
    );
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setIsBusy(true);
    try {
      const cleanNextPassword = newPassword.trim();
      await updateCurrentUserPassword(
        cleanNextPassword,
        needsCurrentPassword ? currentPassword.trim() : undefined
      );
      await onSuccess(cleanNextPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => {
        if (!forced && onClose) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white border border-blue-100 p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-blue-700 text-white inline-flex items-center justify-center shrink-0">
              {forced ? <ShieldCheck className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {hasPasswordProvider ? title : 'APK ve E-posta Giriş Şifresi Belirle'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {hasPasswordProvider
                  ? subtitle
                  : 'Google hesabınıza bir giriş şifresi tanımlayarak Android APK üzerinden e-posta ve şifreyle doğrudan giriş yapabilirsiniz.'}
              </p>
            </div>
          </div>
          {!forced && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {forced && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              Güvenliğiniz için ilk girişte şifrenizi güncellemeden sisteme devam edemezsiniz.
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {needsCurrentPassword && (
            <div>
              <label
                htmlFor="pwd-change-current"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Mevcut Şifre
              </label>
              <input
                id="pwd-change-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Mevcut şifrenizi girin"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="pwd-change-new"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Yeni Şifre (en az 6 karakter)
            </label>
            <input
              id="pwd-change-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Yeni güçlü şifrenizi belirleyin"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="pwd-change-confirm"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Yeni Şifre Tekrarı
            </label>
            <input
              id="pwd-change-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Yeni şifrenizi tekrar girin"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {!forced && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
              >
                Vazgeç
              </button>
            )}
            <button
              type="submit"
              disabled={isBusy}
              className="flex-1 min-h-[44px] rounded-xl bg-blue-700 text-white text-sm font-bold hover:bg-blue-800 active:scale-[0.99] transition disabled:opacity-50"
            >
              {isBusy
                ? 'Kaydediliyor...'
                : hasPasswordProvider
                  ? 'Şifreyi Güncelle'
                  : 'Giriş Şifresini Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
