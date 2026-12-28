import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFirebaseErrorCode, formatFirebaseAuthError } from './firebaseErrorMapper';

test('auth/operation-not-allowed explicitly reports active projectId and raw Firebase code', () => {
  const msg = formatFirebaseAuthError(
    { code: 'auth/operation-not-allowed', message: 'Firebase: Error (auth/operation-not-allowed).' },
    'adept-analogy-z7jcg'
  );
  assert.ok(msg.includes('adept-analogy-z7jcg'));
  assert.ok(msg.includes('[auth/operation-not-allowed]'));
});

test('PASSWORD_LOGIN_DISABLED REST error maps to auth/operation-not-allowed', () => {
  const err = new Error('PASSWORD_LOGIN_DISABLED');
  assert.equal(extractFirebaseErrorCode(err), 'auth/operation-not-allowed');
  const msg = formatFirebaseAuthError(err, 'adept-analogy-z7jcg');
  assert.ok(msg.includes('adept-analogy-z7jcg'));
  assert.ok(msg.includes('[auth/operation-not-allowed]'));
});

test('auth/invalid-credential reports real code and projectId', () => {
  const msg = formatFirebaseAuthError(
    { code: 'auth/invalid-credential' },
    'adept-analogy-z7jcg'
  );
  assert.ok(msg.includes('adept-analogy-z7jcg'));
  assert.ok(msg.includes('[auth/invalid-credential]'));
});

test('permission-denied Firestore error is surfaced honestly without swallowing', () => {
  const msg = formatFirebaseAuthError(
    new Error('Missing or insufficient permissions.'),
    'adept-analogy-z7jcg'
  );
  assert.ok(msg.includes('[permission-denied]'));
});

test('unknown Firebase error code is preserved in brackets', () => {
  const msg = formatFirebaseAuthError(
    { code: 'auth/custom-provider-error' },
    'adept-analogy-z7jcg'
  );
  assert.ok(msg.includes('[auth/custom-provider-error]'));
});
