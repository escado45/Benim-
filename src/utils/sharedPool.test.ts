import test from 'node:test';
import assert from 'node:assert/strict';
import type { PoolProduct } from '../types/shop';
import {
  buildPoolWhatsAppMessage,
  buildPoolWhatsAppUrl,
  canUserCreatePoolProduct,
  canUserManagePoolProduct,
  canUserSeePoolProduct,
  filterAndSortPoolProducts,
  formatTurkishWhatsAppPhone,
  isValidPoolImageEntry,
  resolveInitialApprovalStatus,
  validatePoolProductInput,
} from './sharedPool';

const SAMPLE_PRODUCTS: PoolProduct[] = [
  {
    productId: 'pool_1',
    ownerUid: 'dealer_a',
    ownerName: 'Ege İletişim',
    ownerPhone: '0532 111 22 33',
    ownerCity: 'İzmir',
    ownerDealerId: 'BAYI-35-1001',
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    storage: '256 GB',
    color: 'Natürel Titanyum',
    condition: 'İkinci El',
    price: 58000,
    description: 'Pil sağlığı %96, çiziksiz TR cihazı.',
    images: ['https://example.com/1.jpg'],
    approvalStatus: 'approved',
    rejectionReason: '',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  },
  {
    productId: 'pool_2',
    ownerUid: 'dealer_b',
    ownerName: 'Anadolu GSM',
    ownerPhone: '0531 388 55 90',
    ownerCity: 'Ankara',
    ownerDealerId: 'BAYI-06-2002',
    brand: 'Samsung',
    model: 'Galaxy S24 Ultra',
    storage: '512 GB',
    color: 'Titanyum Siyah',
    condition: 'Sıfır',
    price: 64500,
    description: 'Kapalı kutu faturalı garantili cihaz.',
    images: [],
    approvalStatus: 'approved',
    rejectionReason: '',
    createdAt: '2026-12-25T12:00:00.000Z',
    updatedAt: '2026-12-25T12:00:00.000Z',
  },
  {
    productId: 'pool_3',
    ownerUid: 'dealer_a',
    ownerName: 'Ege İletişim',
    ownerPhone: '0532 111 22 33',
    ownerCity: 'İzmir',
    ownerDealerId: 'BAYI-35-1001',
    brand: 'Xiaomi',
    model: 'Redmi Note 13 Pro',
    storage: '256 GB',
    color: 'Siyah',
    condition: 'Yurt Dışı',
    price: 12500,
    description: 'Kayıtsız sıfır kutulu, hızlı şarj adaptörlü.',
    images: [],
    approvalStatus: 'pending',
    rejectionReason: '',
    createdAt: '2026-12-22T09:00:00.000Z',
    updatedAt: '2026-12-22T09:00:00.000Z',
  },
];

test('filterAndSortPoolProducts sorts newest first by default', () => {
  const res = filterAndSortPoolProducts(SAMPLE_PRODUCTS, {});
  assert.deepEqual(
    res.map((p) => p.productId),
    ['pool_2', 'pool_3', 'pool_1']
  );
});

test('filterAndSortPoolProducts searches across brand, model, and description with Turkish I/İ/ı/i and diacritic folding', () => {
  assert.deepEqual(
    filterAndSortPoolProducts(SAMPLE_PRODUCTS, { search: 'IPHONE' }).map((p) => p.productId),
    ['pool_1']
  );
  assert.deepEqual(
    filterAndSortPoolProducts(SAMPLE_PRODUCTS, { search: 'İPHONE 15' }).map((p) => p.productId),
    ['pool_1']
  );
  assert.deepEqual(
    filterAndSortPoolProducts(SAMPLE_PRODUCTS, { search: 'XİAOMİ' }).map((p) => p.productId),
    ['pool_3']
  );
  assert.deepEqual(
    filterAndSortPoolProducts(SAMPLE_PRODUCTS, { search: 'S24 ULTRA' }).map((p) => p.productId),
    ['pool_2']
  );
  assert.deepEqual(
    filterAndSortPoolProducts(SAMPLE_PRODUCTS, { search: 'hizli sarj' }).map((p) => p.productId),
    ['pool_3']
  );
  assert.deepEqual(
    filterAndSortPoolProducts(SAMPLE_PRODUCTS, { search: 'iphone pil' }).map((p) => p.productId),
    ['pool_1']
  );
});

test('filterAndSortPoolProducts filters by approvalStatus, min/max price, and sorts by price asc/desc', () => {
  const approvedOnly = filterAndSortPoolProducts(SAMPLE_PRODUCTS, { approvalStatus: 'approved' });
  assert.deepEqual(approvedOnly.map((p) => p.productId), ['pool_2', 'pool_1']);

  const pendingOnly = filterAndSortPoolProducts(SAMPLE_PRODUCTS, { approvalStatus: 'pending' });
  assert.deepEqual(pendingOnly.map((p) => p.productId), ['pool_3']);

  const ranged = filterAndSortPoolProducts(SAMPLE_PRODUCTS, {
    minPrice: '15000',
    maxPrice: '60000',
  });
  assert.deepEqual(ranged.map((p) => p.productId), ['pool_1']);

  const asc = filterAndSortPoolProducts(SAMPLE_PRODUCTS, { sort: 'price-asc' });
  assert.deepEqual(asc.map((p) => p.productId), ['pool_3', 'pool_1', 'pool_2']);

  const desc = filterAndSortPoolProducts(SAMPLE_PRODUCTS, { sort: 'price-desc' });
  assert.deepEqual(desc.map((p) => p.productId), ['pool_2', 'pool_1', 'pool_3']);
});

