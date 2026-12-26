import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && typeof process.argv[idx + 1] === 'string' ? process.argv[idx + 1] : '';
}

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logLine(dataDir, message) {
  if (!dataDir) return;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.appendFileSync(
      path.join(dataDir, 'overlay.log'),
      `[${new Date().toISOString()}] relaunch: ${message}\n`,
      'utf8'
    );
  } catch {
    // ignore log failures
  }
}

async function main() {
  const waitPid = Number.parseInt(parseArg('--wait-pid'), 10);
  const electronPath = parseArg('--electron').trim();
  const mainPath = parseArg('--main').trim();
  const dataDir = parseArg('--data-dir').trim();

  if (!electronPath || !mainPath || !fs.existsSync(electronPath) || !fs.existsSync(mainPath)) {
    logLine(dataDir, 'missing electron or main path; aborting relaunch');
    process.exit(1);
  }

  // Wait for the previous Electron process to exit so the single-instance lock is free.
  if (Number.isSafeInteger(waitPid) && waitPid > 0 && waitPid !== process.pid) {
    const deadline = Date.now() + 7000;
    while (Date.now() < deadline && isPidAlive(waitPid)) {
      await sleep(100);
    }
    await sleep(220);
  }

  const env = { ...process.env };
  if (dataDir) env.PLUGIN_DATA = dataDir;
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(electronPath, [mainPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env,
  });

  child.on('error', (err) => {
    logLine(dataDir, `spawn error: ${err?.message || err}`);
  });

  if (typeof child.pid === 'number' && child.pid > 0 && dataDir) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'overlay.pid'), String(child.pid), 'utf8');
    } catch {
      // ignore provisional pid failure
    }
  }

  child.unref();
}

main().catch(() => process.exit(1));
