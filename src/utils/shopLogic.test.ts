import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCreditPayment,
  calculateWarrantyEndDate,
  computeAccessorySummary,
  computeCashSummary,
  computeCreditSummary,
  computeRepairGroupCounts,
  computeRepairSummary,
  filterAccessoriesLocally,
  findAccessoryByQrCode,
  formatTRY,
  getNextRepairStatus,
  getRepairAutoCashId,
  getRepairAutoCreditId,
  getWarrantyStatus,
  matchesRepairGroup,
  validateAccessoryInput,
  validateCashEntryInput,
  validateCreditInput,
  validateRepairInput,
} from './shopLogic';
import { createInitialShopData } from '../data/seedData';

test('formatTRY formats Turkish Lira cleanly without decimals', () => {
  assert.equal(formatTRY(0), '0 ₺');
  assert.equal(formatTRY(8500), '8.500 ₺');
  assert.equal(formatTRY(25900), '25.900 ₺');
});

test('repair status progression follows valid lifecycle and stops at terminal state', () => {
  assert.equal(getNextRepairStatus('Beklemede'), 'İşlemde');
  assert.equal(getNextRepairStatus('Parça Bekliyor'), 'İşlemde');
  assert.equal(getNextRepairStatus('İşlemde'), 'Hazır');
  assert.equal(getNextRepairStatus('Hazır'), 'Teslim Edildi');
  assert.equal(getNextRepairStatus('Teslim Edildi'), null);
});

test('computeRepairSummary calculates delivered seed repairs and active remaining receivables', () => {
  const data = createInitialShopData();
  const seedSummary = computeRepairSummary(data.repairs);
  assert.equal(seedSummary.deliveredCount, 4);
  assert.equal(seedSummary.activeCount, 0);
  assert.equal(seedSummary.pendingReceivable, 0);

  const synthetic = computeRepairSummary([
    { ...data.repairs[0], status: 'Hazır', estimatedPrice: 8500, deposit: 2500 },
    { ...data.repairs[1], status: 'İşlemde', estimatedPrice: 1250, deposit: 0 },
    { ...data.repairs[2], status: 'Teslim Edildi', estimatedPrice: 4200, deposit: 4200 },
  ]);
  assert.equal(synthetic.activeCount, 2);
  assert.equal(synthetic.readyCount, 1);
  assert.equal(synthetic.deliveredCount, 1);
  assert.equal(synthetic.pendingReceivable, 7250);
});

test('computeAccessorySummary detects low stock items accurately', () => {
  const data = createInitialShopData();
  const summary = computeAccessorySummary(data.accessories);
  assert.equal(summary.totalSku, 4);
  assert.equal(summary.lowStockCount, 1);
  assert.equal(summary.totalStock, 14 + 32 + 3 + 7);
});

test('applyCreditPayment updates partial and full payments and rejects overpayment or closed accounts', () => {
  const data = createInitialShopData();
  const openCredit = data.credits[0]; // total 3200, paid 1200 -> remaining 2000

  const overpayment = applyCreditPayment(openCredit, 2500, '2026-12-27T12:00:00Z');
  assert.equal(overpayment.ok, false);

  const partial = applyCreditPayment(openCredit, 500, '2026-12-27T12:00:00Z');
  assert.equal(partial.ok, true);
  if (partial.ok) {
    assert.equal(partial.updated.paidAmount, 1700);
    assert.equal(partial.updated.status, 'Kısmi');
  }

  const full = applyCreditPayment(openCredit, 2000, '2026-12-27T12:00:00Z');
  assert.equal(full.ok, true);
  if (full.ok) {
    assert.equal(full.updated.paidAmount, 3200);
    assert.equal(full.updated.status, 'Kapandı');

    const afterClosed = applyCreditPayment(full.updated, 100, '2026-12-27T12:05:00Z');
    assert.equal(afterClosed.ok, false);
  }
});

test('computeCashSummary calculates net balance and payment method breakdown', () => {
  const data = createInitialShopData();
  const summary = computeCashSummary(data.cashEntries);
  assert.equal(summary.totalIncome, 2500 + 730 + 1200);
  assert.equal(summary.totalExpense, 1850);
  assert.equal(summary.netBalance, 2580);
  assert.equal(summary.nakitNet, 2500);
  assert.equal(summary.kartNet, 730);
  assert.equal(summary.havaleNet, 1200 - 1850);
});

test('computeCreditSummary sums remaining receivables accurately', () => {
  const data = createInitialShopData();
  const summary = computeCreditSummary(data.credits);
  assert.equal(summary.openCount, 2);
  assert.equal(summary.totalReceivable, 2000 + 1400);
});

