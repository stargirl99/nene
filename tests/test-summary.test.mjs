import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTestSummary } from '../server/test-summary.mjs';

test('parseTestSummary parses node:test, jest, vitest, pytest, cargo, and go outputs', () => {
  assert.deepEqual(
    parseTestSummary('# tests 15\n# pass 12\n# fail 1\n# skipped 2\n'),
    { passed: 12, failed: 1, skipped: 2 }
  );
  assert.deepEqual(
    parseTestSummary('ℹ tests 10\nℹ pass 9\nℹ fail 1\nℹ skipped 0\n'),
    { passed: 9, failed: 1, skipped: 0 }
  );
  assert.deepEqual(
    parseTestSummary('Tests:       1 failed, 11 passed, 12 total'),
    { passed: 11, failed: 1, skipped: 0 }
  );
  assert.deepEqual(
    parseTestSummary('Tests  11 passed | 1 failed (12)'),
    { passed: 11, failed: 1, skipped: 0 }
  );
  assert.deepEqual(
    parseTestSummary('===== 5 passed, 1 failed, 2 skipped in 0.3s ====='),
    { passed: 5, failed: 1, skipped: 2 }
  );
  assert.deepEqual(
    parseTestSummary('test result: ok. 5 passed; 0 failed; 1 ignored; 0 measured'),
    { passed: 5, failed: 0, skipped: 1 }
  );
  assert.deepEqual(
    parseTestSummary('ok   github.com/acme/pkg/a  0.012s\nok   github.com/acme/pkg/b  0.045s\nFAIL github.com/acme/pkg/c  0.031s\n'),
    { passed: 2, failed: 1, skipped: 0 }
  );
});

test('parseTestSummary returns null for unrecognized output', () => {
  assert.equal(parseTestSummary(''), null);
  assert.equal(parseTestSummary('Built dist/app.html (295.8 KiB)\nok'), null);
  assert.equal(parseTestSummary('hello world 123 passed by'), null);
});

