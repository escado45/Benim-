import React, { useMemo, useState } from 'react';
import { CheckCircle2, Plus, Search, Share2, Trash2 } from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import {
  DEVICE_CONDITIONS,
  PAYMENT_METHODS,
  computeDeviceSummary,
  formatTRY,
  validateDeviceInput,
} from '../../utils/shopLogic';
import type {
  DeviceCondition,
  DeviceItem,
  DeviceStatus,
  PaymentMethod,
} from '../../types/shop';

interface CihazlarViewProps {
  devices: DeviceItem[];
  onAddDevice: (input: {
    brandModel: string;
    specs: string;
    condition: DeviceCondition;
    imei: string;
    buyPrice: number;
    sellPrice: number;
  }) => Promise<unknown>;
  onUpdateStatus: (
    item: DeviceItem,
    nextStatus: DeviceStatus,
    options?: { recordSaleToCash?: boolean; paymentMethod?: PaymentMethod }
  ) => Promise<void>;
  onShareToPool: (item: DeviceItem) => Promise<void>;
  onDeleteDevice: (id: string) => Promise<void>;
}

const STATUS_COLOR: Record<DeviceStatus, string> = {
  Stokta: 'text-emerald-700',
  Rezerve: 'text-amber-700',
  Satıldı: 'text-slate-500',
};

