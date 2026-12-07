import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePassword } from '../lib/studyhub/auth-store.mjs';
import { meetsPasswordPolicy } from '../lib/studyhub/password-policy.mjs';
import { generateAccountPassword } from '../scripts/account-password.mjs';

test('new passwords require six characters, a Latin capital, a digit and a symbol', () => {
  for (const password of [
    null,
    'Ab1!x',
    'abc12!',
    'Aabcd!',
    'Ab1234',
    'Бала1!',
    'Ab123 ',
    'A1!xx' + 'x'.repeat(124),
  ]) {
    assert.equal(meetsPasswordPolicy(password), false);
    assert.throws(() => validatePassword(password), { code: 'INVALID_PASSWORD' });
  }
  for (const password of [
    'Ab12!x',
    'AB123!',
    'Q12§су',
    'A2!'.padEnd(128, 'x'),
    generateAccountPassword(),
  ]) {
    assert.equal(validatePassword(password), password);
  }
});
