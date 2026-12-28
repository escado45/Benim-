import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SECRET_ADMIN_TAP_TARGET,
  SUPER_ADMIN_EMAIL,
  advanceSecretTapState,
  createInitialSecretTapState,
  isSuperAdminEmail,
} from './secretAdminGesture';

test('advanceSecretTapState unlocks on exactly 9 consecutive taps within window', () => {
  let state = createInitialSecretTapState();
  let t = 1000;

  for (let i = 1; i < SECRET_ADMIN_TAP_TARGET; i += 1) {
    const res = advanceSecretTapState(state, t);
    assert.equal(res.unlocked, false, `Should not unlock at tap ${i}`);
    assert.equal(res.nextState.count, i);
    state = res.nextState;
    t += 300;
  }

  const ninth = advanceSecretTapState(state, t);
  assert.equal(ninth.unlocked, true);
  assert.equal(ninth.nextState.count, 0);
});

test('advanceSecretTapState resets count when pause exceeds window', () => {
  let state = createInitialSecretTapState();
  let t = 1000;

  for (let i = 0; i < 6; i += 1) {
    state = advanceSecretTapState(state, t).nextState;
    t += 200;
  }
  assert.equal(state.count, 6);

  // Pause 3 seconds (> 2.5s window)
  const afterPause = advanceSecretTapState(state, t + 3000);
  assert.equal(afterPause.unlocked, false);
  assert.equal(afterPause.nextState.count, 1);
});

test('isSuperAdminEmail strictly allows only the designated Super Admin account', () => {
  assert.equal(isSuperAdminEmail(SUPER_ADMIN_EMAIL), true);
  assert.equal(isSuperAdminEmail('  CyberUfi@Gmail.COM '), true);
  assert.equal(isSuperAdminEmail('bayi@gmail.com'), false);
  assert.equal(isSuperAdminEmail(''), false);
  assert.equal(isSuperAdminEmail(null), false);
});
