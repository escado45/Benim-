export type DealerStatus = 'active' | 'locked' | 'wiped';
export type ProductApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface PublicDealerListing {
  id: string;
  dealerId: string;
  dealerName: string;
  dealerEmail: string;
  contactPhone: string;
  title: string;
  price: number;
  description: string;
  photos: string[];
  approvalStatus: ProductApprovalStatus;
  rejectionReason?: string;
  sold: boolean;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
}

export interface AdminDealerSummary {
  id: string;
  dealerName: string;
  email: string;
  phone: string;
  username: string;
  status: DealerStatus;
  lockReason?: string;
  wipeRequested: boolean;
  sessionVersion: number;
  lastDeviceId?: string;
  lastSeenAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  createdAt: string;
}

export interface NetworkSecuritySettings {
  globalLock: boolean;
  globalLockMessage: string;
  globalSessionVersion: number;
  maxDealers: number;
}

export interface DealerSessionProfile {
  id: string;
  dealerName: string;
  email: string;
  phone: string;
  username: string;
  status: DealerStatus;
}

export interface NetworkStatusSummary {
  adminConfigured: boolean;
  adminEmailConfigured?: boolean;
  adminUsesEnv: boolean;
  globalLock: boolean;
  globalLockMessage: string;
  dealerCount: number;
  maxDealers: number;
  deviceBanned?: boolean;
}
