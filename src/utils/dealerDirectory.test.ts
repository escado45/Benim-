import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TURKEY_CITIES,
  canDealerAccessSystem,
  deriveSafeUsernameFromEmail,
  extractOrphanedDeletedDealers,
  filterCentralDealers,
  filterCentralDevices,
  formatRelativeActivityTr,
  generateDealerCode,
  getDealerPresence,
  isTimestampOnline,
  validateCreateDealerInput,
  validatePasswordChangeInput,
  type CentralDealerProfile,
  type CentralDeviceRecord,
} from './dealerDirectory';

const makeDealer = (overrides: Partial<CentralDealerProfile> = {}): CentralDealerProfile => ({
  uid: 'uid_1',
  dealerId: 'BAYI-34-1001',
  dealerName: 'Kadıköy Cadde GSM',
  city: 'İstanbul',
  email: 'kadikoy@caddegsm.com',
  username: 'kadikoy',
  phone: '0532 000 00 01',
  role: 'dealer',
  status: 'active',
  statusReason: '',
  canSharePool: true,
  mustChangePassword: false,
  lastLoginAt: '2026-01-01T10:00:00.000Z',
  lastActiveAt: '2026-01-01T10:05:00.000Z',
  createdBy: 'admin_uid',
  createdAt: '2026-01-01T09:00:00.000Z',
  updatedAt: '2026-01-01T10:05:00.000Z',
  ...overrides,
});

const makeDevice = (overrides: Partial<CentralDeviceRecord> = {}): CentralDeviceRecord => ({
  deviceId: 'dev_1',
  identityCode: 'APK-1234',
  dealerUid: 'uid_deleted_old',
  dealerId: 'BAYI-45-9999',
  dealerName: 'Turgutlu Bayi',
  email: 'turgutlu@caddegsm.com',
  city: 'Manisa',
  role: 'dealer',
  platform: 'android-apk',
  deviceModel: 'Samsung Galaxy S24',
  osVersion: 'Android 14',
  appVersion: '1.0',
  status: 'active',
  statusReason: '',
  lastActiveAt: '2026-02-01T12:00:00.000Z',
  createdAt: '2026-02-01T10:00:00.000Z',
  updatedAt: '2026-02-01T12:00:00.000Z',
  ...overrides,
});

test('TURKEY_CITIES contains all 81 Turkish provinces', () => {
  assert.equal(TURKEY_CITIES.length, 81);
  assert.ok(TURKEY_CITIES.includes('İstanbul'));
  assert.ok(TURKEY_CITIES.includes('Ankara'));
  assert.ok(TURKEY_CITIES.includes('İzmir'));
});

test('generateDealerCode creates plate-prefixed alphanumeric dealer IDs', () => {
  assert.equal(generateDealerCode('İstanbul', 2345), 'BAYI-34-3345');
  assert.equal(generateDealerCode('Ankara', 500), 'BAYI-06-1500');
  assert.match(generateDealerCode('Bursa'), /^BAYI-16-\d{4}$/);
});

test('validateCreateDealerInput enforces valid email, city, username, and min 6-char password', () => {
  const okRes = validateCreateDealerInput({
    dealerName: 'Çankaya GSM',
    city: 'Ankara',
    email: 'Cankaya@Example.COM',
    username: 'Cankaya_06',
    phone: '0532 111 22 33',
    temporaryPassword: 'TempPass123',
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.normalized.email, 'cankaya@example.com');
    assert.equal(okRes.normalized.username, 'cankaya_06');
  }

  const weakPass = validateCreateDealerInput({
    dealerName: 'Çankaya GSM',
    city: 'Ankara',
    email: 'cankaya@example.com',
    username: 'cankaya',
    phone: '',
    temporaryPassword: '123',
  });
  assert.equal(weakPass.ok, false);

  const missingCity = validateCreateDealerInput({
    dealerName: 'Çankaya GSM',
    city: '',
    email: 'cankaya@example.com',
    username: 'cankaya',
    phone: '',
    temporaryPassword: 'password123',
  });
  assert.equal(missingCity.ok, false);
});

