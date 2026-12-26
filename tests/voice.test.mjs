import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoice, voicePlan } from '../overlay/voice.ts';

function makeFakeAudioContext() {
  const nodes = [];
  const makeParam = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  return {
    currentTime: 1.0,
    sampleRate: 44100,
    state: 'running',
    destination: {},
    nodes,
    resume() {
      return Promise.resolve();
    },
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: makeParam(),
        stopped: false,
        disconnected: false,
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
        start() {},
        stop() {
          this.stopped = true;
        },
      };
      nodes.push(osc);
      return osc;
    },
    createGain() {
      const g = {
        gain: makeParam(),
        disconnected: false,
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
      };
      nodes.push(g);
      return g;
    },
    createBiquadFilter() {
      const f = {
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        disconnected: false,
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
      };
      nodes.push(f);
      return f;
    },
    createBufferCalls: 0,
    createBuffer(ch, len) {
      this.createBufferCalls += 1;
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    },
    createBufferSource() {
      const src = {
        buffer: null,
        stopped: false,
        disconnected: false,
        onended: null,
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
        start() {},
        stop() {
          this.stopped = true;
        },
      };
      nodes.push(src);
      return src;
    },
  };
}

test('voicePlan maps letters, spaces, punctuation pauses, skips digits, and caps at 80 chars', () => {
  const plan = voicePlan('hi there.', 520);
  // 7 letters: h, i, t, h, e, r, e (space adds 40ms gap on 'i', '.' adds 120ms gap on final 'e')
  assert.equal(plan.length, 7);
  assert.equal(plan[1].gap, 0.04);
  assert.equal(plan[6].gap, 0.12);
  assert.equal(plan[0].dur, 0.055);

  const digits = voicePlan('a12345b', 520);
  assert.equal(digits.length, 2);

  const capped = voicePlan('a'.repeat(160), 520);
  assert.equal(capped.length, 80);
});

test('createVoice cancels previous plan on rapid speak and supports double knock', () => {
  const ctx = makeFakeAudioContext();
  const voice = createVoice(ctx);
  voice.speak('hello world', 'nene');
  const firstBatch = [...ctx.nodes];
  assert.ok(firstBatch.length >= 10);

  voice.speak('next!', 'muka');
  for (const n of firstBatch.filter((x) => 'stopped' in x)) {
    assert.equal(n.stopped, true, 'previous scheduled oscillators must be stopped on cancel');
  }

  const beforeKnock = ctx.nodes.length;
  voice.playDoubleKnock();
  const knockSources = ctx.nodes.slice(beforeKnock).filter((n) => 'buffer' in n);
  assert.equal(knockSources.length, 2, 'double knock schedules 2 noise bursts');
});

test('createVoice disconnects filter and gain nodes on cancel/onended and knock cancels speech', () => {
  const ctx = makeFakeAudioContext();
  const voice = createVoice(ctx);
  voice.speak('hello', 'nene');
  const firstBatch = [...ctx.nodes];

  // Knock cancels ongoing speech and disconnects all its nodes (including filter & gains)
  voice.playDoubleKnock();
  for (const n of firstBatch) {
    assert.equal(n.disconnected, true, 'all nodes from canceled speech must disconnect');
  }

  // Ending knock bursts disconnects their filter/gain/source nodes via onended
  const knockNodes = ctx.nodes.slice(firstBatch.length);
  const knockSources = knockNodes.filter((n) => 'buffer' in n);
  assert.equal(knockSources.length, 2);
  for (const src of knockSources) {
    assert.equal(typeof src.onended, 'function', 'knock source must attach onended cleanup');
    src.onended();
  }
  for (const n of knockNodes) {
    assert.equal(n.disconnected, true, 'knock filter/gain/source must disconnect onended');
  }

  // Repeated knocks reuse the cached AudioBuffer
  const beforeSecondKnock = ctx.createBufferCalls;
  voice.playDoubleKnock();
  voice.playDoubleKnock();
  assert.equal(ctx.createBufferCalls, beforeSecondKnock, 'double knock must reuse cached noise buffer');
});

