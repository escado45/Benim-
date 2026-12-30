import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateDealerPassword,
  maskPasswordForDisplay,
  validateAdminDealerPasswordChange,
} from './dealerDirectory';

describe('Super Admin dealer password management helpers', () => {
  it('accepts valid current, new, and matching confirm passwords', () => {
    const res = validateAdminDealerPasswordChange({
      currentPassword: '  OldPass123  ',
      newPassword: '  NewPass456  ',
      confirmPassword: '  NewPass456  ',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.currentPassword, 'OldPass123');
      assert.equal(res.newPassword, 'NewPass456');
    }
  });

  it('rejects missing or too-short current password', () => {
    const res = validateAdminDealerPasswordChange({
      currentPassword: '123',
      newPassword: 'NewPass456',
      confirmPassword: 'NewPass456',
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /mevcut şifre/i);
    }
  });

  it('rejects new password shorter than 6 characters', () => {
    const res = validateAdminDealerPasswordChange({
      currentPassword: 'OldPass123',
      newPassword: '12345',
      confirmPassword: '12345',
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /en az 6 karakter/i);
    }
  });

  it('rejects mismatched confirmation password', () => {
    const res = validateAdminDealerPasswordChange({
      currentPassword: 'OldPass123',
      newPassword: 'NewPass456',
      confirmPassword: 'Different789',
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /eşleşmiyor/i);
    }
  });

  it('rejects when new password is identical to current password', () => {
    const res = validateAdminDealerPasswordChange({
      currentPassword: 'SamePass123',
      newPassword: 'SamePass123',
      confirmPassword: 'SamePass123',
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /farklı olmalıdır/i);
    }
  });

  it('masks password by default and reveals exact password when toggled', () => {
    assert.equal(maskPasswordForDisplay('', false), '');
    assert.equal(maskPasswordForDisplay(undefined, true), '');
    assert.equal(maskPasswordForDisplay('Ab12', false), '••••••');
    assert.equal(maskPasswordForDisplay('Cadde2026!', false), '••••••••••');
    assert.equal(maskPasswordForDisplay('Cadde2026!', true), 'Cadde2026!');
  });

  it('generates readable passwords with at least 6 characters', () => {
    const p1 = generateDealerPassword(1);
    const p2 = generateDealerPassword(42);
    assert.ok(p1.length >= 7 && p1.length <= 16);
    assert.ok(p2.length >= 7 && p2.length <= 16);
    assert.notEqual(p1, p2);
    assert.match(p1, /^[A-Z][a-z]+\d{4}$/);
  });
});
