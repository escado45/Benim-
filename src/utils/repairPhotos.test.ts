import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_REPAIR_PHOTOS,
  MAX_REPAIR_PHOTO_LENGTH,
  attachMissingLocalPhotosToTickets,
  findLegacyTicketsNeedingPhotoBackfill,
  getRemovedStoragePhotoUrls,
  isFirebaseStoragePhotoUrl,
  isValidRepairPhotoEntry,
  mergeRepairPhotosIntoLocalMap,
  normalizeRepairPhotoList,
  resolveRepairPhotosForTicket,
} from './repairPhotos';
import type { RepairTicket } from '../types/shop';

const SAMPLE_STORAGE_URL =
  'https://firebasestorage.googleapis.com/v0/b/cadde-gsm.appspot.com/o/dealers%2Fu1%2Frepairs%2Frep_1%2Fimg_0.jpg?alt=media';
const SAMPLE_STORAGE_URL_2 =
  'https://firebasestorage.googleapis.com/v0/b/cadde-gsm.appspot.com/o/dealers%2Fu1%2Frepairs%2Frep_1%2Fimg_1.jpg?alt=media';
const SAMPLE_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

function makeTicket(overrides: Partial<RepairTicket> = {}): RepairTicket {
  return {
    id: 'rep_1',
    ownerId: 'uid_1',
    customerName: 'Ahmet Yılmaz',
    phone: '05321112233',
    deviceModel: 'Teknik Servis',
    imei: '',
    issue: 'Ekran değişimi',
    estimatedPrice: 2500,
    deposit: 0,
    status: 'İşlemde',
    notes: '',
    warrantyMonths: 3,
    warrantyEndsAt: '2026-06-01T00:00:00.000Z',
    deliveredAt: '',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
    ...overrides,
  };
}

test('isValidRepairPhotoEntry accepts HTTPS and data:image/ URLs and rejects invalid or oversized values', () => {
  assert.equal(isValidRepairPhotoEntry(SAMPLE_STORAGE_URL), true);
  assert.equal(isValidRepairPhotoEntry(SAMPLE_DATA_URL), true);
  assert.equal(isValidRepairPhotoEntry('http://insecure.example/a.jpg'), false);
  assert.equal(isValidRepairPhotoEntry('javascript:alert(1)'), false);
  assert.equal(isValidRepairPhotoEntry('short'), false);
  assert.equal(
    isValidRepairPhotoEntry('data:image/jpeg;base64,' + 'A'.repeat(MAX_REPAIR_PHOTO_LENGTH)),
    false
  );
  assert.equal(isValidRepairPhotoEntry(null), false);
});

test('normalizeRepairPhotoList deduplicates, filters invalid items, and enforces max 4 photos', () => {
  const input = [
    SAMPLE_STORAGE_URL,
    SAMPLE_STORAGE_URL,
    'invalid-url',
    SAMPLE_DATA_URL,
    `${SAMPLE_STORAGE_URL}&v=2`,
    `${SAMPLE_STORAGE_URL}&v=3`,
    `${SAMPLE_STORAGE_URL}&v=4`,
  ];
  const result = normalizeRepairPhotoList(input);
  assert.equal(result.length, MAX_REPAIR_PHOTOS);
  assert.deepEqual(result, [
    SAMPLE_STORAGE_URL,
    SAMPLE_DATA_URL,
    `${SAMPLE_STORAGE_URL}&v=2`,
    `${SAMPLE_STORAGE_URL}&v=3`,
  ]);
});

