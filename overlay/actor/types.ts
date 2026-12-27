import type { BuffState } from './buffs.ts';
import type { Daypart } from './daypart.ts';

export type Vec = { x: number; y: number };

export type Box = { x: number; y: number; width: number; height: number };

export type Obstacle = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'chat' | 'card' | 'box';
};

export type Impact = { surface: 'wall' | 'ceiling' | 'floor'; speed: number };

export type TransferDirection = 'left' | 'right' | 'up' | 'down';

export type TransferSpec = {
  direction: TransferDirection;
  entryEdge?: 'left' | 'right' | 'top' | 'bottom';
  entryFracY?: number;
  reducedMotion?: boolean;
  fromKind?: 'app' | 'ide';
  toKind?: 'app' | 'ide';
  durationMs?: number;
};

export type ActorEvent =
  | { kind: 'land'; speed: number }
  | { kind: 'bonk'; surface: Impact['surface']; speed: number }
  | { kind: 'dazed' }
  | { kind: 'perch'; gentle: boolean }
  | { kind: 'cling' }
  | { kind: 'muka-nudge' }
  | { kind: 'muka-munched' }
  | { kind: 'muka-toy-bat' }
  | { kind: 'vault'; x: number; y: number }
  | { kind: 'wall-jump'; x: number; y: number }
  | { kind: 'transfer-depart-done'; direction: TransferDirection }
  | { kind: 'transfer-land'; x: number; y: number; direction: TransferDirection };

export type SurfaceKind = 'floor' | 'wall-left' | 'wall-right' | 'ceiling' | 'ledge';

export type Surface = {
  id: string;
  kind: SurfaceKind;
  a: Vec;
  b: Vec;
  label?: string;
};

export type BodyMode = 'ground' | 'wall' | 'ceiling' | 'crawl' | 'air' | 'held';

export type CrawlZone = {
  bounds: Box;
  jumpBox: (Box & { topY: number; surfaceId: string }) | null;
  cutouts: Box[];
};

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
  | 'crawl'
  | 'hang'
  | 'peek'
  | 'sit'
  | 'sit-ledge'
  | 'jump'
  | 'vault'
  | 'wall-slide'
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

export type ExprId =
  | 'default'
  | 'blink'
  | 'happy'
  | 'error'
  | 'sleep'
  | 'focused'
  | 'surprised'
  | 'yawn'
  | 'smug'
  | 'sparkle'
  | 'curious'
  | 'drowsy';

export type PropId =
  | 'mug'
  | 'keyboard'
  | 'book'
  | 'terminal'
  | 'magnifier'
  | 'notebook-pen'
  | 'research-books'
  | 'clipboard'
  | 'coffee-code'
  | null;

export type ContextPropHint =
  | 'terminal'
  | 'notebook-pen'
  | 'research-books'
  | 'clipboard'
  | 'coffee-code';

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

export type BabySnapshotRecord = {
  id?: string;
  label: string;
  role?: string;
  kind?: 'swarm' | 'subagent';
  model?: string;
  parent?: string;
  phase: string;
  state: string;
  workerStatus?: 'working' | 'waiting' | 'done' | 'killed';
  detail?: string;
  resultStatus?: 'ok' | 'error';
  recalled?: boolean;
  spawnedAt: number;
  returningAt?: number;
};

export type KnownAgentRecord = {
  id: string;
  label: string;
  role?: string;
  kind: 'swarm' | 'subagent';
  model?: string;
  workerStatus: 'working' | 'waiting' | 'done' | 'killed';
  state: string;
  detail?: string;
  resultStatus?: 'ok' | 'error';
  spawnedAt: number;
  lastActiveAt: number;
  active: boolean;
};

export type AgentDetailStep = {
  ts: number;
  kind: 'tool' | 'thought' | 'board' | 'error';
  title: string;
  detail: string;
  filePath?: string;
};

