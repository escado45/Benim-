import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckSquare,
  Monitor,
  Search,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Square,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  filterCentralDevices,
  formatRelativeActivityTr,
  isTimestampOnline,
  type CentralDeviceFilterMode,
  type CentralDeviceRecord,
} from '../../../utils/dealerDirectory';

interface AdminConnectedDevicesTabProps {
  devices: CentralDeviceRecord[];
  currentDeviceDocId: string;
  nowMs: number;
  isBusy: boolean;
  onToggleDeviceStatus: (device: CentralDeviceRecord) => Promise<void>;
  onDeleteDevice: (device: CentralDeviceRecord) => Promise<void>;
  onBulkDeleteDevices: (devices: CentralDeviceRecord[]) => Promise<void>;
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

function getPlatformLabel(platform: CentralDeviceRecord['platform']): string {
  if (platform === 'android-apk') return 'Android APK';
  if (platform === 'web-mobile') return 'Mobil Web';
  return 'Masaüstü Web';
}

export const AdminConnectedDevicesTab: React.FC<AdminConnectedDevicesTabProps> = ({
  devices,
  currentDeviceDocId,
  nowMs,
  isBusy,
  onToggleDeviceStatus,
  onDeleteDevice,
  onBulkDeleteDevices,
}) => {
  const [deviceSearch, setDeviceSearch] = useState('');
  const [filterMode, setFilterMode] = useState<CentralDeviceFilterMode>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteDeviceId, setConfirmDeleteDeviceId] = useState<string | null>(null);
  const [confirmBulkSelected, setConfirmBulkSelected] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  const stats = useMemo(() => {
    let online = 0;
    let adminCount = 0;
    let dealerCount = 0;
    for (const dev of devices) {
      if (dev.status !== 'revoked' && isTimestampOnline(dev.lastActiveAt, nowMs)) {
        online += 1;
      }
      if (dev.role === 'admin') adminCount += 1;
      else dealerCount += 1;
    }
    return { total: devices.length, online, adminCount, dealerCount };
  }, [devices, nowMs]);

  const filteredDevices = useMemo(
    () =>
      filterCentralDevices(devices, {
        search: deviceSearch,
        mode: filterMode,
        nowMs,
      }),
    [deviceSearch, devices, filterMode, nowMs]
  );

  const activeSelectedIdSet = useMemo(() => {
    const existing = new Set(devices.map((d) => d.deviceId));
    return new Set(selectedIds.filter((id) => existing.has(id)));
  }, [devices, selectedIds]);

  const selectedDevices = useMemo(
    () => devices.filter((d) => activeSelectedIdSet.has(d.deviceId)),
    [activeSelectedIdSet, devices]
  );

  const allFilteredSelected =
    filteredDevices.length > 0 &&
    filteredDevices.every((d) => activeSelectedIdSet.has(d.deviceId));

  const otherThanCurrentDevices = useMemo(
    () => devices.filter((d) => d.deviceId !== currentDeviceDocId),
    [currentDeviceDocId, devices]
  );