test('validatePasswordChangeInput rejects mismatched, weak, or unchanged passwords', () => {
  assert.equal(validatePasswordChangeInput('abc', 'abc').ok, false);
  assert.equal(validatePasswordChangeInput('secret12', 'secret99').ok, false);
  assert.equal(validatePasswordChangeInput('secret12', 'secret12', 'secret12', true).ok, false);
  assert.equal(validatePasswordChangeInput('newSecret99', 'newSecret99', 'oldPass1', true).ok, true);
});

test('filterCentralDealers filters accurately by city, status, presence, search text, and excludeDeleted', () => {
  const list = [
    makeDealer({ uid: 'u1', dealerId: 'BAYI-34-1001', dealerName: 'Kadıköy Şube', city: 'İstanbul', status: 'active' }),
    makeDealer({ uid: 'u2', dealerId: 'BAYI-06-2002', dealerName: 'Kızılay Şube', city: 'Ankara', status: 'frozen', email: 'kizilay@gsm.com' }),
    makeDealer({ uid: 'u3', dealerId: 'BAYI-35-3003', dealerName: 'Konak Şube', city: 'İzmir', status: 'active' }),
    makeDealer({ uid: 'u4', dealerId: 'BAYI-45-4004', dealerName: 'Silinen Şube', city: 'Manisa', status: 'deleted' }),
  ];

  assert.equal(filterCentralDealers(list, { city: 'Ankara' }).length, 1);
  assert.equal(filterCentralDealers(list, { status: 'frozen' })[0].dealerId, 'BAYI-06-2002');
  assert.equal(filterCentralDealers(list, { search: 'BAYI-35' })[0].dealerName, 'Konak Şube');
  assert.equal(filterCentralDealers(list, { city: 'ALL', status: 'active' }).length, 2);
  assert.equal(filterCentralDealers(list, { excludeDeleted: true }).length, 3);
  assert.equal(filterCentralDealers(list, { status: 'deleted' }).length, 1);

  const onlineSet = new Set(['u1']);
  assert.equal(
    filterCentralDealers(list, { excludeDeleted: true, presence: 'online', onlineUids: onlineSet }).length,
    1
  );
  assert.equal(
    filterCentralDealers(list, { excludeDeleted: true, presence: 'offline', onlineUids: onlineSet }).length,
    2
  );
});

test('canDealerAccessSystem allows only active dealers and blocks frozen, deleted, or missing profiles', () => {
  assert.equal(canDealerAccessSystem(makeDealer({ status: 'active' })).allowed, true);
  assert.equal(canDealerAccessSystem(makeDealer({ status: 'frozen' })).allowed, false);
  assert.equal(canDealerAccessSystem(makeDealer({ status: 'deleted' })).allowed, false);
  assert.equal(canDealerAccessSystem(null).allowed, false);
});

test('deriveSafeUsernameFromEmail produces rule-compliant usernames from Turkish emails', () => {
  assert.equal(deriveSafeUsernameFromEmail('Şube.İzmir@gmail.com'), 'sube.izmir');
  assert.match(deriveSafeUsernameFromEmail('a@b.com'), /^[a-z0-9._-]{2,40}$/);
});

