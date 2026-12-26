export type AmbientMode = 'off' | 'rain' | 'brown' | 'room';

export const AMBIENT_MODES: readonly AmbientMode[] = ['off', 'rain', 'brown', 'room'];

export interface AmbientGate {
  mode: AmbientMode;
  focusMode: boolean;
  streamMode: boolean;
  sprintActive?: boolean;
  sprintPhase?: 'focus' | 'break' | null;
  muted?: boolean;
  volume: number;
}

export interface AmbientHandle {
  setMode(mode: AmbientMode): void;
  getMode(): AmbientMode;
  setVolume(v: number): void;
  setMuted(muted: boolean): void;
  sync(gate: AmbientGate): void;
  stop(): void;
  isPlaying(): boolean;
}

type CleanableNode = { stop?: () => void; disconnect?: () => void };

const FADE_IN_SEC = 0.35;
const RAMP_SEC = 0.15;
const BUFFER_SECONDS = 3;

const MODE_GAIN_SCALE: Record<Exclude<AmbientMode, 'off'>, number> = {
  rain: 0.08,
  brown: 0.14,
  room: 0.06,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function safeDisconnect(node: CleanableNode) {
  try {
    node.disconnect?.();
  } catch {
    // ignore
  }
}

export function isAmbientMode(v: unknown): v is AmbientMode {
  return v === 'off' || v === 'rain' || v === 'brown' || v === 'room';
}

export function shouldPlayAmbient(gate: AmbientGate): boolean {
  if (!gate || !isAmbientMode(gate.mode) || gate.mode === 'off') return false;
  if (gate.focusMode || gate.streamMode || gate.muted) return false;
  // Active focus sprints silence ambient audio; break phase unlocks it gently.
  if (gate.sprintActive && gate.sprintPhase !== 'break') return false;
  if (!Number.isFinite(gate.volume) || gate.volume <= 0) return false;
  return true;
}

function buildNoiseBuffer(ctx: AudioContext, mode: Exclude<AmbientMode, 'off'>): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sampleRate * BUFFER_SECONDS));
  const buf = ctx.createBuffer(1, len, sampleRate);
  const data = buf.getChannelData(0);

  if (mode === 'brown') {
    let acc = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      acc = (acc + 0.02 * white) / 1.02;
      data[i] = clamp(acc * 3.2, -1, 1);
    }
    return buf;
  }

  // Soft pink-ish noise (3-pole Paul Kellet approximation) for rain & warm room tone.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const pink = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    data[i] = clamp(mode === 'rain' ? pink * 0.75 + white * 0.15 : pink, -1, 1);
  }
  return buf;
}

export function createAmbient(ctx: AudioContext): AmbientHandle {
  let mode: AmbientMode = 'off';
  let volume = 0.25;
  let muted = false;

  let activeMode: Exclude<AmbientMode, 'off'> | null = null;
  let activeNodes: CleanableNode[] = [];
  let masterGain: GainNode | null = null;
  const bufferCache = new Map<Exclude<AmbientMode, 'off'>, AudioBuffer>();

  function targetGain(m: Exclude<AmbientMode, 'off'>): number {
    return clamp(volume, 0, 1) * MODE_GAIN_SCALE[m];
  }

  function teardown() {
    for (const n of activeNodes) {
      try {
        n.stop?.();
      } catch {
        // source may already be stopped
      }
      safeDisconnect(n);
    }
    activeNodes = [];
    masterGain = null;
    activeMode = null;
  }

  function startMode(next: Exclude<AmbientMode, 'off'>) {
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    teardown();

    let buf = bufferCache.get(next);
    if (!buf) {
      buf = buildNoiseBuffer(ctx, next);
      bufferCache.set(next, buf);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const nodes: CleanableNode[] = [src];
    let tail: AudioNode = src;

    if (next === 'brown') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      tail.connect(lp);
      tail = lp;
      nodes.push(lp);
    } else if (next === 'rain') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 420;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      tail.connect(hp);
      hp.connect(lp);
      tail = lp;
      nodes.push(hp, lp);
    } else {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 90;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 650;
      tail.connect(hp);
      hp.connect(lp);
      tail = lp;
      nodes.push(hp, lp);
    }

    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, targetGain(next)), t + FADE_IN_SEC);

    tail.connect(gain);
    gain.connect(ctx.destination);
    nodes.push(gain);

    src.start(t);
    activeNodes = nodes;
    masterGain = gain;
    activeMode = next;
  }

  function reconcile() {
    if (muted || mode === 'off' || volume <= 0) {
      if (activeNodes.length > 0) teardown();
      return;
    }
    if (activeMode !== mode) {
      startMode(mode);
      return;
    }
    if (masterGain && activeMode) {
      const t = ctx.currentTime;
      const g = masterGain.gain;
      const currentVal = Number.isFinite(g.value) && g.value > 0.0001 ? g.value : 0.0001;
      // Anchor ramp at current gain so slider drags never click or jump.
      g.cancelScheduledValues?.(t);
      g.setValueAtTime(currentVal, t);
      g.linearRampToValueAtTime(Math.max(0.0001, targetGain(activeMode)), t + RAMP_SEC);
    }
  }

  return {
    setMode(next: AmbientMode) {
      mode = isAmbientMode(next) ? next : 'off';
      reconcile();
    },
    getMode(): AmbientMode {
      return mode;
    },
    setVolume(v: number) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        volume = clamp(v, 0, 1);
        reconcile();
      }
    },
    setMuted(nextMuted: boolean) {
      muted = Boolean(nextMuted);
      reconcile();
    },
    sync(gate: AmbientGate) {
      mode = isAmbientMode(gate.mode) ? gate.mode : 'off';
      if (typeof gate.volume === 'number' && Number.isFinite(gate.volume)) {
        volume = clamp(gate.volume, 0, 1);
      }
      muted = !shouldPlayAmbient(gate);
      reconcile();
    },
    stop() {
      mode = 'off';
      teardown();
    },
    isPlaying(): boolean {
      return activeMode !== null && activeNodes.length > 0;
    },
  };
}
