import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  LoginRateLimiter,
  MAX_DEALERS,
  MAX_PRODUCT_PHOTOS,
  canAddDealer,
  constantTimeCompare,
  filterPublicApprovedListings,
  hashSecret,
  signSessionToken,
  validateDealerProductInput,
  validateNewDealerInput,
  verifySecret,
  verifySessionToken,
} from './dealerSecurity';

const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQg=';

test('scrypt secret hashing verifies matching secret and rejects wrong secret', () => {
  const hash1 = hashSecret('BayiSifre!99');
  const hash2 = hashSecret('BayiSifre!99');
  assert.notEqual(hash1, hash2, 'random salt should produce distinct hashes');
  assert.equal(verifySecret('BayiSifre!99', hash1), true);
  assert.equal(verifySecret('WrongPass', hash1), false);
  assert.equal(verifySecret('', hash1), false);
});

test('constantTimeCompare matches identical secrets and rejects differences', () => {
  assert.equal(constantTimeCompare('abc1234', 'abc1234'), true);
  assert.equal(constantTimeCompare('abc1234', 'abc1235'), false);
  assert.equal(constantTimeCompare('abc1234', ''), false);
});

test('signed session token validates integrity, expiry, and detects tampering', () => {
  const key = crypto.randomBytes(32);
  const token = signSessionToken({ role: 'dealer', sub: 'dlr-1', sv: 2, gsv: 1 }, key, 600);
  const verified = verifySessionToken(token, key);
  assert.ok(verified);
  assert.equal(verified.role, 'dealer');
  assert.equal(verified.sub, 'dlr-1');
  assert.equal(verified.sv, 2);

  // Tampered payload fails
  const tampered = `x${token.slice(1)}`;
  assert.equal(verifySessionToken(tampered, key), null);

  // Wrong key fails
  assert.equal(verifySessionToken(token, crypto.randomBytes(32)), null);

  // Expired token fails
  const futureEpoch = Math.floor(Date.now() / 1000) + 1000;
  assert.equal(verifySessionToken(token, key, futureEpoch), null);
});

test('25-dealer limit allows up to 25 dealers and blocks the 26th', () => {
  assert.equal(MAX_DEALERS, 25);
  assert.equal(canAddDealer(0), true);
  assert.equal(canAddDealer(24), true);
  assert.equal(canAddDealer(25), false);
  assert.equal(canAddDealer(30), false);
});

test('validateNewDealerInput validates email, username, and password constraints', () => {
  assert.equal(
    validateNewDealerInput({
      dealerName: 'Turgutlu GSM',
      email: 'bayi@turgutlugsm.com',
      phone: '0533 111 22 33',
      username: 'turgutlu_01',
      password: 'pass1234',
    }).valid,
    true
  );

  assert.equal(
    validateNewDealerInput({
      dealerName: 'Turgutlu GSM',
      email: 'gecersiz-mail',
      phone: '0533 111 22 33',
      username: 'turgutlu_01',
      password: 'pass1234',
    }).valid,
    false
  );

  assert.equal(
    validateNewDealerInput({
      dealerName: 'Turgutlu GSM',
      email: 'bayi@turgutlugsm.com',
      phone: '0533 111 22 33',
      username: 'hatalı kullanıcı!',
      password: 'pass1234',
    }).valid,
    false
  );
});

test('validateDealerProductInput enforces 1 to 4 photos, valid MIME, and concise description', () => {
  assert.equal(MAX_PRODUCT_PHOTOS, 4);

  // Valid with 4 photos
  assert.equal(
    validateDealerProductInput({
      title: 'iPhone 15 Pro 256 GB',
      price: 54000,
      description: 'Pil %95, kutulu, hatasız cihaz.',
      photos: [TINY_JPEG_DATA_URL, TINY_JPEG_DATA_URL, TINY_JPEG_DATA_URL, TINY_JPEG_DATA_URL],
    }).valid,
    true
  );

  // Rejects 5 photos
  assert.equal(
    validateDealerProductInput({
      title: 'iPhone 15 Pro 256 GB',
      price: 54000,
      description: 'Pil %95, kutulu, hatasız cihaz.',
      photos: [
        TINY_JPEG_DATA_URL,
        TINY_JPEG_DATA_URL,
        TINY_JPEG_DATA_URL,
        TINY_JPEG_DATA_URL,
        TINY_JPEG_DATA_URL,
      ],
    }).valid,
    false
  );

  // Rejects SVG / invalid MIME
  assert.equal(
    validateDealerProductInput({
      title: 'iPhone 15 Pro 256 GB',
      price: 54000,
      description: 'Pil %95, kutulu, hatasız cihaz.',
      photos: ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
    }).valid,
    false
  );

  // Rejects oversized description (>240)
  assert.equal(
    validateDealerProductInput({
      title: 'iPhone 15 Pro 256 GB',
      price: 54000,
      description: 'a'.repeat(241),
      photos: [TINY_JPEG_DATA_URL],
    }).valid,
    false
  );
});

test('filterPublicApprovedListings exposes ONLY admin-approved products', () => {
  const listings = [
    { id: '1', approvalStatus: 'pending' as const },
    { id: '2', approvalStatus: 'approved' as const },
    { id: '3', approvalStatus: 'rejected' as const },
    { id: '4', approvalStatus: 'approved' as const },
  ];
  const visible = filterPublicApprovedListings(listings);
  assert.deepEqual(
    visible.map((x) => x.id),
    ['2', '4']
  );
});

test('LoginRateLimiter locks out after 5 consecutive failures and resets on success', () => {
  const limiter = new LoginRateLimiter(5, 60_000);
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) {
    assert.equal(limiter.check('ip:1', t0).allowed, true);
    const res = limiter.recordFailure('ip:1', t0);
    assert.equal(res.locked, false);
  }
  const fifth = limiter.recordFailure('ip:1', t0);
  assert.equal(fifth.locked, true);
  assert.equal(limiter.check('ip:1', t0 + 1000).allowed, false);
  assert.equal(limiter.check('ip:1', t0 + 61_000).allowed, true);

  limiter.recordFailure('ip:2', t0);
  limiter.reset('ip:2');
  assert.equal(limiter.check('ip:2', t0).allowed, true);
});
