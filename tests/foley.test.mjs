import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLEY_MIN_GAP_MS, shouldPlayFoley, createFoley } from '../overlay/foley.ts';

function makeFakeAudioContext() {
  const nodes = [];
  const makeParam = () => {
    const calls = [];
    return {
      value: 0,
      calls,
      setValueAtTime(v, t) {
        this.value = v;
        calls.push({ op: 'set', v, t });
      },
      linearRampToValueAtTime(v, t) {
        calls.push({ op: 'linear', v, t });
      },
      exponentialRampToValueAtTime(v, t) {
        calls.push({ op: 'exp', v, t });
      },
    };
  };
  const ctx = {
    currentTime: 2.0,
    sampleRate: 44100,
    state: 'running',
    resumed: 0,
    destination: { kind: 'destination' },
    nodes,
    resume() {
      this.resumed += 1;
      return Promise.resolve();
    },
    createOscillator() {
      const osc = {
        kind: 'osc',
        type: 'sine',
        frequency: makeParam(),
        stopped: false,
        disconnected: false,
        onended: null,
        targets: [],
        connect(t) {
          this.targets.push(t);
        },
        disconnect() {
          this.disconnected = true;
        },
        start(t) {
          this.startTime = t;
        },
        stop(t) {
          this.stopTime = t;
          this.stopped = true;
        },
      };
      nodes.push(osc);
      return osc;
    },
    createGain() {
      const g = {
        kind: 'gain',
        gain: makeParam(),
        disconnected: false,
        targets: [],
        connect(t) {
          this.targets.push(t);
        },
        disconnect() {
          this.disconnected = true;
        },
      };
      nodes.push(g);
      return g;
    },
    createBiquadFilter() {
      const f = {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        disconnected: false,
        targets: [],
        connect(t) {
          this.targets.push(t);
        },
        disconnect() {
          this.disconnected = true;
        },
      };
      nodes.push(f);
      return f;
    },
    createBufferCalls: 0,
    createBuffer(ch, len, sr) {
      this.createBufferCalls += 1;
      const data = new Float32Array(len);
      return {
        numberOfChannels: ch,
        length: len,
        sampleRate: sr,
        getChannelData: () => data,
      };
    },
    createBufferSource() {
      const src = {
        kind: 'buffer',
        buffer: null,
        stopped: false,
        disconnected: false,
        onended: null,
        targets: [],
        connect(t) {
          this.targets.push(t);
        },
        disconnect() {
          this.disconnected = true;
        },
        start(t) {
          this.startTime = t;
        },
        stop(t) {
          this.stopTime = t;
          this.stopped = true;
        },
      };
      nodes.push(src);
      return src;
    },
  };
  return ctx;
}

test('shouldPlayFoley respects enabled, quiet modes, zero volume, and min gaps', () => {
  assert.deepEqual(FOLEY_MIN_GAP_MS, { thump: 250, clink: 4000, keyTap: 110 });

  const base = {
    enabled: true,
    focusMode: false,
    streamMode: false,
    sprintActive: false,
    volume: 0.25,
    lastAt: -Infinity,
    now: 1000,
  };

  assert.equal(shouldPlayFoley('thump', base), true);
  assert.equal(shouldPlayFoley('thump', { ...base, enabled: false }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, focusMode: true }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, streamMode: true }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, sprintActive: true }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, volume: 0 }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, volume: -0.1 }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, volume: Number.NaN }), false);

  assert.equal(shouldPlayFoley('thump', { ...base, lastAt: 800, now: 1049 }), false);
  assert.equal(shouldPlayFoley('thump', { ...base, lastAt: 800, now: 1050 }), true);

  assert.equal(shouldPlayFoley('clink', { ...base, lastAt: 1000, now: 4999 }), false);
  assert.equal(shouldPlayFoley('clink', { ...base, lastAt: 1000, now: 5000 }), true);

  assert.equal(shouldPlayFoley('keyTap', { ...base, lastAt: 1000, now: 1109 }), false);
  assert.equal(shouldPlayFoley('keyTap', { ...base, lastAt: 1000, now: 1110 }), true);
});

