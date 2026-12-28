import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Edit3,
  Eye,
  KeyRound,
  LogOut,
  MapPin,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Snowflake,
  Trash2,
  Unlock,
  Upload,
  Users,
} from 'lucide-react';
import { AdminPoolPermissionsTab } from './AdminPoolPermissionsTab';
import { DealerRecordsModal } from './DealerRecordsModal';
import { subscribePoolProducts } from '../../../services/poolService';
import type { PoolProduct } from '../../../types/shop';
import { ACTIVE_FIREBASE_PROJECT_ID, mapFirebaseAuthError } from '../../../firebase';
import {
  createCentralDealer,
  deleteCentralDealer,
  deleteCentralDevice,
  sendCentralDealerPasswordReset,
  setCentralDealerStatus,
  setCentralDeviceStatus,
  subscribeCentralAuditLogs,
  subscribeCentralDealers,
  subscribeCentralDevices,
  updateCentralDealer,
} from '../../../services/firebaseDealerService';
import {
  TURKEY_CITIES,
  filterCentralDealers,
  validateCreateDealerInput,
  type CentralAuditLog,
  type CentralDealerProfile,
  type CentralDealerStatus,
  type CentralDeviceRecord,
} from '../../../utils/dealerDirectory';
import type { NetworkStatusSummary } from '../../../types/dealerNetwork';

interface AdminControlViewProps {
  networkStatus: NetworkStatusSummary;
  initialToken?: string | null;
  adminUid: string;
  adminEmail: string;
  lastCloudSyncedAt?: string | null;
  cloudSyncError?: string | null;
  onExportAdminBackup: () => void;
  onImportAdminBackup: (file: File) => Promise<void>;
  onBack: () => void;
  onDataChanged: () => void;
  onSessionExpired?: () => void;
}

type AdminTab = 'dealers' | 'pool-permissions' | 'devices' | 'backup-logs';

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