export type AgentDetailSnapshot = {
  id: string;
  label: string;
  role?: string;
  kind: 'swarm' | 'subagent';
  model?: string;
  modelLabel?: string;
  workerStatus: 'working' | 'waiting' | 'done' | 'killed';
  state: string;
  spawnedAt: number;
  lastActiveAt: number;
  detail?: string;
  resultStatus?: 'ok' | 'error';
  dismissed: boolean;
  active: boolean;
  tokens: {
    input: number;
    cacheRead: number;
    output: number;
    contextUsed: number;
    contextWindow: number;
    costUsd: number;
  };
  recentSteps: AgentDetailStep[];
};

export type TurnCompletion =
  | 'active'
  | 'waiting_for_team'
  | 'all_done'
  | 'error'
  | 'canceled'
  | 'idle';

export type LastWorkerEvent = {
  id: string;
  label: string;
  role?: string;
  kind?: 'swarm' | 'subagent';
  status: 'done' | 'error';
  remainingWorkers: number;
  ts: number;
};

export type SwarmSummary = {
  active: boolean;
  title: string;
  total: number;
  working: number;
  waiting: number;
  done: number;
  boardSeq: number;
};

export type ProjectContextSnapshot = {
  project?: {
    name?: string;
    rootName?: string;
    archetype?: string;
    secondaryArchetype?: string;
    summary?: string;
    stack?: string[];
    branch?: string;
    propHint?: ContextPropHint;
  };
  activity?: {
    intent?: string;
    fileRole?: string;
    activeFile?: string;
    targetSymbol?: string;
    why?: string;
  };
  writing?: {
    activeFileWords: number;
    wordsWrittenToday: number;
    wordsNetToday: number;
  } | null;
};

export type UsageMetricsSnapshot = {
  model?: string;
  modelLabel?: string;
  contextUsed?: number;
  contextWindow?: number;
  contextLeft?: number;
  contextLeftPct?: number;
  contextUsedPct?: number;
  avgStepContextDelta?: number | null;
  turnsLeftEst?: number | null;
  cacheHitPct?: number;
  estimated?: boolean;
  compactions?: number;
  sessionCostUsd?: number;
  daily?: { costUsd: number; calls: number; tokens: number };
  weekly?: { costUsd: number; calls: number; tokens: number };
  allTime?: { costUsd: number; calls: number; tokens: number; sinceDate?: string };
  byModel?: Array<{ model: string; label: string; costUsd: number; tokens: number; calls: number }>;
  byProject?: Array<{ project: string; costUsd: number; calls: number }>;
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
  babies?: Record<string, BabySnapshotRecord>;
  knownAgents?: KnownAgentRecord[];
  dismissedBabies?: string[];
  recalledBabies?: string[];
  turnCompletion?: TurnCompletion;
  activeWorkersCount?: number;
  lastWorkerEvent?: LastWorkerEvent | null;
  swarm?: SwarmSummary;
  remote?: {
    active: boolean;
    source: string;
    host: string;
    label: string;
  };
  context?: ProjectContextSnapshot;
  usage?: UsageMetricsSnapshot;
  appearance?: {
    outfit?: Record<string, string | null>;
    blanket?: boolean;
    headphones?: boolean;
    paperTheme?: string;
    focusMode?: boolean;
    sprintActive?: boolean;
    outfitHash?: string;
  };
};

export type PhysInput = {
  moveX: -1 | 0 | 1;
  run: boolean;
  climb: -1 | 0 | 1;
  jump: boolean;
  jumpV?: number;
  launchVel?: Vec;
  softLand?: boolean;
  dropThroughLedges?: boolean;
  wallSlide?: boolean;
  attachCrawl?: boolean;
  crawlVel?: Vec;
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
  speedX?: number;
  velY?: number;
  propHint?: ContextPropHint | null;
  projectArchetype?: string | null;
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
  obstacles?: Obstacle[];
  daypart?: Daypart;
  muka?: MukaHints;
  buffs?: BuffState;
  typingHint?: boolean;
  parked?: boolean;
  scale?: number;
  propHint?: ContextPropHint | null;
  projectArchetype?: string | null;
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
