import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const UPDATE_STATE_FILE = 'update-state.json';
export const UPDATE_LOCK_FILE = 'update.lock';
export const DEFAULT_REPO_URL = 'https://github.com/stargirl99/nene.git';
export const DEFAULT_BRANCH = 'main';
export const BOOT_CHECK_DELAY_MS = 12_000;
export const AUTO_CHECK_INTERVAL_MS = 30 * 60_000;
export const MANUAL_CHECK_COOLDOWN_MS = 45_000;
export const LOCK_STALE_MS = 5 * 60_000;

const BUSY_PHASES = new Set(['checking', 'pulling', 'deps', 'building', 'installing', 'restarting']);
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const SHA40_RE = /^[0-9a-f]{40}$/i;

export function isValidBranchName(branch) {
  if (typeof branch !== 'string') return false;
  const trimmed = branch.trim();
  if (!trimmed || trimmed === 'HEAD') return false;
  if (trimmed.startsWith('-') || trimmed.includes('..') || trimmed.endsWith('/') || trimmed.endsWith('.')) {
    return false;
  }
  return BRANCH_RE.test(trimmed);
}

export function parseGitHubOwnerRepo(repoUrl) {
  if (typeof repoUrl !== 'string' || !repoUrl.trim()) return null;
  const trimmed = repoUrl.trim();
  const httpsMatch = trimmed.match(/^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i);
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }
  const sshMatch = trimmed.match(/^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }
  return null;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function hasGitDir(dir) {
  if (!dir || typeof dir !== 'string') return false;
  try {
    return fs.existsSync(path.join(dir, '.git'));
  } catch {
    return false;
  }
}

function readVersionFromDir(dir) {
  if (!dir) return '';
  for (const file of ['package.json', 'plugin.json']) {
    const parsed = readJsonSafe(path.join(dir, file));
    if (typeof parsed?.version === 'string' && parsed.version.trim()) {
      return parsed.version.trim();
    }
  }
  return '';
}

export function resolveElectronPathFromRepo(repoRoot, platform = process.platform) {
  if (!repoRoot) return '';
  const rel =
    platform === 'win32'
      ? ['node_modules', 'electron', 'dist', 'electron.exe']
      : platform === 'darwin'
        ? ['node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron']
        : ['node_modules', 'electron', 'dist', 'electron'];
  const bin = path.join(repoRoot, ...rel);
  return fs.existsSync(bin) ? bin : '';
}

