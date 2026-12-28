import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  Headphones,
  Loader2,
  MapPin,
  Smartphone,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { fetchDealerShopRecords } from '../../../services/firebaseDealerService';
import type { CentralDealerProfile } from '../../../utils/dealerDirectory';
import type { ShopDataState } from '../../../types/shop';

interface DealerRecordsModalProps {
  dealer: CentralDealerProfile | null;
  onClose: () => void;
}

type RecordTab = 'repairs' | 'accessories' | 'devices' | 'credits' | 'cashEntries';

function formatCurrency(val: number): string {
  return `${Math.round(val || 0).toLocaleString('tr-TR')} ₺`;
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DealerRecordsModal: React.FC<DealerRecordsModalProps> = ({ dealer, onClose }) => {
  const [data, setData] = useState<ShopDataState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<RecordTab>('repairs');

  useEffect(() => {
    if (!dealer) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    setTab('repairs');

    fetchDealerShopRecords(dealer.uid)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Bayi kayıtları Firestore üzerinden okunamadı. Bağlantınızı kontrol edin.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dealer]);

  if (!dealer) return null;

  const handleExportDealerJson = () => {
    if (!data) return;
    const payload = {
      app: 'Cadde GSM Android Servis',
      version: 1,
      boundEmail: dealer.email,
      dealerId: dealer.dealerId,
      dealerName: dealer.dealerName,
      city: dealer.city,
      exportedAt: new Date().toISOString(),
      data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadde-gsm-${dealer.dealerId.toLowerCase()}-yedek.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const tabs: { key: RecordTab; label: string; count: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'repairs', label: 'Teknik Servis', count: data?.repairs.length ?? 0, icon: Wrench },
    { key: 'accessories', label: 'Aksesuar', count: data?.accessories.length ?? 0, icon: Headphones },
    { key: 'devices', label: 'Cihazlar', count: data?.devices.length ?? 0, icon: Smartphone },
    { key: 'credits', label: 'Veresiye', count: data?.credits.length ?? 0, icon: BookOpen },
    { key: 'cashEntries', label: 'Kasa', count: data?.cashEntries.length ?? 0, icon: Wallet },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`${dealer.dealerName} Kayıtları`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88dvh] rounded-3xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-slate-900 truncate">
                {dealer.dealerName}
              </h2>
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800">
                {dealer.dealerId}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                {dealer.city}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {dealer.email} · @{dealer.username}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {data && (
              <button
                type="button"
                onClick={handleExportDealerJson}
                className="min-h-[36px] px-3 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Bayi Yedeği İndir
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Kayıt penceresini kapat"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-200/70 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition ${
                  active
                    ? 'bg-blue-950 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                <span className="tabular-nums opacity-80">({t.count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
              Bayinin bulut kayıtları getiriliyor...
            </div>
          ) : error ? (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-700">
              {error}
            </div>
          ) : !data ? null : (
            <>
              {tab === 'repairs' &&
                (data.repairs.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">Teknik servis kaydı yok.</p>
                ) : (
                  data.repairs.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">
                          {r.customerName || 'İsimsiz Müşteri'}{' '}
                          {r.phone ? <span className="text-slate-500 font-normal">· {r.phone}</span> : null}
                        </div>
                        <div className="text-slate-600 mt-0.5">{r.issue || 'Açıklama yok'}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {formatDate(r.createdAt)} · {r.warrantyMonths === 0 ? 'Garantisiz' : `${r.warrantyMonths} Ay Garanti`}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-extrabold text-slate-900 tabular-nums">
                          {formatCurrency(r.estimatedPrice)}
                        </div>
                        <span className="inline-block mt-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-800">
                          {r.status}
                        </span>
                      </div>
                    </div>
                  ))
                ))}

              {tab === 'accessories' &&
                (data.accessories.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">Aksesuar kaydı yok.</p>
                ) : (
                  data.accessories.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{a.name}</div>
                        <div className="text-slate-500">{a.category} · Stok: {a.stock}</div>
                      </div>
                      <div className="font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatCurrency(a.salePrice)}
                      </div>
                    </div>
                  ))
                ))}

              {tab === 'devices' &&
                (data.devices.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">Cihaz kaydı yok.</p>
                ) : (
                  data.devices.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{d.brandModel}</div>
                        <div className="text-slate-500">
                          {d.condition} · {d.status} {d.imei ? `· IMEI: ${d.imei}` : ''}
                        </div>
                      </div>
                      <div className="font-extrabold text-slate-900 tabular-nums shrink-0">
                        {formatCurrency(d.sellPrice)}
                      </div>
                    </div>
                  ))
                ))}

              {tab === 'credits' &&
                (data.credits.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">Veresiye kaydı yok.</p>
                ) : (
                  data.credits.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{c.customerName}</div>
                        <div className="text-slate-500 truncate">{c.description}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-extrabold text-amber-800 tabular-nums">
                          Kalan: {formatCurrency(Math.max(0, c.totalAmount - c.paidAmount))}
                        </div>
                        <div className="text-[11px] text-slate-500">{c.status}</div>
                      </div>
                    </div>
                  ))
                ))}

              {tab === 'cashEntries' &&
                (data.cashEntries.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">Kasa kaydı yok.</p>
                ) : (
                  data.cashEntries.map((e) => (
                    <div
                      key={e.id}
                      className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{e.description}</div>
                        <div className="text-slate-500">
                          {e.category} · {e.paymentMethod} · {formatDate(e.createdAt)}
                        </div>
                      </div>
                      <div
                        className={`font-extrabold tabular-nums shrink-0 ${
                          e.type === 'Gelir' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {e.type === 'Gelir' ? '+' : '-'}
                        {formatCurrency(e.amount)}
                      </div>
                    </div>
                  ))
                ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