test('validatePoolProductInput validates required fields, max 4 images, and Storage or data:image URLs', () => {
  const valid = validatePoolProductInput({
    brand: 'Apple',
    model: 'iPhone 14',
    storage: '128 GB',
    color: 'Mavi',
    condition: 'İkinci El',
    price: '32500',
    description: 'Temiz cihaz',
    images: ['https://a.com/1.jpg', 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.normalized.price, 32500);
    assert.equal(valid.normalized.images.length, 2);
  }

  assert.equal(isValidPoolImageEntry('javascript:alert(1)'), false);
  assert.equal(isValidPoolImageEntry('https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg'), true);
  assert.equal(isValidPoolImageEntry('data:image/jpeg;base64,abc123'), true);

  const tooManyImages = validatePoolProductInput(
    {
      brand: 'Apple',
      model: 'iPhone 14',
      storage: '128 GB',
      color: 'Mavi',
      condition: 'İkinci El',
      price: 32500,
      description: '',
      images: ['https://a.com/1.jpg', 'https://a.com/2.jpg', 'https://a.com/3.jpg'],
    },
    2
  );
  assert.equal(tooManyImages.ok, false);
});

test('formatTurkishWhatsAppPhone and buildPoolWhatsAppUrl produce valid wa.me links', () => {
  assert.equal(formatTurkishWhatsAppPhone('0531 388 55 90'), '905313885590');
  assert.equal(formatTurkishWhatsAppPhone('+90 (532) 111 22 33'), '905321112233');
  assert.equal(formatTurkishWhatsAppPhone('5313885590'), '905313885590');
  assert.equal(formatTurkishWhatsAppPhone(''), '');

  const msg = buildPoolWhatsAppMessage(SAMPLE_PRODUCTS[0]);
  assert.ok(msg.includes('Apple iPhone 15 Pro'));
  assert.ok(msg.includes('256 GB'));

  const url = buildPoolWhatsAppUrl(SAMPLE_PRODUCTS[1]);
  assert.ok(url?.startsWith('https://wa.me/905313885590?text='));
  assert.ok(url?.includes(encodeURIComponent('Samsung Galaxy S24 Ultra')));

  const missingPhone = buildPoolWhatsAppUrl({ ...SAMPLE_PRODUCTS[0], ownerPhone: '' });
  assert.equal(missingPhone, null);
});

test('Approval workflow and RBAC helpers enforce pending submission, visibility, and ownership rules', () => {
  const admin = { uid: 'admin_1', isSuperAdmin: true, isActiveDealer: false, canSharePool: false };
  const authDealerA = { uid: 'dealer_a', isSuperAdmin: false, isActiveDealer: true, canSharePool: true };
  const authDealerB = { uid: 'dealer_b', isSuperAdmin: false, isActiveDealer: true, canSharePool: false };
  const frozenDealer = { uid: 'dealer_a', isSuperAdmin: false, isActiveDealer: false, canSharePool: true };

  // Initial approval status: dealer -> pending, admin -> approved
  assert.equal(resolveInitialApprovalStatus(false), 'pending');
  assert.equal(resolveInitialApprovalStatus(true), 'approved');

  // Create permission
  assert.equal(canUserCreatePoolProduct(admin), true);
  assert.equal(canUserCreatePoolProduct(authDealerA), true);
  assert.equal(canUserCreatePoolProduct(authDealerB), false);
  assert.equal(canUserCreatePoolProduct(frozenDealer), false);

  // Visibility: dealer_a sees own pending pool_3, dealer_b does NOT see dealer_a's pending pool_3, admin sees all
  assert.equal(canUserSeePoolProduct(admin, SAMPLE_PRODUCTS[2]), true);
  assert.equal(canUserSeePoolProduct(authDealerA, SAMPLE_PRODUCTS[2]), true);
  assert.equal(canUserSeePoolProduct(authDealerB, SAMPLE_PRODUCTS[2]), false);
  assert.equal(canUserSeePoolProduct(authDealerB, SAMPLE_PRODUCTS[0]), true);

  // Edit / Delete permission
  assert.equal(canUserManagePoolProduct(admin, SAMPLE_PRODUCTS[0]), true);
  assert.equal(canUserManagePoolProduct(admin, SAMPLE_PRODUCTS[1]), true);
  assert.equal(canUserManagePoolProduct(authDealerA, SAMPLE_PRODUCTS[0]), true);
  assert.equal(canUserManagePoolProduct(authDealerA, SAMPLE_PRODUCTS[1]), false);
  assert.equal(canUserManagePoolProduct(authDealerB, SAMPLE_PRODUCTS[1]), true);
  assert.equal(canUserManagePoolProduct(authDealerB, SAMPLE_PRODUCTS[0]), false);
  assert.equal(canUserManagePoolProduct(frozenDealer, SAMPLE_PRODUCTS[0]), false);
});
