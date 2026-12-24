import type { ExprId, PoseId, PropId } from '../../actor/types.ts';
import type { JointId } from './nene-model.ts';

export type Rot = [number, number, number];

export interface PoseDef {
  base: Partial<Record<JointId, Rot>>;
  cycle?: (phase: number) => Partial<Record<JointId, Rot>>;
  hz?: number;
  hipsY?: number;
  hipsBob?: number;
  prop?: PropId;
  expr?: ExprId;
  headphones?: boolean;
  glasses?: boolean;
}

export const POSES: Record<PoseId, PoseDef> = {
  stand: {
    base: {
      upperArmL: [0, 0, -10],
      upperArmR: [0, 0, 10],
      forearmL: [-12, 0, 0],
      forearmR: [-12, 0, 0],
    },
    hz: 0.45,
    cycle: (p) => ({
      head: [0, 0, Math.sin(p) * 2.2],
    }),
  },

  walk: {
    base: {
      chest: [4, 0, 0],
      upperArmL: [0, 0, -8],
      upperArmR: [0, 0, 8],
    },
    hz: 1.8,
    hipsBob: 3,
    cycle: (p) => {
      const s = Math.sin(p);
      return {
        thighL: [s * 28, 0, 0],
        thighR: [-s * 28, 0, 0],
        shinL: [Math.max(0, s) * 35, 0, 0],
        shinR: [Math.max(0, -s) * 35, 0, 0],
        upperArmL: [-s * 22, 0, -8],
        upperArmR: [s * 22, 0, 8],
        forearmL: [-18, 0, 0],
        forearmR: [-18, 0, 0],
      };
    },
  },

  run: {
    base: {
      chest: [12, 0, 0],
      head: [-8, 0, 0],
    },
    hz: 3.0,
    hipsBob: 5,
    cycle: (p) => {
      const s = Math.sin(p);
      return {
        thighL: [s * 44, 0, 0],
        thighR: [-s * 44, 0, 0],
        shinL: [Math.max(0, s) * 54, 0, 0],
        shinR: [Math.max(0, -s) * 54, 0, 0],
        upperArmL: [-s * 35, 0, -10],
        upperArmR: [s * 35, 0, 10],
        forearmL: [-42, 0, 0],
        forearmR: [-42, 0, 0],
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
    hipsY: -14,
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
    hz: 1.2,
    cycle: (p) => {
      const swing = Math.sin(p) * 10;
      return {
        shinL: [80 + swing, 0, 0],
        shinR: [80 - swing, 0, 0],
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
      upperArmR: [-110, -28, 18],
      forearmR: [-95, 0, -12],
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
      upperArmR: [-82 + Math.sin(p) * 5, -16, 16],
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
    expr: 'happy',
    cycle: (p) => ({
      upperArmL: [-148 + Math.sin(p) * 10, 0, -40],
      upperArmR: [-148 - Math.sin(p) * 10, 0, 40],
    }),
  },

  flustered: {
    base: {
      upperArmL: [-102, 24, -22],
      upperArmR: [-102, -24, 22],
      forearmL: [-82, 0, 0],
      forearmR: [-82, 0, 0],
    },
    hz: 11.0,
    expr: 'error',
    cycle: (p) => ({
      head: [4, 0, Math.sin(p) * 3.5],
    }),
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
    },
    hz: 4.0,
    cycle: (p) => {
      const s = Math.sin(p);
      return {
        upperArmL: [-152 + s * 22, 0, -14],
        upperArmR: [-152 - s * 22, 0, 14],
        forearmL: [-18, 0, 0],
        forearmR: [-18, 0, 0],
        thighL: [-22 - s * 20, 0, 0],
        thighR: [-22 + s * 20, 0, 0],
        shinL: [28, 0, 0],
        shinR: [28, 0, 0],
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
    hz: 2.0,
    cycle: (p) => {
      const swing = Math.sin(p) * 12;
      return {
        thighL: [swing, 0, 0],
        thighR: [swing * 0.85, 0, 0],
        shinL: [Math.max(0, swing) * 0.7, 0, 0],
        shinR: [Math.max(0, swing) * 0.7, 0, 0],
      };
    },
  },

  fall: {
    base: {
      upperArmL: [-148, 0, -24],
      upperArmR: [-148, 0, 24],
      forearmL: [-18, 0, 0],
      forearmR: [-18, 0, 0],
      thighL: [-20, 0, -8],
      thighR: [-10, 0, 8],
      shinL: [24, 0, 0],
      shinR: [18, 0, 0],
      head: [-8, 0, 0],
    },
    expr: 'surprised',
  },

  held: {
    base: {
      upperArmL: [-70, 0, -56],
      upperArmR: [-70, 0, 56],
      forearmL: [-20, 0, 0],
      forearmR: [-20, 0, 0],
    },
    hz: 7.5,
    expr: 'surprised',
    cycle: (p) => {
      const k = Math.sin(p) * 18;
      return {
        thighL: [k, 0, 0],
        thighR: [-k, 0, 0],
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
      forearmR: [-36 + Math.sin(p) * 15, 0, 0],
    }),
  },
};
