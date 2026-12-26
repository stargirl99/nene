#!/usr/bin/env node
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appendEvent, EVENTS_FILE, toEvent } from '../server/events.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EDIT_HINT_RE = /edit_file|replace_file|multi_replace/i;

function dirActivityMtime(dir) {
  let latest = 0;
  for (const name of [EVENTS_FILE, 'overlay-prefs.json', 'pet-state.json']) {
    try {
      const mt = fs.statSync(path.join(dir, name)).mtimeMs;
      if (mt > latest) latest = mt;
    } catch {
      // ignore missing file
    }
  }
  return latest;
}

function resolveHookDataDir() {
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  const home = os.homedir();
  const agyDir = path.join(home, '.gemini', 'antigravity', 'plugin_data', 'muka-pet');
  const ideDir = path.join(home, '.gemini', 'antigravity-ide', 'plugin_data', 'muka-pet');
  const agyExists = fs.existsSync(agyDir);
  const ideExists = fs.existsSync(ideDir);

  if (agyExists && ideExists) {
    return dirActivityMtime(ideDir) > dirActivityMtime(agyDir) ? ideDir : agyDir;
  }
  if (agyExists) return agyDir;
  if (ideExists) return ideDir;
  if (fs.existsSync(path.join(home, '.gemini', 'antigravity'))) return agyDir;
  return path.join(home, '.gemini', 'config', 'plugins', 'muka-pet', '.data');
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(data));
    // unref and destroy stdin on timeout so an unclosed pipe cannot hold Node open
    setTimeout(() => {
      process.stdin.pause();
      process.stdin.destroy();
      resolve(data);
    }, 1500).unref();
  });
}

async function main() {
  const raw = await readStdin();
  let payload = {};
  try {
    const parsed = raw.trim() ? JSON.parse(raw) : {};
    payload = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    payload = {};
  }

  const eventName = payload.hookEventName || '';

  try {
    const dataDir = resolveHookDataDir();
    const ev = toEvent(payload, Date.now());
    if (ev) {
      // Lazy-load open-file only for edit_file/replace_file pre-hooks to keep cold start fast.
      if (ev.kind === 'tool_pre' && EDIT_HINT_RE.test(ev.tool || '')) {
        try {
          const { resolveFileTarget } = await import('../server/open-file.mjs');
          const target = resolveFileTarget(ev);
          if (target && target.line > 1) {
            ev.editLine = target.line;
          }
        } catch {
          // edit line hint is best-effort
        }
      }
      appendEvent(dataDir, ev);
    }
    const isSessionStart = eventName === 'SessionStart';
    const isFirstTurn = eventName === 'PreInvocation' && Number(payload.invocationNum || 0) === 0;
    if (isSessionStart || isFirstTurn) {
      const { ensureOverlay } = await import('../overlay/launcher.mjs');
      const pluginRoot =
        process.env.PLUGIN_ROOT && process.env.PLUGIN_ROOT.trim()
          ? process.env.PLUGIN_ROOT.trim()
          : path.resolve(__dirname, '..');
      ensureOverlay({
        pluginRoot,
        dataDir,
        reason: isSessionStart ? 'session-start' : 'first-turn',
      });
    }
  } catch {
    // Hooks must fail open and never disrupt the agent loop.
  }

  if (eventName === 'PreToolUse') {
    process.stdout.write('{"decision":"allow"}');
  } else if (eventName === 'Stop') {
    process.stdout.write('{"decision":"stop"}');
  } else {
    process.stdout.write('{}');
  }
}

main();
