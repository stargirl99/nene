import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearTranscriptCache } from '../server/transcript.mjs';
import {
  USAGE_FILE,
  clearUsageMetricsCache,
  estimateCallCostUsd,
  flushUsageMetrics,
  resolveModelSpec,
  updateUsageMetrics,
} from '../server/usage-metrics.mjs';

test('resolveModelSpec maps Antigravity Gemini, Claude, and OpenAI models with exact published flat rates', () => {
  const neon = resolveModelSpec('gemini-4-neon-xhigh');
  assert.equal(neon.label, 'Gemini Neon (XHigh)');
  assert.equal(neon.contextWindow, 1_048_576);
  assert.equal(neon.input, 3.0);
  assert.equal(neon.cacheRead, 0.15);
  assert.equal(neon.output, 15.0);

  const carbon = resolveModelSpec('gemini-4-carbon-high');
  assert.equal(carbon.contextWindow, 1_048_576);
  assert.equal(carbon.input, 4.0);
  assert.equal(carbon.cacheRead, 0.2);
  assert.equal(carbon.output, 20.0);

  const argon = resolveModelSpec('gemini-4-argon-high');
  assert.equal(argon.contextWindow, 1_048_576);
  assert.equal(argon.input, 4.0);
  assert.equal(argon.cacheRead, 0.2);
  assert.equal(argon.output, 20.0);

  const helium = resolveModelSpec('gemini-helium-high');
  assert.equal(helium.label, 'Gemini Helium (High)');
  assert.equal(helium.contextWindow, 1_048_576);
  assert.equal(helium.input, 1.5);
  assert.equal(helium.cacheRead, 0.075);
  assert.equal(helium.output, 7.5);

  const hydrogen = resolveModelSpec('gemini-4-hydrogen-medium');
  assert.equal(hydrogen.contextWindow, 1_048_576);
  assert.equal(hydrogen.input, 1.5);
  assert.equal(hydrogen.cacheRead, 0.075);
  assert.equal(hydrogen.output, 7.5);

  const flash38 = resolveModelSpec('gemini-3.8-flash-high');
  assert.equal(flash38.contextWindow, 1_048_576);
  assert.equal(flash38.input, 0.75);
  assert.equal(flash38.cacheRead, 0.0375);
  assert.equal(flash38.output, 3.75);

  const opus = resolveModelSpec('claude-opus-4-6-thinking');
  assert.equal(opus.label, 'Claude Opus 4.6 (Thinking)');
  assert.equal(opus.contextWindow, 200_000);

  const gpt5 = resolveModelSpec('gpt-5');
  assert.equal(gpt5.label, 'GPT-5');
  assert.equal(gpt5.contextWindow, 400_000);

  // Exact flat math + verify zero >200k surcharge on Neon and Carbon.
  assert.equal(
    Math.round(estimateCallCostUsd('gemini-4-neon-xhigh', 1_000_000, 1_000_000, 1_000_000) * 1000) / 1000,
    18.15
  );
  assert.equal(
    Math.round(estimateCallCostUsd('gemini-4-carbon-high', 300_000, 0, 0) * 10000) / 10000,
    Math.round(estimateCallCostUsd('gemini-4-carbon-high', 100_000, 0, 0) * 3 * 10000) / 10000
  );
  assert.equal(
    Math.round(estimateCallCostUsd('gemini-4-neon-high', 400_000, 0, 0) * 10000) / 10000,
    Math.round(estimateCallCostUsd('gemini-4-neon-high', 100_000, 0, 0) * 4 * 10000) / 10000
  );

  // Cached tokens are billed at reduced cacheRead rate, not full input rate.
  const uncachedCost = estimateCallCostUsd('gemini-4-neon-xhigh', 100_000, 0, 10_000);
  const cachedCost = estimateCallCostUsd('gemini-4-neon-xhigh', 10_000, 90_000, 10_000);
  assert.ok(cachedCost < uncachedCost, 'cache_read_tokens must be priced lower than uncached input_tokens');
});

