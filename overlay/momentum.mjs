import { redact } from '../server/redact.mjs';
import { toWorkItem } from '../server/work-items.mjs';

function fileBaseName(filePath) {
  if (typeof filePath !== 'string') return '';
  const clean = filePath.replace(/\\/g, '/').trim();
  if (!clean) return '';
  return clean.split('/').filter(Boolean).pop() || '';
}

export const MOMENTUM = {
  BIG_DIFF: 250,
  LOOP_ERRORS: 3,
  LOOP_SAME_FILE: 4,
  COMEBACK_FAILS: 3,
  BIG_TURN_FILES: 5,
  BIG_TURN_TOOLS: 12,
  LONG_CMD_MS: 120_000,
  ARMY_MIN: 2,
  ARMY_WINDOW_MS: 30000,
  BUBBLE_GAP_MS: 8000,
  MOOD_GAP_MS: 20000,
  LATE_START: 0,
  LATE_END: 5,
};

export function longRunningMs(startedAt, now = Date.now(), opts = {}) {
  const { awaitingApproval = false, thresholdMs = MOMENTUM.LONG_CMD_MS } = opts;
  if (awaitingApproval) return 0;
  if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(now)) return 0;
  const elapsed = now - startedAt;
  return elapsed >= thresholdMs ? elapsed : 0;
}

export function formatLongRunningBadge(ms) {
  if (!Number.isFinite(ms) || ms < MOMENTUM.LONG_CMD_MS) return '';
  const mins = Math.floor(ms / 60_000);
  return `running ${mins}m+`;
}

const STYLE_RE = /\.(css|scss|sass|less|styl)$/i;
const TEST_RE =
  /(\.|_)(test|spec)\.[cm]?[jt]sx?$|(^|[\\/])tests?[\\/]|_test\.(py|go)$|(^|[\\/])test_[^\\/]*\.py$/i;
const SHELL_RE = /\.(sh|bash|zsh|ps1|psm1|bat|cmd)$/i;
const DOCS_RE = /\.(md|mdx|rst|txt)$/i;
const CMD_TOOL_RE = /run_command|command|terminal|bash|exec|shell/i;

export function fileMood(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const p = filePath.trim();
  if (STYLE_RE.test(p)) return 'style';
  if (TEST_RE.test(p)) return 'test';
  if (SHELL_RE.test(p)) return 'shell';
  if (DOCS_RE.test(p)) return 'docs';
  return null;
}

