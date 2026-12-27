import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  classifyAntigravityProcess,
  detectLinuxSession,
  isOwnNeneTitle,
} from './common.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);

const HYPR_ADDR_RE = /^0x[0-9a-f]+$/i;
const SAFE_MASK_53 = 0x1fffffffffffffn;

const NOTIFICATION_DAEMONS = new Set([
  'dunst',
  'mako',
  'swaync',
  'xfce4-notifyd',
  'mate-notification-daemon',
  'notification-daemon',
  'notify-osd',
  'mate-notificati',
  'notification-da',
]);

function hashFallback32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h > 0 ? h : 1;
}

function hyprAddressToHwnd(addr) {
  const raw = String(addr || '').trim();
  if (!HYPR_ADDR_RE.test(raw)) return 0;
  try {
    const masked = Number(BigInt(raw) & SAFE_MASK_53);
    if (Number.isSafeInteger(masked) && masked > 0) return masked;
  } catch {
    // fallback below
  }
  return hashFallback32(raw.toLowerCase());
}

function isNotificationApp(name) {
  const low = String(name || '').trim().toLowerCase();
  return low ? NOTIFICATION_DAEMONS.has(low) : false;
}

function selectTargetIndex(wins, lastActiveHwnd, preferredWs) {
  if (!wins.length) return -1;
  for (let i = 0; i < wins.length; i++) {
    if (wins[i].focused) return i;
  }
  if (lastActiveHwnd > 0) {
    for (let i = 0; i < wins.length; i++) {
      if (wins[i].hwnd === lastActiveHwnd) return i;
    }
  }
  if (preferredWs) {
    const needle = preferredWs.toLowerCase();
    for (let i = 0; i < wins.length; i++) {
      if (wins[i].title && wins[i].title.toLowerCase().includes(needle)) {
        return i;
      }
    }
  }
  for (let i = 0; i < wins.length; i++) {
    if (!wins[i].minimized) return i;
  }
  return 0;
}

function formatSnapshot(wins, idx, fgPid, fgClass, selfPid, state) {
  if (idx < 0) {
    if (state) state.lastTargetHwnd = 0;
    return { found: false, coordSpace: 'dip', windows: [] };
  }

  const target = wins[idx];
  if (state) {
    if (target.focused) state.lastActiveHwnd = target.hwnd;
    state.lastTargetHwnd = target.hwnd;
  }

  const selfFocused = selfPid > 0 && fgPid === selfPid;
  const isShellToast = !target.focused && !selfFocused && isNotificationApp(fgClass);
  const fgKind = target.focused
    ? 'target'
    : selfFocused
      ? 'self'
      : isShellToast
        ? 'shell-toast'
        : 'other-app';
  const effectiveFocused = target.focused || (isShellToast && !target.minimized);

  return {
    found: true,
    hwnd: target.hwnd,
    kind: target.kind,
    title: target.title,
    minimized: target.minimized,
    focused: effectiveFocused,
    selfFocused,
    fgKind,
    coordSpace: 'dip',
    left: target.left,
    top: target.top,
    width: target.width,
    height: target.height,
    windows: wins.map((w, i) => ({
      hwnd: w.hwnd,
      kind: w.kind,
      title: w.title,
      left: w.left,
      top: w.top,
      width: w.width,
      height: w.height,
      minimized: w.minimized,
      focused: Boolean(w.focused || (i === idx && effectiveFocused)),
    })),
  };
}

