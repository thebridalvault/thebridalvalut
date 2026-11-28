import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { can, permissionsOf, type Principal } from '@/lib/auth/permissions';
import { setupSchema } from './auth';
import { containsEmailName, passwordStrength, PASSWORD_RULES } from './password';

/* Password policy (D-346) and the client-safe permission matrix. */

const setup = (email: string, password: string) =>
  setupSchema.safeParse({ setupToken: 't'.repeat(32), storeName: 'The Bridal Vault', name: 'Meera', email, password, confirm: password });

describe('password policy', () => {
  test('8+ characters with a capital, a number and a special character (D-346)', () => {
    assert.deepEqual(PASSWORD_RULES.map((r) => r.id), ['length', 'uppercase', 'number', 'special']);
    assert.ok(setup('owner@bridalvault.test', 'Bridalvault#123@123333').success, 'every rule met');
    assert.ok(setup('owner@bridalvault.test', 'Satin-Lace48').success, 'exactly 12 characters');
    assert.ok(!setup('owner@bridalvault.test', 'Satin-Lace4').success, 'under 12 characters');
    assert.ok(!setup('owner@bridalvault.test', 'satin-train-48').success, 'no capital');
    assert.ok(!setup('owner@bridalvault.test', 'Satin-Train').success, 'no number');
    assert.ok(!setup('owner@bridalvault.test', 'SatinTrain48').success, 'no special character');
    assert.ok(!setup('owner@bridalvault.test', 'Satin Train 48').success, 'a space is not a special character');
    assert.ok(!setup('owner@bridalvault.test', 'X1!'.repeat(43)).success, 'over 128 characters');
  });

  test('must not contain the name part of the email', () => {
    assert.ok(containsEmailName('meera.k-ivory-lace', 'meera.k@bridalvault.test'));
    assert.ok(containsEmailName('MEERA-and-the-lace', 'meera.k@bridalvault.test'));
    assert.ok(!containsEmailName('ivory-lace-veil', 'meera.k@bridalvault.test'));
    assert.ok(!containsEmailName('abc-ivory-lace', 'ab@bridalvault.test'), 'pieces under 4 letters are ignored');
    const r = setup('meera@bridalvault.test', 'Meera-Ivory-48');
    assert.ok(!r.success && r.error.issues.some((i) => i.path[0] === 'password'));
  });

  test('strength: every rule met is at least Strong; long is Very strong', () => {
    assert.equal(passwordStrength(''), 0);
    assert.equal(passwordStrength('satintrain'), 0);
    assert.equal(passwordStrength('satintrain48'), 1);
    assert.equal(passwordStrength('Satintrain48'), 2);
    assert.equal(passwordStrength('Satin-Lace48'), 3);
    assert.equal(passwordStrength('Satin-Train-48-Ivory'), 4);
  });
});

describe('permissions are deny-by-default', () => {
  test('an unknown principal or permission is denied', () => {
    assert.equal(can('superuser' as Principal, 'orders:read'), false);
    assert.equal(can('constructor' as Principal, 'orders:read'), false);
    assert.equal(can('staff', 'made:up' as never), false);
    assert.equal(permissionsOf('nobody' as Principal).size, 0);
  });
});
