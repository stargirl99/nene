import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AMBIENT_MODES,
  createAmbient,
  isAmbientMode,
  shouldPlayAmbient,
} from '../overlay/ambient.ts';

function makeFakeAudioContext() {
  const nodes = [];
  const makeParam = () => {
    const calls = [];
    return {
      value: 0,
      calls,
      cancelScheduledValues(t) {
        calls.push({ op: 'cancel', t });
      },
      setValueAtTime(v, t) {
        this.value = v;
        calls.push({ op: 'set', v, t });
      },
      linearRampToValueAtTime(v, t) {
        this.value = v;
        calls.push({ op: 'linear', v, t });
      },
    };
  };
  return {
    currentTime: 1.0,
    sampleRate: 8000,
    state: 'running',
    resumed: 0,
    destination: { kind: 'destination' },
    nodes,
    resume() {
      this.resumed += 1;
      return Promise.resolve();
    },
    createBuffer(ch, len, sr) {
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
        loop: false,
        stopped: false,
        disconnected: false,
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
        stop() {
          this.stopped = true;
        },
      };
      nodes.push(src);
      return src;
    },
    createBiquadFilter() {
      const f = {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(),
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
  };
}

test('shouldPlayAmbient enforces off, focus, stream, active sprint, break unlock, muted, and volume guards', () => {
  assert.deepEqual(AMBIENT_MODES, ['off', 'rain', 'brown', 'room']);
  assert.equal(isAmbientMode('rain'), true);
  assert.equal(isAmbientMode('lo-fi'), false);

  const base = {
    mode: 'rain',
    focusMode: false,
    streamMode: false,
    sprintActive: false,
    sprintPhase: 'focus',
    muted: false,
    volume: 0.3,
  };

  assert.equal(shouldPlayAmbient(base), true);
  assert.equal(shouldPlayAmbient({ ...base, mode: 'off' }), false);
  assert.equal(shouldPlayAmbient({ ...base, focusMode: true }), false);
  assert.equal(shouldPlayAmbient({ ...base, streamMode: true }), false);
  assert.equal(shouldPlayAmbient({ ...base, muted: true }), false);
  assert.equal(shouldPlayAmbient({ ...base, volume: 0 }), false);
  assert.equal(shouldPlayAmbient({ ...base, volume: Number.NaN }), false);

  // Active focus sprint silences ambient; break phase unlocks it gently.
  assert.equal(shouldPlayAmbient({ ...base, sprintActive: true, sprintPhase: 'focus' }), false);
  assert.equal(shouldPlayAmbient({ ...base, sprintActive: true, sprintPhase: 'break' }), true);
});

test('createAmbient transitions cleanly across rain, brown, room, and off with zero leaked nodes', () => {
  const ctx = makeFakeAudioContext();
  ctx.state = 'suspended';
  const amb = createAmbient(ctx);

  assert.equal(amb.getMode(), 'off');
  assert.equal(amb.isPlaying(), false);

  // Start rain
  amb.setMode('rain');
  assert.equal(amb.getMode(), 'rain');
  assert.equal(amb.isPlaying(), true);
  assert.equal(ctx.resumed, 1);

  const rainNodes = ctx.nodes.slice();
  const rainSrc = rainNodes.find((n) => n.kind === 'buffer');
  assert.ok(rainSrc && rainSrc.loop === true && rainSrc.buffer.length === 8000 * 3);
  const rainGain = rainNodes.find((n) => n.kind === 'gain');
  assert.ok(rainGain.gain.calls.some((c) => c.op === 'linear'));

  // Switch to brown -> tears down rain nodes cleanly
  amb.setMode('brown');
  assert.equal(amb.isPlaying(), true);
  for (const n of rainNodes) {
    assert.equal(n.disconnected, true, `old rain ${n.kind} must disconnect on mode switch`);
  }
  assert.equal(rainSrc.stopped, true);

  // Switch to room
  const brownNodes = ctx.nodes.slice(rainNodes.length);
  amb.setMode('room');
  for (const n of brownNodes) {
    assert.equal(n.disconnected, true, `old brown ${n.kind} must disconnect on mode switch`);
  }

  // Adjust volume cancels prior ramps, anchors current gain, and ramps smoothly without rebuilding nodes
  const roomGain = ctx.nodes.slice(rainNodes.length + brownNodes.length).find((n) => n.kind === 'gain');
  const callsBeforeVol = roomGain.gain.calls.length;
  const countBeforeVol = ctx.nodes.length;
  amb.setVolume(0.6);
  assert.equal(ctx.nodes.length, countBeforeVol);
  const volOps = roomGain.gain.calls.slice(callsBeforeVol).map((c) => c.op);
  assert.deepEqual(volOps, ['cancel', 'set', 'linear']);

  // Zero volume tears down playback
  const roomNodes = ctx.nodes.slice(rainNodes.length + brownNodes.length);
  amb.setVolume(0);
  assert.equal(amb.isPlaying(), false);
  for (const n of roomNodes) {
    assert.equal(n.disconnected, true);
  }
});

test('createAmbient sync respects streamMode and focusMode mute guards', () => {
  const ctx = makeFakeAudioContext();
  const amb = createAmbient(ctx);

  amb.sync({
    mode: 'brown',
    focusMode: false,
    streamMode: false,
    sprintActive: false,
    sprintPhase: 'focus',
    muted: false,
    volume: 0.4,
  });
  assert.equal(amb.isPlaying(), true);
  const active = ctx.nodes.slice();

  // Stream mode immediately stops and disconnects
  amb.sync({
    mode: 'brown',
    focusMode: false,
    streamMode: true,
    sprintActive: false,
    sprintPhase: 'focus',
    muted: false,
    volume: 0.4,
  });
  assert.equal(amb.isPlaying(), false);
  for (const n of active) {
    assert.equal(n.disconnected, true);
  }

  // Focus mode keeps it silent
  amb.sync({
    mode: 'brown',
    focusMode: true,
    streamMode: false,
    sprintActive: false,
    sprintPhase: 'focus',
    muted: false,
    volume: 0.4,
  });
  assert.equal(amb.isPlaying(), false);

  // Exiting focus/stream resumes playback
  amb.sync({
    mode: 'brown',
    focusMode: false,
    streamMode: false,
    sprintActive: false,
    sprintPhase: 'focus',
    muted: false,
    volume: 0.4,
  });
  assert.equal(amb.isPlaying(), true);

  amb.stop();
  assert.equal(amb.isPlaying(), false);
  assert.equal(amb.getMode(), 'off');
});
