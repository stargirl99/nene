export type FoleyKind = 'thump' | 'clink' | 'keyTap';

export const FOLEY_MIN_GAP_MS: Record<FoleyKind, number> = {
  thump: 250,
  clink: 4000,
  keyTap: 110,
};

export interface FoleyGate {
  enabled: boolean;
  focusMode: boolean;
  streamMode: boolean;
  sprintActive: boolean;
  volume: number;
  lastAt: number;
  now: number;
}

export interface FoleyHandle {
  thump(strength?: number): void;
  clink(): void;
  keyTap(): void;
  setVolume(v: number): void;
  cancel(): void;
}

type CleanableNode = { stop?: () => void; disconnect?: () => void };

const LOWPASS_HZ = 2400;
const EXP_FLOOR = 0.00001;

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

export function shouldPlayFoley(kind: FoleyKind, g: FoleyGate): boolean {
  if (!g.enabled || g.focusMode || g.streamMode || g.sprintActive) return false;
  if (!Number.isFinite(g.volume) || g.volume <= 0) return false;
  if (!Number.isFinite(g.now)) return false;
  const minGap = FOLEY_MIN_GAP_MS[kind];
  return g.now - g.lastAt >= minGap;
}

export function createFoley(ctx: AudioContext): FoleyHandle {
  let volume = 0.25;
  const activeBatches = new Set<CleanableNode[]>();
  const noiseBufferCache = new Map<string, AudioBuffer>();

  function cleanupBatch(batch: CleanableNode[], stopSources: boolean) {
    if (!activeBatches.delete(batch)) return;
    for (const n of batch) {
      if (stopSources) {
        try {
          n.stop?.();
        } catch {
          // node may already have stopped
        }
      }
      safeDisconnect(n);
    }
  }

  function prepare(): { t: number; lp: BiquadFilterNode; batch: CleanableNode[] } | null {
    if (!ctx || volume <= 0) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const batch: CleanableNode[] = [];
    activeBatches.add(batch);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = LOWPASS_HZ;
    lp.connect(ctx.destination);
    batch.push(lp);

    return { t: ctx.currentTime + 0.005, lp, batch };
  }

  function getNoiseBuffer(durSec: number, squaredDecay: boolean): AudioBuffer {
    const key = `${durSec}:${squaredDecay ? 1 : 0}`;
    const cached = noiseBufferCache.get(key);
    if (cached) return cached;
    const sampleRate = ctx.sampleRate || 44100;
    const len = Math.max(1, Math.floor(sampleRate * durSec));
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const decay = 1 - i / len;
      data[i] = (Math.random() * 2 - 1) * (squaredDecay ? decay * decay : decay);
    }
    noiseBufferCache.set(key, buf);
    return buf;
  }

  function thump(strength = 1) {
    const env = prepare();
    if (!env) return;
    const { t, lp, batch } = env;

    const s = clamp(Number.isFinite(strength) ? strength : 1, 0.2, 1);
    const peak = Math.max(0.0001, volume * 0.18 * s);

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = getNoiseBuffer(0.06, true);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(peak, t);
    noiseGain.gain.exponentialRampToValueAtTime(EXP_FLOOR, t + 0.06);
    noiseSrc.connect(noiseGain);
    noiseGain.connect(lp);
    batch.push(noiseSrc, noiseGain);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.09);
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(peak, t);
    oscGain.gain.exponentialRampToValueAtTime(EXP_FLOOR, t + 0.09);
    osc.connect(oscGain);
    oscGain.connect(lp);
    batch.push(osc, oscGain);

    let remaining = 2;
    const onOneEnded = () => {
      remaining -= 1;
      if (remaining <= 0) cleanupBatch(batch, false);
    };
    noiseSrc.onended = () => {
      safeDisconnect(noiseSrc);
      safeDisconnect(noiseGain);
      onOneEnded();
    };
    osc.onended = () => {
      safeDisconnect(osc);
      safeDisconnect(oscGain);
      onOneEnded();
    };

    noiseSrc.start(t);
    noiseSrc.stop(t + 0.065);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  function clink() {
    const env = prepare();
    if (!env) return;
    const { t, lp, batch } = env;

    const peak = Math.max(0.0001, volume * 0.06);
    const freqs = [2100, 3400];
    let remaining = freqs.length;

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peak, t);
      gain.gain.exponentialRampToValueAtTime(EXP_FLOOR, t + 0.12);
      osc.connect(gain);
      gain.connect(lp);
      batch.push(osc, gain);

      osc.onended = () => {
        safeDisconnect(osc);
        safeDisconnect(gain);
        remaining -= 1;
        if (remaining <= 0) cleanupBatch(batch, false);
      };
      osc.start(t);
      osc.stop(t + 0.125);
    }
  }

  function keyTap() {
    const env = prepare();
    if (!env) return;
    const { t, lp, batch } = env;

    const peak = Math.max(0.0001, volume * 0.035);
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(0.012, true);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, t);
    gain.gain.exponentialRampToValueAtTime(EXP_FLOOR, t + 0.012);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(lp);
    batch.push(src, bp, gain);

    src.onended = () => cleanupBatch(batch, false);
    src.start(t);
    src.stop(t + 0.015);
  }

  function cancel() {
    for (const batch of Array.from(activeBatches)) {
      cleanupBatch(batch, true);
    }
  }

  return {
    thump,
    clink,
    keyTap,
    cancel,
    setVolume(v: number) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        volume = clamp(v, 0, 1);
      }
    },
  };
}
