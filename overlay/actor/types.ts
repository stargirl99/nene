import type { BuffState } from './buffs.ts';
import type { Daypart } from './daypart.ts';

export type Vec = { x: number; y: number };

export type Box = { x: number; y: number; width: number; height: number };

export type Impact = { surface: 'wall' | 'ceiling' | 'floor'; speed: number };

export type ActorEvent =
  | { kind: 'land'; speed: number }
  | { kind: 'bonk'; surface: Impact['surface']; speed: number }
  | { kind: 'dazed' }
  | { kind: 'perch'; gentle: boolean }
  | { kind: 'cling' }
  | { kind: 'muka-nudge' }
  | { kind: 'muka-munched' }
  | { kind: 'muka-toy-bat' };

export type SurfaceKind = 'floor' | 'wall-left' | 'wall-right' | 'ceiling' | 'ledge';

export type Surface = {
  id: string;
  kind: SurfaceKind;
  a: Vec;
  b: Vec;
  label?: string;
};

export type BodyMode = 'ground' | 'wall' | 'ceiling' | 'air' | 'held';

export type Body = {
  pos: Vec;
  vel: Vec;
  mode: BodyMode;
  surfaceId: string | null;
  facing: 1 | -1;
  impact?: Impact;
};

export type PoseId =
  | 'stand'
  | 'walk'
  | 'run'
  | 'climb'
  | 'hang'
  | 'peek'
  | 'sit'
  | 'sit-ledge'
  | 'fall'
  | 'held'
  | 'land'
  | 'sleep'
  | 'cheer'
  | 'flustered'
  | 'type'
  | 'read'
  | 'think'
  | 'inspect'
  | 'terminal'
  | 'sip'
  | 'knock'
  | 'stretch'
  | 'lean';

export type ExprId = 'default' | 'blink' | 'happy' | 'error' | 'sleep' | 'focused' | 'surprised' | 'yawn';

export type PropId = 'mug' | 'keyboard' | 'book' | 'terminal' | 'magnifier' | 'blanket' | null;

export type MukaMode = 'follow' | 'head' | 'beside' | 'curl' | 'scurry' | 'target' | 'spin' | 'nudge';

export type MukaHints = {
  cardRect: Box | null;
  cardId: string | null;
  shake: boolean;
  leafAt: Vec | null;
  toyAt?: Vec | null;
};

export type MascotState =
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'analyzing'
  | 'coding'
  | 'running'
  | 'browsing'
  | 'delegating'
  | 'error'
  | 'celebrating'
  | 'sleeping';

export type MicroNote = {
  id: string;
  text: string;
  done: boolean;
  ts: number;
};

export type CommandItem = {
  id: string;
  ts: number;
  conv: string;
  kind: 'command';
  command: string;
  status: 'running' | 'ok' | 'error';
  exitCode?: number;
  output?: string;
  error?: string;
  errorLocation?: { file: string; line: number } | null;
  errorLoc?: { file: string; line: number } | null;
  errorDigest?: string | null;
  finishedAt?: number;
  durationMs?: number;
};

export type PetSnapshot = {
  now: number;
  state: MascotState;
  lockedIn: boolean;
  awaitingApproval?: boolean;
  detail: string;
  reasoning: string;
  tool: string;
  activeFile?: {
    fullPath: string;
    file: string;
    line: number;
    endLine?: number;
    matchLine?: string;
  } | null;
  reaction: { kind: 'pet' | 'muka' | 'snack'; text: string; ts: number } | null;
  stats: {
    affection: number;
    energy: number;
    xp: number;
    level: number;
    nextLevelXp: number;
    stars?: number;
    ownedItems?: string[];
  };
  work?: Array<{
    id: string;
    ts?: number;
    kind: string;
    file?: string;
    command?: string;
    added?: number;
    removed?: number;
    exitCode?: number;
  }>;
  commands?: CommandItem[];
  notes?: MicroNote[];
  longRunningMs?: number;
  gitDirtyCount?: number;
  turnDots?: Array<{ error?: boolean }>;
  turnStartedAt?: number;
  babies?: Record<
    string,
    {
      label: string;
      parent: string;
      phase: string;
      state: string;
      spawnedAt: number;
    }
  >;
};

export type PhysInput = {
  moveX: -1 | 0 | 1;
  run: boolean;
  climb: -1 | 0 | 1;
  jump: boolean;
  release: boolean;
  speedMul?: number;
};

export type IntroPhase = 'peek' | 'vault' | 'land' | 'greet';

export type ActorFrame = {
  pos: Vec;
  facing: 1 | -1;
  pose: PoseId;
  poseT: number;
  expr: ExprId;
  prop: PropId;
  rotation: number;
  bubbleAnchor: Vec;
  muka: {
    points: Vec[];
    mode: MukaMode;
    facing: 1 | -1;
  };
  behavior: string;
  introPhase?: IntroPhase;
  gait?: number;
};

export type BrainCtx = {
  now: number;
  snap: PetSnapshot;
  body: Body;
  surfaces: Surface[];
  bounds: { w: number; h: number };
  cursor: Vec | null;
  cursorMovedMs: number;
  hoverMs: number;
  anchor: Vec | null;
  avoidRects?: Box[];
  daypart?: Daypart;
  muka?: MukaHints;
  buffs?: BuffState;
  typingHint?: boolean;
  parked?: boolean;
  rng: () => number;
};

export type BehaviorTickResult = {
  input: PhysInput;
  pose: PoseId;
  prop: PropId;
  expr?: ExprId;
  facing?: 1 | -1;
  done: boolean;
};

export type Behavior = {
  id: string;
  cooldownMs: number;
  score(c: BrainCtx): number;
  start(c: BrainCtx): void;
  tick(c: BrainCtx, dt: number): BehaviorTickResult;
};

export const ACTOR_BOX = {
  width: 122,
  height: 132,
  halfW: 61,
};

export const IDLE_PHYS_INPUT: PhysInput = {
  moveX: 0,
  run: false,
  climb: 0,
  jump: false,
  release: false,
};

