import fs from 'node:fs';
import path from 'node:path';
import { redact } from './redact.mjs';
import { readTranscriptIncremental } from './transcript.mjs';

export const USAGE_FILE = 'usage-metrics.json';
const RETENTION_DAYS = 35;
const MAX_CONV_WATERMARKS = 64;
const MAX_LEDGER_CACHE = 16;
const MAX_PROJECTS_PER_DAY = 12;
const FLUSH_THROTTLE_MS = 3000;
const CHARS_PER_TOKEN = 3.8;
const BASE_PROMPT_ESTIMATE_TOKENS = 12_000;

let usageTmpSeq = 0;

// USD per 1M tokens (API-equivalent estimate) + context window size.
const MODEL_RULES = [
  {
    re: /^gemini-4-neon/i,
    family: 'gemini',
    displayPrefix: 'Gemini Neon',
    contextWindow: 1_048_576,
    input: 3.0,
    cacheRead: 0.15,
    output: 15.0,
  },
  {
    re: /^gemini-4-carbon/i,
    family: 'gemini',
    displayPrefix: 'Gemini Carbon',
    contextWindow: 1_048_576,
    input: 4.0,
    cacheRead: 0.2,
    output: 20.0,
  },
  {
    re: /^gemini-4-argon/i,
    family: 'gemini',
    displayPrefix: 'Gemini Argon',
    contextWindow: 1_048_576,
    input: 4.0,
    cacheRead: 0.2,
    output: 20.0,
  },
  {
    re: /^gemini-4-hydrogen/i,
    family: 'gemini',
    displayPrefix: 'Gemini Hydrogen',
    contextWindow: 1_048_576,
    input: 1.5,
    cacheRead: 0.075,
    output: 7.5,
  },
  {
    re: /^gemini-helium/i,
    family: 'gemini',
    displayPrefix: 'Gemini Helium',
    contextWindow: 1_048_576,
    input: 1.5,
    cacheRead: 0.075,
    output: 7.5,
  },
  {
    re: /^gemini-3\.8-flash/i,
    family: 'gemini',
    displayPrefix: 'Gemini 3.8 Flash',
    contextWindow: 1_048_576,
    input: 0.75,
    cacheRead: 0.0375,
    output: 3.75,
  },
  {
    re: /^gemini-3(?:\.\d+)?-pro/i,
    family: 'gemini',
    displayPrefix: 'Gemini 3 Pro',
    contextWindow: 1_000_000,
    input: 2.0,
    cacheRead: 0.2,
    output: 12.0,
  },
  {
    re: /^gemini-3(?:\.\d+)?-flash/i,
    family: 'gemini',
    displayPrefix: 'Gemini 3 Flash',
    contextWindow: 1_000_000,
    input: 0.3,
    cacheRead: 0.03,
    output: 2.5,
  },
  {
    re: /^gemini-2\.5-pro/i,
    family: 'gemini',
    displayPrefix: 'Gemini 2.5 Pro',
    contextWindow: 1_000_000,
    input: 1.25,
    cacheRead: 0.125,
    output: 10.0,
    longThreshold: 200_000,
    longInput: 2.5,
    longCacheRead: 0.25,
    longOutput: 15.0,
  },
  {
    re: /^gemini-2\.5-flash/i,
    family: 'gemini',
    displayPrefix: 'Gemini 2.5 Flash',
    contextWindow: 1_000_000,
    input: 0.3,
    cacheRead: 0.03,
    output: 2.5,
  },
  {
    re: /^claude-opus-5/i,
    family: 'claude',
    displayPrefix: 'Claude Opus 5.5',
    contextWindow: 200_000,
    input: 5.0,
    cacheRead: 0.5,
    output: 25.0,
  },
  {
    re: /^claude-opus-4-[56]/i,
    family: 'claude',
    displayPrefix: 'Claude Opus 4.6',
    contextWindow: 200_000,
    input: 5.0,
    cacheRead: 0.5,
    output: 25.0,
  },
  {
    re: /^claude-opus-4/i,
    family: 'claude',
    displayPrefix: 'Claude Opus 4',
    contextWindow: 200_000,
    input: 15.0,
    cacheRead: 1.5,
    output: 75.0,
  },
  {
    re: /^claude-sonnet-5/i,
    family: 'claude',
    displayPrefix: 'Claude Sonnet 5.5',
    contextWindow: 200_000,
    input: 3.0,
    cacheRead: 0.3,
    output: 15.0,
  },
  {
    re: /^claude-sonnet-4|^claude-3-7-sonnet/i,
    family: 'claude',
    displayPrefix: 'Claude Sonnet 4.6',
    contextWindow: 200_000,
    input: 3.0,
    cacheRead: 0.3,
    output: 15.0,
  },
  {
    re: /^claude-haiku-4|^claude-3-5-haiku/i,
    family: 'claude',
    displayPrefix: 'Claude Haiku',
    contextWindow: 200_000,
    input: 1.0,
    cacheRead: 0.1,
    output: 5.0,
  },
  {
    re: /^gpt-5/i,
    family: 'openai',
    displayPrefix: 'GPT-5',
    contextWindow: 400_000,
    input: 1.25,
    cacheRead: 0.125,
    output: 10.0,
  },
  {
    re: /^gpt-4\.1/i,
    family: 'openai',
    displayPrefix: 'GPT-4.1',
    contextWindow: 1_047_576,
    input: 2.0,
    cacheRead: 0.5,
    output: 8.0,
  },
  {
    re: /^gpt-4o-mini/i,
    family: 'openai',
    displayPrefix: 'GPT-4o mini',
    contextWindow: 128_000,
    input: 0.15,
    cacheRead: 0.075,
    output: 0.6,
  },
  {
    re: /^gpt-4o/i,
    family: 'openai',
    displayPrefix: 'GPT-4o',
    contextWindow: 128_000,
    input: 2.5,
    cacheRead: 1.25,
    output: 10.0,
  },
  {
    re: /^o3/i,
    family: 'openai',
    displayPrefix: 'o3',
    contextWindow: 200_000,
    input: 2.0,
    cacheRead: 0.5,
    output: 8.0,
  },
  {
    re: /^o4-mini/i,
    family: 'openai',
    displayPrefix: 'o4-mini',
    contextWindow: 200_000,
    input: 1.1,
    cacheRead: 0.275,
    output: 4.4,
  },
];

