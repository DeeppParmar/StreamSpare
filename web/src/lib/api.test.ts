import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getAccessToken, setAccessToken } from './api.ts';

describe('StreamSphere web auth token store', () => {
  it('stores JWT access token in memory only', () => {
    setAccessToken('jwt-sample');
    assert.equal(getAccessToken(), 'jwt-sample');
    setAccessToken(null);
    assert.equal(getAccessToken(), null);
  });
});