function countWriteLines(args) {
  if (!args || typeof args !== 'object') return 0;
  const raw = String(args.Content ?? args.CodeContent ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const clean = raw.endsWith('\n…[truncated]') ? raw.slice(0, -'\n…[truncated]'.length) : raw;
  if (!clean) return 0;
  const lines = clean.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

function firstLine(str) {
  return String(str || '').replace(/\r?\n[\s\S]*/, '').trim();
}

function rawFilePath(ev, item) {
  const args = ev?.args && typeof ev.args === 'object' ? ev.args : {};
  const raw = args.Path || args.path || args.TargetFile || args.AbsolutePath || item?.file || '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function moodReactionFor(mood) {
  if (mood === 'style') {
    return {
      kind: 'mood',
      intensity: 0,
      text: '',
      streamText: '',
      pose: 'inspect',
      expr: null,
      mukaOverride: null,
      ms: 1400,
    };
  }
  if (mood === 'docs') {
    return {
      kind: 'mood',
      intensity: 0,
      text: '',
      streamText: '',
      pose: 'read',
      expr: null,
      mukaOverride: null,
      ms: 1400,
    };
  }
  if (mood === 'test') {
    return {
      kind: 'mood',
      intensity: 0,
      text: '',
      streamText: '',
      pose: null,
      expr: null,
      mukaOverride: { scoreboard: 'tests' },
      ms: 6000,
    };
  }
  if (mood === 'shell') {
    return {
      kind: 'mood',
      intensity: 0,
      text: '',
      streamText: '',
      pose: null,
      expr: null,
      mukaOverride: { wrench: true },
      ms: 6000,
    };
  }
  return null;
}

export function createMomentum({ now = Date.now, hour = () => new Date().getHours() } = {}) {
  let turnConv = '';
  let turnFiles = new Set();
  let fileEditCounts = new Map();
  let moodSeenFiles = new Set();
  let pendingCommands = [];
  let toolCalls = 0;
  let errors = 0;
  let added = 0;
  let removed = 0;
  let turnTests = null;
  let lastFailedCommand = '';
  let lastEditedFile = '';
  let loopTargetFile = '';
  let struggling = false;
  let loopFired = false;
  let bigTurnFired = false;

  // Session-scoped state survives turn resets.
  let consecutiveRedTests = 0;
  let lastBubbleAt = -Infinity;
  let lastMoodAt = -Infinity;
  let babyHomeTimes = [];
  let lastArmyAt = -Infinity;

  function resetTurn(conv = '') {
    turnConv = typeof conv === 'string' ? conv : '';
    turnFiles = new Set();
    fileEditCounts = new Map();
    moodSeenFiles = new Set();
    pendingCommands = [];
    toolCalls = 0;
    errors = 0;
    added = 0;
    removed = 0;
    turnTests = null;
    lastFailedCommand = '';
    lastEditedFile = '';
    loopTargetFile = '';
    struggling = false;
    loopFired = false;
    bigTurnFired = false;
  }

  function applyBubbleGate(reactions) {
    const out = [];
    for (const r of reactions) {
      if (!r.text) {
        out.push(r);
        continue;
      }
      const t = now();
      if (r.intensity >= 3 || t - lastBubbleAt >= MOMENTUM.BUBBLE_GAP_MS) {
        lastBubbleAt = t;
        out.push(r);
      } else if (r.pose || r.mukaOverride) {
        out.push({ ...r, text: '', streamText: '' });
      }
    }
    return out;
  }

  function maybeTriggerLoop(out, targetFile = '') {
    if (loopFired) return;
    loopFired = true;
    struggling = true;
    loopTargetFile = fileBaseName(targetFile || lastEditedFile || '');
    out.push({
      kind: 'loop',
      intensity: 2,
      text: 'stubborn bug...',
      streamText: 'stubborn bug...',
      file: loopTargetFile,
      pose: 'think',
      expr: 'focused',
      mukaOverride: null,
      ms: 2600,
    });
  }

  function onEvent(ev) {
    if (!ev || typeof ev !== 'object') return [];
    if (ev.child === true) return [];

    const evConv = typeof ev.conv === 'string' ? ev.conv : '';

    if (ev.kind === 'session') {
      resetTurn(evConv);
      return [];
    }

    if (ev.kind === 'invoke') {
      if (Number(ev.inv || 0) === 0) {
        resetTurn(evConv);
      }
      return [];
    }

    // Isolate root turn from child/other conversations if a root conv was established.
    if (turnConv && evConv && evConv !== turnConv) return [];

    const out = [];

    if (ev.kind === 'tool_pre') {
      toolCalls += 1;
      const item = toWorkItem(ev);
      if (item && (item.kind === 'edit' || item.kind === 'write')) {
        const rawPath = rawFilePath(ev, item);
        const fileKey = rawPath ? rawPath.replace(/\\/g, '/') : item.file || '';
        const itemAdded =
          item.kind === 'edit'
            ? Number(item.added || 0)
            : typeof item.added === 'number'
              ? item.added
              : countWriteLines(ev.args);
        const itemRemoved = item.kind === 'edit' ? Number(item.removed || 0) : 0;

        added += itemAdded;
        removed += itemRemoved;

        if (fileKey) {
          turnFiles.add(fileKey);
          lastEditedFile = fileBaseName(rawPath || fileKey);
          const editCount = (fileEditCounts.get(fileKey) || 0) + 1;
          fileEditCounts.set(fileKey, editCount);

          if (!moodSeenFiles.has(fileKey)) {
            moodSeenFiles.add(fileKey);
            const mood = fileMood(rawPath || fileKey);
            const t = now();
            if (mood && t - lastMoodAt >= MOMENTUM.MOOD_GAP_MS) {
              lastMoodAt = t;
              const reaction = moodReactionFor(mood);
              if (reaction) out.push(reaction);
            }
          }

          if (editCount >= MOMENTUM.LOOP_SAME_FILE) {
            maybeTriggerLoop(out, rawPath || fileKey);
          }
        }

        if (itemAdded >= MOMENTUM.BIG_DIFF) {
          const text = `+${itemAdded} lines. ambitious.`;
          out.push({
            kind: 'big-diff',
            intensity: 2,
            text,
            streamText: text,
            pose: 'inspect',
            expr: 'surprised',
            mukaOverride: null,
            ms: 2400,
          });
        }
      } else if (item && item.kind === 'command') {
        pendingCommands.push(firstLine(item.command));
        if (pendingCommands.length > 8) pendingCommands.shift();
      }
    } else if (ev.kind === 'tool_post') {
      const tool = String(ev.tool || '');
      const isCmd = CMD_TOOL_RE.test(tool);
      const poppedCmd = isCmd ? pendingCommands.shift() || '' : '';
      const hasError = Boolean(typeof ev.error === 'string' ? ev.error.trim() : ev.error);
      if (hasError) {
        errors += 1;
        if (isCmd) {
          const argCmd = firstLine(ev.args?.CommandLine || ev.args?.command || '');
          const failedCmd = poppedCmd || (argCmd ? redact(argCmd).text : '');
          if (failedCmd) lastFailedCommand = failedCmd;
        }
        if (errors >= MOMENTUM.LOOP_ERRORS) {
          maybeTriggerLoop(out);
        }
      }
    } else if (ev.kind === 'stop') {
      const reason = String(ev.reason || '');
      const isCanceled = reason === 'USER_CANCELED';
      const isError = Boolean(
        (typeof ev.error === 'string' ? ev.error.trim() : ev.error) || reason === 'ERROR'
      );
      const isIntermediateStop =
        !isError &&
        !isCanceled &&
        (ev.fullyIdle === false || (reason === 'TERMINAL_CUSTOM_HOOK' && ev.fullyIdle !== true));
      if (isIntermediateStop) {
        return [];
      }
      struggling = false;
      if (
        !bigTurnFired &&
        !isCanceled &&
        !isError &&
        (turnFiles.size >= MOMENTUM.BIG_TURN_FILES ||
          (toolCalls >= MOMENTUM.BIG_TURN_TOOLS && errors === 0))
      ) {
        bigTurnFired = true;
        out.push({
          kind: 'big-turn',
          intensity: 3,
          text: 'big one. clean, too.',
          streamText: 'big one. clean, too.',
          pose: 'cheer',
          expr: 'happy',
          mukaOverride: null,
          ms: 3200,
        });
      }
    }

    return applyBubbleGate(out);
  }

  function onTestSummary(s) {
    if (!s || typeof s !== 'object') return [];
    const passed = Number(s.passed || 0);
    const failed = Number(s.failed || 0);
    if (failed > 0) {
      turnTests = 'red';
      consecutiveRedTests += 1;
      return [];
    }
    if (passed > 0) {
      turnTests = 'green';
      const wasComeback = consecutiveRedTests >= MOMENTUM.COMEBACK_FAILS;
      consecutiveRedTests = 0;
      if (wasComeback) {
        return applyBubbleGate([
          {
            kind: 'comeback',
            intensity: 3,
            text: 'finally green. that was a fight.',
            streamText: 'tests green!',
            pose: 'cheer',
            expr: 'happy',
            mukaOverride: null,
            ms: 3200,
          },
        ]);
      }
    }
    return [];
  }

  function onGit(ev) {
    if (!ev || typeof ev !== 'object' || ev.kind !== 'push') return [];
    const h = Number(hour());
    if (!Number.isFinite(h) || h < MOMENTUM.LATE_START || h >= MOMENTUM.LATE_END) return [];
    const label = h === 0 ? 12 : Math.floor(h);
    const text = `pushing at ${label}am. bold.`;
    return applyBubbleGate([
      {
        kind: 'late-push',
        intensity: 1,
        text,
        streamText: text,
        pose: 'sip',
        expr: 'blink',
        mukaOverride: null,
        ms: 2600,
      },
    ]);
  }

  function onBabyHome() {
    const t = now();
    babyHomeTimes = babyHomeTimes.filter((ts) => t - ts <= MOMENTUM.ARMY_WINDOW_MS);
    babyHomeTimes.push(t);
    if (
      babyHomeTimes.length >= MOMENTUM.ARMY_MIN &&
      t - lastArmyAt >= MOMENTUM.ARMY_WINDOW_MS
    ) {
      lastArmyAt = t;
      return applyBubbleGate([
        {
          kind: 'army',
          intensity: 3,
          text: "squad's back.",
          streamText: "squad's back.",
          pose: 'cheer',
          expr: 'happy',
          mukaOverride: null,
          ms: 3000,
        },
      ]);
    }
    return [];
  }

  function turnSummary() {
    return {
      files: turnFiles.size,
      toolCalls,
      errors,
      added,
      removed,
      tests: turnTests,
      lastFailedCommand,
    };
  }

  function isStruggling() {
    return struggling;
  }

  function loopTarget() {
    return loopTargetFile;
  }

  return {
    onEvent,
    onTestSummary,
    onGit,
    onBabyHome,
    turnSummary,
    isStruggling,
    loopTarget,
  };
}
