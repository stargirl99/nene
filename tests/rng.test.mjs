import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../overlay/actor/rng.ts';

test('mulberry32 is deterministic for the same seed and stays in [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const seqA = Array.from({ length: 5 }, () => a());
  const seqB = Array.from({ length: 5 }, () => b());
  assert.deepEqual(seqA, seqB);
  for (let i = 0; i < 200; i++) {
    const v = a();
    assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
  }
});

