export interface VoiceNote {
  freq: number;
  dur: number;
  gap: number;
}

export interface VoiceHandle {
  speak(text: string, who?: 'nene' | 'muka'): void;
  playDoubleKnock(): void;
  cancel(): void;
  setVolume(v: number): void;
}

const VOWEL_SEMITONES: Record<string, number> = {
  a: 0,
  e: 2,
  i: 4,
  o: 5,
  u: 7,
};

const MAX_CHARS = 80;

export function voicePlan(text: string, base: number, letterDur = 0.055): VoiceNote[] {
  const clean = String(text || '').slice(0, MAX_CHARS).toLowerCase();
  const plan: VoiceNote[] = [];

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch >= '0' && ch <= '9') continue;

    if (ch >= 'a' && ch <= 'z') {
      const semi =
        ch in VOWEL_SEMITONES
          ? VOWEL_SEMITONES[ch]
          : ((ch.charCodeAt(0) - 97) % 7) - 3;
      const freq = base * Math.pow(2, semi / 12);
      plan.push({ freq, dur: letterDur, gap: 0 });
    } else if (ch === ' ' || ch === '\t' || ch === '\n') {
      if (plan.length > 0) {
        plan[plan.length - 1].gap = Math.max(plan[plan.length - 1].gap, 0.04);
      }
    } else if (ch === '.' || ch === ',' || ch === '!' || ch === '?') {
      if (plan.length > 0) {
        plan[plan.length - 1].gap = Math.max(plan[plan.length - 1].gap, 0.12);
      }
    }
  }

  return plan;
}

export function createVoice(ctx: AudioContext): VoiceHandle {
  let volume = 0.25;
  let knockBuf: AudioBuffer | null = null;
  type CleanableNode = {
    stop?: () => void;
    disconnect?: () => void;
    gain?: {
      cancelScheduledValues?: (t: number) => void;
      setValueAtTime?: (v: number, t: number) => void;
      linearRampToValueAtTime?: (v: number, t: number) => void;
    };
  };
  let activeBatches = new Set<CleanableNode[]>();

  function cleanupBatch(batch: CleanableNode[], stopSources: boolean) {
    if (!activeBatches.delete(batch)) return;
    const t = typeof ctx?.currentTime === 'number' ? ctx.currentTime : 0;
    for (const n of batch) {
      if (stopSources && n.gain) {
        try {
          n.gain.cancelScheduledValues?.(t);
          n.gain.setValueAtTime?.(0.0001, t);
        } catch {
          // ignore audio param failure on closed context
        }
      }
      if (stopSources) {
        try {
          n.stop?.();
        } catch {
          // node may already have stopped
        }
      }
      try {
        n.disconnect?.();
      } catch {
        // ignore
      }
    }
  }

  function cancel() {
    for (const batch of Array.from(activeBatches)) {
      cleanupBatch(batch, true);
    }
  }

  function speak(text: string, who: 'nene' | 'muka' = 'nene') {
    cancel();
    if (!ctx || volume <= 0.001) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const isMuka = who === 'muka';
    const base = isMuka ? 880 : 520;
    const dur = isMuka ? 0.025 : 0.055;
    const plan = voicePlan(text, base, dur);
    if (!plan.length) return;

    const batch: CleanableNode[] = [];
    activeBatches.add(batch);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = isMuka ? 2400 : 1800;
    filter.connect(ctx.destination);
    batch.push(filter);

    let remaining = plan.length;
    let t = ctx.currentTime + 0.01;
    for (const note of plan) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isMuka ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(note.freq, t);

      const peak = Math.max(0.001, volume * (isMuka ? 0.24 : 0.3));
      const attack = 0.005;
      const release = Math.min(0.03, note.dur * 0.55);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + attack);
      gain.gain.linearRampToValueAtTime(0.0001, t + note.dur + release);

      osc.connect(gain);
      gain.connect(filter);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
        remaining -= 1;
        if (remaining <= 0) {
          cleanupBatch(batch, false);
        }
      };
      osc.start(t);
      osc.stop(t + note.dur + release + 0.005);

      batch.push(osc, gain);
      t += note.dur + note.gap + 0.01;
    }
  }

  function playDoubleKnock() {
    cancel();
    if (!ctx || volume <= 0.001) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (!knockBuf) {
      const sampleRate = ctx.sampleRate || 44100;
      const len = Math.max(1, Math.floor(sampleRate * 0.03));
      const buf = ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const decay = 1 - i / len;
        data[i] = (Math.random() * 2 - 1) * decay * decay;
      }
      knockBuf = buf;
    }
    const buf = knockBuf;

    const baseT = ctx.currentTime + 0.01;
    for (const offset of [0, 0.12]) {
      const batch: CleanableNode[] = [];
      activeBatches.add(batch);

      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 2.2;
      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, volume * 1.4);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      batch.push(src, bp, gain);
      src.onended = () => cleanupBatch(batch, false);
      src.start(baseT + offset);
      src.stop(baseT + offset + 0.035);
    }
  }

  return {
    speak,
    playDoubleKnock,
    cancel,
    setVolume(v: number) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        volume = Math.max(0, Math.min(1, v));
      }
    },
  };
}