test('updateUsageMetrics tracks context left, deduplicates steps, aggregates swarm workers, and persists daily/weekly/allTime', () => {
  clearTranscriptCache();
  clearUsageMetricsCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-usage-'));
  try {
    const dataDir = path.join(dir, 'data');
    const rootTranscript = path.join(dir, 'root.jsonl');
    const workerTranscript = path.join(dir, 'worker.jsonl');
    const now = new Date(2026, 11, 25, 23, 45, 0).getTime();
    const isoToday = new Date(now - 60_000).toISOString();
    const iso2DaysAgo = new Date(now - 2 * 86_400_000).toISOString();

    fs.writeFileSync(
      rootTranscript,
      [
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: iso2DaysAgo,
          model: 'claude-opus-4-6-thinking',
          input_tokens: 100_000,
          cache_read_tokens: 50_000,
          output_tokens: 4_000,
        }),
        JSON.stringify({
          step_index: 2,
          type: 'CHECKPOINT',
          created_at: isoToday,
          content: '# Resuming from a compaction',
        }),
        JSON.stringify({
          step_index: 3,
          type: 'PLANNER_RESPONSE',
          created_at: isoToday,
          model: 'gemini-4-neon-xhigh',
          input_tokens: 20_000,
          cache_read_tokens: 80_000,
          output_tokens: 2_000,
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      workerTranscript,
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: isoToday,
        model: 'gemini-helium-high',
        input_tokens: 15_000,
        cache_read_tokens: 0,
        output_tokens: 1_000,
      }) + '\n',
      'utf8'
    );

    const first = updateUsageMetrics({
      dataDir,
      transcriptPath: rootTranscript,
      activeConv: 'root-conv',
      workerTranscripts: [{ convId: 'worker-conv', path: workerTranscript }],
      now,
      forceFlush: true,
    });

    assert.equal(first.model, 'gemini-4-neon-xhigh');
    assert.equal(first.modelLabel, 'Gemini Neon (XHigh)');
    assert.equal(first.contextUsed, 102_000);
    assert.equal(first.contextWindow, 1_048_576);
    assert.equal(first.contextLeft, 1_048_576 - 102_000);
    assert.equal(first.contextLeftPct, 90.3);
    assert.equal(first.estimated, false);
    assert.equal(first.compactions, 1);
    assert.equal(first.daily.calls, 2); // root step 3 + worker step 1
    assert.equal(first.weekly.calls, 3); // includes step 1 from 2 days ago
    assert.equal(first.allTime.calls, 3);
    assert.ok(first.weekly.costUsd > first.daily.costUsd);
    assert.ok(fs.existsSync(path.join(dataDir, USAGE_FILE)));

    // Re-running after clearing caches must NOT double-count persisted steps.
    clearTranscriptCache();
    clearUsageMetricsCache();
    const second = updateUsageMetrics({
      dataDir,
      transcriptPath: rootTranscript,
      activeConv: 'root-conv',
      workerTranscripts: [{ convId: 'worker-conv', path: workerTranscript }],
      now: now + 5000,
    });
    assert.equal(second.allTime.calls, first.allTime.calls);
    assert.equal(second.allTime.costUsd, first.allTime.costUsd);
    assert.equal(second.daily.calls, first.daily.calls);
    flushUsageMetrics(dataDir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('updateUsageMetrics falls back to char estimation when legacy IDE transcript omits token counts', () => {
  clearTranscriptCache();
  clearUsageMetricsCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-usage-est-'));
  try {
    const legacyTranscript = path.join(dir, 'ide-legacy.jsonl');
    fs.writeFileSync(
      legacyTranscript,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-10-27T16:32:15Z', content: 'x'.repeat(3800) }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-10-27T16:32:20Z', tool_calls: [] }),
      ].join('\n') + '\n',
      'utf8'
    );

    const metrics = updateUsageMetrics({
      transcriptPath: legacyTranscript,
      activeConv: 'legacy-1',
      eventModel: 'claude-sonnet-4-6',
    });

    assert.equal(metrics.estimated, true);
    assert.equal(metrics.model, 'claude-sonnet-4-6');
    assert.equal(metrics.contextWindow, 200_000);
    assert.ok(metrics.contextUsed > 12_000);
    assert.ok(metrics.contextLeft < 200_000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('updateUsageMetrics computes avgStepContextDelta, turnsLeftEst, cacheHitPct, byProject, sinceDate backfill, and readOnly mode', () => {
  clearTranscriptCache();
  clearUsageMetricsCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-usage-p8-'));
  try {
    const dataDir = path.join(dir, 'data');
    const transcript = path.join(dir, 'transcript.jsonl');
    const now = Date.parse('2026-12-26T18:00:00Z');

    // Step 1 on 2026-12-25 (backfill day) + steps 2..4 on 2026-12-26 growing by ~20k tokens per step
    fs.writeFileSync(
      transcript,
      [
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T20:00:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 10_000,
          cache_read_tokens: 90_000,
          output_tokens: 2_000,
        }),
        JSON.stringify({
          step_index: 2,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T17:50:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 12_000,
          cache_read_tokens: 108_000,
          output_tokens: 2_000,
        }),
        JSON.stringify({
          step_index: 3,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T17:55:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 14_000,
          cache_read_tokens: 126_000,
          output_tokens: 2_000,
        }),
        JSON.stringify({
          step_index: 4,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T17:58:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 16_000,
          cache_read_tokens: 144_000,
          output_tokens: 2_000,
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    // readOnly call must NOT create usage-metrics.json on disk
    const ro = updateUsageMetrics({
      dataDir,
      transcriptPath: transcript,
      activeConv: 'c-burn',
      projectName: 'nene',
      readOnly: true,
      now,
      forceFlush: true,
    });
    assert.equal(fs.existsSync(path.join(dataDir, USAGE_FILE)), false, 'readOnly mode must never write disk');
    assert.equal(ro.avgStepContextDelta, 20_000);
    assert.equal(ro.turnsLeftEst, Math.floor((1_048_576 - 162_000) / 20_000));
    assert.equal(ro.cacheHitPct, 90);
    assert.equal(ro.allTime.sinceDate, '2026-12-25', 'backfilling an older day must roll sinceDate back');
    assert.equal(ro.byProject.length, 1);
    assert.equal(ro.byProject[0].project, 'nene');
    assert.equal(ro.byProject[0].calls, 4);

    // Writable call persists usage-metrics.json and O(delta) second call stays identical.
    clearUsageMetricsCache();
    const rw1 = updateUsageMetrics({
      dataDir,
      transcriptPath: transcript,
      activeConv: 'c-burn',
      projectName: 'nene',
      now,
      forceFlush: true,
    });
    assert.equal(fs.existsSync(path.join(dataDir, USAGE_FILE)), true);
    assert.equal(rw1.allTime.sinceDate, '2026-12-25');

    const rw2 = updateUsageMetrics({
      dataDir,
      transcriptPath: transcript,
      activeConv: 'c-burn',
      projectName: 'nene',
      now: now + 1000,
    });
    assert.equal(rw2.allTime.calls, rw1.allTime.calls);
    assert.equal(rw2.allTime.costUsd, rw1.allTime.costUsd);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