export function inferRepoRootFromElectronPath(electronPath) {
  if (typeof electronPath !== 'string') return '';
  const trimmed = electronPath.trim();
  if (!trimmed) return '';
  const isWinStyle = /^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.includes('\\');
  const isPosixAbs = !isWinStyle && trimmed.startsWith('/');
  const pathApi = isWinStyle ? path.win32 : isPosixAbs ? path.posix : path;
  const normalized = isWinStyle || isPosixAbs ? pathApi.normalize(trimmed) : pathApi.resolve(trimmed);
  let cur = pathApi.dirname(normalized);
  while (cur) {
    const base = pathApi.basename(cur);
    const parent = pathApi.dirname(cur);
    if (base === 'node_modules') {
      return parent && parent !== cur ? parent : '';
    }
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return '';
}

export function resolveRepoContext(appRoot) {
  const cleanRoot = typeof appRoot === 'string' && appRoot.trim() ? path.resolve(appRoot) : '';
  const launcher = cleanRoot ? readJsonSafe(path.join(cleanRoot, 'launcher.json')) : null;
  const electronPath = typeof launcher?.electronPath === 'string' ? launcher.electronPath.trim() : '';
  const mainPath = typeof launcher?.mainPath === 'string' ? launcher.mainPath.trim() : '';

  const candidates = [];
  if (typeof launcher?.repoRoot === 'string' && launcher.repoRoot.trim()) {
    candidates.push(path.resolve(launcher.repoRoot.trim()));
  }
  if (cleanRoot) {
    candidates.push(cleanRoot);
  }
  if (electronPath) {
    // Walk up past node_modules to handle both 3-level win/linux paths and 6-level macOS .app bundles.
    const inferred = inferRepoRootFromElectronPath(electronPath);
    if (inferred) candidates.push(inferred);
  }

  let repoRoot = '';
  for (const cand of candidates) {
    if (hasGitDir(cand)) {
      repoRoot = cand;
      break;
    }
  }

  const runningFromPlugin = Boolean(cleanRoot && (!repoRoot || path.resolve(cleanRoot) !== path.resolve(repoRoot)));
  const rawBranch = typeof launcher?.branch === 'string' ? launcher.branch.trim() : '';
  const branch = isValidBranchName(rawBranch) ? rawBranch : DEFAULT_BRANCH;
  const repoUrl =
    typeof launcher?.repoUrl === 'string' && launcher.repoUrl.trim()
      ? launcher.repoUrl.trim()
      : DEFAULT_REPO_URL;
  const installedCommit =
    typeof launcher?.installedCommit === 'string' && SHA40_RE.test(launcher.installedCommit.trim())
      ? launcher.installedCommit.trim()
      : '';
  const installedShort =
    typeof launcher?.installedShort === 'string' && launcher.installedShort.trim()
      ? launcher.installedShort.trim()
      : installedCommit
        ? installedCommit.slice(0, 7)
        : '';
  const installedVersion =
    (typeof launcher?.installedVersion === 'string' && launcher.installedVersion.trim()) ||
    readVersionFromDir(cleanRoot) ||
    readVersionFromDir(repoRoot) ||
    '';

  return {
    appRoot: cleanRoot,
    repoRoot,
    repoUrl,
    branch,
    runningFromPlugin,
    installedCommit,
    installedShort,
    installedVersion,
    electronPath: electronPath || resolveElectronPathFromRepo(repoRoot),
    mainPath: mainPath || (cleanRoot ? path.join(cleanRoot, 'overlay', 'main.mjs') : ''),
    canApply: Boolean(repoRoot),
  };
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

export function isUpdateLocked(dataDir, now = Date.now()) {
  if (!dataDir) return false;
  const lockPath = path.join(dataDir, UPDATE_LOCK_FILE);
  const parsed = readJsonSafe(lockPath);
  if (!parsed || typeof parsed !== 'object') return false;
  const pid = Number(parsed.pid);
  const startedAt = Number(parsed.startedAt);
  if (!Number.isFinite(startedAt) || now - startedAt > LOCK_STALE_MS) return false;
  return isPidAlive(pid);
}

function acquireUpdateLock(dataDir, now = Date.now()) {
  if (!dataDir) return { ok: true, release: () => {} };
  const lockPath = path.join(dataDir, UPDATE_LOCK_FILE);
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    return { ok: true, release: () => {} };
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      const token = `${process.pid}-${now}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: now, token }), 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      return {
        ok: true,
        release() {
          try {
            const cur = readJsonSafe(lockPath);
            if (!cur || cur.token === token) {
              fs.unlinkSync(lockPath);
            }
          } catch {
            // ignore cleanup errors
          }
        },
      };
    } catch (err) {
      if (err?.code !== 'EEXIST') {
        return { ok: true, release: () => {} };
      }
      if (isUpdateLocked(dataDir, now)) {
        return { ok: false, release: () => {} };
      }
      try {
        fs.unlinkSync(lockPath);
      } catch {
        return { ok: false, release: () => {} };
      }
    }
  }
  return { ok: false, release: () => {} };
}

function normalizeUpdateState(raw, ctx = null) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const phase = typeof s.phase === 'string' && s.phase.trim() ? s.phase.trim() : 'idle';
  const currentCommit =
    typeof s.currentCommit === 'string' && s.currentCommit.trim()
      ? s.currentCommit.trim()
      : ctx?.installedCommit || '';
  const currentShort =
    typeof s.currentShort === 'string' && s.currentShort.trim()
      ? s.currentShort.trim()
      : currentCommit
        ? currentCommit.slice(0, 7)
        : ctx?.installedShort || '';
  const remoteCommit = typeof s.remoteCommit === 'string' ? s.remoteCommit.trim() : '';
  const remoteShort =
    typeof s.remoteShort === 'string' && s.remoteShort.trim()
      ? s.remoteShort.trim()
      : remoteCommit
        ? remoteCommit.slice(0, 7)
        : '';

  return {
    phase,
    available: Boolean(s.available),
    canApply: typeof s.canApply === 'boolean' ? s.canApply : Boolean(ctx?.canApply),
    source: s.source === 'local' || s.source === 'github' ? s.source : 'git',
    branch: typeof s.branch === 'string' && s.branch.trim() ? s.branch.trim() : ctx?.branch || DEFAULT_BRANCH,
    repoUrl: typeof s.repoUrl === 'string' && s.repoUrl.trim() ? s.repoUrl.trim() : ctx?.repoUrl || DEFAULT_REPO_URL,
    currentVersion:
      typeof s.currentVersion === 'string' && s.currentVersion.trim()
        ? s.currentVersion.trim()
        : ctx?.installedVersion || '',
    currentCommit,
    currentShort,
    remoteCommit,
    remoteShort,
    behind: Number.isFinite(s.behind) && s.behind > 0 ? Math.floor(s.behind) : 0,
    ahead: Number.isFinite(s.ahead) && s.ahead > 0 ? Math.floor(s.ahead) : 0,
    updateCount: Number.isFinite(s.updateCount) && s.updateCount > 0 ? Math.floor(s.updateCount) : 0,
    dirty: Boolean(s.dirty),
    summary: typeof s.summary === 'string' ? s.summary.trim().slice(0, 140) : '',
    commits: Array.isArray(s.commits)
      ? s.commits.filter((c) => typeof c === 'string' && c.trim()).slice(0, 5)
      : [],
    error: typeof s.error === 'string' ? s.error.trim().slice(0, 180) : '',
    reason: typeof s.reason === 'string' ? s.reason.trim() : '',
    autoPending: Boolean(s.autoPending),
    lastCheckedAt: Number.isFinite(s.lastCheckedAt) && s.lastCheckedAt > 0 ? Math.floor(s.lastCheckedAt) : 0,
    lastUpdatedAt: Number.isFinite(s.lastUpdatedAt) && s.lastUpdatedAt > 0 ? Math.floor(s.lastUpdatedAt) : 0,
    restartToken: Number.isFinite(s.restartToken) && s.restartToken > 0 ? Math.floor(s.restartToken) : 0,
  };
}

export function readUpdateState(dataDir) {
  if (!dataDir) return null;
  return readJsonSafe(path.join(dataDir, UPDATE_STATE_FILE));
}

export function writeUpdateState(dataDir, state) {
  if (!dataDir || !state || typeof state !== 'object') return state;
  const filePath = path.join(dataDir, UPDATE_STATE_FILE);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify(state, null, 2);
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmpPath, payload, 'utf8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.writeFileSync(filePath, payload, 'utf8');
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup failure
      }
    }
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
  return state;
}

export function getInitialUpdateStatus({ appRoot, dataDir, now = Date.now() }) {
  const ctx = resolveRepoContext(appRoot);
  const saved = readUpdateState(dataDir);
  const normalized = normalizeUpdateState(saved, ctx);
  if (BUSY_PHASES.has(normalized.phase) && !isUpdateLocked(dataDir, now)) {
    normalized.phase = normalized.available ? 'available' : 'idle';
  }
  normalized.canApply = ctx.canApply;
  if (ctx.installedVersion) normalized.currentVersion = ctx.installedVersion;
  if (ctx.installedCommit) {
    normalized.currentCommit = ctx.installedCommit;
    normalized.currentShort = ctx.installedShort || ctx.installedCommit.slice(0, 7);
  }
  return normalized;
}

function defaultExecFile(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 4 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function runGit(execFileFn, repoRoot, args, timeout = 25_000) {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
  };
  return execFileFn('git', args, {
    cwd: repoRoot,
    windowsHide: true,
    timeout,
    env,
  });
}

function runNodeScript(execFileFn, scriptPath, cwd, timeout = 90_000) {
  const env = { ...process.env };
  if (process.versions?.electron) {
    env.ELECTRON_RUN_AS_NODE = '1';
  }
  return execFileFn(process.execPath, [scriptPath], {
    cwd,
    windowsHide: true,
    timeout,
    env,
  });
}

function runNpmInstall(execFileFn, repoRoot, timeout = 180_000) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return execFileFn(comspec, ['/d', '/s', '/c', 'npm install --no-audit --no-fund'], {
      cwd: repoRoot,
      windowsHide: true,
      timeout,
      env,
    });
  }
  return execFileFn('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: repoRoot,
    windowsHide: true,
    timeout,
    env,
  });
}

function depsFingerprint(repoRoot) {
  const pkg = readJsonSafe(path.join(repoRoot, 'package.json'));
  const sigObj = {
    dependencies: pkg?.dependencies || {},
    devDependencies: pkg?.devDependencies || {},
  };
  const hash = crypto.createHash('sha256').update(JSON.stringify(sigObj));
  try {
    const lockBuf = fs.readFileSync(path.join(repoRoot, 'package-lock.json'));
    hash.update(lockBuf);
  } catch {
    // lockfile optional
  }
  return hash.digest('hex');
}

function summarizeCommandError(err, fallback) {
  const raw = String(err?.stderr || err?.stdout || err?.message || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (lower.includes('not possible to fast-forward') || lower.includes('divergent branches')) {
    return 'branch diverged — pull manually';
  }
  if (lower.includes('could not resolve host') || lower.includes('unable to access') || lower.includes('timed out')) {
    return 'offline or github unreachable';
  }
  if (lower.includes('local changes') || lower.includes('would be overwritten')) {
    return 'local edits in repo — commit or stash first';
  }
  if (lower.includes('enoent') && lower.includes('git')) {
    return 'git not found on path';
  }
  const firstLine = raw.split(/\r?\n/).find((l) => l.trim()) || fallback;
  return firstLine.trim().toLowerCase().slice(0, 120);
}

async function checkGitHubFallback({ ctx, prev, fetchFn, now }) {
  const slug = parseGitHubOwnerRepo(ctx.repoUrl);
  if (!slug || typeof fetchFn !== 'function') {
    return normalizeUpdateState(
      {
        ...prev,
        phase: 'error',
        canApply: false,
        source: 'github',
        error: 'no local git checkout found',
        reason: 'no-git-checkout',
        lastCheckedAt: now,
      },
      ctx
    );
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 12_000) : null;
  if (timer) timer.unref();
  try {
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(slug.owner)}/${encodeURIComponent(slug.repo)}/commits/${encodeURIComponent(ctx.branch)}`;
    const res = await fetchFn(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'muka-pet-updater',
      },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) {
      throw new Error(`github api ${res.status}`);
    }
    const data = await res.json();
    const remoteCommit = typeof data?.sha === 'string' ? data.sha.trim() : '';
    const remoteShort = remoteCommit ? remoteCommit.slice(0, 7) : '';
    const msg = typeof data?.commit?.message === 'string' ? data.commit.message.split(/\r?\n/)[0].trim() : '';
    const available = Boolean(
      remoteCommit &&
        ctx.installedCommit &&
        remoteCommit.toLowerCase() !== ctx.installedCommit.toLowerCase()
    );
    return normalizeUpdateState(
      {
        ...prev,
        phase: available ? 'available' : 'up-to-date',
        available,
        canApply: false,
        source: 'github',
        branch: ctx.branch,
        repoUrl: ctx.repoUrl,
        currentVersion: ctx.installedVersion,
        currentCommit: ctx.installedCommit,
        currentShort: ctx.installedShort,
        remoteCommit,
        remoteShort,
        behind: available ? 1 : 0,
        ahead: 0,
        updateCount: available ? 1 : 0,
        dirty: false,
        summary: msg,
        commits: msg && remoteShort ? [`${remoteShort} ${msg}`] : [],
        error: '',
        reason: available ? 'no-git-checkout' : '',
        lastCheckedAt: now,
      },
      ctx
    );
  } catch (err) {
    return normalizeUpdateState(
      {
        ...prev,
        phase: 'error',
        canApply: false,
        source: 'github',
        error: summarizeCommandError(err, 'offline or github unreachable'),
        reason: 'fetch-failed',
        lastCheckedAt: now,
      },
      ctx
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function checkForUpdates({
  appRoot,
  dataDir,
  onProgress,
  execFileFn = defaultExecFile,
  fetchFn = globalThis.fetch,
  nowFn = Date.now,
} = {}) {
  const now = nowFn();
  const ctx = resolveRepoContext(appRoot);
  const prev = getInitialUpdateStatus({ appRoot, dataDir, now });

  if (isUpdateLocked(dataDir, now)) {
    return prev;
  }

  const emit = (next) => {
    const clean = normalizeUpdateState(next, ctx);
    writeUpdateState(dataDir, clean);
    if (typeof onProgress === 'function') onProgress(clean);
    return clean;
  };

  emit({ ...prev, phase: 'checking', error: '', reason: '' });

  if (!ctx.canApply) {
    const ghState = await checkGitHubFallback({ ctx, prev, fetchFn, now: nowFn() });
    return emit(ghState);
  }

  try {
    let branch = ctx.branch;
    try {
      const brRes = await runGit(execFileFn, ctx.repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'], 8000);
      const detected = brRes.stdout.trim();
      if (isValidBranchName(detected)) branch = detected;
    } catch {
      // keep fallback branch
    }

    let repoUrl = ctx.repoUrl;
    try {
      const urlRes = await runGit(execFileFn, ctx.repoRoot, ['remote', 'get-url', 'origin'], 8000);
      if (urlRes.stdout.trim()) repoUrl = urlRes.stdout.trim();
    } catch {
      // keep fallback url
    }

    const headRes = await runGit(execFileFn, ctx.repoRoot, ['rev-parse', 'HEAD'], 8000);
    const localCommit = headRes.stdout.trim();
    const localShort = localCommit ? localCommit.slice(0, 7) : '';

    await runGit(execFileFn, ctx.repoRoot, ['fetch', '--quiet', 'origin', branch], 25_000);

    const remoteRef = `origin/${branch}`;
    const remoteRes = await runGit(execFileFn, ctx.repoRoot, ['rev-parse', remoteRef], 8000);
    const remoteCommit = remoteRes.stdout.trim();
    const remoteShort = remoteCommit ? remoteCommit.slice(0, 7) : '';

    const countRes = await runGit(
      execFileFn,
      ctx.repoRoot,
      ['rev-list', '--left-right', '--count', `HEAD...${remoteRef}`],
      8000
    );
    const [aheadRaw, behindRaw] = countRes.stdout.trim().split(/\s+/);
    const ahead = Math.max(0, Number.parseInt(aheadRaw || '0', 10) || 0);
    const behind = Math.max(0, Number.parseInt(behindRaw || '0', 10) || 0);

    const statusRes = await runGit(
      execFileFn,
      ctx.repoRoot,
      ['status', '--porcelain', '--untracked-files=no'],
      8000
    );
    const dirty = statusRes.stdout.trim().length > 0;

    const localAheadOfPlugin = Boolean(
      ctx.runningFromPlugin &&
        SHA40_RE.test(ctx.installedCommit) &&
        SHA40_RE.test(localCommit) &&
        ctx.installedCommit.toLowerCase() !== localCommit.toLowerCase()
    );

    let commits = [];
    let summary = '';
    if (behind > 0) {
      try {
        const logRes = await runGit(
          execFileFn,
          ctx.repoRoot,
          ['log', '--format=%h %s', '-n', '5', `HEAD..${remoteRef}`],
          8000
        );
        commits = logRes.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
      } catch {
        commits = [];
      }
      try {
        const subRes = await runGit(execFileFn, ctx.repoRoot, ['log', '-1', '--format=%s', remoteRef], 8000);
        summary = subRes.stdout.trim();
      } catch {
        summary = '';
      }
    } else if (localAheadOfPlugin) {
      try {
        const subRes = await runGit(execFileFn, ctx.repoRoot, ['log', '-1', '--format=%s', 'HEAD'], 8000);
        summary = subRes.stdout.trim();
        if (summary && localShort) commits = [`${localShort} ${summary}`];
      } catch {
        summary = '';
      }
    }

    const available = behind > 0 || localAheadOfPlugin;
    const currentCommit = ctx.runningFromPlugin && ctx.installedCommit ? ctx.installedCommit : localCommit;
    const currentShort = currentCommit ? currentCommit.slice(0, 7) : localShort;
    const updateCount = behind > 0 ? behind : localAheadOfPlugin ? 1 : 0;

    return emit({
      ...prev,
      phase: available ? 'available' : 'up-to-date',
      available,
      canApply: true,
      source: behind > 0 ? 'git' : localAheadOfPlugin ? 'local' : 'git',
      branch,
      repoUrl,
      currentVersion: ctx.installedVersion || readVersionFromDir(ctx.repoRoot),
      currentCommit,
      currentShort,
      remoteCommit,
      remoteShort,
      behind,
      ahead,
      updateCount,
      dirty,
      summary,
      commits,
      error: '',
      reason: '',
      autoPending: available ? prev.autoPending : false,
      lastCheckedAt: nowFn(),
    });
  } catch (err) {
    return emit({
      ...prev,
      phase: 'error',
      error: summarizeCommandError(err, 'update check failed'),
      reason: 'check-failed',
      autoPending: false,
      lastCheckedAt: nowFn(),
    });
  }
}

export async function applyUpdate({
  appRoot,
  dataDir,
  onProgress,
  execFileFn = defaultExecFile,
  fetchFn = globalThis.fetch,
  nowFn = Date.now,
  skipInstallPlugin = false,
} = {}) {
  const now = nowFn();
  const ctx = resolveRepoContext(appRoot);
  const lock = acquireUpdateLock(dataDir, now);
  if (!lock.ok) {
    return {
      ok: false,
      busy: true,
      updated: false,
      needsRestart: false,
      status: getInitialUpdateStatus({ appRoot, dataDir, now }),
    };
  }

  const emit = (next) => {
    const clean = normalizeUpdateState(next, ctx);
    writeUpdateState(dataDir, clean);
    if (typeof onProgress === 'function') onProgress(clean);
    return clean;
  };

  try {
    let status = getInitialUpdateStatus({ appRoot, dataDir, now });
    status = emit({ ...status, phase: 'checking', error: '', reason: '', autoPending: false });

    if (!ctx.canApply) {
      status = emit({
        ...status,
        phase: 'error',
        canApply: false,
        error: 'no local git checkout — update from github',
        reason: 'no-git-checkout',
        lastCheckedAt: nowFn(),
      });
      return { ok: false, busy: false, updated: false, needsRestart: false, status };
    }

    let branch = ctx.branch;
    try {
      const brRes = await runGit(execFileFn, ctx.repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'], 8000);
      const detected = brRes.stdout.trim();
      if (isValidBranchName(detected)) branch = detected;
    } catch {
      // keep fallback
    }

    const headBefore = (await runGit(execFileFn, ctx.repoRoot, ['rev-parse', 'HEAD'], 8000)).stdout.trim();
    await runGit(execFileFn, ctx.repoRoot, ['fetch', '--quiet', 'origin', branch], 25_000);

    const remoteRef = `origin/${branch}`;
    const remoteCommit = (await runGit(execFileFn, ctx.repoRoot, ['rev-parse', remoteRef], 8000)).stdout.trim();
    const countRes = await runGit(
      execFileFn,
      ctx.repoRoot,
      ['rev-list', '--left-right', '--count', `HEAD...${remoteRef}`],
      8000
    );
    const [aheadRaw, behindRaw] = countRes.stdout.trim().split(/\s+/);
    const ahead = Math.max(0, Number.parseInt(aheadRaw || '0', 10) || 0);
    const behind = Math.max(0, Number.parseInt(behindRaw || '0', 10) || 0);

    const localAheadOfPlugin = Boolean(
      ctx.runningFromPlugin &&
        SHA40_RE.test(ctx.installedCommit) &&
        SHA40_RE.test(headBefore) &&
        ctx.installedCommit.toLowerCase() !== headBefore.toLowerCase()
    );

    if (behind === 0 && !localAheadOfPlugin) {
      status = emit({
        ...status,
        phase: 'up-to-date',
        available: false,
        branch,
        currentVersion: ctx.installedVersion || readVersionFromDir(ctx.repoRoot),
        currentCommit: headBefore,
        currentShort: headBefore.slice(0, 7),
        remoteCommit,
        remoteShort: remoteCommit.slice(0, 7),
        behind: 0,
        ahead,
        updateCount: 0,
        dirty: false,
        error: '',
        reason: '',
        lastCheckedAt: nowFn(),
      });
      return { ok: true, busy: false, updated: false, needsRestart: false, status };
    }

    let depsChanged = false;
    if (behind > 0) {
      const dirtyOut = (
        await runGit(execFileFn, ctx.repoRoot, ['status', '--porcelain', '--untracked-files=no'], 8000)
      ).stdout.trim();
      if (dirtyOut.length > 0) {
        status = emit({
          ...status,
          phase: 'error',
          available: true,
          branch,
          behind,
          ahead,
          updateCount: behind,
          dirty: true,
          remoteCommit,
          remoteShort: remoteCommit.slice(0, 7),
          error: 'local edits in repo — commit or stash first',
          reason: 'dirty-worktree',
          lastCheckedAt: nowFn(),
        });
        return { ok: false, busy: false, updated: false, needsRestart: false, status };
      }

      const beforeDeps = depsFingerprint(ctx.repoRoot);
      status = emit({
        ...status,
        phase: 'pulling',
        available: true,
        branch,
        behind,
        ahead,
        updateCount: behind,
        remoteCommit,
        remoteShort: remoteCommit.slice(0, 7),
        error: '',
        reason: '',
      });

      await runGit(execFileFn, ctx.repoRoot, ['pull', '--ff-only', 'origin', branch], 45_000);
      const afterDeps = depsFingerprint(ctx.repoRoot);
      depsChanged = beforeDeps !== afterDeps || !fs.existsSync(path.join(ctx.repoRoot, 'node_modules'));
    }

    if (depsChanged) {
      status = emit({ ...status, phase: 'deps' });
      await runNpmInstall(execFileFn, ctx.repoRoot, 180_000);
    }

    const buildScript = path.join(ctx.repoRoot, 'scripts', 'build-ui.mjs');
    if (fs.existsSync(buildScript)) {
      status = emit({ ...status, phase: 'building' });
      await runNodeScript(execFileFn, buildScript, ctx.repoRoot, 90_000);
    }

    const installScript = path.join(ctx.repoRoot, 'scripts', 'install-plugin.mjs');
    if (!skipInstallPlugin && fs.existsSync(installScript)) {
      status = emit({ ...status, phase: 'installing' });
      await runNodeScript(execFileFn, installScript, ctx.repoRoot, 45_000);
    }

    const newHead = (await runGit(execFileFn, ctx.repoRoot, ['rev-parse', 'HEAD'], 8000)).stdout.trim();
    let newSubject = '';
    try {
      newSubject = (await runGit(execFileFn, ctx.repoRoot, ['log', '-1', '--format=%s', 'HEAD'], 8000)).stdout.trim();
    } catch {
      newSubject = '';
    }
    const newVersion = readVersionFromDir(ctx.repoRoot) || ctx.installedVersion;
    const doneTs = nowFn();

    status = emit({
      ...status,
      phase: 'updated',
      available: false,
      canApply: true,
      branch,
      currentVersion: newVersion,
      currentCommit: newHead,
      currentShort: newHead.slice(0, 7),
      remoteCommit: newHead,
      remoteShort: newHead.slice(0, 7),
      behind: 0,
      ahead: 0,
      updateCount: 0,
      dirty: false,
      summary: newSubject,
      commits: newSubject && newHead ? [`${newHead.slice(0, 7)} ${newSubject}`] : [],
      error: '',
      reason: '',
      autoPending: false,
      lastCheckedAt: doneTs,
      lastUpdatedAt: doneTs,
      restartToken: doneTs,
    });

    return { ok: true, busy: false, updated: true, needsRestart: true, status };
  } catch (err) {
    const prev = getInitialUpdateStatus({ appRoot, dataDir, now: nowFn() });
    const failed = emit({
      ...prev,
      phase: 'error',
      error: summarizeCommandError(err, 'update failed'),
      reason: 'apply-failed',
      autoPending: false,
      lastCheckedAt: nowFn(),
    });
    return { ok: false, busy: false, updated: false, needsRestart: false, status: failed };
  } finally {
    lock.release();
  }
}

export function spawnRelaunchHelper({
  appRoot,
  dataDir,
  waitPid = process.pid,
  spawnFn = spawn,
} = {}) {
  const ctx = resolveRepoContext(appRoot);
  const electronPath = ctx.electronPath || (process.versions?.electron ? process.execPath : '');
  const mainPath = ctx.mainPath || (ctx.appRoot ? path.join(ctx.appRoot, 'overlay', 'main.mjs') : '');
  const relaunchCandidates = [
    ctx.appRoot ? path.join(ctx.appRoot, 'overlay', 'relaunch.mjs') : '',
    ctx.repoRoot ? path.join(ctx.repoRoot, 'overlay', 'relaunch.mjs') : '',
  ].filter(Boolean);
  const relaunchScript = relaunchCandidates.find((p) => fs.existsSync(p)) || '';

  if (!relaunchScript || !electronPath || !mainPath || !fs.existsSync(electronPath) || !fs.existsSync(mainPath)) {
    return false;
  }

  const env = { ...process.env };
  if (process.versions?.electron) {
    env.ELECTRON_RUN_AS_NODE = '1';
  }

  const child = spawnFn(
    process.execPath,
    [
      relaunchScript,
      '--wait-pid',
      String(waitPid),
      '--electron',
      electronPath,
      '--main',
      mainPath,
      '--data-dir',
      dataDir || '',
    ],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env,
    }
  );
  child?.on?.('error', () => {});
  child?.unref?.();
  return true;
}

export function watchUpdateState(dataDir, onChange) {
  if (!dataDir || typeof onChange !== 'function') return () => {};
  let stopped = false;
  let watcher = null;
  let timer = null;
  let lastRaw = '';

  const readNow = () => {
    if (stopped) return;
    const filePath = path.join(dataDir, UPDATE_STATE_FILE);
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      if (raw === lastRaw) return;
      lastRaw = raw;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') onChange(parsed);
    } catch {
      // file missing or mid-write
    }
  };

  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const filePath = path.join(dataDir, UPDATE_STATE_FILE);
    if (fs.existsSync(filePath)) {
      lastRaw = fs.readFileSync(filePath, 'utf8');
    }
    watcher = fs.watch(dataDir, (_ev, filename) => {
      if (stopped) return;
      if (filename && filename !== UPDATE_STATE_FILE) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        readNow();
      }, 90);
      timer.unref();
    });
    watcher.on('error', () => {});
  } catch {
    // ignore watch failure
  }

  return () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
      watcher = null;
    }
  };
}

