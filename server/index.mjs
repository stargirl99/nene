import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { getDiaryEntry } from './diary.mjs';
import { appendEvent } from './events.mjs';
import { openFileInEditor } from './open-file.mjs';
import { createRemoteConversationPoller } from './remote-context.mjs';
import { readAgentDetail } from './swarm-watcher.mjs';
import { applyUpdate, checkForUpdates, getInitialUpdateStatus } from './updater.mjs';
import { ensureOverlay, isOverlayRunning } from '../overlay/launcher.mjs';
import { loadPrefs, savePrefs } from '../overlay/prefs.mjs';
import {
  SNACKS,
  deriveSnapshot,
  enrichTurnSteps,
  hydrateSnapshot,
  loadSnapshot,
  pickSafePrefs,
  resolveDataDir,
  sanitizePrefsPatch,
} from './state.mjs';
import { readTurnSteps } from './turn.mjs';

const APP_URI = 'ui://muka-pet/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');

function parseDataDirArg() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) {
      return arg.slice('--data-dir='.length);
    }
  }
  return '';
}

const DATA_DIR = resolveDataDir(parseDataDirArg());

function readAppHtml() {
  const envPath = process.env.MUKA_PET_APP_HTML;
  const candidates = [
    envPath,
    path.resolve(__dirname, 'app.html'),
    path.resolve(__dirname, '..', 'dist', 'app.html'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8');
      }
    } catch {
      // try next candidate
    }
  }
  return '<!doctype html><html><body><p>Nene &amp; Muka UI bundle missing. Run npm run build.</p></body></html>';
}

function getSnapshot() {
  const overlayAlive = isOverlayRunning(DATA_DIR);
  const { state } = loadSnapshot(DATA_DIR, { foldDiary: !overlayAlive });
  const safePrefs = pickSafePrefs(loadPrefs(DATA_DIR));
  const snap = hydrateSnapshot(deriveSnapshot(state), {
    dataDir: DATA_DIR,
    prefs: safePrefs,
    rawState: state,
    stateRef: state,
    usageReadOnly: overlayAlive,
  });
  snap.prefs = safePrefs;
  snap.outfit = safePrefs.outfit;
  return snap;
}

const SNACK_KEYS = Object.keys(SNACKS);
const SNACK_ENUM = /** @type {[string, ...string[]]} */ (SNACK_KEYS);

function emitCare(care) {
  appendEvent(DATA_DIR, {
    v: 1,
    ts: Date.now(),
    kind: 'care',
    conv: '',
    care,
  });
  return getSnapshot();
}

const server = new McpServer(
  { name: 'muka-pet-companion', version: '1.0.0' },
  { capabilities: { tools: {}, resources: {} } }
);

server.registerResource(
  'nene-muka-app',
  APP_URI,
  {
    title: 'Nene & Muka Companion',
    description: 'Interactive side-pane anime coder & centipede companion UI',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: readAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  })
);