export function parseHyprlandState(clients, active, selfPid = 0, preferredWs = '', state = null) {
  const list = Array.isArray(clients) ? clients : [];
  const act = active && typeof active === 'object' ? active : {};
  const activeAddr = typeof act.address === 'string' ? act.address.trim().toLowerCase() : '';
  const activePid = Number(act.pid) || 0;
  const activeClass = String(act.class || act.initialClass || '');

  const wins = [];
  const addrMap = state?.hwndToAddr instanceof Map ? new Map() : null;

  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const pid = Number(c.pid) || 0;
    if (selfPid > 0 && pid === selfPid) continue;

    const title = typeof c.title === 'string' ? c.title : '';
    if (isOwnNeneTitle(title)) continue;

    const cmdline = c.cmdline || (pid > 0 && typeof state?.readCmdline === 'function' ? state.readCmdline(pid) : '');
    const kind =
      classifyAntigravityProcess({ name: c.class, cmdline }) ||
      classifyAntigravityProcess({ name: c.initialClass, cmdline });
    if (!kind) continue;

    const rawAddr = typeof c.address === 'string' ? c.address.trim() : '';
    const hwnd = hyprAddressToHwnd(rawAddr) || (pid > 0 ? pid : 0);
    if (hwnd <= 0) continue;

    const wsId = c.workspace && typeof c.workspace === 'object' ? Number(c.workspace.id) : 0;
    const minimized = Boolean(c.hidden) || c.mapped === false || (Number.isFinite(wsId) && wsId < 0);
    const left = Array.isArray(c.at) ? Math.round(Number(c.at[0]) || 0) : 0;
    const top = Array.isArray(c.at) ? Math.round(Number(c.at[1]) || 0) : 0;
    const width = Array.isArray(c.size) ? Math.round(Number(c.size[0]) || 0) : 0;
    const height = Array.isArray(c.size) ? Math.round(Number(c.size[1]) || 0) : 0;

    if (!minimized && (width < 260 || height < 180)) continue;

    const focused =
      !minimized &&
      Boolean(
        (activeAddr && rawAddr.toLowerCase() === activeAddr) ||
          (!activeAddr && activePid > 0 && pid === activePid)
      );

    wins.push({
      hwnd,
      kind,
      title,
      minimized,
      focused,
      left: minimized ? 0 : left,
      top: minimized ? 0 : top,
      width: minimized ? 0 : width,
      height: minimized ? 0 : height,
    });
    if (addrMap && HYPR_ADDR_RE.test(rawAddr)) {
      addrMap.set(hwnd, rawAddr);
    }
  }

  if (state && addrMap) {
    state.hwndToAddr = addrMap;
  }

  const idx = selectTargetIndex(wins, state?.lastActiveHwnd || 0, preferredWs);
  return formatSnapshot(wins, idx, activePid, activeClass, selfPid, state);
}

export function parseSwayTree(tree, selfPid = 0, preferredWs = '', state = null) {
  const wins = [];
  let fgPid = 0;
  let fgAppId = '';

  function walk(node, inScratchpad, depth) {
    if (!node || typeof node !== 'object' || depth > 64) return;
    const scratch = inScratchpad || node.name === '__i3_scratch';

    const pid = Number(node.pid) || 0;
    const id = Number(node.id) || 0;
    const wp = node.window_properties && typeof node.window_properties === 'object' ? node.window_properties : {};
    const appId = String(node.app_id || wp.class || wp.instance || '');

    if (node.focused && (pid > 0 || appId)) {
      fgPid = pid;
      fgAppId = appId;
    }

    if (id > 0 && (pid > 0 || appId)) {
      const title = typeof node.name === 'string' ? node.name : '';
      if (!(selfPid > 0 && pid === selfPid) && !isOwnNeneTitle(title)) {
        const cmdline =
          node.cmdline || (pid > 0 && typeof state?.readCmdline === 'function' ? state.readCmdline(pid) : '');
        const kind =
          classifyAntigravityProcess({ name: node.app_id, cmdline }) ||
          classifyAntigravityProcess({ name: wp.class, cmdline }) ||
          classifyAntigravityProcess({ name: wp.instance, cmdline });
        if (kind) {
          const minimized = node.visible === false || scratch;
          const r = node.rect && typeof node.rect === 'object' ? node.rect : {};
          const left = Math.round(Number(r.x) || 0);
          const top = Math.round(Number(r.y) || 0);
          const width = Math.round(Number(r.width) || 0);
          const height = Math.round(Number(r.height) || 0);

          if (minimized || (width >= 260 && height >= 180)) {
            wins.push({
              hwnd: Math.floor(id),
              kind,
              title,
              minimized,
              focused: Boolean(node.focused && !minimized),
              left: minimized ? 0 : left,
              top: minimized ? 0 : top,
              width: minimized ? 0 : width,
              height: minimized ? 0 : height,
            });
          }
        }
      }
    }

    if (Array.isArray(node.nodes)) {
      for (const child of node.nodes) walk(child, scratch, depth + 1);
    }
    if (Array.isArray(node.floating_nodes)) {
      for (const child of node.floating_nodes) walk(child, scratch, depth + 1);
    }
  }

  walk(tree, false, 0);
  const idx = selectTargetIndex(wins, state?.lastActiveHwnd || 0, preferredWs);
  return formatSnapshot(wins, idx, fgPid, fgAppId, selfPid, state);
}