test('extractOrphanedDeletedDealers finds previously hard-deleted dealers from device history', () => {
  const dealers = [makeDealer({ uid: 'uid_active' })];
  const devices = [
    makeDevice({ deviceId: 'd1', dealerUid: 'uid_active', email: 'active@gsm.com' }),
    makeDevice({ deviceId: 'd2', dealerUid: 'uid_admin', role: 'admin', email: 'cyberufi@gmail.com' }),
    makeDevice({ deviceId: 'd3', dealerUid: 'uid_old', email: 'old@gsm.com', lastActiveAt: '2026-01-05T10:00:00.000Z' }),
    makeDevice({ deviceId: 'd4', dealerUid: 'uid_old', email: 'old@gsm.com', lastActiveAt: '2026-02-05T10:00:00.000Z', deviceModel: 'Xiaomi 14' }),
  ];

  const orphans = extractOrphanedDeletedDealers(dealers, devices);
  assert.equal(orphans.length, 1);
  assert.equal(orphans[0].uid, 'uid_old');
  assert.equal(orphans[0].deviceModel, 'Xiaomi 14');
});

test('getDealerPresence detects online/offline internet status from dealer and active devices', () => {
  const now = Date.parse('2026-12-28T14:00:00.000Z');
  const freshIso = new Date(now - 20_000).toISOString();
  const staleIso = new Date(now - 180_000).toISOString();

  assert.equal(isTimestampOnline(freshIso, now), true);
  assert.equal(isTimestampOnline(staleIso, now), false);
  assert.equal(formatRelativeActivityTr(freshIso, now), 'Az önce aktif');
  assert.equal(formatRelativeActivityTr(staleIso, now), '3 dk önce');
  assert.equal(formatRelativeActivityTr('', now), 'Henüz bağlantı yok');

  const activeDealer = makeDealer({ uid: 'u_online', lastActiveAt: staleIso });
  const freshDevice = makeDevice({ deviceId: 'dev_fresh', dealerUid: 'u_online', lastActiveAt: freshIso });
  const presenceFromDevice = getDealerPresence(activeDealer, [freshDevice], now);
  assert.equal(presenceFromDevice.isOnline, true);
  assert.equal(presenceFromDevice.label, 'İnternete Bağlı');
  assert.equal(presenceFromDevice.onlineDeviceCount, 1);

  const frozenDealer = makeDealer({ uid: 'u_frozen', status: 'frozen', lastActiveAt: freshIso });
  assert.equal(getDealerPresence(frozenDealer, [], now).isOnline, false);

  const offlineDealer = makeDealer({ uid: 'u_off', lastActiveAt: staleIso });
  const offPresence = getDealerPresence(offlineDealer, [], now);
  assert.equal(offPresence.isOnline, false);
  assert.equal(offPresence.label, 'Çevrimdışı');
});

test('filterCentralDevices filters accurately by online, offline, admin, dealer, and revoked modes', () => {
  const now = Date.parse('2026-12-28T14:00:00.000Z');
  const freshIso = new Date(now - 15_000).toISOString();
  const staleIso = new Date(now - 300_000).toISOString();
  const devices = [
    makeDevice({ deviceId: 'a1', role: 'admin', dealerName: 'Baş Yönetici', lastActiveAt: freshIso }),
    makeDevice({ deviceId: 'd1', role: 'dealer', dealerName: 'İzmir Bayi', lastActiveAt: freshIso }),
    makeDevice({ deviceId: 'd2', role: 'dealer', dealerName: 'Ankara Bayi', lastActiveAt: staleIso }),
    makeDevice({ deviceId: 'd3', role: 'dealer', dealerName: 'İptal Bayi', status: 'revoked', lastActiveAt: freshIso }),
  ];

  assert.equal(filterCentralDevices(devices, { mode: 'online', nowMs: now }).length, 2);
  assert.equal(filterCentralDevices(devices, { mode: 'offline', nowMs: now }).length, 2);
  assert.equal(filterCentralDevices(devices, { mode: 'admin', nowMs: now }).length, 1);
  assert.equal(filterCentralDevices(devices, { mode: 'dealer', nowMs: now }).length, 3);
  assert.equal(filterCentralDevices(devices, { mode: 'revoked', nowMs: now }).length, 1);
  assert.equal(filterCentralDevices(devices, { search: 'izmir', nowMs: now }).length, 1);
});
