import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, Trash2 } from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import {
  CASH_CATEGORIES,
  PAYMENT_METHODS,
  computeCashSummary,
  formatTRY,
  validateCashEntryInput,
} from '../../utils/shopLogic';
import type {
  CashCategory,
  CashEntry,
  CashType,
  PaymentMethod,
} from '../../types/shop';

interface KasaViewProps {
  entries: CashEntry[];
  onAddEntry: (input: {
    type: CashType;
    category: CashCategory;
    description: string;
    amount: number;
    paymentMethod: PaymentMethod;
  }) => Promise<unknown>;
  onDeleteEntry: (id: string) => Promise<void>;
}

export const KasaView: React.FC<KasaViewProps> = ({
  entries,
  onAddEntry,
  onDeleteEntry,
}) => {
  const [typeFilter, setTypeFilter] = useState<'Tümü' | CashType>('Tümü');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [type, setType] = useState<CashType>('Gelir');
  const [category, setCategory] = useState<CashCategory>('Teknik Servis');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Nakit');
  const [formError, setFormError] = useState<string | null>(null);

  const summary = useMemo(() => computeCashSummary(entries), [entries]);

  const filtered = useMemo(() => {
    if (typeFilter === 'Tümü') return entries;
    return entries.filter((e) => e.type === typeFilter);
  }, [entries, typeFilter]);

  const openModal = (initialType: CashType) => {
    setType(initialType);
    setCategory(initialType === 'Gelir' ? 'Teknik Servis' : 'Toptancı / Parça');
    setDescription('');
    setAmount('');
    setPaymentMethod('Nakit');
    setFormError(null);
    setIsAddOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCashEntryInput({
      type,
      description,
      amount: Number(amount),
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Lütfen geçerli bir tutar ve açıklama girin.');
      return;
    }
    await onAddEntry({
      type,
      category,
      description,
      amount: Number(amount),
      paymentMethod,
    });
    setIsAddOpen(false);
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-14">
      {/* Main Balance Summary */}
      <section aria-label="Kasa Özeti" className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-300">Net Kasa Bakiyesi</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold tabular-nums">
            {formatTRY(summary.netBalance)}
          </div>
          <div className="mt-2.5 text-[11px] text-slate-300 flex flex-wrap gap-x-2.5 gap-y-1 tabular-nums">
            <span>Nakit: {formatTRY(summary.nakitNet)}</span>
            <span aria-hidden="true">·</span>
            <span>POS: {formatTRY(summary.kartNet)}</span>
            <span aria-hidden="true">·</span>
            <span>Havale: {formatTRY(summary.havaleNet)}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Toplam Gelir</div>
          <div className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
            +{formatTRY(summary.totalIncome)}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Toplam Gider</div>
          <div className="mt-1.5 text-2xl font-extrabold text-red-600 tabular-nums">
            -{formatTRY(summary.totalExpense)}
          </div>
        </div>
      </section>

      {/* Action Buttons & Filter */}
      <section className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Kasa hareket filtresi" className="flex items-center gap-1.5">
          {(['Tümü', 'Gelir', 'Gider'] as const).map((t) => {
            const active = typeFilter === t;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeFilter(t)}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openModal('Gelir')}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-800 active:scale-[0.98] transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Gelir Ekle
          </button>
          <button
            type="button"
            onClick={() => openModal('Gider')}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-white border border-red-200 text-red-700 text-xs sm:text-sm font-semibold hover:bg-red-50 active:scale-[0.98] transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Gider Ekle
          </button>
        </div>
      </section>

      {/* Ledger List */}
      <section aria-label="Kasa Hareketleri" className="mt-4 rounded-2xl bg-white border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">Kasa hareketi bulunmuyor</p>
            <p className="mt-1 text-xs text-slate-500">
              Gelir veya gider ekleyerek günlük kasa takibinizi oluşturabilirsiniz.
            </p>
          </div>
        ) : (
          filtered.map((entry) => {
            const isIncome = entry.type === 'Gelir';
            const isDeleting = confirmDeleteId === entry.id;
            return (
              <div
                key={entry.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isIncome
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {isIncome ? (
                      <ArrowDownLeft className="w-5 h-5" />
                    ) : (
                      <ArrowUpRight className="w-5 h-5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {entry.description}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                      <span>{entry.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.paymentMethod}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-sm sm:text-base font-extrabold tabular-nums ${
                      isIncome ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {isIncome ? '+' : '-'}
                    {formatTRY(entry.amount)}
                  </span>

                  {isDeleting ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteEntry(entry.id);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                      >
                        Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(entry.id)}
                      aria-label={`${entry.description} kasa kaydını sil`}
                      className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      <ModalSheet
        open={isAddOpen}
        title={type === 'Gelir' ? 'Kasaya Gelir Ekle' : 'Kasadan Gider Ekle'}
        onClose={() => setIsAddOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {formError && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(['Gelir', 'Gider'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={`min-h-[42px] rounded-xl text-sm font-semibold border transition ${
                  type === t
                    ? t === 'Gelir'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-red-600 text-white border-red-600'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="csh-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori
              </label>
              <select
                id="csh-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as CashCategory)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {CASH_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="csh-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                Tutar (₺) *
              </label>
              <input
                id="csh-amount"
                type="number"
                min="1"
                step="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="csh-desc" className="block text-xs font-semibold text-slate-700 mb-1">
              Açıklama *
            </label>
            <input
              id="csh-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Örn. Ekran tamiri ödemesi veya toptancı parça alımı"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">Ödeme Yöntemi</span>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPaymentMethod(pm)}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold border transition ${
                    paymentMethod === pm
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {pm}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold"
            >
              İptal
            </button>
            <button
              type="submit"
              className={`min-h-[44px] px-5 rounded-xl text-white text-sm font-semibold ${
                type === 'Gelir'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              Kaydet
            </button>
          </div>
        </form>
      </ModalSheet>
    </main>
  );
};
