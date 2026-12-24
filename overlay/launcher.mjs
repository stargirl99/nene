import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadPrefs } from './prefs.mjs';

const PID_FILE = 'overlay.pid';
const SESSION_FILE = 'session.json';
const LAUNCHER_FILE = 'launcher.json';
const FALLBACK_DISMISS_MS = 12 * 60 * 60 * 1000;

export function resolveLaunchSpec(pluginRoot) {
  if (!pluginRoot || typeof pluginRoot !== 'string') return null;
  const specPath = path.join(pluginRoot, LAUNCHER_FILE);
  try {
    const parsed = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    const electronPath = typeof parsed?.electronPath === 'string' ? parsed.electronPath.trim() : '';
    const mainPath = typeof parsed?.mainPath === 'string' ? parsed.mainPath.trim() : '';
    if (!electronPath || !mainPath) return null;
    if (!fs.existsSync(electronPath) || !fs.existsSync(mainPath)) return null;
    return { electronPath, mainPath };
  } catch {
    return null;
  }
}

export function isOverlayRunning(dataDir) {
  if (!dataDir || typeof dataDir !== 'string') return false;
  const pidPath = path.join(dataDir, PID_FILE);
  try {
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (!/^\d+$/.test(raw)) return false;
    const pid = Number(raw);
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function shouldAutostart({ autostart, dismissedAt = 0, sessionBootAt = null, now = Date.now() }) {
  if (!autostart) return false;
  const dismissed = typeof dismissedAt === 'number' && Number.isFinite(dismissedAt) ? dismissedAt : 0;
  if (typeof sessionBootAt === 'number' && Number.isFinite(sessionBootAt) && sessionBootAt > 0) {
    return dismissed <= sessionBootAt;
  }
  return now - dismissed >= FALLBACK_DISMISS_MS;
}

function readSessionBootAt(dataDir) {
  if (!dataDir) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dataDir, SESSION_FILE), 'utf8'));
    return typeof parsed?.bootAt === 'number' && Number.isFinite(parsed.bootAt) ? parsed.bootAt : null;
  } catch {
    return null;
  }
}

function logLauncher(dataDir, message) {
  if (!dataDir) return;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.appendFileSync(
      path.join(dataDir, 'overlay.log'),
      `[${new Date().toISOString()}] launcher: ${message}\n`,
      'utf8'
    );
  } catch {
    // ignore log failures
  }
}

export function ensureOverlay({
  pluginRoot,
  dataDir,
  reason = 'mcp-boot',
  spawnFn = spawn,
  now = Date.now(),
}) {
  try {
    const prefs = loadPrefs(dataDir);
    if (!prefs.autostart) return 'disabled';

    const sessionBootAt = readSessionBootAt(dataDir);
    if (
      !shouldAutostart({
        autostart: prefs.autostart,
        dismissedAt: prefs.dismissedAt,
        sessionBootAt,
        now,
      })
    ) {
      return 'dismissed';
    }

    if (isOverlayRunning(dataDir)) return 'running';

    const spec = resolveLaunchSpec(pluginRoot);
    if (!spec) {
      logLauncher(dataDir, `missing-electron (${reason})`);
      return 'missing-electron';
    }

    // Antigravity sets ELECTRON_RUN_AS_NODE=1 in child processes; strip it so Electron runs the app.
    const env = { ...process.env, PLUGIN_DATA: dataDir };
    delete env.ELECTRON_RUN_AS_NODE;

    const child = spawnFn(spec.electronPath, [spec.mainPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env,
    });

    child?.on?.('error', (err) => {
      logLauncher(dataDir, `spawn error (${reason}): ${err?.message || err}`);
    });

    if (child && typeof child.pid === 'number' && child.pid > 0 && dataDir) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(path.join(dataDir, PID_FILE), String(child.pid), 'utf8');
      } catch {
        // ignore provisional pid failure
      }
    }

    child?.unref?.();
    return 'spawned';
  } catch (err) {
    logLauncher(dataDir, `error (${reason}): ${err?.message || err}`);
    return 'missing-electron';
  }
}

