import test from 'node:test';
import assert from 'node:assert/strict';

import { COPY } from '../ui-shared/copy.mjs';

const REQUIRED_KEYS = [
  'logEmpty',
  'workEmpty',
  'commandsEmpty',
  'turnEmpty',
  'diaryOffline',
  'dockFocus',
  'dockIdle',
  'previewBanner',
  'approvalHead',
  'notesEmpty',
  'recapCopied',
];

test('COPY deck values are lowercase, concise, and free of trailing ellipses', () => {
  for (const key of REQUIRED_KEYS) {
    assert.equal(typeof COPY[key], 'string', `missing COPY.${key}`);
    assert.ok(COPY[key].length > 0, `empty COPY.${key}`);
  }

  for (const [key, val] of Object.entries(COPY)) {
    assert.equal(val, val.toLowerCase(), `COPY.${key} must be lowercase: "${val}"`);
    assert.ok(val.length <= 80, `COPY.${key} exceeds 80 chars (${val.length})`);
    assert.equal(val.endsWith('...'), false, `COPY.${key} must not end with "..."`);
  }
});