export function createUpdateController({
  appRoot,
  dataDir,
  isAutoEnabled,
  isBusy = () => false,
  onStatus = () => {},
  onRestart = () => {},
  checkFn = checkForUpdates,
  applyFn = applyUpdate,
  bootDelayMs = BOOT_CHECK_DELAY_MS,
  intervalMs = AUTO_CHECK_INTERVAL_MS,
  nowFn = Date.now,
} = {}) {
  let stopped = false;
  let bootTimer = null;
  let pollTimer = null;
  let inFlight = null;
  let deferredAutoApply = false;
  let status = getInitialUpdateStatus({ appRoot, dataDir, now: nowFn() });
  let lastHandledRestartToken = status.restartToken || 0;

  function updateLocalStatus(next) {
    status = next;
    onStatus(status);
  }

  function clearTimers() {
    if (bootTimer) {
      clearTimeout(bootTimer);
      bootTimer = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function scheduleTimers() {
    clearTimers();
    if (stopped || !isAutoEnabled()) return;
    if (bootDelayMs > 0) {
      bootTimer = setTimeout(() => {
        bootTimer = null;
        void runBackgroundCheck();
      }, bootDelayMs);
      bootTimer.unref();
    }
    if (intervalMs > 0) {
      pollTimer = setInterval(() => {
        void runBackgroundCheck();
      }, intervalMs);
      pollTimer.unref();
    }
  }

  async function runApply({ triggerRestart = true } = {}) {
    if (stopped) return { ok: false, updated: false, status };
    if (inFlight) return inFlight;
    deferredAutoApply = false;
    const p = (async () => {
      const res = await applyFn({
        appRoot,
        dataDir,
        nowFn,
        onProgress: (st) => updateLocalStatus(st),
      });
      if (res?.status) {
        updateLocalStatus(res.status);
        if (res.status.restartToken) {
          lastHandledRestartToken = Math.max(lastHandledRestartToken, res.status.restartToken);
        }
      }
      if (res?.ok && res?.updated && triggerRestart && !stopped) {
        const restarting = { ...res.status, phase: 'restarting' };
        updateLocalStatus(restarting);
        onRestart(restarting);
      }
      return res;
    })();
    inFlight = p;
    try {
      return await p;
    } finally {
      if (inFlight === p) inFlight = null;
    }
  }

  async function runBackgroundCheck() {
    if (stopped || !isAutoEnabled() || inFlight) return status;
    const p = (async () => {
      const next = await checkFn({
        appRoot,
        dataDir,
        nowFn,
        onProgress: (st) => updateLocalStatus(st),
      });
      updateLocalStatus(next);
      return next;
    })();
    inFlight = p;
    let checked;
    try {
      checked = await p;
    } finally {
      if (inFlight === p) inFlight = null;
    }

    if (stopped || !isAutoEnabled()) return checked;
    if (checked?.available && checked?.canApply && !checked?.dirty) {
      if (isBusy()) {
        deferredAutoApply = true;
        const pendingState = { ...checked, autoPending: true };
        writeUpdateState(dataDir, pendingState);
        updateLocalStatus(pendingState);
      } else {
        await runApply({ triggerRestart: true });
      }
    }
    return status;
  }

  async function checkNow() {
    if (stopped) return status;
    if (inFlight) return status;
    const p = (async () => {
      const next = await checkFn({
        appRoot,
        dataDir,
        nowFn,
        onProgress: (st) => updateLocalStatus(st),
      });
      updateLocalStatus(next);
      return next;
    })();
    inFlight = p;
    try {
      return await p;
    } finally {
      if (inFlight === p) inFlight = null;
    }
  }

  async function loadNow() {
    if (stopped) return { ok: false, updated: false, status };
    return runApply({ triggerRestart: true });
  }

  function onActivityIdle() {
    if (stopped || !deferredAutoApply || inFlight) return;
    if (!isAutoEnabled()) {
      deferredAutoApply = false;
      return;
    }
    if (isBusy()) return;
    deferredAutoApply = false;
    void runApply({ triggerRestart: true });
  }

  function syncAutoEnabled(enabled) {
    if (stopped) return;
    if (enabled) {
      if (!pollTimer && !bootTimer) {
        const sinceLast = nowFn() - (status.lastCheckedAt || 0);
        if (sinceLast >= MANUAL_CHECK_COOLDOWN_MS) {
          bootTimer = setTimeout(() => {
            bootTimer = null;
            void runBackgroundCheck();
          }, 1500);
          bootTimer.unref();
        }
        if (intervalMs > 0) {
          pollTimer = setInterval(() => {
            void runBackgroundCheck();
          }, intervalMs);
          pollTimer.unref();
        }
      }
    } else {
      deferredAutoApply = false;
      clearTimers();
      if (status.autoPending) {
        const cleared = { ...status, autoPending: false };
        writeUpdateState(dataDir, cleared);
        updateLocalStatus(cleared);
      }
    }
  }

  function handleExternalState(raw) {
    if (stopped || !raw || typeof raw !== 'object') return;
    const ctx = resolveRepoContext(appRoot);
    const next = normalizeUpdateState(raw, ctx);
    updateLocalStatus(next);
    if (
      next.phase === 'updated' &&
      next.restartToken > lastHandledRestartToken &&
      !inFlight
    ) {
      lastHandledRestartToken = next.restartToken;
      const restarting = { ...next, phase: 'restarting' };
      updateLocalStatus(restarting);
      onRestart(restarting);
    }
  }

  return {
    start() {
      if (isAutoEnabled()) scheduleTimers();
    },
    stop() {
      stopped = true;
      deferredAutoApply = false;
      clearTimers();
    },
    getStatus: () => status,
    syncAutoEnabled,
    onActivityIdle,
    checkNow,
    loadNow,
    handleExternalState,
  };
}
