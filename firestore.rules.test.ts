import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ID_PATTERN,
  validateAccessoryInput,
  validateCashEntryInput,
  validateCreditInput,
  validateDeviceInput,
  validateRepairInput,
  validateSharedDeviceInput,
} from './src/utils/shopLogic';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8')) as {
  firestore: Record<string, unknown>;
};

test('firestore.rules starts with default-deny catch-all and enforces verified email ownership', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /function isValidId\(id\)/);
});

test('every collection in firebase-blueprint.json has an explicit match block and scoped list rule', () => {
  const collections = Object.keys(blueprint.firestore).map((p) => p.split('/')[1]);
  assert.deepEqual(
    collections.sort(),
    ['accessories', 'cash_entries', 'credits', 'dealer_products', 'devices', 'repairs', 'shared_devices']
  );

  for (const col of collections) {
    assert.match(
      rulesText,
      new RegExp(`match /${col}/\\{[a-zA-Z]+\\}`),
      `Missing match block for collection ${col}`
    );
  }
  // Ensure no blanket allow list: if isSignedIn();
  assert.doesNotMatch(rulesText, /allow list:\s*if\s+isSignedIn\(\)\s*;/);
  assert.doesNotMatch(rulesText, /allow read:\s*if\s+isSignedIn\(\)\s*;/);
});

test('terminal states lock updates in firestore.rules', () => {
  assert.match(rulesText, /existing\(\)\.status != 'Teslim Edildi'/);
  assert.match(rulesText, /existing\(\)\.status != 'Satıldı'/);
  assert.match(rulesText, /existing\(\)\.status != 'Kapandı'/);
  assert.match(rulesText, /data\.qrCode is string && data\.qrCode\.size\(\) <= 120/);
  assert.match(rulesText, /data\.visualNotes is string && data\.visualNotes\.size\(\) <= 300/);
  assert.match(rulesText, /data\.warrantyMonths in \[1, 3, 6, 9\]/);
  assert.match(rulesText, /data\.warrantyEndsAt is string && data\.warrantyEndsAt\.size\(\) <= 40/);
});

test('Dirty Dozen client validators reject poisoned IDs, oversized strings, and invalid amounts', () => {
  assert.equal(ID_PATTERN.test('valid_id-123'), true);
  assert.equal(ID_PATTERN.test('bad id/with spaces'), false);
  assert.equal(ID_PATTERN.test(''), false);

  assert.equal(
    validateRepairInput({
      customerName: 'X'.repeat(101),
      phone: '05321234567',
      deviceModel: 'Galaxy S24',
      imei: '',
      issue: 'Ekran',
      estimatedPrice: 1000,
      deposit: 0,
      notes: '',
    }).valid,
    false
  );

  assert.equal(
    validateAccessoryInput({
      name: 'Kılıf',
      costPrice: -10,
      salePrice: 100,
      stock: 5,
      minStock: 2,
    }).valid,
    false
  );

  assert.equal(
    validateDeviceInput({
      brandModel: 'A',
      specs: '',
      imei: '',
      buyPrice: 1000,
      sellPrice: 2000,
    }).valid,
    false
  );

  assert.equal(
    validateSharedDeviceInput({
      dealerName: 'Cadde GSM',
      brandModel: 'S24',
      specs: '',
      poolPrice: -1,
      contactPhone: '',
      notes: '',
    }).valid,
    false
  );

  assert.equal(
    validateCreditInput({
      customerName: 'Mehmet',
      phone: '05321234567',
      description: 'Borç',
      totalAmount: 1000,
      paidAmount: 1200,
    }).valid,
    false
  );

  assert.equal(
    validateCashEntryInput({
      type: 'Gelir',
      description: 'Test',
      amount: 0,
    }).valid,
    false
  );
});
