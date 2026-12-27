import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAccountStorageScope,
  buildOfflineToCloudMergePlan,
  createEmptyShopData,
  evaluateGmailSyncBinding,
  normalizeSyncEmail,
} from './accountIsolation.ts';

test('buildAccountStorageScope produces unique isolated scopes per email and rejects empty emails', () => {
  assert.equal(buildAccountStorageScope(null), '');
  assert.equal(buildAccountStorageScope(''), '');
  assert.equal(buildAccountStorageScope('invalid-email'), '');

  const adminScope = buildAccountStorageScope('CyberUfi@Gmail.com ');
  const adminScopeLower = buildAccountStorageScope('cyberufi@gmail.com');
  const dealer1Scope = buildAccountStorageScope('bayi1@gmail.com');
  const dealer2Scope = buildAccountStorageScope('bayi2@gmail.com');

  assert.equal(adminScope, adminScopeLower);
  assert.notEqual(adminScope, dealer1Scope);
  assert.notEqual(dealer1Scope, dealer2Scope);
  assert.equal(normalizeSyncEmail('  Bayi1@Gmail.COM '), 'bayi1@gmail.com');
});

test('evaluateGmailSyncBinding blocks cloud sync on email mismatch or unverified email', () => {
  const noSession = evaluateGmailSyncBinding(null, 'cyberufi@gmail.com', true);
  assert.equal(noSession.status, 'no-session');
  assert.equal(noSession.canSyncCloud, false);

  const notConnected = evaluateGmailSyncBinding('bayi1@gmail.com', null, false);
  assert.equal(notConnected.status, 'not-connected');
  assert.equal(notConnected.canSyncCloud, false);

  const unverified = evaluateGmailSyncBinding('bayi1@gmail.com', 'bayi1@gmail.com', false);
  assert.equal(unverified.status, 'unverified');
  assert.equal(unverified.canSyncCloud, false);

  // Critical security check: Admin's Google account signed in while Dealer is logged in
  const mismatch = evaluateGmailSyncBinding('bayi1@gmail.com', 'cyberufi@gmail.com', true);
  assert.equal(mismatch.status, 'email-mismatch');
  assert.equal(mismatch.canSyncCloud, false);

  // Matching verified Gmail unlocks cloud sync
  const synced = evaluateGmailSyncBinding('Bayi1@gmail.com', 'bayi1@GMAIL.com', true);
  assert.equal(synced.status, 'synced');
  assert.equal(synced.canSyncCloud, true);
});

test('buildOfflineToCloudMergePlan preserves local-only records and stamps authenticated cloud UID', () => {
  const cloud = createEmptyShopData();
  cloud.cashEntries = [
    {
      id: 'csh_cloud_1',
      ownerId: 'uid_dealer_1',
      type: 'Gelir',
      category: 'Teknik Servis',
      description: 'Bulut kaydı',
      amount: 1500,
      paymentMethod: 'Nakit',
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    },
  ];

  const local = createEmptyShopData();
  local.cashEntries = [
    {
      id: 'csh_cloud_1',
      ownerId: 'local_scope',
      type: 'Gelir',
      category: 'Teknik Servis',
      description: 'Bulut kaydı',
      amount: 1500,
      paymentMethod: 'Nakit',
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    },
    {
      id: 'csh_offline_2',
      ownerId: 'local_scope',
      type: 'Gelir',
      category: 'Aksesuar',
      description: 'Çevrimdışı oluşturulan kayıt',
      amount: 450,
      paymentMethod: 'Kart / POS',
      createdAt: '2026-12-27T11:00:00.000Z',
      updatedAt: '2026-12-27T11:00:00.000Z',
    },
  ];

  const plan = buildOfflineToCloudMergePlan(cloud, local, 'uid_dealer_1');
  assert.equal(plan.pendingUpload.cashEntries.length, 1);
  assert.equal(plan.pendingUpload.cashEntries[0].id, 'csh_offline_2');
  assert.equal(plan.pendingUpload.cashEntries[0].ownerId, 'uid_dealer_1');
  assert.equal(plan.merged.cashEntries.length, 2);
  assert.equal(plan.merged.cashEntries[0].id, 'csh_offline_2');
});