function defaultScanProcs() {
  const procs = [];
  let entries;
  try {
    entries = fs.readdirSync('/proc');
  } catch {
    return procs;
  }
  for (const name of entries) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    let comm = '';
    let cmdline = '';
    try {
      comm = fs.readFileSync(`/proc/${name}/comm`, 'utf8').trim();
    } catch {
      continue;
    }
    try {
      cmdline = fs.readFileSync(`/proc/${name}/cmdline`, 'utf8');
    } catch {
      // ignore exited process
    }
    procs.push({ pid, name: comm, cmdline });
  }
  return procs;
}

export function pollGenericWayland({ scanProcs = defaultScanProcs, selfPid = 0 } = {}) {
  let procs;
  try {
    procs = scanProcs();
  } catch {
    procs = [];
  }
  let foundKind = '';
  for (const p of Array.isArray(procs) ? procs : []) {
    if (!p || typeof p !== 'object') continue;
    const pid = Number(p.pid) || 0;
    if (selfPid > 0 && pid === selfPid) continue;
    const kind = classifyAntigravityProcess({
      name: p.name || p.comm || '',
      cmdline: p.cmdline || '',
    });
    if (!kind) continue;
    if (kind === 'ide') {
      foundKind = 'ide';
      break;
    }
    if (!foundKind) foundKind = kind;
  }

  if (!foundKind) {
    return { found: false, windows: [] };
  }

  return {
    found: true,
    hwnd: 1,
    kind: foundKind,
    title: '',
    minimized: false,
    focused: true,
    selfFocused: false,
    fgKind: 'target',
    coordSpace: 'dip',
    waylandFallback: true,
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    windows: [],
  };
}