test('blueprint-synchronized validators allow optional repair fields while enforcing bounds', () => {
  // All optional repair fields empty should be valid (Bilgilerin girilmesi zorunlu olmasın)
  assert.equal(validateRepairInput({}).valid, true);
  assert.equal(
    validateRepairInput({
      customerName: '',
      phone: '',
      issue: '',
      estimatedPrice: 0,
      warrantyMonths: 0,
    }).valid,
    true
  );

  // Excessive length or negative price should still be rejected
  assert.equal(
    validateRepairInput({
      customerName: 'A'.repeat(101),
      estimatedPrice: 1000,
    }).valid,
    false
  );
  assert.equal(
    validateRepairInput({
      estimatedPrice: -100,
    }).valid,
    false
  );

  assert.equal(
    validateRepairInput({
      customerName: 'Ali Yılmaz',
      phone: '05321112233',
      deviceModel: 'Galaxy S24',
      imei: '',
      issue: 'Ekran kırık',
      estimatedPrice: 1000,
      deposit: 1500, // deposit > estimatedPrice
      notes: '',
    }).valid,
    false
  );

  assert.equal(
    validateRepairInput({
      customerName: 'Ali Yılmaz',
      phone: '05321112233',
      deviceModel: 'Galaxy S24',
      imei: '358419204819204',
      issue: 'Ekran değişimi',
      estimatedPrice: 4500,
      deposit: 1000,
      notes: 'Hızlı teslim',
    }).valid,
    true
  );

  assert.equal(
    validateCashEntryInput({ type: 'Gelir', description: 'Satış', amount: -50 }).valid,
    false
  );
  assert.equal(
    validateCashEntryInput({ type: 'Gelir', description: 'Ekran tamiri', amount: 1500 }).valid,
    true
  );
  assert.equal(
    validateCreditInput({
      customerName: 'Veli Demir',
      phone: '05321112233',
      description: 'Kılıf veresiye',
      totalAmount: 500,
      paidAmount: 600,
    }).valid,
    false
  );
});

test('findAccessoryByQrCode matches case-insensitively, ignores separators, and handles EAN-13/UPC-A leading zeros', () => {
  const data = createInitialShopData();
  const found = findAccessoryByQrCode(data.accessories, '  cgsm-25w-001  ');
  assert.ok(found);
  assert.equal(found.id, 'acc_2001');

  // Separator-stripped match (e.g., scanner strips dashes/spaces)
  const stripped = findAccessoryByQrCode(data.accessories, 'CGSM25W001');
  assert.ok(stripped);
  assert.equal(stripped.id, 'acc_2001');

  // EAN-13 vs UPC-A leading zero equivalence
  const withEan = [
    ...data.accessories,
    { ...data.accessories[0], id: 'acc_ean', qrCode: '012345678905' },
  ];
  const eanHit = findAccessoryByQrCode(withEan, '12345678905');
  assert.ok(eanHit);
  assert.equal(eanHit.id, 'acc_ean');

  assert.equal(findAccessoryByQrCode(data.accessories, 'YOK-999'), null);
  assert.equal(findAccessoryByQrCode(data.accessories, '   '), null);
});

test('filterAccessoriesLocally searches name, category, visualNotes, and barcode with Turkish folding', () => {
  const data = createInitialShopData();
  const custom = [
    {
      ...data.accessories[0],
      id: 'acc_tr_1',
      name: 'İPhone 15 Şeffaf Silikon Kılıf',
      category: 'Kılıf' as const,
      qrCode: '8690001112223',
      visualNotes: 'Üst raf siyah kutu',
    },
    {
      ...data.accessories[0],
      id: 'acc_tr_2',
      name: 'Samsung 45W Hızlı Şarj Adaptörü',
      category: 'Şarj & Kablo' as const,
      qrCode: '8699998887776',
      visualNotes: 'Beyaz orijinal kutu',
    },
  ];

  assert.equal(filterAccessoriesLocally(custom, '').length, 2);
  assert.deepEqual(
    filterAccessoriesLocally(custom, 'iphone seffaf').map((x) => x.id),
    ['acc_tr_1']
  );
  assert.deepEqual(
    filterAccessoriesLocally(custom, '86999988').map((x) => x.id),
    ['acc_tr_2']
  );
  assert.deepEqual(
    filterAccessoriesLocally(custom, 'siyah kutu').map((x) => x.id),
    ['acc_tr_1']
  );
});