const FALLBACK_SPEC = {
  family: 'unknown',
  displayPrefix: 'Model',
  contextWindow: 200_000,
  input: 2.0,
  cacheRead: 0.2,
  output: 10.0,
};

const ledgerCache = new Map();
const processedSeqByLedger = new WeakMap();

function localDayKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftLocalDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  return localDayKey(new Date(y, m - 1, d + deltaDays).getTime());
}

export function resolveModelSpec(modelId) {
  const raw = typeof modelId === 'string' ? modelId.trim() : '';
  if (!raw) return { ...FALLBACK_SPEC, model: '', label: 'unknown' };

  const rule = MODEL_RULES.find((r) => r.re.test(raw)) || FALLBACK_SPEC;
  const effortMatch = raw.match(/-(xhigh|high|medium|low|thinking|tiered)$/i);
  const effortSuffix = effortMatch
    ? ` (${effortMatch[1].toLowerCase() === 'xhigh' ? 'XHigh' : effortMatch[1][0].toUpperCase() + effortMatch[1].slice(1).toLowerCase()})`
    : '';
  const label = rule === FALLBACK_SPEC ? raw : `${rule.displayPrefix}${effortSuffix}`;
  return { ...rule, model: raw, label };
}

export function estimateCallCostUsd(modelId, inputTokens, cacheReadTokens, outputTokens) {
  const spec = resolveModelSpec(modelId);
  const inp = Math.max(0, Number(inputTokens) || 0);
  const cache = Math.max(0, Number(cacheReadTokens) || 0);
  const out = Math.max(0, Number(outputTokens) || 0);
  const totalPrompt = inp + cache;
  const useLong = Boolean(spec.longThreshold && totalPrompt > spec.longThreshold);
  const inRate = useLong ? spec.longInput : spec.input;
  const cacheRate = useLong ? spec.longCacheRead : spec.cacheRead;
  const outRate = useLong ? spec.longOutput : spec.output;
  return (inp / 1e6) * inRate + (cache / 1e6) * cacheRate + (out / 1e6) * outRate;
}

