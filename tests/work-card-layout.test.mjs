import test from 'node:test';
import assert from 'node:assert/strict';
import { formatHeaderMeta, trimCardIds } from '../overlay/work-card-helpers.ts';

test('formatHeaderMeta formats edit, write, and command headers cleanly', () => {
  assert.deepEqual(
    formatHeaderMeta({ id: '1', ts: 1, conv: 'c', kind: 'edit', file: 'b/x.ts', added: 3, removed: 2 }),
    { label: 'b/x.ts', added: '+3', removed: '−2', badge: '' }
  );
  assert.deepEqual(
    formatHeaderMeta({
      id: '2',
      ts: 1,
      conv: 'c',
      kind: 'write',
      file: 'b/x.ts',
      preview: 'a\nb\nc',
      truncated: true,
    }),
    { label: 'b/x.ts', added: '', removed: '', badge: 'new · 3 lines · truncated' }
  );
  const cmd = formatHeaderMeta({
    id: '3',
    ts: 1,
    conv: 'c',
    kind: 'command',
    command: 'npm test',
    exitCode: 0,
  });
  assert.equal(cmd.label, '$ npm test');
  assert.equal(cmd.badge, 'exit 0');
});

test('trimCardIds enforces max 3 newest cards', () => {
  assert.deepEqual(trimCardIds(['c4', 'c3', 'c2', 'c1'], 3), {
    keep: ['c4', 'c3', 'c2'],
    evict: ['c1'],
  });
});

test('formatHeaderMeta handles failed command items with error digest and location metadata', () => {
  const cmd = formatHeaderMeta({
    id: 'cmd-err',
    ts: 2,
    conv: 'c',
    kind: 'command',
    command: 'npm test',
    exitCode: 1,
    errorDigest: 'a test assertion failed',
    errorLocation: { file: '/repo/tests/foo.test.mjs', line: 12 },
  });
  assert.equal(cmd.label, '$ npm test');
  assert.equal(cmd.badge, 'exit 1');
});

