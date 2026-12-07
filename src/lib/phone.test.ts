import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { last4, maskedLast4, toE164 } from './phone';

describe('toE164', () => {
  it('adds the store country to a local number', () => {
    assert.equal(toE164('98201 23456', 'IN'), '+919820123456');
    assert.equal(toE164('098201-23456', 'IN'), '+919820123456');
  });
  it('keeps a number that already has a country code', () => {
    assert.equal(toE164('+44 7911 123456', 'IN'), '+447911123456');
    assert.equal(toE164('+91 98201 23456', 'GB'), '+919820123456');
  });
  it('refuses what isn’t a valid number', () => {
    assert.equal(toE164('12345', 'IN'), null);
    assert.equal(toE164('call me', 'IN'), null);
    assert.equal(toE164('', 'IN'), null);
    assert.equal(toE164(undefined, 'IN'), null);
  });
});

describe('masking', () => {
  it('shows only the last four digits', () => {
    assert.equal(last4('+919820123456'), '3456');
    assert.equal(maskedLast4('+919820123456'), '•••• 3456');
  });
});
