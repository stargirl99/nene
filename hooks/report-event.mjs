#!/usr/bin/env node
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ensureOverlay } from '../overlay/launcher.mjs';
import { appendEvent, toEvent } from '../server/events.mjs';
import { resolveFileTarget } from '../server/open-file.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveHookDataDir() {
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  const agyDir = path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'muka-pet');
  if (fs.existsSync(agyDir)) return agyDir;
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', 'muka-pet', '.data');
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
      if (ev.kind === 'tool_pre') {
        try {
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
