import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyMetaError, failureText } from './meta-errors';

describe('classifyMetaError', () => {
  it('rate limits and outages retry', () => {
    for (const code of [130429, 131056, 131000, 131016, 80007]) assert.equal(classifyMetaError(400, code), 'retry', String(code));
    assert.equal(classifyMetaError(503, undefined), 'retry');
    assert.equal(classifyMetaError(429, undefined), 'retry');
  });
  it('token, policy and template problems alert the admin', () => {
    for (const code of [190, 10, 131042, 132001, 132015]) assert.equal(classifyMetaError(400, code), 'config', String(code));
    assert.equal(classifyMetaError(401, undefined), 'config');
  });
  it('an unreachable or blocking customer is never retried', () => {
    for (const code of [131026, 131050, 130403, 131049]) assert.equal(classifyMetaError(400, code), 'recipient', String(code));
  });
  it('a bad request is permanent', () => {
    assert.equal(classifyMetaError(400, 100), 'permanent');
    assert.equal(classifyMetaError(400, 132000), 'permanent');
  });
});

describe('failureText', () => {
  it('says what to do in plain words', () => {
    assert.match(failureText('131026'), /isn’t on WhatsApp/);
    assert.match(failureText('unknown_outcome'), /may have reached/);
    assert.match(failureText('999'), /code 999/);
  });
});
