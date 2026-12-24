import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDataDir } from '../server/state.mjs';

test('resolveDataDir returns explicit path when provided', () => {
  assert.equal(resolveDataDir('C:/x'), 'C:/x');
});