async function execJson(cmd, args) {
  try {
    const { stdout } = await execFileAsync(cmd, args, {
      encoding: 'utf8',
      timeout: 2000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

function parsePositiveInt(raw) {
  const s = String(raw || '').trim();
  if (!/^\d+$/.test(s)) return 0;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function isHyprctlFocusOk(stdout) {
  const out = String(stdout || '').trim();
  return out === '' || /^ok$/i.test(out);
}

export function isSwaymsgFocusOk(stdout) {
  const out = String(stdout || '').trim();
  if (!out) return false;
  try {
    const parsed = JSON.parse(out);
    if (Array.isArray(parsed)) {
      return parsed.length > 0 && parsed.every((item) => item && item.success === true);
    }
    return Boolean(parsed && parsed.success === true);
  } catch {
    return false;
  }
}

export async function focusWaylandWindow({
  session,
  rawArg = '',
  state = {},
  execFileFn = execFileAsync,
} = {}) {
  const trimmed = String(rawArg || '').trim();
  const fallbackHwnd =
    Number.isSafeInteger(state?.lastTargetHwnd) && state.lastTargetHwnd > 0
      ? state.lastTargetHwnd
      : 0;

  if (session === 'wayland-hyprland') {
    let addr = '';
    let hwnd = 0;
    if (HYPR_ADDR_RE.test(trimmed)) {
      addr = trimmed;
      hwnd = hyprAddressToHwnd(trimmed);
    } else if (!trimmed || trimmed === '0') {
      hwnd = fallbackHwnd;
      addr =
        fallbackHwnd > 0 && state?.hwndToAddr instanceof Map
          ? state.hwndToAddr.get(fallbackHwnd) || ''
          : '';
    } else {
      const parsed = parsePositiveInt(trimmed);
      if (parsed > 0) {
        hwnd = parsed;
        addr = state?.hwndToAddr instanceof Map ? state.hwndToAddr.get(parsed) || '' : '';
      }
    }

    if (!addr || !HYPR_ADDR_RE.test(addr)) {
      return { focusResult: false, hwnd };
    }
    try {
      const res = await execFileFn('hyprctl', ['dispatch', 'focuswindow', `address:${addr}`], {
        encoding: 'utf8',
        timeout: 2000,
      });
      return { focusResult: isHyprctlFocusOk(res?.stdout), hwnd };
    } catch {
      return { focusResult: false, hwnd };
    }
  }

  if (session === 'wayland-sway') {
    const conId = !trimmed || trimmed === '0' ? fallbackHwnd : parsePositiveInt(trimmed);
    if (conId <= 0) {
      return { focusResult: false, hwnd: 0 };
    }
    try {
      const res = await execFileFn('swaymsg', [`[con_id=${conId}]`, 'focus'], {
        encoding: 'utf8',
        timeout: 2000,
      });
      return { focusResult: isSwaymsgFocusOk(res?.stdout), hwnd: conId };
    } catch {
      return { focusResult: false, hwnd: conId };
    }
  }

  return { focusResult: false, hwnd: fallbackHwnd };
}

function writeLine(obj) {
  try {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  } catch {
    // ignore broken pipe during shutdown
  }
}

function createProcCmdlineReader(ttlMs = 10_000) {
  const cache = new Map();
  return (pid) => {
    if (!Number.isSafeInteger(pid) || pid <= 0) return '';
    const now = Date.now();
    const hit = cache.get(pid);
    if (hit && now - hit.ts < ttlMs) return hit.val;
    if (cache.size > 256) cache.clear();
    let val = '';
    try {
      val = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    } catch {
      val = '';
    }
    cache.set(pid, { val, ts: now });
    return val;
  };
}

async function runCli() {
  const selfPid = Number(process.env.MUKA_SELF_PID) || 0;
  const session = detectLinuxSession(process.env);
  const state = {
    preferredWs: '',
    lastActiveHwnd: 0,
    lastTargetHwnd: 0,
    hwndToAddr: new Map(),
    readCmdline: createProcCmdlineReader(),
  };

  let stopped = false;
  let wakeResolve = null;
  let prevLine = '';
  let stableTicks = 0;

  const wake = () => {
    if (wakeResolve) {
      const fn = wakeResolve;
      wakeResolve = null;
      fn();
    }
  };

  const sleep = (ms) =>
    new Promise((resolve) => {
      if (stopped) {
        resolve();
        return;
      }
      const t = setTimeout(() => {
        if (wakeResolve === done) wakeResolve = null;
        resolve();
      }, ms);
      const done = () => {
        clearTimeout(t);
        resolve();
      };
      wakeResolve = done;
    });

  async function handleFocus(rawArg) {
    const result = await focusWaylandWindow({ session, rawArg, state });
    writeLine(result);
  }

  const pendingCmds = [];
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (raw) => {
    const cmd = raw.trim();
    if (!cmd) return;
    if (cmd === 'quit') {
      stopped = true;
      wake();
      return;
    }
    pendingCmds.push(cmd);
    wake();
  });
  rl.on('close', () => {
    stopped = true;
    wake();
  });

  while (!stopped) {
    while (pendingCmds.length > 0 && !stopped) {
      const cmd = pendingCmds.shift();
      if (cmd.startsWith('ws ')) {
        state.preferredWs = cmd.slice(3).trim();
        stableTicks = 0;
      } else if (cmd === 'focus' || cmd.startsWith('focus ')) {
        const rawArg = cmd.length > 6 ? cmd.slice(6).trim() : '';
        await handleFocus(rawArg);
        stableTicks = 0;
      }
    }
    if (stopped) break;

    let snap;
    if (session === 'wayland-hyprland') {
      const [clients, active] = await Promise.all([
        execJson('hyprctl', ['-j', 'clients']),
        execJson('hyprctl', ['-j', 'activewindow']),
      ]);
      snap = parseHyprlandState(clients || [], active || {}, selfPid, state.preferredWs, state);
    } else if (session === 'wayland-sway') {
      const tree = await execJson('swaymsg', ['-t', 'get_tree']);
      snap = parseSwayTree(tree || {}, selfPid, state.preferredWs, state);
    } else {
      snap = pollGenericWayland({ selfPid });
    }

    const line = JSON.stringify(snap);
    if (line !== prevLine) {
      prevLine = line;
      stableTicks = 0;
      writeLine(snap);
    } else if (stableTicks < 40) {
      stableTicks++;
    }

    const waitMs =
      session === 'wayland-generic'
        ? 1200
        : stableTicks < 8
          ? 90
          : stableTicks < 24
            ? 150
            : 220;
    await sleep(waitMs);
  }

  rl.close();
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runCli().catch(() => {
    process.exit(0);
  });
}