test('validateAccessoryInput enforces qrCode and visualNotes maxLength bounds', () => {
  assert.equal(
    validateAccessoryInput({
      name: '25W Adaptör',
      costPrice: 200,
      salePrice: 450,
      stock: 5,
      minStock: 2,
      qrCode: 'CGSM-123456',
      visualNotes: 'Siyah Type-C başlık',
    }).valid,
    true
  );

  assert.equal(
    validateAccessoryInput({
      name: '25W Adaptör',
      costPrice: 200,
      salePrice: 450,
      stock: 5,
      minStock: 2,
      qrCode: 'Q'.repeat(121),
    }).valid,
    false
  );

  assert.equal(
    validateAccessoryInput({
      name: '25W Adaptör',
      costPrice: 200,
      salePrice: 450,
      stock: 5,
      minStock: 2,
      visualNotes: 'V'.repeat(301),
    }).valid,
    false
  );
});

test('calculateWarrantyEndDate handles standard months and month-end clamping cleanly', () => {
  assert.equal(
    calculateWarrantyEndDate('2026-01-31T10:00:00.000Z', 1),
    '2026-02-28T10:00:00.000Z'
  );
  assert.equal(
    calculateWarrantyEndDate('2026-06-15T09:30:00.000Z', 3),
    '2026-09-15T09:30:00.000Z'
  );
  assert.equal(
    calculateWarrantyEndDate('2026-06-15T09:30:00.000Z', 9),
    '2027-03-15T09:30:00.000Z'
  );
});

test('getWarrantyStatus handles active, expired, and Garantisiz (0) warranties plus auto-group filters', () => {
  const refNow = new Date('2026-12-27T12:00:00.000Z');
  const active = getWarrantyStatus(
    {
      createdAt: '2026-12-20T12:00:00.000Z',
      warrantyMonths: 6,
      warrantyEndsAt: '2027-06-20T12:00:00.000Z',
    },
    refNow
  );
  assert.equal(active.isActive, true);
  assert.equal(active.isExpired, false);
  assert.equal(active.isNoWarranty, false);
  assert.equal(active.warrantyMonths, 6);
  assert.ok(active.remainingDays > 170);

  const expired = getWarrantyStatus(
    {
      createdAt: '2026-09-15T12:00:00.000Z',
      warrantyMonths: 1,
      warrantyEndsAt: '2026-10-15T12:00:00.000Z',
    },
    refNow
  );
  assert.equal(expired.isActive, false);
  assert.equal(expired.isExpired, true);
  assert.equal(expired.isNoWarranty, false);
  assert.equal(expired.remainingDays, 0);
  assert.equal(expired.warrantyMonths, 1);

  const none = getWarrantyStatus(
    {
      createdAt: '2026-12-20T12:00:00.000Z',
      warrantyMonths: 0,
      warrantyEndsAt: '',
    },
    refNow
  );
  assert.equal(none.isActive, false);
  assert.equal(none.isExpired, false);
  assert.equal(none.isNoWarranty, true);
  assert.equal(none.formattedEndDate, 'Garantisiz');
  assert.equal(calculateWarrantyEndDate('2026-12-20T12:00:00.000Z', 0), '');

  // Validate warrantyMonths enum (0, 1, 3, 6, 9 allowed)
  assert.equal(validateRepairInput({ warrantyMonths: 0 }).valid, true);
  assert.equal(validateRepairInput({ warrantyMonths: 6 }).valid, true);
  assert.equal(validateRepairInput({ warrantyMonths: 2 }).valid, false);

  // Auto-grouping counts and matching
  const seed = createInitialShopData();
  const sample = [
    { ...seed.repairs[0], id: 'r1', status: 'İşlemde' as const, warrantyMonths: 3 as const, warrantyEndsAt: '2027-03-20T12:00:00.000Z' },
    { ...seed.repairs[1], id: 'r2', status: 'Teslim Edildi' as const, warrantyMonths: 1 as const, warrantyEndsAt: '2026-10-15T12:00:00.000Z' },
    { ...seed.repairs[2], id: 'r3', status: 'Teslim Edildi' as const, warrantyMonths: 0 as const, warrantyEndsAt: '' },
  ];
  const counts = computeRepairGroupCounts(sample, refNow);
  assert.equal(counts.all, 3);
  assert.equal(counts.inProgress, 1);
  assert.equal(counts.delivered, 2);
  assert.equal(counts.warrantyActive, 1);
  assert.equal(counts.warrantyExpired, 1);

  assert.equal(matchesRepairGroup(sample[0], 'in-progress', refNow), true);
  assert.equal(matchesRepairGroup(sample[0], 'delivered', refNow), false);
  assert.equal(matchesRepairGroup(sample[1], 'warranty-expired', refNow), true);
  assert.equal(matchesRepairGroup(sample[2], 'warranty-active', refNow), false);
  assert.equal(matchesRepairGroup(sample[2], 'warranty-expired', refNow), false);
  assert.equal(getRepairAutoCreditId('rep_123'), 'crd_rep_123');
  assert.equal(getRepairAutoCashId('rep_123'), 'csh_rep_123');
});


