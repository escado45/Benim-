export type DealerStatus = 'active' | 'locked' | 'wiped';
export type DeviceControlStatus = 'active' | 'restricted' | 'banned' | 'wiped';
export type DevicePlatformType = 'android-apk' | 'web-mobile' | 'web-desktop';

export interface DeviceRestrictionPolicy {
  readOnly: boolean;
  reason: string;
  blockedModules: string[];
  updatedAt: string;
}

export interface RegisteredDeviceIdentity {
  deviceId: string;
  identityCode: string;
  role: 'admin' | 'dealer' | 'guest';
  dealerId?: string;
  displayName: string;
  email?: string;
  username?: string;
  phone?: string;
  platform: DevicePlatformType;
  deviceModel: string;
  osVersion: string;
  appVersion: string;
  screenResolution: string;
  timezone: string;
  language: string;
  ipAddress: string;
  userAgent: string;
  status: DeviceControlStatus;
  statusReason?: string;
  restriction?: DeviceRestrictionPolicy | null;
  sessionRevokedAt?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  checkinCount: number;
  isOnline: boolean;
}

export interface DeviceCheckinClientInfo {
  platform: DevicePlatformType;
  deviceModel: string;
  osVersion: string;
  appVersion: string;
  screenResolution: string;
  timezone: string;
  language: string;
  userAgent: string;
  claimedEmail?: string;
}

export interface DeviceSecurityDirective {
  deviceId: string;
  identityCode: string;
  status: DeviceControlStatus;
  forceLogout: boolean;
  wipeRequested: boolean;
  reason?: string;
  restriction?: DeviceRestrictionPolicy | null;
  globalLock: boolean;
  globalLockMessage: string;
  serverTime: string;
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
  uid?: string;
  dealerId?: string;
  dealerName: string;
  city?: string;
  email: string;
  phone: string;
  username: string;
  status: DealerStatus;
  canSharePool?: boolean;
  mustChangePassword?: boolean;
  authSource?: 'firebase' | 'express';
}

export interface NetworkStatusSummary {
  adminConfigured: boolean;
  adminEmailConfigured?: boolean;
  adminUsesEnv: boolean;
  globalLock: boolean;
  globalLockMessage: string;
  dealerCount: number;
  maxDealers: number;
  deviceCount?: number;
  onlineDeviceCount?: number;
  deviceBanned?: boolean;
  deviceStatus?: DeviceControlStatus;
  deviceReason?: string;
  deviceRestriction?: DeviceRestrictionPolicy | null;
}