test('createFoley thump, clink, and keyTap use specified recipes and disconnect every node on onended', () => {
  const ctx = makeFakeAudioContext();
  const foley = createFoley(ctx);
  foley.setVolume(0.5);

  // thump: noise burst + 110->60Hz sine through 2400Hz lowpass, strength clamped [0.2, 1]
  foley.thump(0.05);
  const thumpNodes = ctx.nodes.slice();
  const thumpLowpass = thumpNodes.find((n) => n.kind === 'filter' && n.type === 'lowpass');
  assert.ok(thumpLowpass);
  assert.equal(thumpLowpass.frequency.value, 2400);
  const thumpOsc = thumpNodes.find((n) => n.kind === 'osc');
  assert.ok(thumpOsc);
  assert.equal(thumpOsc.type, 'sine');
  assert.equal(thumpOsc.frequency.calls[0].v, 110);
  assert.equal(thumpOsc.frequency.calls[1].v, 60);
  const thumpBuf = thumpNodes.find((n) => n.kind === 'buffer');
  assert.ok(thumpBuf && thumpBuf.buffer.length === Math.floor(44100 * 0.06));
  const expectedThumpPeak = 0.5 * 0.18 * 0.2;
  const thumpGains = thumpNodes.filter((n) => n.kind === 'gain');
  assert.ok(thumpGains.length >= 2);
  for (const g of thumpGains) {
    assert.ok(Math.abs(g.gain.calls[0].v - expectedThumpPeak) < 1e-6);
  }
  const thumpSources = thumpNodes.filter((n) => n.kind === 'osc' || n.kind === 'buffer');
  assert.equal(thumpSources.length, 2);
  for (const src of thumpSources) {
    assert.equal(typeof src.onended, 'function');
    src.onended();
  }
  for (const n of thumpNodes) {
    assert.equal(n.disconnected, true, `thump ${n.kind} must disconnect onended`);
  }

  // clink: 2100Hz and 3400Hz sines through 2400Hz lowpass
  const beforeClink = ctx.nodes.length;
  foley.clink();
  const clinkNodes = ctx.nodes.slice(beforeClink);
  const clinkOscs = clinkNodes.filter((n) => n.kind === 'osc');
  assert.equal(clinkOscs.length, 2);
  assert.deepEqual(
    clinkOscs.map((o) => o.frequency.calls[0].v).sort((a, b) => a - b),
    [2100, 3400]
  );
  const clinkLowpass = clinkNodes.find((n) => n.kind === 'filter' && n.type === 'lowpass');
  assert.equal(clinkLowpass?.frequency.value, 2400);
  const expectedClinkPeak = 0.5 * 0.06;
  for (const g of clinkNodes.filter((n) => n.kind === 'gain')) {
    assert.ok(Math.abs(g.gain.calls[0].v - expectedClinkPeak) < 1e-6);
  }
  for (const src of clinkOscs) {
    assert.equal(typeof src.onended, 'function');
    src.onended();
  }
  for (const n of clinkNodes) {
    assert.equal(n.disconnected, true, `clink ${n.kind} must disconnect onended`);
  }

  // keyTap: 12ms noise through bandpass 1800Hz Q 2 and 2400Hz lowpass
  const beforeTap = ctx.nodes.length;
  foley.keyTap();
  const tapNodes = ctx.nodes.slice(beforeTap);
  const tapBp = tapNodes.find((n) => n.kind === 'filter' && n.type === 'bandpass');
  assert.ok(tapBp);
  assert.equal(tapBp.frequency.value, 1800);
  assert.equal(tapBp.Q.value, 2);
  const tapLp = tapNodes.find((n) => n.kind === 'filter' && n.type === 'lowpass');
  assert.equal(tapLp?.frequency.value, 2400);
  const tapSrc = tapNodes.find((n) => n.kind === 'buffer');
  assert.ok(tapSrc && tapSrc.buffer.length === Math.floor(44100 * 0.012));
  const tapGain = tapNodes.find((n) => n.kind === 'gain');
  assert.ok(Math.abs(tapGain.gain.calls[0].v - 0.5 * 0.035) < 1e-6);
  tapSrc.onended();
  for (const n of tapNodes) {
    assert.equal(n.disconnected, true, `keyTap ${n.kind} must disconnect onended`);
  }
});

test('createFoley cancel disconnects active nodes, zero volume skips scheduling, and resumes suspended context', () => {
  const ctx = makeFakeAudioContext();
  ctx.state = 'suspended';
  const foley = createFoley(ctx);

  foley.thump(1);
  foley.clink();
  assert.equal(ctx.resumed, 2);
  const active = ctx.nodes.slice();
  assert.ok(active.length > 0);

  foley.cancel();
  for (const n of active) {
    assert.equal(n.disconnected, true);
    if (n.kind === 'osc' || n.kind === 'buffer') {
      assert.equal(n.stopped, true);
    }
  }

  const countBeforeZero = ctx.nodes.length;
  foley.setVolume(0);
  foley.thump(1);
  foley.clink();
  foley.keyTap();
  assert.equal(ctx.nodes.length, countBeforeZero);
});

test('createFoley caches noise AudioBuffers across repeated thump and keyTap hits', () => {
  const ctx = makeFakeAudioContext();
  const foley = createFoley(ctx);

  foley.thump(1);
  foley.thump(0.5);
  foley.thump(0.8);
  assert.equal(ctx.createBufferCalls, 1, 'repeated thumps must reuse cached noise buffer');

  foley.keyTap();
  foley.keyTap();
  foley.keyTap();
  assert.equal(ctx.createBufferCalls, 2, 'repeated keyTaps must reuse cached noise buffer');
});
