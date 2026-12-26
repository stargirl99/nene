import type { ExprId, PoseId, PropId } from '../../actor/types.ts';
import type { JointId } from './nene-model.ts';

export type Rot = [number, number, number];

export interface PoseDef {
  base: Partial<Record<JointId, Rot>>;
  cycle?: (phase: number) => Partial<Record<JointId, Rot>>;
  hz?: number;
  hipsY?: number;
  hipsBob?: number;
  bobMode?: 'stride' | 'bounce';
  prop?: PropId;
  expr?: ExprId;
  headphones?: boolean;
  glasses?: boolean;
}

export const POSES: Record<PoseId, PoseDef> = {
  stand: {
    base: {
      upperArmL: [-4, 0, -10],
      upperArmR: [-4, 0, 10],
      forearmL: [-12, 0, 0],
      forearmR: [-12, 0, 0],
    },
    hz: 0.42,
    cycle: (p) => {
      // Layered dual-frequency idle gives organic weight shift & curiosity sway.
      const s = Math.sin(p);
      const s2 = Math.sin(p * 0.43 + 1.1);
      return {
        hips: [0, s2 * 2.5, s * 1.1],
        spine: [0, -s2 * 1.5, -s * 0.8],
        head: [Math.sin(p * 0.65) * 1.8, s2 * 3.8, s * 2.4],
        upperArmL: [-4 + s * 2.2, 0, -10 - s * 1.4],
        upperArmR: [-4 - s * 2.2, 0, 10 + s * 1.4],
        forearmL: [-12 + s2 * 3, 0, 0],
        forearmR: [-12 - s2 * 3, 0, 0],
      };
    },
  },

  walk: {
    base: {
      spine: [3, 0, 0],
      chest: [3, 0, 0],
      upperArmL: [0, 0, -9],
      upperArmR: [0, 0, 9],
    },
    // Tuned to 1.12 Hz so 51px/cycle stride matches PHYS.WALK = 54 px/s with minimal foot slip.
    hz: 1.12,
    hipsY: -1.5,
    hipsBob: 3.2,
    bobMode: 'stride',
    cycle: (p) => {
      const s = Math.sin(p);
      const liftL = Math.max(0, Math.cos(p - 0.35));
      const liftR = Math.max(0, -Math.cos(p - 0.35));
      return {
        hips: [0, s * 5, -s * 2.2],
        spine: [3, -s * 5, 0],
        chest: [3, -s * 5, 0],
        head: [-2, s * 5, s * 1.5],
        thighL: [-s * 30, 0, 0],
        thighR: [s * 30, 0, 0],
        shinL: [liftL * 42 + Math.max(0, -s) * 14, 0, 0],
        shinR: [liftR * 42 + Math.max(0, s) * 14, 0, 0],
        footL: [-liftL * 14 + s * 10, 0, 0],
        footR: [-liftR * 14 - s * 10, 0, 0],
        upperArmL: [s * 24, 0, -9],
        upperArmR: [-s * 24, 0, 9],
        forearmL: [-14 - Math.max(0, -s) * 18, 0, 0],
        forearmR: [-14 - Math.max(0, s) * 18, 0, 0],
      };
    },
  },

  run: {
    base: {
      spine: [6, 0, 0],
      chest: [11, 0, 0],
      head: [-9, 0, 0],
    },
    hz: 2.6,
    hipsY: -2.5,
    hipsBob: 5.5,
    bobMode: 'stride',
    cycle: (p) => {
      const s = Math.sin(p);
      const liftL = Math.max(0, Math.cos(p - 0.3));
      const liftR = Math.max(0, -Math.cos(p - 0.3));
      return {
        hips: [0, s * 8, -s * 3.5],
        spine: [6, -s * 7, 0],
        chest: [11, -s * 8, 0],
        head: [-9, s * 8, s * 2],
        thighL: [-s * 46, 0, 0],
        thighR: [s * 46, 0, 0],
        shinL: [liftL * 64 + Math.max(0, -s) * 22, 0, 0],
        shinR: [liftR * 64 + Math.max(0, s) * 22, 0, 0],
        footL: [-liftL * 18 + s * 14, 0, 0],
        footR: [-liftR * 18 - s * 14, 0, 0],
        upperArmL: [s * 40, 0, -11],
        upperArmR: [-s * 40, 0, 11],
        forearmL: [-42 - Math.max(0, -s) * 24, 0, 0],
        forearmR: [-42 - Math.max(0, s) * 24, 0, 0],
      };
    },
  },

  sit: {
    base: {
      thighL: [-85, 10, 0],
      thighR: [-85, -10, 0],
      shinL: [80, 0, 0],
      shinR: [80, 0, 0],
      upperArmL: [-28, 0, -14],
      upperArmR: [-28, 0, 14],
      forearmL: [-24, 0, 0],
      forearmR: [-24, 0, 0],
    },
    hz: 0.45,
    hipsY: -14,
    cycle: (p) => ({
      head: [Math.sin(p * 0.7) * 1.8, Math.sin(p * 0.4) * 3, Math.sin(p) * 1.8],
    }),
  },

  'sit-ledge': {
    base: {
      thighL: [-85, 8, 0],
      thighR: [-85, -8, 0],
      upperArmL: [-25, 0, -16],
      upperArmR: [-25, 0, 16],
      forearmL: [-20, 0, 0],
      forearmR: [-20, 0, 0],
    },
    hipsY: -14,
    hz: 1.1,
    cycle: (p) => {
      const swing = Math.sin(p) * 12;
      return {
        shinL: [78 + swing, 0, 0],
        shinR: [78 - swing, 0, 0],
        footL: [swing * 0.4, 0, 0],
        footR: [-swing * 0.4, 0, 0],
      };
    },
  },

  type: {
    base: {
      chest: [6, 0, 0],
      head: [8, 0, 0],
      upperArmL: [-50, 16, -10],
      upperArmR: [-50, -16, 10],
      forearmL: [-40, 0, 0],
      forearmR: [-40, 0, 0],
    },
    hz: 8.0,
    prop: 'keyboard',
    headphones: true,
    cycle: (p) => ({
      handL: [Math.sin(p) * 8, 0, 0],
      handR: [Math.sin(p + Math.PI) * 8, 0, 0],
      forearmL: [-40 + Math.sin(p) * 4, 0, 0],
      forearmR: [-40 + Math.sin(p + Math.PI) * 4, 0, 0],
    }),
  },

  think: {
    base: {
      head: [-4, 8, -8],
      upperArmL: [-14, 0, -12],
      forearmL: [-24, 0, 0],
      upperArmR: [-78, -22, 12],
      forearmR: [-64, 0, -22],
    },
    hz: 0.7,
    headphones: true,
    cycle: (p) => ({
      head: [-4, 8, -8 + Math.sin(p) * 2],
    }),
  },

  read: {
    base: {
      head: [14, 0, 0],
      upperArmL: [-52, 22, -10],
      upperArmR: [-52, -22, 10],
      forearmL: [-48, 0, 0],
      forearmR: [-48, 0, 0],
    },
    hz: 0.9,
    prop: 'book',
    glasses: true,
    cycle: (p) => ({
      head: [14, Math.sin(p) * 4, 0],
    }),
  },

  inspect: {
    base: {
      head: [4, 15, 4],
      upperArmL: [-12, 0, -12],
      upperArmR: [-82, -16, 16],
      forearmR: [-38, 0, 0],
    },
    hz: 1.0,
    prop: 'magnifier',
    headphones: true,
    glasses: true,
    cycle: (p) => ({
      head: [4 + Math.sin(p) * 2, 15 + Math.cos(p) * 2.5, 4],
      upperArmR: [-82 + Math.sin(p) * 3, -16, 16],
    }),
  },

  terminal: {
    base: {
      head: [6, 0, 0],
      upperArmL: [-46, 18, -8],
      upperArmR: [-46, -18, 8],
      forearmL: [-42, 0, 0],
      forearmR: [-42, 0, 0],
    },
    hz: 4.0,
    prop: 'terminal',
    headphones: true,
    cycle: (p) => ({
      handL: [Math.sin(p) * 4, 0, 0],
      handR: [Math.cos(p) * 4, 0, 0],
    }),
  },

  cheer: {
    base: {
      upperArmL: [-148, 0, -40],
      upperArmR: [-148, 0, 40],
      forearmL: [-14, 0, 0],
      forearmR: [-14, 0, 0],
      head: [-6, 0, 0],
    },
    hz: 2.8,
    hipsBob: 8,
    bobMode: 'bounce',
    expr: 'happy',
    cycle: (p) => {
      const s = Math.sin(p);
      const crouch = (1 - Math.abs(s)) * 10;
      return {
        upperArmL: [-148 + s * 10, 0, -40],
        upperArmR: [-148 - s * 10, 0, 40],
        thighL: [-crouch, 0, 0],
        thighR: [-crouch, 0, 0],
        shinL: [crouch * 1.4, 0, 0],
        shinR: [crouch * 1.4, 0, 0],
      };
    },
  },

  flustered: {
    base: {
      upperArmL: [-76, 18, -24],
      upperArmR: [-76, -18, 24],
      forearmL: [-54, 0, 14],
      forearmR: [-54, 0, -14],
    },
    hz: 8.5,
    expr: 'error',
    cycle: (p) => {
      const s = Math.sin(p);
      return {
        head: [4, 0, s * 3.5],
        forearmL: [-54 + s * 8, 0, 14],
        forearmR: [-54 - s * 8, 0, -14],
      };
    },
  },

  sleep: {
    base: {
      chest: [14, 0, 0],
      head: [26, 0, -9],
      upperArmL: [-42, 34, -8],
      upperArmR: [-42, -34, 8],
      forearmL: [-62, 0, 0],
      forearmR: [-62, 0, 0],
      thighL: [-80, 12, 0],
      thighR: [-80, -12, 0],
      shinL: [78, 0, 0],
      shinR: [78, 0, 0],
    },
    hipsY: -16,
    hz: 0.4,
    expr: 'sleep',
    cycle: (p) => ({
      head: [26 + Math.sin(p) * 2.5, 0, -9],
    }),
  },

  climb: {
    base: {
      chest: [4, 0, 0],
      upperArmL: [-152, 0, -14],
      upperArmR: [-152, 0, 14],
      forearmL: [-18, 0, 0],
      forearmR: [-18, 0, 0],
      thighL: [-22, 0, 0],
      thighR: [-22, 0, 0],
      shinL: [28, 0, 0],
      shinR: [28, 0, 0],
    },
    hz: 3.4,
    cycle: (p) => {
      const s = Math.sin(p);
      return {
        upperArmL: [-152 + s * 22, 0, -14],
        upperArmR: [-152 - s * 22, 0, 14],
        forearmL: [-18 - Math.max(0, s) * 14, 0, 0],
        forearmR: [-18 - Math.max(0, -s) * 14, 0, 0],
        thighL: [-22 - s * 20, 0, 0],
        thighR: [-22 + s * 20, 0, 0],
        shinL: [28 + Math.max(0, s) * 18, 0, 0],
        shinR: [28 + Math.max(0, -s) * 18, 0, 0],
      };
    },
  },

  hang: {
    base: {
      upperArmL: [-168, 0, -24],
      upperArmR: [-168, 0, 24],
      forearmL: [-6, 0, 0],
      forearmR: [-6, 0, 0],
      head: [-10, 0, 0],
    },
    hz: 1.8,
    cycle: (p) => {
      const swing = Math.sin(p) * 12;
      return {
        thighL: [swing, 0, 0],
        thighR: [swing * 0.85, 0, 0],
        shinL: [Math.max(0, swing) * 0.9 + 8, 0, 0],
        shinR: [Math.max(0, swing) * 0.9 + 8, 0, 0],
      };
    },
  },

  fall: {
    base: {
      upperArmL: [-144, 0, -26],
      upperArmR: [-144, 0, 26],
      forearmL: [-18, 0, 0],
      forearmR: [-18, 0, 0],
      thighL: [-22, 0, -8],
      thighR: [-10, 0, 8],
      shinL: [26, 0, 0],
      shinR: [20, 0, 0],
      head: [-8, 0, 0],
    },
    hz: 5.5,
    expr: 'surprised',
    cycle: (p) => {
      const s = Math.sin(p);
      return {
        upperArmL: [-144 + s * 10, 0, -26 - s * 6],
        upperArmR: [-144 - s * 10, 0, 26 - s * 6],
        thighL: [-20 + s * 10, 0, -8],
        thighR: [-12 - s * 10, 0, 8],
        shinL: [26 + Math.max(0, s) * 14, 0, 0],
        shinR: [22 + Math.max(0, -s) * 14, 0, 0],
      };
    },
  },

  held: {
    base: {
      upperArmL: [-70, 0, -56],
      upperArmR: [-70, 0, 56],
      forearmL: [-20, 0, 0],
      forearmR: [-20, 0, 0],
    },
    hz: 6.5,
    expr: 'surprised',
    cycle: (p) => {
      const k = Math.sin(p) * 20;
      return {
        thighL: [-k, 0, 0],
        thighR: [k, 0, 0],
        shinL: [14 + Math.max(0, k) * 1.1, 0, 0],
        shinR: [14 + Math.max(0, -k) * 1.1, 0, 0],
        head: [0, 0, Math.sin(p * 0.6) * 6],
      };
    },
  },

  land: {
    base: {
      chest: [14, 0, 0],
      thighL: [-34, 0, -6],
      thighR: [-34, 0, 6],
      shinL: [42, 0, 0],
      shinR: [42, 0, 0],
      footL: [-8, 0, 0],
      footR: [-8, 0, 0],
      upperArmL: [-24, 0, -28],
      upperArmR: [-24, 0, 28],
    },
    hipsY: -8,
  },

  peek: {
    base: {
      head: [0, 18, 16],
      upperArmL: [-68, -16, -24],
      forearmL: [-32, 0, 0],
      upperArmR: [-10, 0, 12],
    },
  },

  sip: {
    base: {
      head: [5, 0, 0],
      upperArmL: [-44, 24, -10],
      upperArmR: [-44, -24, 10],
      forearmL: [-68, 0, 0],
      forearmR: [-68, 0, 0],
    },
    hz: 0.55,
    prop: 'mug',
    cycle: (p) => ({
      head: [5 + Math.sin(p) * 3, 0, 0],
    }),
  },

  knock: {
    base: {
      upperArmL: [-12, 0, -10],
      upperArmR: [-80, -10, 8],
    },
    hz: 4.0,
    cycle: (p) => ({
      forearmR: [-36 + Math.sin(p) * 18, 0, 0],
    }),
  },

  stretch: {
    base: {
      upperArmL: [-170, 0, -18],
      upperArmR: [-170, 0, 18],
      forearmL: [-8, 0, 0],
      forearmR: [-8, 0, 0],
      chest: [-8, 0, 0],
      head: [-12, 0, 0],
    },
    hipsY: 2,
    expr: 'yawn',
  },

  lean: {
    base: {
      chest: [10, 0, 0],
      head: [6, 0, 8],
      upperArmR: [-70, 0, 10],
      forearmR: [-30, 0, 0],
      upperArmL: [-8, 0, -10],
    },
  },
};
