import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { getDiaryEntry } from './diary.mjs';
import { appendEvent } from './events.mjs';
import { openFileInEditor } from './open-file.mjs';
import { ensureOverlay } from '../overlay/launcher.mjs';
import {
  deriveSnapshot,
  extractLatestReasoningFromTranscript,
  findToolOutput,
  loadSnapshot,
  resolveDataDir,
} from './state.mjs';
import { readRecentEvents, turnSteps } from './turn.mjs';

const APP_URI = 'ui://muka-pet/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
  const { state } = loadSnapshot(DATA_DIR);
  const snap = deriveSnapshot(state);
  if (snap.transcriptPath) {
    if (snap.lockedIn && !snap.isPreview) {
      const thought = extractLatestReasoningFromTranscript(snap.transcriptPath, snap.turnStartedAt);
      if (thought) snap.reasoning = thought;
    }
    if (Array.isArray(snap.work) && snap.work.length) {
      snap.work = snap.work.map((item) => {
        if (item.kind !== 'command' || typeof item.exitCode === 'number') return item;
        const found = findToolOutput(snap.transcriptPath, new Date(item.ts).toISOString());
        return found ? { ...item, exitCode: found.exitCode, output: found.output } : item;
      });
    }
  }
  return snap;
}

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
    const snap = note ? emitCare({ action: 'note', text: note }) : getSnapshot();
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
      'Pet Nene, tickle Muka, or toss them a snack (matcha, espresso, pocky, or leaf) from the conversation.',
    inputSchema: {
      action: z.enum(['pet_nene', 'tickle_muka', 'feed']).describe('Interaction to perform'),
      snack: z
        .enum(['matcha', 'espresso', 'pocky', 'leaf'])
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
      snack: z.enum(['matcha', 'espresso', 'pocky', 'leaf']).optional(),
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
    const steps = turnSteps(readRecentEvents(DATA_DIR), state.activeConv);
    return {
      content: [{ type: 'text', text: `${steps.length} steps` }],
      structuredContent: { conv: state.activeConv || '', steps },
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

const transport = new StdioServerTransport();
await server.connect(transport);

// Record MCP server boot timestamp so Dismiss persists only for this Antigravity session, then ensure overlay runs.
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, 'session.json'), JSON.stringify({ bootAt: Date.now() }), 'utf8');
} catch {
  // fail open
}
const pluginRoot = path.resolve(__dirname, '..');
setTimeout(() => {
  try {
    ensureOverlay({ pluginRoot, dataDir: DATA_DIR, reason: 'mcp-boot' });
  } catch {
    // never disrupt stdio MCP transport
  }
}, 1500).unref();