export const AdminControlView: React.FC<AdminControlViewProps> = ({
  adminUid,
  adminEmail,
  lastCloudSyncedAt,
  cloudSyncError,
  onExportAdminBackup,
  onImportAdminBackup,
  onBack,
  onDataChanged,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('dealers');
  const [dealers, setDealers] = useState<CentralDealerProfile[]>([]);
  const [poolProducts, setPoolProducts] = useState<PoolProduct[]>([]);
  const [devices, setDevices] = useState<CentralDeviceRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<CentralAuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Dealer filters
  const [dealerSearch, setDealerSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | CentralDealerStatus>('all');

  // Add Dealer form
  const [showAddDealer, setShowAddDealer] = useState(false);
  const [newDealerName, setNewDealerName] = useState('');
  const [newDealerCity, setNewDealerCity] = useState('İstanbul');
  const [newDealerEmail, setNewDealerEmail] = useState('');
  const [newDealerUsername, setNewDealerUsername] = useState('');
  const [newDealerPhone, setNewDealerPhone] = useState('');
  const [newDealerTempPass, setNewDealerTempPass] = useState('');

  // Edit Dealer inline drawer
  const [editingDealerUid, setEditingDealerUid] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editUsername, setEditUsername] = useState('');

  // Confirm delete / inspect modal
  const [confirmDeleteDealerUid, setConfirmDeleteDealerUid] = useState<string | null>(null);
  const [inspectDealer, setInspectDealer] = useState<CentralDealerProfile | null>(null);

  // Device filter
  const [deviceSearch, setDeviceSearch] = useState('');
  const [confirmDeleteDeviceId, setConfirmDeleteDeviceId] = useState<string | null>(null);

  const backupInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setIsLoading(true);
    let dealersReady = false;
    const unsubDealers = subscribeCentralDealers(
      (list) => {
        setDealers(list);
        dealersReady = true;
        setIsLoading(false);
      },
      () => {
        setActionError('Bayi listesi Firestore üzerinden alınamadı. Baş yönetici oturumunuzu kontrol edin.');
        setIsLoading(false);
      }
    );

    const unsubDevices = subscribeCentralDevices(
      (list) => setDevices(list),
      () => {
        // Non-blocking
      }
    );

    const unsubLogs = subscribeCentralAuditLogs(
      (list) => setAuditLogs(list),
      () => {
        // Non-blocking
      }
    );

    const unsubPool = subscribePoolProducts(
      { isSuperAdmin: true, currentUid: adminUid },
      (list) => setPoolProducts(list),
      () => {
        // Non-blocking
      }
    );

    const safetyTimer = window.setTimeout(() => {
      if (!dealersReady) setIsLoading(false);
    }, 3500);

    return () => {
      window.clearTimeout(safetyTimer);
      unsubDealers();
      unsubDevices();
      unsubLogs();
      unsubPool();
    };
  }, [adminUid]);

  const flashNotice = (msg: string) => {
    setActionError(null);
    setActionNotice(msg);
    window.setTimeout(() => setActionNotice(null), 4500);
  };

  const dealerStats = useMemo(() => {
    let active = 0;
    let frozen = 0;
    const cities = new Set<string>();
    for (const d of dealers) {
      if (d.status === 'active') active += 1;
      if (d.status === 'frozen') frozen += 1;
      if (d.city) cities.add(d.city);
    }
    return { total: dealers.length, active, frozen, cityCount: cities.size };
  }, [dealers]);

  const pendingPoolCount = useMemo(
    () => poolProducts.filter((p) => p.approvalStatus === 'pending').length,
    [poolProducts]
  );

  const filteredDealers = useMemo(
    () =>
      filterCentralDealers(dealers, {
        city: cityFilter,
        status: statusFilter,
        search: dealerSearch,
      }),
    [cityFilter, dealerSearch, dealers, statusFilter]
  );

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter(
      (d) =>
        d.deviceModel.toLowerCase().includes(q) ||
        d.dealerName.toLowerCase().includes(q) ||
        d.dealerId.toLowerCase().includes(q) ||
        d.email.toLowerCase().includes(q) ||
        d.identityCode.toLowerCase().includes(q) ||
        d.city.toLowerCase().includes(q)
    );
  }, [deviceSearch, devices]);

  const handleCreateDealer = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const check = validateCreateDealerInput({
      dealerName: newDealerName,
      city: newDealerCity,
      email: newDealerEmail,
      username: newDealerUsername,
      phone: newDealerPhone,
      temporaryPassword: newDealerTempPass,
    });
    if (!check.ok) {
      setActionError(check.error);
      return;
    }

    setIsBusy(true);
    try {
      const created = await createCentralDealer(adminUid, adminEmail, check.normalized);
      setNewDealerName('');
      setNewDealerEmail('');
      setNewDealerUsername('');
      setNewDealerPhone('');
      setNewDealerTempPass('');
      setShowAddDealer(false);
      onDataChanged();
      flashNotice(
        `${created.dealerName} (${created.dealerId}) için gerçek Firebase bayi hesabı oluşturuldu. Bayi herhangi bir telefondan giriş yapabilir.`
      );
    } catch (err) {
      setActionError(mapFirebaseAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleStartEditDealer = (d: CentralDealerProfile) => {
    setEditingDealerUid(d.uid);
    setEditName(d.dealerName);
    setEditCity(d.city);
    setEditPhone(d.phone);
    setEditUsername(d.username);
    setActionError(null);
  };

  const handleSaveEditDealer = async (dealerUid: string) => {
    if (editName.trim().length < 2 || editCity.trim().length < 2) {
      setActionError('Bayi adı ve şehir alanları eksiksiz olmalıdır.');
      return;
    }
    setIsBusy(true);
    try {
      await updateCentralDealer(adminUid, adminEmail, dealerUid, {
        dealerName: editName,
        city: editCity,
        phone: editPhone,
        username: editUsername,
      });
      setEditingDealerUid(null);
      flashNotice('Bayi bilgileri güncellendi.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bayi güncellenemedi.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleDealerStatus = async (dealer: CentralDealerProfile) => {
    const nextStatus: CentralDealerStatus = dealer.status === 'active' ? 'frozen' : 'active';
    setIsBusy(true);
    try {
      await setCentralDealerStatus(
        adminUid,
        adminEmail,
        dealer,
        nextStatus,
        nextStatus === 'frozen'
          ? 'Bayi hesabı baş yönetici tarafından donduruldu.'
          : ''
      );
      flashNotice(
        nextStatus === 'frozen'
          ? `${dealer.dealerName} donduruldu. Firestore erişimi anında kapatıldı.`
          : `${dealer.dealerName} tekrar aktif hale getirildi.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bayi durumu değiştirilemedi.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendPasswordReset = async (dealer: CentralDealerProfile) => {
    setIsBusy(true);
    try {
      await sendCentralDealerPasswordReset(adminUid, adminEmail, dealer);
      flashNotice(`${dealer.email} adresine Firebase şifre sıfırlama e-postası gönderildi.`);
    } catch (err) {
      setActionError(mapFirebaseAuthError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteDealer = async (dealer: CentralDealerProfile) => {
    setIsBusy(true);
    try {
      await deleteCentralDealer(adminUid, adminEmail, dealer);
      setConfirmDeleteDealerUid(null);
      flashNotice(`${dealer.dealerName} (${dealer.dealerId}) merkezi bayi listesinden silindi.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bayi silinemedi.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleDeviceStatus = async (device: CentralDeviceRecord) => {
    const nextStatus = device.status === 'active' ? 'revoked' : 'active';
    setIsBusy(true);
    try {
      await setCentralDeviceStatus(
        adminUid,
        adminEmail,
        device,
        nextStatus,
        nextStatus === 'revoked'
          ? 'Bu cihazın erişimi baş yönetici tarafından iptal edildi.'
          : ''
      );
      flashNotice(
        nextStatus === 'revoked'
          ? `${device.deviceModel} (${device.identityCode}) erişimi iptal edildi.`
          : `${device.deviceModel} (${device.identityCode}) erişimi yeniden açıldı.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Cihaz durumu güncellenemedi.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteDevice = async (device: CentralDeviceRecord) => {
    setIsBusy(true);
    try {
      await deleteCentralDevice(adminUid, adminEmail, device);
      setConfirmDeleteDeviceId(null);
      flashNotice(`${device.identityCode} cihaz kaydı listeden kaldırıldı.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Cihaz kaydı silinemedi.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportMasterRegistry = () => {
    const payload = {
      app: 'Cadde GSM Merkezi Sistem Yedeği',
      exportedBy: adminEmail,
      exportedAt: new Date().toISOString(),
      dealerCount: dealers.length,
      deviceCount: devices.length,
      dealers,
      devices,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadde-gsm-merkezi-sistem-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    flashNotice('Merkezi bayi, cihaz ve işlem geçmişi yedeği indirildi.');
  };

  return (
    <div className="space-y-5">
      {/* Top Corporate Blue Super Admin Command Header */}
      <div className="rounded-2xl bg-blue-950 text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-extrabold truncate">
              Cadde GSM · Baş Yönetici Kontrol Paneli
            </h1>
            <p className="text-xs text-blue-200 truncate">
              {adminEmail} · {dealerStats.active} Aktif Bayi · {dealerStats.cityCount} Şehir · {devices.length} Cihaz
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Ana Ekran
          </button>
        </div>
      </div>

      {/* Backup Error Notification for Super Admin */}
      {cloudSyncError && (
        <div
          role="alert"
          className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs font-semibold text-amber-950 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-extrabold">Bulut Yedekleme Uyarısı</div>
            <p className="mt-0.5 font-normal">{cloudSyncError}</p>
          </div>
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-700 flex items-center gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Baş Yönetici Bölümleri"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {(
          [
            { id: 'dealers', label: `Bayi Yönetimi (${dealers.length})`, icon: Users },
            {
              id: 'pool-permissions',
              label:
                pendingPoolCount > 0
                  ? `Havuz Yetkisi & Onay (${pendingPoolCount} Bekleyen)`
                  : `Bayi Ürün Paylaşım Yetkisi (${poolProducts.length})`,
              icon: Share2,
            },
            { id: 'devices', label: `Bağlı Cihazlar (${devices.length})`, icon: Smartphone },
            { id: 'backup-logs', label: `Yedekleme & İşlem Geçmişi (${auditLogs.length})`, icon: Database },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          TAB 1: CENTRALIZED MULTI-DEALER MANAGEMENT
      ===================================================================== */}
      {activeTab === 'dealers' && (
        <section aria-label="Merkezi Bayi Yönetimi" className="space-y-4">
          {/* KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Toplam Bayi</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {dealerStats.total}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-emerald-200/90 p-3.5">
              <div className="text-[11px] font-semibold text-emerald-700">Aktif Bayi</div>
              <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {dealerStats.active}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-amber-200/90 p-3.5">
              <div className="text-[11px] font-semibold text-amber-700">Dondurulmuş</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
                {dealerStats.frozen}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-blue-200/90 p-3.5">
              <div className="text-[11px] font-semibold text-blue-700">Aktif Şehir</div>
              <div className="mt-1 text-2xl font-extrabold text-blue-700 tabular-nums">
                {dealerStats.cityCount}
              </div>
            </div>
          </div>

          {/* Search + City Filter + Add Dealer Button */}
          <div className="rounded-2xl bg-white border border-slate-200/90 p-3.5 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={dealerSearch}
                onChange={(e) => setDealerSearch(e.target.value)}
                placeholder="Bayi adı, bayi kodu (BAYI-...), e-posta, şehir veya telefon ara..."
                aria-label="Bayi ara"
                className="w-full min-h-[42px] pl-10 pr-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              aria-label="Şehre göre filtrele"
              className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Tüm Şehirler (81 İl)</option>
              {TURKEY_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | CentralDealerStatus)}
              aria-label="Bayi durumuna göre filtrele"
              className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
            >
              <option value="all">Tüm Durumlar</option>
              <option value="active">Aktif</option>
              <option value="frozen">Dondurulmuş</option>
            </select>

            <button
              type="button"
              onClick={() => setShowAddDealer((v) => !v)}
              className="min-h-[42px] px-4 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
            >
              <Plus className="w-4 h-4" />
              Yeni Bayi Ekle
            </button>
          </div>

          {/* Add New Dealer Form (Real Firebase Auth without logging out Super Admin!) */}
          {showAddDealer && (
            <form
              onSubmit={handleCreateDealer}
              className="rounded-2xl bg-white border-2 border-blue-200 p-4 sm:p-5 space-y-4 shadow-sm"
              noValidate
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Yeni Merkezi Bayi Hesabı Oluştur
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Gerçek Firebase Authentication hesabı açılır, yönetici oturumunuz kesilmez.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDealer(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900"
                >
                  Kapat
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-dealer-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bayi Adı *
                  </label>
                  <input
                    id="new-dealer-name"
                    type="text"
                    value={newDealerName}
                    onChange={(e) => setNewDealerName(e.target.value)}
                    placeholder="Örn: Kadıköy Cadde GSM"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="new-dealer-city" className="block text-xs font-semibold text-slate-700 mb-1">
                    Şehir *
                  </label>
                  <select
                    id="new-dealer-city"
                    value={newDealerCity}
                    onChange={(e) => setNewDealerCity(e.target.value)}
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
                  <label htmlFor="new-dealer-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bayi E-posta (Giriş Adresi) *
                  </label>
                  <input
                    id="new-dealer-email"
                    type="email"
                    value={newDealerEmail}
                    onChange={(e) => setNewDealerEmail(e.target.value)}
                    placeholder="bayi1@gmail.com"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="new-dealer-username" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bayi Kullanıcı Adı *
                  </label>
                  <input
                    id="new-dealer-username"
                    type="text"
                    value={newDealerUsername}
                    onChange={(e) => setNewDealerUsername(e.target.value)}
                    placeholder="Örn: kadikoy_bayi"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>

                <div>
                  <label htmlFor="new-dealer-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Telefon
                  </label>
                  <input
                    id="new-dealer-phone"
                    type="tel"
                    value={newDealerPhone}
                    onChange={(e) => setNewDealerPhone(e.target.value)}
                    placeholder="05XX XXX XX XX"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="new-dealer-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                    Geçici Şifre (en az 6 karakter) *
                  </label>
                  <input
                    id="new-dealer-pass"
                    type="text"
                    value={newDealerTempPass}
                    onChange={(e) => setNewDealerTempPass(e.target.value)}
                    placeholder="Bayiye vereceğiniz ilk şifre"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDealer(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="min-h-[40px] px-5 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 disabled:opacity-50"
                >
                  {isBusy ? 'Firebase Hesabı Oluşturuluyor...' : 'Bayi Hesabını Oluştur'}
                </button>
              </div>
            </form>
          )}

          {/* Dealers List */}
          {isLoading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs font-semibold text-slate-500">
              Merkezi bayi listesi yükleniyor...
            </div>
          ) : filteredDealers.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">Bayi bulunamadı</div>
              <p className="text-xs text-slate-500">
                Yukarıdaki &ldquo;Yeni Bayi Ekle&rdquo; butonundan Türkiye genelindeki bayileriniz için gerçek Firebase hesabı açabilirsiniz.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDealers.map((dealer) => {
                const isFrozen = dealer.status === 'frozen';
                const isEditing = editingDealerUid === dealer.uid;

                return (
                  <article
                    key={dealer.uid}
                    className={`rounded-2xl bg-white border p-4 space-y-3 ${
                      isFrozen ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200/90'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-extrabold text-slate-900">
                            {dealer.dealerName}
                          </h3>
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200">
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
                      </div>

                      <span
                        className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${
                          dealer.status === 'active'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-amber-600 text-white'
                        }`}
                      >
                        {dealer.status === 'active' ? 'Aktif Bayi' : 'Donduruldu'}
                      </span>
                    </div>

                    {/* Login & Activity Telemetry */}
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50 border border-slate-200/70 p-2.5 text-[11px]">
                      <div>
                        <dt className="font-bold text-slate-400 uppercase">Son Giriş</dt>
                        <dd className="font-mono font-semibold text-slate-700 mt-0.5">
                          {formatDateTime(dealer.lastLoginAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-bold text-slate-400 uppercase">Son Aktiflik</dt>
                        <dd className="font-mono font-semibold text-slate-700 mt-0.5">
                          {formatDateTime(dealer.lastActiveAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-bold text-slate-400 uppercase">Kayıt Tarihi</dt>
                        <dd className="font-mono font-semibold text-slate-700 mt-0.5">
                          {formatDateTime(dealer.createdAt)}
                        </dd>
                      </div>
                    </dl>

                    {isEditing ? (
                      <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="Bayi Adı"
                            className="min-h-[38px] px-3 rounded-lg border border-blue-200 bg-white text-xs"
                          />
                          <select
                            value={editCity}
                            onChange={(e) => setEditCity(e.target.value)}
                            className="min-h-[38px] px-3 rounded-lg border border-blue-200 bg-white text-xs"
                          >
                            {TURKEY_CITIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editUsername}
                            onChange={(e) => setEditUsername(e.target.value)}
                            placeholder="Kullanıcı Adı"
                            className="min-h-[38px] px-3 rounded-lg border border-blue-200 bg-white text-xs font-mono"
                          />
                          <input
                            type="tel"
                            value={editPhone}
                            onChange={(e) => setEditPhone(e.target.value)}
                            placeholder="Telefon"
                            className="min-h-[38px] px-3 rounded-lg border border-blue-200 bg-white text-xs"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingDealerUid(null)}
                            className="min-h-[34px] px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                          >
                            İptal
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveEditDealer(dealer.uid)}
                            className="min-h-[34px] px-3.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                          >
                            Kaydet
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setInspectDealer(dealer)}
                          className="min-h-[36px] px-3 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Kayıtları Gör
                        </button>

                        <button
                          type="button"
                          onClick={() => handleStartEditDealer(dealer)}
                          className="min-h-[36px] px-3 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Düzenle
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleDealerStatus(dealer)}
                          className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                            isFrozen
                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          {isFrozen ? (
                            <>
                              <Unlock className="w-3.5 h-3.5" />
                              Aktif Et
                            </>
                          ) : (
                            <>
                              <Snowflake className="w-3.5 h-3.5" />
                              Dondur
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSendPasswordReset(dealer)}
                          className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Şifre Sıfırla
                        </button>

                        {confirmDeleteDealerUid === dealer.uid ? (
                          <div className="flex items-center gap-1.5 ml-auto">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteDealer(dealer)}
                              className="min-h-[34px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                            >
                              Eminim, Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDealerUid(null)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDealerUid(dealer.uid)}
                            aria-label={`${dealer.dealerName} bayisini sil`}
                            className="min-h-[36px] px-3 rounded-xl bg-amber-400/20 text-amber-950 hover:bg-red-50 hover:text-red-700 text-xs font-bold inline-flex items-center gap-1 ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Sil
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          TAB 2: DEALER POOL SHARING PERMISSIONS & ALL POOL PRODUCTS
      ===================================================================== */}
      {activeTab === 'pool-permissions' && (
        <AdminPoolPermissionsTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          dealers={dealers}
          poolProducts={poolProducts}
          onNotice={flashNotice}
          onError={(msg) => setActionError(msg)}
        />
      )}

      {/* =====================================================================
          TAB 3: CONNECTED DEVICES TRACKING ACROSS ALL PHONES
      ===================================================================== */}
      {activeTab === 'devices' && (
        <section aria-label="Sisteme Bağlı Cihazlar" className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={deviceSearch}
              onChange={(e) => setDeviceSearch(e.target.value)}
              placeholder="Cihaz modeli, bayi adı, bayi kodu, şehir veya e-posta ara..."
              aria-label="Bağlı cihazlarda ara"
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white border border-slate-200 text-xs"
            />
          </div>

          {filteredDevices.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
              <Smartphone className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">Kayıtlı cihaz bulunamadı</div>
              <p className="text-xs text-slate-500">
                Bayiler herhangi bir telefondan giriş yaptığında cihaz modeli, uygulama sürümü ve bayi bağlantısı burada otomatik listelenir.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDevices.map((dev) => {
                const isRevoked = dev.status === 'revoked';
                return (
                  <article
                    key={dev.deviceId}
                    className={`rounded-2xl bg-white border p-4 space-y-3 ${
                      isRevoked ? 'border-red-300 bg-red-50/20' : 'border-slate-200/90'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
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
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-extrabold text-slate-900">
                              {dev.deviceModel}
                            </h3>
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                              {dev.identityCode}
                            </span>
                            <span className="text-[11px] font-semibold text-blue-700">
                              {getPlatformLabel(dev.platform)} · v{dev.appVersion}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-600">
                            <strong>{dev.dealerName}</strong>
                            {dev.dealerId ? ` (${dev.dealerId})` : ''} · {dev.city} · {dev.email}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {dev.osVersion} · Son aktiflik: {formatDateTime(dev.lastActiveAt)}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${
                          isRevoked ? 'bg-red-600 text-white' : 'bg-emerald-700 text-white'
                        }`}
                      >
                        {isRevoked ? 'Erişim İptal Edildi' : 'Yetkili Cihaz'}
                      </span>
                    </div>

                    {dev.role !== 'admin' && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleDeviceStatus(dev)}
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

                        {confirmDeleteDeviceId === dev.deviceId ? (
                          <div className="flex items-center gap-1.5 ml-auto">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteDevice(dev)}
                              className="min-h-[34px] px-3 rounded-xl bg-slate-900 text-white text-xs font-bold"
                            >
                              Kaydı Sil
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
                            onClick={() => setConfirmDeleteDeviceId(dev.deviceId)}
                            aria-label={`${dev.identityCode} cihaz kaydını sil`}
                            className="min-h-[36px] px-2.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 ml-auto"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
          TAB 3: AUTOMATIC CLOUD BACKUP STATUS, RESTORE & AUDIT LOGS
      ===================================================================== */}
      {activeTab === 'backup-logs' && (
        <section aria-label="Yedekleme ve İşlem Geçmişi" className="space-y-4">
          <input
            ref={backupInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void onImportAdminBackup(file);
            }}
            className="hidden"
          />

          {/* Cloud Backup & Google Drive Card */}
          <div className="rounded-2xl bg-white border border-blue-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Otomatik Bulut Yedekleme &amp; Geri Yükleme
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tüm bayilerin kayıtları anlık olarak merkezi Firestore veritabanına yedeklenir. Telefon değişse bile aynı hesapla girişte geri gelir.
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${
                  cloudSyncError
                    ? 'bg-red-100 text-red-700'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {cloudSyncError ? 'Hata Bildirimi Var' : 'Bulut Yedekleme Sağlıklı'}
              </span>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Bağlı Firebase Projesi</div>
                <div className="font-mono font-bold text-blue-800 mt-0.5 truncate" title={ACTIVE_FIREBASE_PROJECT_ID}>
                  {ACTIVE_FIREBASE_PROJECT_ID}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Son Bulut Eşitleme</div>
                <div className="font-mono font-semibold text-slate-800 mt-0.5">
                  {formatDateTime(lastCloudSyncedAt ?? undefined)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Korunan Bayi Sayısı</div>
                <div className="font-extrabold text-slate-800 mt-0.5 tabular-nums">
                  {dealers.length} Merkezi Bayi
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Google Drive Yedek</div>
                <div className="font-semibold text-blue-700 mt-0.5">
                  JSON Yedek İndirip Drive&apos;a Aktarılabilir
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportMasterRegistry}
                className="min-h-[40px] px-3.5 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Merkezi Sistem Yedeği İndir (Google Drive Uyumlu)
              </button>
              <button
                type="button"
                onClick={onExportAdminBackup}
                className="min-h-[40px] px-3.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" />
                Yönetici Kayıt Yedeği İndir
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5 text-blue-700" />
                Yedekten Geri Yükle
              </button>
            </div>
          </div>

          {/* Immutable Centralized Audit Logs */}
          <div className="rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-700" />
                <h2 className="text-sm font-extrabold text-slate-900">
                  Merkezi Güvenlik ve İşlem Geçmişi
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
                <RefreshCw className="w-3 h-3" />
                Anlık Güncel
              </span>
            </div>

            {auditLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Henüz kayıtlı yönetici işlemi bulunmuyor.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] font-extrabold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {log.action}
                        </span>
                        <span className="font-bold text-slate-900">{log.target}</span>
                      </div>
                      <p className="text-slate-600 mt-0.5">{log.details}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatDateTime(log.createdAt)}
                      </div>
                      <div className="text-[10px] text-slate-400">{log.actorEmail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dealer Live Records Inspection Modal */}
      <DealerRecordsModal
        dealer={inspectDealer}
        onClose={() => setInspectDealer(null)}
      />
    </div>
  );
};
