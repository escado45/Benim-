import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  LoginRateLimiter,
  MAX_DEALERS,
  canAddDealer,
  constantTimeCompare,
  hashSecret,
  signSessionToken,
  validateNewDealerInput,
  verifySecret,
  verifySessionToken,
} from './dealerSecurity';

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

test('signed session token validates integrity, iat, expiry, and detects tampering', () => {
  const key = crypto.randomBytes(32);
  const token = signSessionToken({ role: 'dealer', sub: 'dlr-1', sv: 2, gsv: 1 }, key, 600);
  const verified = verifySessionToken(token, key);
  assert.ok(verified);
  assert.equal(verified.role, 'dealer');
  assert.equal(verified.sub, 'dlr-1');
  assert.equal(verified.sv, 2);
  assert.ok(verified.iat > 0);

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