  const toggleSelectOne = (deviceId: string) => {
    setSelectedIds((prev) =>
      prev.includes(deviceId) ? prev.filter((id) => id !== deviceId) : [...prev, deviceId]
    );
    setConfirmBulkSelected(false);
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredDevices.map((d) => d.deviceId));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set(activeSelectedIdSet);
      for (const dev of filteredDevices) {
        merged.add(dev.deviceId);
      }
      setSelectedIds(Array.from(merged));
    }
    setConfirmBulkSelected(false);
  };

  const handleConfirmSingleDelete = async (dev: CentralDeviceRecord) => {
    await onDeleteDevice(dev);
    setConfirmDeleteDeviceId(null);
    setSelectedIds((prev) => prev.filter((id) => id !== dev.deviceId));
  };

  const handleConfirmBulkSelectedDelete = async () => {
    if (selectedDevices.length === 0) return;
    await onBulkDeleteDevices(selectedDevices);
    setSelectedIds([]);
    setConfirmBulkSelected(false);
  };

  const handleConfirmWipeDevices = async (targets: CentralDeviceRecord[]) => {
    if (targets.length === 0) return;
    await onBulkDeleteDevices(targets);
    setSelectedIds([]);
    setConfirmDeleteAll(false);
  };

  return (
    <section aria-label="Sisteme Bağlı Cihazlar" className="space-y-4">
      {/* Live Device Telemetry KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">Toplam Bağlı Cihaz</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-emerald-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
            İnternete Bağlı
          </div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {stats.online}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-blue-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-blue-700">Bayi Cihazları</div>
          <div className="mt-1 text-2xl font-extrabold text-blue-700 tabular-nums">
            {stats.dealerCount}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5">
          <div className="text-[11px] font-semibold text-slate-600">Yönetici Cihazları</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
            {stats.adminCount}
          </div>
        </div>
      </div>

      {/* Search + Filter + Full Complete-Delete Controls */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={deviceSearch}
              onChange={(e) => setDeviceSearch(e.target.value)}
              placeholder="Cihaz modeli, bayi adı, bayi kodu, kimlik kodu, şehir veya e-posta ara..."
              aria-label="Bağlı cihazlarda ara"
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as CentralDeviceFilterMode)}
            aria-label="Cihaz durumuna göre filtrele"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="all">Tüm Cihazlar ({devices.length})</option>
            <option value="online">İnternete Bağlı / Çevrimiçi ({stats.online})</option>
            <option value="offline">Çevrimdışı ({devices.length - stats.online})</option>
            <option value="admin">Yönetici Hesabı Cihazları ({stats.adminCount})</option>
            <option value="dealer">Bayi Cihazları ({stats.dealerCount})</option>
            <option value="revoked">Erişimi İptal Edilenler</option>
          </select>
        </div>

        {/* Super Admin Complete / Bulk Device Wipe Controls */}
        {devices.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                disabled={filteredDevices.length === 0}
                className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {allFilteredSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-blue-700" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-500" />
                )}
                {allFilteredSelected ? 'Seçimi Kaldır' : 'Listedekilerin Tümünü Seç'}
              </button>

              {selectedDevices.length > 0 &&
                (confirmBulkSelected ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleConfirmBulkSelectedDelete()}
                      className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                    >
                      Eminim, {selectedDevices.length} Cihazı Komple Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkSelected(false)}
                      className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold"
                    >
                      Vazgeç
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setConfirmBulkSelected(true);
                      setConfirmDeleteAll(false);
                    }}
                    className="min-h-[36px] px-3.5 rounded-xl bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Seçilenleri Komple Sil ({selectedDevices.length})
                  </button>
                ))}
            </div>

            {!confirmDeleteAll && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setConfirmDeleteAll(true);
                  setConfirmBulkSelected(false);
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white hover:bg-red-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Tüm Bağlı Cihazları Komple Sil
              </button>
            )}
          </div>
        )}

        {/* Inline Two-Step Confirmation Panel for Complete Wipe */}
        {confirmDeleteAll && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-300 p-3.5 space-y-2.5"
          >
            <div className="flex items-start gap-2.5 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">
                  Bağlı Cihaz Kayıtlarını Komple Silme Onayı
                </div>
                <p className="mt-0.5 text-red-800">
                  Yönetici ve bayi cihaz kayıtları merkezi listeden kalıcı olarak silinir. Bayi
                  hesapları ve dükkan verileri korunur; cihazlar ancak yeniden giriş yapıldığında
                  tekrar listeye eklenir.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleConfirmWipeDevices(devices)}
                className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
              >
                Tümünü Komple Sil ({devices.length} Cihaz)
              </button>
              {otherThanCurrentDevices.length > 0 &&
                otherThanCurrentDevices.length < devices.length && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleConfirmWipeDevices(otherThanCurrentDevices)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                  >
                    Bu Cihaz Hariç Tümünü Sil ({otherThanCurrentDevices.length})
                  </button>
                )}
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(false)}
                className="min-h-[36px] px-3 rounded-xl bg-white border border-red-200 text-slate-700 text-xs font-semibold"
              >
                Vazgeç
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Connected Devices List */}
      {filteredDevices.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
          <Smartphone className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">Kayıtlı cihaz bulunamadı</div>
          <p className="text-xs text-slate-500">
            Yönetici veya bayiler bir telefondan giriş yaptığında cihaz modeli, internet bağlantı
            durumu ve bayi bilgisi burada otomatik listelenir.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredDevices.map((dev) => {
            const isRevoked = dev.status === 'revoked';
            const isOnline = !isRevoked && isTimestampOnline(dev.lastActiveAt, nowMs);
            const isCurrentDevice = dev.deviceId === currentDeviceDocId;
            const isSelected = activeSelectedIdSet.has(dev.deviceId);
            const relativeSeen = formatRelativeActivityTr(dev.lastActiveAt, nowMs);

            return (
              <article
                key={dev.deviceId}
                className={`rounded-2xl bg-white border p-4 space-y-3 transition ${
                  isSelected
                    ? 'border-blue-500 ring-2 ring-blue-500/15'
                    : isRevoked
                      ? 'border-red-300 bg-red-50/20'
                      : isOnline
                        ? 'border-emerald-200/90'
                        : 'border-slate-200/90'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="flex items-start gap-3 min-w-0">
                    <label className="mt-1 flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(dev.deviceId)}
                        aria-label={`${dev.deviceModel} (${dev.identityCode}) cihazını seç`}
                        className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                    </label>

                    <div
                      className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isRevoked
                          ? 'bg-red-100 text-red-700'
                          : dev.role === 'admin'
                            ? 'bg-blue-950 text-emerald-400'
                            : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {dev.platform === 'web-desktop' ? (
                        <Monitor className="w-5 h-5" />
                      ) : (
                        <Smartphone className="w-5 h-5" />
                      )}
                      <span
                        title={isOnline ? 'İnternete Bağlı' : 'Çevrimdışı'}
                        className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-white ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-extrabold text-slate-900">
                          {dev.deviceModel}
                        </h3>
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {dev.identityCode}
                        </span>
                        {dev.role === 'admin' && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-blue-950 text-white inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 text-emerald-400" />
                            Yönetici Cihazı
                          </span>
                        )}
                        {isCurrentDevice && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 border border-blue-200">
                            Bu Cihaz
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-blue-700">
                          {getPlatformLabel(dev.platform)} · v{dev.appVersion}
                        </span>
                      </div>

                      <div className="mt-0.5 text-xs text-slate-600">
                        <strong>{dev.dealerName}</strong>
                        {dev.dealerId ? ` (${dev.dealerId})` : ''} · {dev.city} · {dev.email}
                      </div>

                      <div className="mt-0.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                        <span>{dev.osVersion}</span>
                        <span>·</span>
                        <span className={isOnline ? 'font-bold text-emerald-700' : 'text-slate-500'}>
                          {relativeSeen}
                        </span>
                        <span>·</span>
                        <span className="font-mono text-slate-400">
                          {formatDateTime(dev.lastActiveAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Live Internet Connection + Access Status Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5 ${
                        isOnline
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {isOnline ? (
                        <>
                          <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                          İnternete Bağlı
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3.5 h-3.5 text-slate-400" />
                          Çevrimdışı
                        </>
                      )}
                    </span>

                    <span
                      className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${
                        isRevoked ? 'bg-red-600 text-white' : 'bg-emerald-700 text-white'
                      }`}
                    >
                      {isRevoked ? 'Erişim İptal Edildi' : 'Yetkili Cihaz'}
                    </span>
                  </div>
                </div>

                {/* Actions for BOTH Dealer AND Admin Devices (Full Complete-Delete Authority) */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  {dev.role !== 'admin' ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onToggleDeviceStatus(dev)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                        isRevoked
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                          : 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100'
                      }`}
                    >
                      {isRevoked ? (
                        <>
                          <ShieldOff className="w-3.5 h-3.5" />
                          Erişimi Yeniden Aç
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5" />
                          Cihaz Erişimini İptal Et
                        </>
                      )}
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-500">
                      Yönetici hesabında kayıtlı cihaz — dilediğiniz zaman komple silebilirsiniz.
                    </span>
                  )}

                  {confirmDeleteDeviceId === dev.deviceId ? (
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmSingleDelete(dev)}
                        className="min-h-[34px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                      >
                        Eminim, Komple Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDeviceId(null)}
                        className="min-h-[34px] px-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteDeviceId(dev.deviceId)}
                      aria-label={`${dev.deviceModel} (${dev.identityCode}) cihazını komple sil`}
                      className="min-h-[36px] px-3 rounded-xl bg-red-50 text-red-700 border border-red-200 hover:bg-red-600 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 ml-auto transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Komple Sil
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