server.registerTool(
  'open_pet',
  {
    title: 'Nene & Muka',
    description:
      'Open or refresh the Nene & Muka side-pane mascot companion showing their live reactive state, mood, energy, XP, and recent Antigravity activity.',
    inputSchema: {
      note: z.string().optional().describe('Optional short caption note for Nene & Muka to display'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Nene & Muka', hideFloatingComposer: true },
          { type: 'global', title: 'Nene & Muka' },
        ],
      },
    },
  },
  async (args) => {
    const note = typeof args?.note === 'string' ? args.note.trim() : '';
    let snap;
    if (note) {
      const current = loadSnapshot(DATA_DIR).state;
      const notes = Array.isArray(current.notes) ? current.notes : [];
      const canPin = notes.length < 3 || notes.some((n) => n?.done);
      snap = emitCare(canPin ? { action: 'add_note', text: note } : { action: 'note', text: note });
    } else {
      snap = getSnapshot();
    }
    return {
      content: [
        {
          type: 'text',
          text: `Nene & Muka are currently ${snap.state} (Lv.${snap.stats.level}, Mood ${snap.stats.affection}/100, Energy ${snap.stats.energy}/100). ${snap.detail}`,
        },
      ],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'pet_interact',
  {
    title: 'Interact with Nene & Muka',
    description:
      'Pet Nene, tickle Muka, or toss them a snack (pocky, leaf, matcha, espresso, boba, or ramen) from the conversation.',
    inputSchema: {
      action: z.enum(['pet_nene', 'tickle_muka', 'feed']).describe('Interaction to perform'),
      snack: z
        .enum(SNACK_ENUM)
        .optional()
        .describe('Snack type when action is feed'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
    },
  },
  async (args) => {
    const care =
      args.action === 'feed'
        ? { action: 'feed', snack: args.snack || 'matcha' }
        : args.action === 'tickle_muka'
          ? { action: 'pet_muka' }
          : { action: 'pet_nene' };
    const snap = emitCare(care);
    return {
      content: [
        {
          type: 'text',
          text: `${snap.reaction?.text || 'Done!'} (Lv.${snap.stats.level} · Mood ${snap.stats.affection}/100 · Energy ${snap.stats.energy}/100)`,
        },
      ],
      structuredContent: snap,
    };
  }
);

const APP_ONLY = { ui: { visibility: ['app'] } };

server.registerTool(
  'app_get_state',
  {
    title: 'Get live pet state',
    description: 'Returns the latest derived mascot state and activity log for the UI.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: snap.state }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_pet',
  {
    title: 'Pet Nene or Muka',
    description: 'App-only handler for clicking/petting Nene or tickling Muka.',
    inputSchema: {
      target: z.enum(['nene', 'muka']).optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const snap = emitCare({ action: args?.target === 'muka' ? 'pet_muka' : 'pet_nene' });
    return {
      content: [{ type: 'text', text: snap.reaction?.text || 'petted' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_feed',
  {
    title: 'Feed snack',
    description: 'App-only handler for tossing a snack to Nene & Muka.',
    inputSchema: {
      snack: z.enum(SNACK_ENUM).optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const snap = emitCare({ action: 'feed', snack: args?.snack || 'matcha' });
    return {
      content: [{ type: 'text', text: snap.reaction?.text || 'fed' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_set_preview',
  {
    title: 'Set pose preview',
    description: 'App-only handler to preview a specific pose or return to live reactive mode.',
    inputSchema: {
      state: z.string().optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const snap = emitCare({ action: 'preview', state: typeof args?.state === 'string' ? args.state : '' });
    return {
      content: [{ type: 'text', text: snap.state }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_get_diary',
  {
    title: 'Get session diary entry',
    description: 'App-only handler returning the session diary markdown for a given local date (defaults to today).',
    inputSchema: {
      date: z.string().optional().describe('Optional YYYY-MM-DD local date'),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    loadSnapshot(DATA_DIR, { foldDiary: !isOverlayRunning(DATA_DIR) });
    const entry = getDiaryEntry(DATA_DIR, typeof args?.date === 'string' ? args.date : undefined);
    return {
      content: [{ type: 'text', text: entry.markdown }],
      structuredContent: entry,
    };
  }
);

server.registerTool(
  'app_get_turn',
  {
    title: 'Get current turn steps',
    description: 'App-only handler returning the steps recorded in the active conversation turn.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const { state } = loadSnapshot(DATA_DIR);
    const steps = enrichTurnSteps(readTurnSteps(DATA_DIR, state.activeConv), state.workspacePath);
    return {
      content: [{ type: 'text', text: `${steps.length} steps` }],
      structuredContent: { conv: state.activeConv || '', steps },
    };
  }
);

server.registerTool(
  'app_buy_item',
  {
    title: 'Buy wardrobe or shop item',
    description: 'App-only handler to purchase a wardrobe, desk, muka skin, or paper theme item with stars.',
    inputSchema: {
      itemId: z.string(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const itemId = typeof args?.itemId === 'string' ? args.itemId.trim() : '';
    const snap = emitCare({ action: 'buy_item', itemId });
    return {
      content: [{ type: 'text', text: snap.reaction?.text || 'ok' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_get_prefs',
  {
    title: 'Get safe companion preferences',
    description: 'App-only handler returning safe companion prefs (focus, sprint, paper theme, narration, outfit).',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const safePrefs = pickSafePrefs(loadPrefs(DATA_DIR));
    return {
      content: [{ type: 'text', text: JSON.stringify(safePrefs) }],
      structuredContent: safePrefs,
    };
  }
);

const OUTFIT_SCHEMA = z.object({
  head: z.string().nullable().optional(),
  face: z.string().nullable().optional(),
  neck: z.string().nullable().optional(),
  outerwear: z.string().nullable().optional(),
  hoodie: z.string().nullable().optional(),
  muka: z.string().nullable().optional(),
  desk: z.string().nullable().optional(),
  mukaSkin: z.string().nullable().optional(),
});

const PRESET_SCHEMA = z
  .object({
    name: z.string().optional(),
    outfit: OUTFIT_SCHEMA.optional(),
    paperTheme: z.string().optional(),
  })
  .nullable();

server.registerTool(
  'app_set_prefs',
  {
    title: 'Update safe companion preferences',
    description: 'App-only handler validating and persisting safe companion prefs.',
    inputSchema: {
      focusMode: z.boolean().optional(),
      dockEnabled: z.boolean().optional(),
      autoUpdate: z.boolean().optional(),
      avatarScale: z.union([z.literal(0.75), z.literal(1), z.literal(1.25)]).optional(),
      sprintEndsAt: z.number().nonnegative().optional(),
      sprintPausedRemainingMs: z.number().nonnegative().optional(),
      sprintPreset: z.union([z.literal(15), z.literal(25), z.literal(50)]).optional(),
      sprintPhase: z.enum(['focus', 'break']).optional(),
      sprintAutoBreak: z.boolean().optional(),
      sprintAutoFocus: z.boolean().optional(),
      sprintsCompletedToday: z.number().nonnegative().optional(),
      sprintsDate: z.string().optional(),
      pinnedNoteId: z.string().nullable().optional(),
      paperTheme: z.string().optional(),
      narration: z.enum(['dev', 'cozy']).optional(),
      outfit: OUTFIT_SCHEMA.optional(),
      outfitPresets: z.array(PRESET_SCHEMA).max(3).optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const { state } = loadSnapshot(DATA_DIR);
    const patch = sanitizePrefsPatch(args, state);
    savePrefs(DATA_DIR, patch, { updatedBy: 'pane' });
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: 'updated' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_add_note',
  {
    title: 'Add pinned micro-note',
    description: 'App-only handler to pin a short checkable micro-note (up to 3 active).',
    inputSchema: {
      text: z.string(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const snap = emitCare({ action: 'add_note', text: typeof args?.text === 'string' ? args.text : '' });
    return {
      content: [{ type: 'text', text: snap.reaction?.text || 'pinned' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_toggle_note',
  {
    title: 'Toggle pinned micro-note',
    description: 'App-only handler to check or uncheck a pinned micro-note.',
    inputSchema: {
      id: z.string(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const snap = emitCare({ action: 'toggle_note', id: typeof args?.id === 'string' ? args.id : '' });
    return {
      content: [{ type: 'text', text: snap.reaction?.text || 'toggled' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_remove_note',
  {
    title: 'Remove pinned micro-note',
    description: 'App-only handler to remove a pinned micro-note.',
    inputSchema: {
      id: z.string(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const snap = emitCare({ action: 'remove_note', id: typeof args?.id === 'string' ? args.id : '' });
    return {
      content: [{ type: 'text', text: 'removed' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_open_file',
  {
    title: 'Open file in editor',
    description: 'App-only handler to open a workspace file at a specific line in Antigravity IDE.',
    inputSchema: {
      filePath: z.string(),
      line: z.number().int().positive().optional(),
      matchLine: z.string().optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const result = openFileInEditor({
      filePath: args?.filePath,
      line: args?.line,
      matchLine: args?.matchLine,
    });
    return {
      content: [{ type: 'text', text: result.ok ? `opened ${result.filePath}:${result.line}` : result.error || 'failed' }],
      structuredContent: result,
    };
  }
);

server.registerTool(
  'app_get_agent_detail',
  {
    title: 'Get live subagent or swarm worker detail',
    description: 'App-only handler returning redacted live transcript activity, board posts, and token usage for one worker or subagent.',
    inputSchema: {
      id: z.string(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const { state } = loadSnapshot(DATA_DIR);
    const id = typeof args?.id === 'string' ? args.id.trim() : '';
    const detail = readAgentDetail({
      transcriptPath: state.transcriptPath || '',
      activeConv: state.activeConv || '',
      childId: id,
    });
    return {
      content: [{ type: 'text', text: detail ? `${detail.label} (${detail.workerStatus})` : 'not found' }],
      structuredContent: detail || { id, notFound: true },
    };
  }
);

server.registerTool(
  'app_get_update_status',
  {
    title: 'Get companion update status',
    description: 'App-only handler returning current version, commit, and auto-updater status.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const status = getInitialUpdateStatus({ appRoot: PLUGIN_ROOT, dataDir: DATA_DIR });
    return {
      content: [{ type: 'text', text: status.phase }],
      structuredContent: status,
    };
  }
);

server.registerTool(
  'app_check_update',
  {
    title: 'Check for companion updates',
    description: 'App-only handler that fetches from origin and reports whether a newer commit is available.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const status = await checkForUpdates({ appRoot: PLUGIN_ROOT, dataDir: DATA_DIR });
    return {
      content: [{ type: 'text', text: status.available ? `update available (${status.updateCount})` : status.phase }],
      structuredContent: status,
    };
  }
);

server.registerTool(
  'app_load_update',
  {
    title: 'Load and install companion update',
    description: 'App-only handler that checks for updates, pulls fast-forward commits, rebuilds, reinstalls the plugin, and signals an overlay restart.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const res = await applyUpdate({ appRoot: PLUGIN_ROOT, dataDir: DATA_DIR });
    const text = res.updated
      ? `updated to ${res.status.currentShort || res.status.currentVersion}`
      : res.ok
        ? 'up to date'
        : res.status?.error || 'update failed';
    return {
      content: [{ type: 'text', text }],
      structuredContent: res,
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);

// Record MCP server boot timestamp so Dismiss persists only for this Antigravity session, then ensure overlay runs.
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, 'session.json'), JSON.stringify({ bootAt: Date.now() }), 'utf8');
} catch {
  // fail open
}
const remotePoller = createRemoteConversationPoller({
  dataDir: DATA_DIR,
  getLastLocalEventAt: () => {
    try {
      const { state } = loadSnapshot(DATA_DIR, { foldDiary: false });
      return state?.remote?.source === 'api' ? 0 : state?.liveUpdatedAt || 0;
    } catch {
      return 0;
    }
  },
});
remotePoller.start();
process.on('exit', () => remotePoller.stop());

setTimeout(() => {
  try {
    ensureOverlay({ pluginRoot: PLUGIN_ROOT, dataDir: DATA_DIR, reason: 'mcp-boot' });
  } catch {
    // never disrupt stdio MCP transport
  }
}, 1500).unref();
