export type ModuleKey =
  | 'home'
  | 'teknik-servis'
  | 'aksesuar'
  | 'cihazlar'
  | 'ortak-havuz'
  | 'veresiye'
  | 'kasa'
  | 'admin-panel';

export type PoolProductCondition =
  | 'Sıfır'
  | 'İkinci El'
  | 'Yurt Dışı'
  | 'Kutusuz / Temiz';

export type PoolApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface PoolProduct {
  productId: string;
  ownerUid: string;
  ownerName: string;
  ownerPhone: string;
  ownerCity: string;
  ownerDealerId: string;
  brand: string;
  model: string;
  storage: string;
  color: string;
  condition: PoolProductCondition;
  price: number;
  description: string;
  images: string[];
  approvalStatus: PoolApprovalStatus;
  rejectionReason: string;
  createdAt: string;
  updatedAt: string;
}

export type RepairStatus =
  | 'Beklemede'
  | 'İşlemde'
  | 'Parça Bekliyor'
  | 'Hazır'
  | 'Teslim Edildi';

export type WarrantyMonths = 0 | 1 | 3 | 6 | 9;

export interface RepairTicket {
  id: string;
  ownerId: string;
  dealerId?: string;
  customerName: string;
  phone: string;
  deviceModel: string;
  imei: string;
  issue: string;
  estimatedPrice: number;
  deposit: number;
  status: RepairStatus;
  notes: string;
  warrantyMonths: WarrantyMonths;
  warrantyEndsAt: string;
  deliveredAt: string;
  photos?: string[];
  createdAt: string;
  updatedAt: string;
}

export type AccessoryCategory =
  | 'Kılıf'
  | 'Ekran Koruyucu'
  | 'Şarj & Kablo'
  | 'Kulaklık'
  | 'Diğer';

export interface AccessoryItem {
  id: string;
  ownerId: string;
  dealerId?: string;
  name: string;
  category: AccessoryCategory;
  costPrice: number;
  salePrice: number;
  stock: number;
  minStock: number;
  qrCode: string;
  visualNotes: string;
  createdAt: string;
  updatedAt: string;
}

export type DeviceCondition = 'Sıfır' | 'İkinci El' | 'Yurt Dışı';
export type DeviceStatus = 'Stokta' | 'Rezerve' | 'Satıldı';

export interface DeviceItem {
  id: string;
  ownerId: string;
  dealerId?: string;
  brandModel: string;
  specs: string;
  condition: DeviceCondition;
  imei: string;
  buyPrice: number;
  sellPrice: number;
  status: DeviceStatus;
  createdAt: string;
  updatedAt: string;
}

export type SharedDeviceStatus = 'Müsait' | 'Opsiyonlandı' | 'Satıldı';

export interface SharedDevice {
  id: string;
  ownerId: string;
  dealerId?: string;
  dealerName: string;
  brandModel: string;
  specs: string;
  poolPrice: number;
  status: SharedDeviceStatus;
  contactPhone: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type CreditStatus = 'Açık' | 'Kısmi' | 'Kapandı';

export interface CreditRecord {
  id: string;
  ownerId: string;
  dealerId?: string;
  customerName: string;
  phone: string;
  description: string;
  totalAmount: number;
  paidAmount: number;
  dueDate: string;
  status: CreditStatus;
  createdAt: string;
  updatedAt: string;
}

export type CashType = 'Gelir' | 'Gider';
export type CashCategory =
  | 'Teknik Servis'
  | 'Aksesuar'
  | 'Cihaz Satış'
  | 'Veresiye Tahsilat'
  | 'Toptancı / Parça'
  | 'Dükkan Gideri'
  | 'Diğer';
export type PaymentMethod = 'Nakit' | 'Kart / POS' | 'Havale / EFT';

export interface CashEntry {
  id: string;
  ownerId: string;
  dealerId?: string;
  type: CashType;
  category: CashCategory;
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  createdAt: string;
  updatedAt: string;
}

export interface ShopDataState {
  repairs: RepairTicket[];
  accessories: AccessoryItem[];
  devices: DeviceItem[];
  sharedDevices: SharedDevice[];
  credits: CreditRecord[];
  cashEntries: CashEntry[];
}