test('mergeRepairPhotosIntoLocalMap syncs incoming cloud photos in real time without losing legacy local photos', () => {
  const existingLocal = {
    rep_legacy: [SAMPLE_DATA_URL],
    rep_deleted: [SAMPLE_STORAGE_URL],
    rep_updated: [SAMPLE_DATA_URL],
  };

  const cloudTickets = [
    makeTicket({ id: 'rep_legacy', photos: undefined }),
    makeTicket({ id: 'rep_new_from_other_phone', photos: [SAMPLE_STORAGE_URL] }),
    makeTicket({ id: 'rep_updated', photos: [SAMPLE_STORAGE_URL, SAMPLE_STORAGE_URL_2] }),
    makeTicket({ id: 'rep_cleared', photos: [] }),
  ];

  const merged = mergeRepairPhotosIntoLocalMap(cloudTickets, existingLocal, {
    rep_deleted: '2026-03-02T10:00:00.000Z',
  });

  // Legacy ticket keeps its local photos (zero data loss)
  assert.deepEqual(merged.rep_legacy, [SAMPLE_DATA_URL]);
  // New ticket from another phone appears immediately
  assert.deepEqual(merged.rep_new_from_other_phone, [SAMPLE_STORAGE_URL]);
  // Updated ticket gets cloud Storage URLs
  assert.deepEqual(merged.rep_updated, [SAMPLE_STORAGE_URL, SAMPLE_STORAGE_URL_2]);
  // Explicitly deleted ticket's photos are removed
  assert.equal('rep_deleted' in merged, false);
  // Explicitly emptied photos stay empty
  assert.equal('rep_cleared' in merged, false);
});

test('resolveRepairPhotosForTicket prefers cloud photos and falls back to local cache', () => {
  assert.deepEqual(
    resolveRepairPhotosForTicket(
      { id: 'rep_1', photos: [SAMPLE_STORAGE_URL] },
      { rep_1: [SAMPLE_DATA_URL] }
    ),
    [SAMPLE_STORAGE_URL]
  );

  assert.deepEqual(
    resolveRepairPhotosForTicket(
      { id: 'rep_1', photos: undefined },
      { rep_1: [SAMPLE_DATA_URL] }
    ),
    [SAMPLE_DATA_URL]
  );
});

test('findLegacyTicketsNeedingPhotoBackfill detects only legacy tickets with undefined cloud photos', () => {
  const tickets = [
    makeTicket({ id: 'rep_legacy', photos: undefined }),
    makeTicket({ id: 'rep_already_cloud', photos: [SAMPLE_STORAGE_URL] }),
    makeTicket({ id: 'rep_explicitly_empty', photos: [] }),
  ];
  const localMap = {
    rep_legacy: [SAMPLE_DATA_URL],
    rep_already_cloud: [SAMPLE_DATA_URL],
    rep_explicitly_empty: [SAMPLE_DATA_URL],
  };

  const pending = findLegacyTicketsNeedingPhotoBackfill(tickets, localMap);
  assert.deepEqual(pending, [{ ticketId: 'rep_legacy', photos: [SAMPLE_DATA_URL] }]);
});

test('getRemovedStoragePhotoUrls returns only removed Firebase Storage URLs (never deletes retained or inline URLs)', () => {
  assert.equal(isFirebaseStoragePhotoUrl(SAMPLE_STORAGE_URL), true);
  assert.equal(isFirebaseStoragePhotoUrl(SAMPLE_DATA_URL), false);

  // Full deletion: returns all Storage URLs, ignores inline data URLs
  assert.deepEqual(
    getRemovedStoragePhotoUrls([SAMPLE_STORAGE_URL, SAMPLE_DATA_URL, SAMPLE_STORAGE_URL_2], []),
    [SAMPLE_STORAGE_URL, SAMPLE_STORAGE_URL_2]
  );

  // Partial edit: keeps retained URL, returns only the removed one
  assert.deepEqual(
    getRemovedStoragePhotoUrls([SAMPLE_STORAGE_URL, SAMPLE_STORAGE_URL_2], [SAMPLE_STORAGE_URL]),
    [SAMPLE_STORAGE_URL_2]
  );
});

test('attachMissingLocalPhotosToTickets preserves local photos on legacy tickets before merge', () => {
  const tickets = [
    makeTicket({ id: 'rep_1', photos: undefined }),
    makeTicket({ id: 'rep_2', photos: [SAMPLE_STORAGE_URL] }),
  ];
  const hydrated = attachMissingLocalPhotosToTickets(tickets, {
    rep_1: [SAMPLE_DATA_URL],
  });
  assert.deepEqual(hydrated[0].photos, [SAMPLE_DATA_URL]);
  assert.deepEqual(hydrated[1].photos, [SAMPLE_STORAGE_URL]);
});
