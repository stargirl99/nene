import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_PREFS, mergePrefs } from '../overlay/prefs.mjs';
import { createSprintController } from '../overlay/sprint-controller.mjs';

test('sprint controller handles start, pause, resume, auto-focus restore, completion reward, and auto-break', () => {
  let now = new Date(2026, 5, 10, 15, 0, 0).getTime();
  let prefs = mergePrefs(DEFAULT_PREFS, { sprintAutoFocus: true, sprintAutoBreak: true, sprintPreset: 15 });
  const careCalls = [];
  const notifyCalls = [];
  const events = [];
  let intervalCb = null;

  const ctrl = createSprintController({
    getPrefs: () => prefs,
    savePrefsPatch: (patch) => {
      prefs = mergePrefs(prefs, patch);
      return prefs;
    },
    emitCare: (c) => careCalls.push(c),
    notify: (n) => notifyCalls.push(n),
    broadcastEvent: (e) => events.push(e),
    now: () => now,
    setIntervalFn: (fn) => {
      intervalCb = fn;
      return { unref() {} };
    },
    clearIntervalFn: () => {
      intervalCb = null;
    },
  });

  // Start 15m focus sprint -> auto-enables focusMode and starts 1s timer
  const started = ctrl.handleAction({ action: 'start', presetMin: 15 });
  assert.equal(started.ok, true);
  assert.equal(prefs.sprintEndsAt, now + 15 * 60_000);
  assert.equal(prefs.sprintPhase, 'focus');
  assert.equal(prefs.focusMode, true);
  assert.ok(intervalCb, 'timer should be running while sprint is active');

  // Advance 5m and pause -> stops timer and records remaining 10m
  now += 5 * 60_000;
  const paused = ctrl.handleAction({ action: 'pause' });
  assert.equal(paused.ok, true);
  assert.equal(prefs.sprintEndsAt, 0);
  assert.equal(prefs.sprintPausedRemainingMs, 10 * 60_000);
  assert.equal(intervalCb, null);

  // Resume -> restores 10m deadline
  now += 60_000;
  const resumed = ctrl.handleAction({ action: 'resume' });
  assert.equal(resumed.ok, true);
  assert.equal(prefs.sprintEndsAt, now + 10 * 60_000);
  assert.equal(prefs.sprintPausedRemainingMs, 0);
  assert.ok(intervalCb);

  // Complete focus phase -> awards sprint reward, increments daily count, restores focusMode, starts 5m break
  now += 10 * 60_000;
  intervalCb();
  assert.equal(careCalls.length, 1);
  assert.deepEqual(careCalls[0], { action: 'reward', kind: 'sprint' });
  assert.equal(prefs.sprintsCompletedToday, 1);
  assert.equal(prefs.focusMode, false);
  assert.equal(prefs.sprintPhase, 'break');
  assert.equal(prefs.sprintEndsAt, now + 5 * 60_000);
  assert.equal(notifyCalls.length, 1);
  assert.equal(events.some((e) => e.kind === 'focus-done'), true);
  assert.equal(events.some((e) => e.kind === 'break-started'), true);

  // Complete break phase -> clears sprint, emits break-done, and stops timer
  now += 5 * 60_000;
  intervalCb();
  assert.equal(prefs.sprintEndsAt, 0);
  assert.equal(prefs.sprintPhase, 'focus');
  assert.equal(intervalCb, null);
  assert.equal(notifyCalls.length, 2);
  assert.equal(events.some((e) => e.kind === 'break-done'), true);

  ctrl.stop();
});

test('sprint controller end releases auto-focus and stops timer cleanly', () => {
  const now = new Date(2026, 5, 10, 16, 0, 0).getTime();
  let prefs = mergePrefs(DEFAULT_PREFS, { sprintAutoFocus: true, focusMode: false });
  let timerActive = false;
  const events = [];

  const ctrl = createSprintController({
    getPrefs: () => prefs,
    savePrefsPatch: (patch) => {
      prefs = mergePrefs(prefs, patch);
      return prefs;
    },
    broadcastEvent: (e) => events.push(e),
    now: () => now,
    setIntervalFn: () => {
      timerActive = true;
      return { unref() {} };
    },
    clearIntervalFn: () => {
      timerActive = false;
    },
  });

  ctrl.handleAction({ action: 'start', presetMin: 25 });
  assert.equal(prefs.focusMode, true);
  assert.equal(timerActive, true);

  ctrl.handleAction({ action: 'end' });
  assert.equal(prefs.focusMode, false);
  assert.equal(prefs.sprintEndsAt, 0);
  assert.equal(timerActive, false);
  assert.equal(events.at(-1)?.kind, 'ended');
});
