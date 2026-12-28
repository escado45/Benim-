import React, { useMemo, useState } from 'react';
import {
  KeyRound,
  Mail,
  MapPin,
  RotateCcw,
  Search,
  Smartphone,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import {
  TURKEY_CITIES,
  deriveSafeUsernameFromEmail,
  validateCreateDealerInput,
  type CentralDealerProfile,
  type CreateDealerFormInput,
  type OrphanedDeletedDealerCandidate,
} from '../../../utils/dealerDirectory';
import { normalizeTurkishText } from '../../../utils/sharedPool';

interface AdminDeletedDealersTabProps {
  deletedDealers: CentralDealerProfile[];
  orphanedDealers: OrphanedDeletedDealerCandidate[];
  isBusy: boolean;
  onRestoreDealer: (dealer: CentralDealerProfile) => Promise<void>;
  onRestoreOrphaned: (candidate: OrphanedDeletedDealerCandidate) => Promise<void>;
  onRecoverByEmail: (input: CreateDealerFormInput) => Promise<void>;
  onSendPasswordResetEmail: (email: string, label?: string) => Promise<void>;
}

function formatDateTime(iso?: string): string {
  if (!iso) return 'Henüz yok';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Henüz yok';
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminDeletedDealersTab: React.FC<AdminDeletedDealersTabProps> = ({
  deletedDealers,
  orphanedDealers,
  isBusy,
  onRestoreDealer,
  onRestoreOrphaned,
  onRecoverByEmail,
  onSendPasswordResetEmail,
}) => {
  const [search, setSearch] = useState('');
  const [showRecoverForm, setShowRecoverForm] = useState(false);

  // Manual recovery form for dealers hard-deleted before soft-delete existed
  const [recName, setRecName] = useState('');
  const [recCity, setRecCity] = useState('İstanbul');
  const [recEmail, setRecEmail] = useState('');
  const [recUsername, setRecUsername] = useState('');
  const [recPhone, setRecPhone] = useState('');
  const [recPassword, setRecPassword] = useState('');
  const [recError, setRecError] = useState<string | null>(null);

  const totalCount = deletedDealers.length + orphanedDealers.length;

  const filteredDeleted = useMemo(() => {
    const q = normalizeTurkishText(search);
    if (!q) return deletedDealers;
    return deletedDealers.filter((d) =>
      normalizeTurkishText(
        `${d.dealerName} ${d.dealerId} ${d.city} ${d.email} ${d.username} ${d.phone}`
      ).includes(q)
    );
  }, [deletedDealers, search]);

  const filteredOrphaned = useMemo(() => {
    const q = normalizeTurkishText(search);
    if (!q) return orphanedDealers;
    return orphanedDealers.filter((c) =>
      normalizeTurkishText(`${c.dealerName} ${c.dealerId} ${c.city} ${c.email} ${c.deviceModel}`).includes(q)
    );
  }, [orphanedDealers, search]);

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError(null);
    const derivedUsername = recUsername.trim() || deriveSafeUsernameFromEmail(recEmail, recName);
    const check = validateCreateDealerInput({
      dealerName: recName,
      city: recCity,
      email: recEmail,
      username: derivedUsername,
      phone: recPhone,
      temporaryPassword: recPassword,
    });
    if (!check.ok) {
      setRecError(check.error);
      return;
    }
    try {
      await onRecoverByEmail(check.normalized);
      setRecName('');
      setRecEmail('');
      setRecUsername('');
      setRecPhone('');
      setRecPassword('');
      setShowRecoverForm(false);
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Hesap kurtarılamadı.');
    }
  };

  return (
    <section aria-label="Silinmiş ve Atılmış Bayiler" className="space-y-4">
      {/* Summary Header */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 flex items-center justify-center shrink-0">
            <UserX className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-slate-900">
              Silinmiş ve Atılmış Bayiler ({totalCount})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Sistemden silinen veya çıkarılan bayiler burada saklanır. İstediğiniz bayiyi tek dokunuşla{' '}
              <strong className="text-slate-700">Tekrar Aktif Et</strong> diyerek eski hesabı ve cihazlarıyla geri alabilirsiniz.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowRecoverForm((v) => !v);
            setRecError(null);
          }}
          className="min-h-[40px] px-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 hover:bg-blue-100 text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          Önceden Silinen E-postayı Geri Al
        </button>
      </div>

      {/* Manual Recovery Form for previously hard-deleted emails */}
      {showRecoverForm && (
        <form
          onSubmit={handleRecoverSubmit}
          className="rounded-2xl bg-white border-2 border-blue-200 p-4 sm:p-5 space-y-3.5 shadow-sm"
          noValidate
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Önceden Silinmiş E-posta Hesabını Yeniden Aktif Et
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Bu özellikten önce silinip tekrar eklenemeyen bir bayi e-postasını mevcut şifresiyle sisteme yeniden bağlayabilirsiniz.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRecoverForm(false)}
              className="text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Kapat
            </button>
          </div>

          {recError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700"
            >
              {recError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rec-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Silinmiş Bayi E-posta *
              </label>
              <input
                id="rec-email"
                type="email"
                value={recEmail}
                onChange={(e) => setRecEmail(e.target.value)}
                placeholder="silinenbayi@gmail.com"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div>
              <label htmlFor="rec-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                Bayinin Mevcut Şifresi *
              </label>
              <input
                id="rec-pass"
                type="text"
                value={recPassword}
                onChange={(e) => setRecPassword(e.target.value)}
                placeholder="Bayinin bilinen şifresi"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="rec-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Bayi Adı *
              </label>
              <input
                id="rec-name"
                type="text"
                value={recName}
                onChange={(e) => setRecName(e.target.value)}
                placeholder="Örn: Turgutlu Cadde GSM"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div>
              <label htmlFor="rec-city" className="block text-xs font-semibold text-slate-700 mb-1">
                Şehir *
              </label>
              <select
                id="rec-city"
                value={recCity}
                onChange={(e) => setRecCity(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs"
              >
                {TURKEY_CITIES.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rec-username" className="block text-xs font-semibold text-slate-700 mb-1">
                Kullanıcı Adı (opsiyonel)
              </label>
              <input
                id="rec-username"
                type="text"
                value={recUsername}
                onChange={(e) => setRecUsername(e.target.value)}
                placeholder="Boş bırakılırsa e-postadan üretilir"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="rec-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Telefon
              </label>
              <input
                id="rec-phone"
                type="tel"
                value={recPhone}
                onChange={(e) => setRecPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {recEmail.trim().includes('@') ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSendPasswordResetEmail(recEmail.trim())}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                Şifreyi Bilmiyorsanız Sıfırlama Linki Gönder
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRecoverForm(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="min-h-[40px] px-5 rounded-xl bg-emerald-700 text-white text-xs font-extrabold hover:bg-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <UserCheck className="w-4 h-4" />
                {isBusy ? 'Aktif Ediliyor...' : 'Hesabı Tekrar Aktif Et'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search Bar */}
      {totalCount > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Silinmiş bayi adı, bayi kodu, şehir veya e-posta ara..."
            aria-label="Silinmiş bayilerde ara"
            className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
      )}

      {/* Empty State */}
      {filteredDeleted.length === 0 && filteredOrphaned.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
          <UserX className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">
            {totalCount === 0
              ? 'Silinmiş veya atılmış bayi bulunmuyor'
              : 'Aramanıza uygun silinmiş bayi bulunamadı'}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Bayi Yönetimi sekmesinden sildiğiniz bayiler burada listelenir. Daha önce silip tekrar ekleyemediğiniz bir e-posta varsa yukarıdaki &ldquo;Önceden Silinen E-postayı Geri Al&rdquo; butonunu kullanabilirsiniz.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Soft-Deleted Dealers List */}
          {filteredDeleted.length > 0 && (
            <div className="space-y-3">
              {filteredDeleted.map((dealer) => (
                <article
                  key={dealer.uid}
                  className="rounded-2xl bg-white border border-red-200/90 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold text-slate-900">
                          {dealer.dealerName}
                        </h3>
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {dealer.dealerId}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                          <MapPin className="w-3.5 h-3.5 text-blue-600" />
                          {dealer.city}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-slate-700">{dealer.email}</span>
                        <span>·</span>
                        <span>@{dealer.username}</span>
                        {dealer.phone && (
                          <>
                            <span>·</span>
                            <span>{dealer.phone}</span>
                          </>
                        )}
                      </div>
                      {dealer.statusReason && (
                        <p className="mt-1.5 text-[11px] font-semibold text-red-700">
                          {dealer.statusReason}
                        </p>
                      )}
                    </div>

                    <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-red-600 text-white shrink-0">
                      Silindi / Atıldı
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50 border border-slate-200/70 p-2.5 text-[11px]">
                    <div>
                      <dt className="font-bold text-slate-400 uppercase">Son Giriş</dt>
                      <dd className="font-mono font-semibold text-slate-700 mt-0.5">
                        {formatDateTime(dealer.lastLoginAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-400 uppercase">Silinme / Güncelleme</dt>
                      <dd className="font-mono font-semibold text-slate-700 mt-0.5">
                        {formatDateTime(dealer.updatedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-400 uppercase">Kayıt Tarihi</dt>
                      <dd className="font-mono font-semibold text-slate-700 mt-0.5">
                        {formatDateTime(dealer.createdAt)}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onRestoreDealer(dealer)}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Tekrar Aktif Et
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void onSendPasswordResetEmail(dealer.email, dealer.dealerName)
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Şifre Sıfırla
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Previously Hard-Deleted Dealers Recovered from Device Registry */}
          {filteredOrphaned.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-extrabold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                Daha önce kalıcı silinmiş ancak cihaz kayıtlarından kurtarılabilen bayiler ({filteredOrphaned.length}):
              </div>

              {filteredOrphaned.map((candidate) => (
                <article
                  key={candidate.uid}
                  className="rounded-2xl bg-white border border-amber-300/90 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold text-slate-900">
                          {candidate.dealerName}
                        </h3>
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200">
                          {candidate.dealerId}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                          <MapPin className="w-3.5 h-3.5 text-blue-600" />
                          {candidate.city}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-600 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-800">{candidate.email}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                          {candidate.deviceModel}
                        </span>
                      </div>
                    </div>

                    <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-amber-600 text-white shrink-0">
                      Önceki Silinmiş Kayıt
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onRestoreOrphaned(candidate)}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Tekrar Aktif Et
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void onSendPasswordResetEmail(candidate.email, candidate.dealerName)
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Şifre Sıfırla
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