export const CihazlarView: React.FC<CihazlarViewProps> = ({
  devices,
  onAddDevice,
  onUpdateStatus,
  onShareToPool,
  onDeleteDevice,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | DeviceStatus>('Tümü');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [sellTarget, setSellTarget] = useState<DeviceItem | null>(null);
  const [sellPayment, setSellPayment] = useState<PaymentMethod>('Nakit');
  const [sellRecordCash, setSellRecordCash] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [brandModel, setBrandModel] = useState('');
  const [specs, setSpecs] = useState('');
  const [condition, setCondition] = useState<DeviceCondition>('İkinci El');
  const [imei, setImei] = useState('');
  const [buyPrice, setBuyPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const summary = useMemo(() => computeDeviceSummary(devices), [devices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter !== 'Tümü' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.brandModel.toLowerCase().includes(q) ||
        d.specs.toLowerCase().includes(q) ||
        d.imei.toLowerCase().includes(q)
      );
    });
  }, [devices, search, statusFilter]);

  const resetForm = () => {
    setBrandModel('');
    setSpecs('');
    setCondition('İkinci El');
    setImei('');
    setBuyPrice('');
    setSellPrice('');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateDeviceInput({
      brandModel,
      specs,
      imei,
      buyPrice: Number(buyPrice),
      sellPrice: Number(sellPrice),
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Lütfen cihaz bilgilerini kontrol edin.');
      return;
    }
    await onAddDevice({
      brandModel,
      specs,
      condition,
      imei,
      buyPrice: Number(buyPrice),
      sellPrice: Number(sellPrice),
    });
    resetForm();
    setIsAddOpen(false);
  };

  const confirmSale = async () => {
    if (!sellTarget) return;
    await onUpdateStatus(sellTarget, 'Satıldı', {
      recordSaleToCash: sellRecordCash,
      paymentMethod: sellPayment,
    });
    setSellTarget(null);
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-14">
      <section aria-label="Cihaz Özeti" className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Stokta</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-emerald-700 tabular-nums">
            {summary.inStockCount}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Rezerve</div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-amber-700 tabular-nums">
            {summary.reservedCount}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Envanter Değeri</div>
          <div className="mt-1.5 text-lg sm:text-2xl font-extrabold text-indigo-700 tabular-nums truncate">
            {formatTRY(summary.stockPotentialRevenue)}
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
            placeholder="Model, özellik veya IMEI ara..."
            aria-label="Cihaz ara"
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setIsAddOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800 active:scale-[0.98] transition whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Yeni Cihaz Ekle
        </button>
      </section>

      <div role="tablist" aria-label="Cihaz durumu" className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
        {(['Tümü', 'Stokta', 'Rezerve', 'Satıldı'] as const).map((st) => {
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

      <section aria-label="Cihaz Listesi" className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {filtered.length === 0 ? (
          <div className="col-span-full rounded-2xl bg-white border border-slate-200 p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">Cihaz bulunamadı</p>
            <p className="mt-1 text-xs text-slate-500">
              Mağaza stoğunuzdaki sıfır, ikinci el veya yurt dışı cihazları buradan takip edin.
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const profit = item.sellPrice - item.buyPrice;
            const isDeleting = confirmDeleteId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-2xl bg-white border border-slate-200/80 p-4 flex flex-col justify-between gap-3.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-[15.5px] font-bold text-slate-900 truncate">
                        {item.brandModel}
                      </h2>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {item.condition}
                        {item.specs ? ` · ${item.specs}` : ''}
                      </div>
                    </div>
                    <span className={`text-xs font-bold whitespace-nowrap shrink-0 ${STATUS_COLOR[item.status]}`}>
                      {item.status}
                    </span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 tabular-nums">
                    <span>
                      Satış: <strong className="text-slate-900 text-sm">{formatTRY(item.sellPrice)}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Alış: {formatTRY(item.buyPrice)}</span>
                    <span aria-hidden="true">·</span>
                    <span className={profit >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                      Kâr: {formatTRY(profit)}
                    </span>
                  </div>
                  {item.imei && (
                    <div className="mt-1 text-xs font-mono text-slate-400 tabular-nums">
                      IMEI: {item.imei}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {item.status !== 'Satıldı' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateStatus(
                              item,
                              item.status === 'Stokta' ? 'Rezerve' : 'Stokta'
                            )
                          }
                          className="min-h-[38px] px-3 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 transition-colors"
                        >
                          {item.status === 'Stokta' ? 'Rezerve Et' : 'Stoka Al'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onShareToPool(item)}
                          className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          Havuza Aktar
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {isDeleting ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteDevice(item.id);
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
                        {item.status !== 'Satıldı' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSellTarget(item);
                              setSellPayment('Nakit');
                              setSellRecordCash(true);
                            }}
                            className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-indigo-700 text-white text-xs font-semibold hover:bg-indigo-800 transition-colors"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Satıldı
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`${item.brandModel} cihazını sil`}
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

      <ModalSheet open={isAddOpen} title="Yeni Cihaz Kaydı" onClose={() => setIsAddOpen(false)}>
        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {formError && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="dev-model" className="block text-xs font-semibold text-slate-700 mb-1">
              Marka ve Model *
            </label>
            <input
              id="dev-model"
              type="text"
              value={brandModel}
              onChange={(e) => setBrandModel(e.target.value)}
              placeholder="Örn. iPhone 15 Pro 256 GB"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="dev-cond" className="block text-xs font-semibold text-slate-700 mb-1">
                Cihaz Durumu
              </label>
              <select
                id="dev-cond"
                value={condition}
                onChange={(e) => setCondition(e.target.value as DeviceCondition)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {DEVICE_CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dev-imei" className="block text-xs font-semibold text-slate-700 mb-1">
                IMEI
              </label>
              <input
                id="dev-imei"
                type="text"
                value={imei}
                onChange={(e) => setImei(e.target.value)}
                placeholder="15 haneli IMEI"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dev-specs" className="block text-xs font-semibold text-slate-700 mb-1">
              Renk / Depolama / Pil / Kutu Bilgisi
            </label>
            <input
              id="dev-specs"
              type="text"
              value={specs}
              onChange={(e) => setSpecs(e.target.value)}
              placeholder="Örn. 256 GB · Siyah · Pil %92 · Kutulu"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="dev-buy" className="block text-xs font-semibold text-slate-700 mb-1">
                Alış Fiyatı (₺) *
              </label>
              <input
                id="dev-buy"
                type="number"
                min="0"
                step="1"
                value={buyPrice}
                onChange={(e) => setBuyPrice(e.target.value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="dev-sell" className="block text-xs font-semibold text-slate-700 mb-1">
                Satış Fiyatı (₺) *
              </label>
              <input
                id="dev-sell"
                type="number"
                min="0"
                step="1"
                value={sellPrice}
                onChange={(e) => setSellPrice(e.target.value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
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
              className="min-h-[44px] px-5 rounded-xl bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800"
            >
              Cihazı Kaydet
            </button>
          </div>
        </form>
      </ModalSheet>

      <ModalSheet open={Boolean(sellTarget)} title="Cihaz Satış Onayı" onClose={() => setSellTarget(null)}>
        {sellTarget && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-50 p-4 text-sm">
              <div className="font-bold text-slate-900">{sellTarget.brandModel}</div>
              <div className="text-xs text-slate-600 mt-0.5">{sellTarget.specs}</div>
              <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600">Satış Tutarı</span>
                <span className="text-base font-extrabold text-indigo-700 tabular-nums">
                  {formatTRY(sellTarget.sellPrice)}
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sellRecordCash}
                onChange={(e) => setSellRecordCash(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-indigo-700"
              />
              Satış tutarını Kasaya gelir olarak işle
            </label>

            {sellRecordCash && (
              <div className="grid grid-cols-3 gap-2">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setSellPayment(pm)}
                    className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold border transition ${
                      sellPayment === pm
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSellTarget(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void confirmSale()}
                className="min-h-[44px] px-5 rounded-xl bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800"
              >
                Satışı Onayla
              </button>
            </div>
          </div>
        )}
      </ModalSheet>
    </main>
  );
};
