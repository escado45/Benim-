import React, { useMemo, useState } from 'react';
import { Banknote, Plus, Search, Trash2 } from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import {
  PAYMENT_METHODS,
  computeCreditSummary,
  formatTRY,
  getCreditRemaining,
  validateCreditInput,
} from '../../utils/shopLogic';
import type { CreditRecord, CreditStatus, PaymentMethod } from '../../types/shop';

interface VeresiyeViewProps {
  credits: CreditRecord[];
  onAddCredit: (input: {
    customerName: string;
    phone: string;
    description: string;
    totalAmount: number;
    paidAmount: number;
    dueDate: string;
  }) => Promise<unknown>;
  onCollectPayment: (
    record: CreditRecord,
    amount: number,
    paymentMethod: PaymentMethod
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteCredit: (id: string) => Promise<void>;
}

const CREDIT_STATUS_COLOR: Record<CreditStatus, string> = {
  Açık: 'text-amber-700',
  Kısmi: 'text-blue-700',
  Kapandı: 'text-emerald-700',
};

export const VeresiyeView: React.FC<VeresiyeViewProps> = ({
  credits,
  onAddCredit,
  onCollectPayment,
  onDeleteCredit,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | CreditStatus>('Tümü');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [collectTarget, setCollectTarget] = useState<CreditRecord | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<PaymentMethod>('Nakit');
  const [collectError, setCollectError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [dueDate, setDueDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const summary = useMemo(() => computeCreditSummary(credits), [credits]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return credits.filter((c) => {
      if (statusFilter !== 'Tümü' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    });
  }, [credits, search, statusFilter]);

  const resetForm = () => {
    setCustomerName('');
    setPhone('');
    setDescription('');
    setTotalAmount('');
    setPaidAmount('0');
    setDueDate('');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCreditInput({
      customerName,
      phone,
      description,
      totalAmount: Number(totalAmount),
      paidAmount: Number(paidAmount || '0'),
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Lütfen veresiye bilgilerini kontrol edin.');
      return;
    }
    await onAddCredit({
      customerName,
      phone,
      description,
      totalAmount: Number(totalAmount),
      paidAmount: Number(paidAmount || '0'),
      dueDate,
    });
    resetForm();
    setIsAddOpen(false);
  };

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    const res = await onCollectPayment(collectTarget, Number(collectAmount), collectMethod);
    if (!res.ok) {
      setCollectError(res.error ?? 'Tahsilat işlenemedi.');
      return;
    }
    setCollectTarget(null);
    setCollectError(null);
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-14">
      <section aria-label="Veresiye Özeti" className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Açık Hesap</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">
            {summary.openCount} kişi
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Toplam Alacak</div>
          <div className="mt-1.5 text-lg sm:text-2xl font-extrabold text-amber-700 tabular-nums truncate">
            {formatTRY(summary.totalReceivable)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Tahsil Edilen</div>
          <div className="mt-1.5 text-lg sm:text-2xl font-extrabold text-emerald-700 tabular-nums truncate">
            {formatTRY(summary.totalCollected)}
          </div>
        </div>
      </section>

      <section className="mt-5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Müşteri adı, telefon veya açıklama ara..."
            aria-label="Veresiye kayıtlarında ara"
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-600/20 focus:border-amber-600"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setIsAddOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-700 text-white text-sm font-semibold hover:bg-amber-800 active:scale-[0.98] transition whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Yeni Veresiye
        </button>
      </section>

      <div role="tablist" aria-label="Veresiye durumu" className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
        {(['Tümü', 'Açık', 'Kısmi', 'Kapandı'] as const).map((st) => {
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(st)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {st}
            </button>
          );
        })}
      </div>

      <section aria-label="Veresiye Listesi" className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {filtered.length === 0 ? (
          <div className="col-span-full rounded-2xl bg-white border border-slate-200 p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">Veresiye kaydı bulunamadı</p>
            <p className="mt-1 text-xs text-slate-500">
              Müşteri alacaklarını ve kısmi tahsilatları buradan takip edebilirsiniz.
            </p>
          </div>
        ) : (
          filtered.map((record) => {
            const remaining = getCreditRemaining(record);
            const isDeleting = confirmDeleteId === record.id;
            return (
              <article
                key={record.id}
                className="rounded-2xl bg-white border border-slate-200/80 p-4 flex flex-col justify-between gap-3.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-[15.5px] font-bold text-slate-900 truncate">
                        {record.customerName}
                      </h2>
                      <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                        <span className="font-mono tabular-nums">{record.phone}</span>
                        {record.dueDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Vade: {record.dueDate}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className={`text-xs font-bold whitespace-nowrap shrink-0 ${CREDIT_STATUS_COLOR[record.status]}`}>
                      {record.status}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-slate-700">{record.description}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="text-xs text-slate-500 tabular-nums">
                    Toplam <strong className="text-slate-900">{formatTRY(record.totalAmount)}</strong>
                    {' · '}
                    Ödenen <span className="font-semibold text-emerald-700">{formatTRY(record.paidAmount)}</span>
                    {' · '}
                    Kalan{' '}
                    <strong className={remaining > 0 ? 'text-amber-700 text-sm' : 'text-emerald-700'}>
                      {formatTRY(remaining)}
                    </strong>
                  </div>

                  <div className="flex items-center gap-2">
                    {isDeleting ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteCredit(record.id);
                          }}
                          className="min-h-[38px] px-3 rounded-lg bg-red-600 text-white text-xs font-semibold"
                        >
                          Silmeyi Onayla
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[38px] px-2.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                        >
                          Vazgeç
                        </button>
                      </>
                    ) : (
                      <>
                        {record.status !== 'Kapandı' && remaining > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCollectTarget(record);
                              setCollectAmount(String(remaining));
                              setCollectMethod('Nakit');
                              setCollectError(null);
                            }}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 transition-colors whitespace-nowrap"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Tahsilat Al
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(record.id)}
                          aria-label={`${record.customerName} veresiye kaydını sil`}
                          className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Add Veresiye Modal */}
      <ModalSheet open={isAddOpen} title="Yeni Veresiye Kaydı" onClose={() => setIsAddOpen(false)}>
        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {formError && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crd-customer" className="block text-xs font-semibold text-slate-700 mb-1">
                Müşteri Adı *
              </label>
              <input
                id="crd-customer"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Örn. Kemal Aydın"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label htmlFor="crd-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Telefon *
              </label>
              <input
                id="crd-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="crd-desc" className="block text-xs font-semibold text-slate-700 mb-1">
              Açıklama *
            </label>
            <input
              id="crd-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Örn. Ekran tamiri kalan bakiyesi"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="crd-total" className="block text-xs font-semibold text-slate-700 mb-1">
                Toplam Borç (₺) *
              </label>
              <input
                id="crd-total"
                type="number"
                min="1"
                step="1"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="crd-paid" className="block text-xs font-semibold text-slate-700 mb-1">
                Peşin Ödenen (₺)
              </label>
              <input
                id="crd-paid"
                type="number"
                min="0"
                step="1"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="crd-due" className="block text-xs font-semibold text-slate-700 mb-1">
              Ödeme Vadesi
            </label>
            <input
              id="crd-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
            />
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
              className="min-h-[44px] px-5 rounded-xl bg-amber-700 text-white text-sm font-semibold hover:bg-amber-800"
            >
              Veresiye Ekle
            </button>
          </div>
        </form>
      </ModalSheet>

      {/* Collect Payment Modal */}
      <ModalSheet
        open={Boolean(collectTarget)}
        title="Veresiye Tahsilatı Al"
        onClose={() => setCollectTarget(null)}
      >
        {collectTarget && (
          <form onSubmit={handleCollectSubmit} className="space-y-4" noValidate>
            {collectError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {collectError}
              </div>
            )}

            <div className="rounded-2xl bg-slate-50 p-4 text-sm">
              <div className="font-bold text-slate-900">{collectTarget.customerName}</div>
              <div className="text-xs text-slate-600 mt-0.5">{collectTarget.description}</div>
              <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600">Kalan Borç</span>
                <span className="text-base font-extrabold text-amber-700 tabular-nums">
                  {formatTRY(getCreditRemaining(collectTarget))}
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="collect-amt" className="block text-xs font-semibold text-slate-700 mb-1">
                Tahsil Edilen Tutar (₺) *
              </label>
              <input
                id="collect-amt"
                type="number"
                min="1"
                step="1"
                value={collectAmount}
                onChange={(e) => setCollectAmount(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                Ödeme Yöntemi (Kasaya otomatik işlenir)
              </span>
              <div className="grid grid-cols-3 gap-2">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setCollectMethod(pm)}
                    className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold border transition ${
                      collectMethod === pm
                        ? 'bg-emerald-700 text-white border-emerald-700'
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
                onClick={() => setCollectTarget(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800"
              >
                Tahsilatı Onayla
              </button>
            </div>
          </form>
        )}
      </ModalSheet>
    </main>
  );
};