function roundUsd(n) {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function createEmptyLedger(today) {
  return {
    v: 1,
    sinceDate: today,
    allTime: { costUsd: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, calls: 0 },
    days: {},
    convWatermarks: {},
  };
}

function normalizeLedger(parsed, today) {
  if (!parsed || typeof parsed !== 'object') return createEmptyLedger(today);
  const base = createEmptyLedger(typeof parsed.sinceDate === 'string' && parsed.sinceDate ? parsed.sinceDate : today);
  if (parsed.allTime && typeof parsed.allTime === 'object') {
    base.allTime = {
      costUsd: Number(parsed.allTime.costUsd) || 0,
      inputTokens: Number(parsed.allTime.inputTokens) || 0,
      cacheReadTokens: Number(parsed.allTime.cacheReadTokens) || 0,
      outputTokens: Number(parsed.allTime.outputTokens) || 0,
      calls: Number(parsed.allTime.calls) || 0,
    };
  }
  if (parsed.days && typeof parsed.days === 'object') {
    for (const [d, entry] of Object.entries(parsed.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !entry || typeof entry !== 'object') continue;
      base.days[d] = {
        costUsd: Number(entry.costUsd) || 0,
        inputTokens: Number(entry.inputTokens) || 0,
        cacheReadTokens: Number(entry.cacheReadTokens) || 0,
        outputTokens: Number(entry.outputTokens) || 0,
        calls: Number(entry.calls) || 0,
        byModel: entry.byModel && typeof entry.byModel === 'object' ? { ...entry.byModel } : {},
        byProject: entry.byProject && typeof entry.byProject === 'object' ? { ...entry.byProject } : {},
      };
      if (d < base.sinceDate) base.sinceDate = d;
    }
  }
  if (parsed.convWatermarks && typeof parsed.convWatermarks === 'object') {
    for (const [id, wm] of Object.entries(parsed.convWatermarks)) {
      if (!id || !wm || typeof wm !== 'object') continue;
      base.convWatermarks[id] = {
        lastStepIndex: Number.isFinite(wm.lastStepIndex) ? wm.lastStepIndex : -1,
        sessionCostUsd: Number(wm.sessionCostUsd) || 0,
        lastSeenAt: Number(wm.lastSeenAt) || 0,
      };
    }
  }
  return base;
}

function writeLedgerAtomic(dataDir, state) {
  if (!dataDir) return;
  const filePath = path.join(dataDir, USAGE_FILE);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${++usageTmpSeq}.tmp`;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(state.ledger), 'utf8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      if (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES') {
        fs.copyFileSync(tmpPath, filePath);
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
      } else {
        throw err;
      }
    }
    const st = fs.statSync(filePath);
    state.mtimeMs = st.mtimeMs;
    state.size = st.size;
    state.dirty = false;
    state.lastSavedAt = Date.now();
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
}

function getOrLoadLedger(dataDir, today, readOnly = false) {
  if (!dataDir) {
    return { ledger: createEmptyLedger(today), mtimeMs: -1, size: -1, dirty: false, lastSavedAt: 0 };
  }
  const filePath = path.join(dataDir, USAGE_FILE);
  let st = null;
  try {
    st = fs.statSync(filePath);
  } catch {
    st = null;
  }
  const hit = ledgerCache.get(dataDir);
  if (hit) {
    if (!readOnly && hit.dirty) return hit;
    if (st && st.mtimeMs === hit.mtimeMs && st.size === hit.size) return hit;
    if (!st && hit.mtimeMs === -1) return hit;
  }

  let ledger = createEmptyLedger(today);
  if (st && st.isFile() && st.size > 0) {
    try {
      ledger = normalizeLedger(JSON.parse(fs.readFileSync(filePath, 'utf8')), today);
    } catch {
      // fallback to fresh ledger
    }
  }
  const state = {
    ledger,
    mtimeMs: st ? st.mtimeMs : -1,
    size: st ? st.size : -1,
    dirty: false,
    lastSavedAt: Date.now(),
  };
  ledgerCache.delete(dataDir);
  ledgerCache.set(dataDir, state);
  if (ledgerCache.size > MAX_LEDGER_CACHE) {
    const oldestKey = ledgerCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = ledgerCache.get(oldestKey);
      if (oldest?.dirty) writeLedgerAtomic(oldestKey, oldest);
      ledgerCache.delete(oldestKey);
    }
  }
  return state;
}

function pruneOldDaysAndWatermarks(ledger, today) {
  const cutoff = shiftLocalDate(today, -RETENTION_DAYS);
  for (const d of Object.keys(ledger.days)) {
    if (d < cutoff) delete ledger.days[d];
  }
  const wmKeys = Object.keys(ledger.convWatermarks);
  if (wmKeys.length > MAX_CONV_WATERMARKS) {
    wmKeys.sort((a, b) => (ledger.convWatermarks[a]?.lastSeenAt || 0) - (ledger.convWatermarks[b]?.lastSeenAt || 0));
    const dropCount = wmKeys.length - MAX_CONV_WATERMARKS;
    for (let i = 0; i < dropCount; i++) {
      delete ledger.convWatermarks[wmKeys[i]];
    }
  }
}

function ingestTranscriptUsage(ledger, convId, transcriptPath, now, projectName = '') {
  if (!transcriptPath) return { entry: null, changed: false };
  const entry = readTranscriptIncremental(transcriptPath);
  if (!entry) return { entry: null, changed: false };

  let perEntryMap = processedSeqByLedger.get(ledger);
  if (!perEntryMap) {
    perEntryMap = new WeakMap();
    processedSeqByLedger.set(ledger, perEntryMap);
  }
  const lastSeenSeq = perEntryMap.get(entry) || 0;
  const currentEntrySeq = entry.usageSeq || 0;
  if (lastSeenSeq > 0 && currentEntrySeq > 0 && lastSeenSeq >= currentEntrySeq) {
    return { entry, changed: false };
  }

  const key = convId || transcriptPath;
  const wm = ledger.convWatermarks[key] || { lastStepIndex: -1, sessionCostUsd: 0, lastSeenAt: 0 };
  const cleanProject = typeof projectName === 'string' && projectName.trim() ? redact(projectName.trim()).text.slice(0, 48) : '';
  let changed = false;

  const records = entry.usageRecords;
  let startIdx = 0;
  if (lastSeenSeq > 0 && records.length > 0) {
    // O(delta) skip: walk backward from the end only across newly appended records.
    startIdx = records.length;
    while (startIdx > 0 && (records[startIdx - 1].seq || 0) > lastSeenSeq) {
      startIdx -= 1;
    }
  }

  for (let i = startIdx; i < records.length; i++) {
    const rec = records[i];
    if (rec.stepIndex <= wm.lastStepIndex) continue;
    const costUsd = rec.estimated
      ? 0
      : estimateCallCostUsd(rec.model, rec.inputTokens, rec.cacheReadTokens, rec.outputTokens);
    const dayKey = localDayKey(rec.recMs || now);
    if (!ledger.sinceDate || dayKey < ledger.sinceDate) {
      ledger.sinceDate = dayKey;
    }
    if (!ledger.days[dayKey]) {
      ledger.days[dayKey] = {
        costUsd: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        calls: 0,
        byModel: {},
        byProject: {},
      };
    }
    const day = ledger.days[dayKey];
    if (!day.byProject || typeof day.byProject !== 'object') day.byProject = {};
    day.costUsd += costUsd;
    day.inputTokens += rec.inputTokens;
    day.cacheReadTokens += rec.cacheReadTokens;
    day.outputTokens += rec.outputTokens;
    day.calls += 1;

    const modelKey = rec.model || 'unknown';
    if (!day.byModel[modelKey]) {
      day.byModel[modelKey] = { costUsd: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, calls: 0 };
    }
    const mb = day.byModel[modelKey];
    mb.costUsd += costUsd;
    mb.inputTokens += rec.inputTokens;
    mb.cacheReadTokens += rec.cacheReadTokens;
    mb.outputTokens += rec.outputTokens;
    mb.calls += 1;

    if (cleanProject) {
      if (!day.byProject[cleanProject]) {
        const pKeys = Object.keys(day.byProject);
        if (pKeys.length >= MAX_PROJECTS_PER_DAY) {
          pKeys.sort((a, b) => (day.byProject[a]?.costUsd || 0) - (day.byProject[b]?.costUsd || 0));
          delete day.byProject[pKeys[0]];
        }
        day.byProject[cleanProject] = { costUsd: 0, calls: 0 };
      }
      day.byProject[cleanProject].costUsd += costUsd;
      day.byProject[cleanProject].calls += 1;
    }

    ledger.allTime.costUsd += costUsd;
    ledger.allTime.inputTokens += rec.inputTokens;
    ledger.allTime.cacheReadTokens += rec.cacheReadTokens;
    ledger.allTime.outputTokens += rec.outputTokens;
    ledger.allTime.calls += 1;

    wm.lastStepIndex = rec.stepIndex;
    wm.sessionCostUsd += costUsd;
    wm.lastSeenAt = now;
    changed = true;
  }

  perEntryMap.set(entry, currentEntrySeq);
  if (changed) {
    ledger.convWatermarks[key] = wm;
  }
  return { entry, changed };
}

function computeAvgContextDelta(deltas) {
  if (!Array.isArray(deltas) || deltas.length < 2) return null;
  const recent = deltas.slice(-6).filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
  if (recent.length < 2) return null;
  const sorted = recent.slice().sort((a, b) => a - b);
  const trimmed = sorted.length >= 4 ? sorted.slice(1, -1) : sorted;
  const sum = trimmed.reduce((acc, v) => acc + v, 0);
  return Math.max(1, Math.round(sum / trimmed.length));
}

export function clearUsageMetricsCache() {
  ledgerCache.clear();
}

export function flushUsageMetrics(dataDir) {
  if (dataDir) {
    const state = ledgerCache.get(dataDir);
    if (state?.dirty) writeLedgerAtomic(dataDir, state);
    return;
  }
  for (const [dir, state] of ledgerCache.entries()) {
    if (state?.dirty) writeLedgerAtomic(dir, state);
  }
}

export function updateUsageMetrics({
  dataDir = '',
  transcriptPath = '',
  activeConv = '',
  workerTranscripts = [],
  eventModel = '',
  projectName = '',
  readOnly = false,
  now = Date.now(),
  forceFlush = false,
} = {}) {
  const today = localDayKey(now);
  const state = getOrLoadLedger(dataDir, today, Boolean(readOnly));
  const { ledger } = state;

  let anyChanged = false;
  const rootRes = ingestTranscriptUsage(ledger, activeConv, transcriptPath, now, projectName);
  if (rootRes.changed) anyChanged = true;

  let sessionCostUsd = ledger.convWatermarks[activeConv || transcriptPath]?.sessionCostUsd || 0;

  if (Array.isArray(workerTranscripts)) {
    for (const wt of workerTranscripts) {
      if (!wt?.path || wt.path === transcriptPath) continue;
      const wRes = ingestTranscriptUsage(ledger, wt.convId || wt.path, wt.path, now, projectName);
      if (wRes.changed) anyChanged = true;
      sessionCostUsd += ledger.convWatermarks[wt.convId || wt.path]?.sessionCostUsd || 0;
    }
  }

  if (anyChanged && !readOnly) {
    pruneOldDaysAndWatermarks(ledger, today);
    state.dirty = true;
    if (dataDir && (forceFlush || now - state.lastSavedAt >= FLUSH_THROTTLE_MS)) {
      writeLedgerAtomic(dataDir, state);
    }
  }

  const rootEntry = rootRes.entry;
  const activeModel = rootEntry?.lastModel || (typeof eventModel === 'string' ? eventModel.trim() : '') || '';
  const modelSpec = resolveModelSpec(activeModel);
  const contextWindow = modelSpec.contextWindow;

  let contextUsed = 0;
  let estimated = false;
  if (rootEntry?.hasExactTokens && rootEntry.lastContextUsed > 0) {
    contextUsed = rootEntry.lastContextUsed;
  } else if (rootEntry && rootEntry.estimatedCharsSinceCheckpoint > 0) {
    contextUsed = Math.min(
      contextWindow,
      BASE_PROMPT_ESTIMATE_TOKENS + Math.round(rootEntry.estimatedCharsSinceCheckpoint / CHARS_PER_TOKEN)
    );
    estimated = true;
  }

  const contextLeft = Math.max(0, contextWindow - contextUsed);
  const contextUsedPct =
    contextWindow > 0 ? Math.min(100, Math.round((contextUsed / contextWindow) * 1000) / 10) : 0;
  const contextLeftPct = Math.max(0, Math.round((100 - contextUsedPct) * 10) / 10);

  const avgStepContextDelta = computeAvgContextDelta(rootEntry?.recentContextDeltas);
  const turnsLeftEst =
    avgStepContextDelta && avgStepContextDelta > 0
      ? Math.min(999, Math.max(0, Math.floor(contextLeft / avgStepContextDelta)))
      : null;

  const dayBucket = ledger.days[today];
  const daily = {
    costUsd: roundUsd(dayBucket?.costUsd || 0),
    calls: dayBucket?.calls || 0,
    tokens:
      (dayBucket?.inputTokens || 0) + (dayBucket?.cacheReadTokens || 0) + (dayBucket?.outputTokens || 0),
  };

  let weeklyCost = 0;
  let weeklyCalls = 0;
  let weeklyTokens = 0;
  let weeklyInput = 0;
  let weeklyCacheRead = 0;
  const modelTotals = new Map();
  const projectTotals = new Map();

  for (let offset = 0; offset < 7; offset++) {
    const dKey = shiftLocalDate(today, -offset);
    const b = ledger.days[dKey];
    if (!b) continue;
    weeklyCost += b.costUsd || 0;
    weeklyCalls += b.calls || 0;
    weeklyInput += b.inputTokens || 0;
    weeklyCacheRead += b.cacheReadTokens || 0;
    weeklyTokens += (b.inputTokens || 0) + (b.cacheReadTokens || 0) + (b.outputTokens || 0);
    if (b.byModel && typeof b.byModel === 'object') {
      for (const [mId, mv] of Object.entries(b.byModel)) {
        const cur = modelTotals.get(mId) || { costUsd: 0, tokens: 0, calls: 0 };
        cur.costUsd += mv.costUsd || 0;
        cur.tokens += (mv.inputTokens || 0) + (mv.cacheReadTokens || 0) + (mv.outputTokens || 0);
        cur.calls += mv.calls || 0;
        modelTotals.set(mId, cur);
      }
    }
    if (b.byProject && typeof b.byProject === 'object') {
      for (const [pName, pv] of Object.entries(b.byProject)) {
        const cur = projectTotals.get(pName) || { costUsd: 0, calls: 0 };
        cur.costUsd += pv.costUsd || 0;
        cur.calls += pv.calls || 0;
        projectTotals.set(pName, cur);
      }
    }
  }

  const cacheIn = dayBucket && (dayBucket.inputTokens || 0) + (dayBucket.cacheReadTokens || 0) > 0
    ? dayBucket.inputTokens || 0
    : weeklyInput;
  const cacheRead = dayBucket && (dayBucket.inputTokens || 0) + (dayBucket.cacheReadTokens || 0) > 0
    ? dayBucket.cacheReadTokens || 0
    : weeklyCacheRead;
  const cacheDenom = cacheIn + cacheRead;
  const cacheHitPct = cacheDenom > 0 ? Math.round((cacheRead / cacheDenom) * 1000) / 10 : 0;

  const byModel = Array.from(modelTotals.entries())
    .map(([model, v]) => ({
      model,
      label: resolveModelSpec(model).label,
      costUsd: roundUsd(v.costUsd),
      tokens: v.tokens,
      calls: v.calls,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens)
    .slice(0, 6);

  const byProject = Array.from(projectTotals.entries())
    .map(([project, v]) => ({
      project,
      costUsd: roundUsd(v.costUsd),
      calls: v.calls,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls)
    .slice(0, 6);

  return {
    model: activeModel,
    modelLabel: modelSpec.label,
    contextUsed,
    contextWindow,
    contextLeft,
    contextLeftPct,
    contextUsedPct,
    avgStepContextDelta,
    turnsLeftEst,
    cacheHitPct,
    estimated,
    compactions: rootEntry?.compactions || 0,
    sessionCostUsd: roundUsd(sessionCostUsd),
    daily,
    weekly: {
      costUsd: roundUsd(weeklyCost),
      calls: weeklyCalls,
      tokens: weeklyTokens,
    },
    allTime: {
      costUsd: roundUsd(ledger.allTime.costUsd),
      calls: ledger.allTime.calls,
      tokens:
        ledger.allTime.inputTokens + ledger.allTime.cacheReadTokens + ledger.allTime.outputTokens,
      sinceDate: ledger.sinceDate || today,
    },
    byModel,
    byProject,
  };
}
