import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BREAK_MS,
  SPRINT_MS,
  SPRINT_PRESETS,
  formatSprintChipLabel,
  formatSprintClock,
  formatSprintLeft,
  normalizeSprintPhase,
  normalizeSprintPreset,
  pauseSprint,
  presetDurationMs,
  resumeSprint,
  sprintPhaseStatus,
  sprintStatus,
  startBreakSprint,
  startFocusSprint,
} from '../overlay/sprint.ts';
import { mountSprintChip } from '../overlay/sprint-chip.ts';

function makeFakeHost(viewportHeight = 900) {
  const listeners = new Map();
  const children = [];
  const doc = {
    defaultView: { innerHeight: viewportHeight },
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        className: '',
        hidden: false,
        textContent: '',
        style: {},
        dataset: {},
        attrs: {},
        setAttribute(k, v) {
          this.attrs[k] = String(v);
        },
        addEventListener(ev, fn) {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        dispatch(ev) {
          for (const fn of listeners.get(ev) || []) fn();
        },
      };
      return el;
    },
  };
  return {
    ownerDocument: doc,
    children,
    appendChild(el) {
      children.push(el);
      return el;
    },
  };
}

test('sprintStatus active, remaining, and justFinished edges', () => {
  assert.equal(SPRINT_MS, 1_500_000);

  assert.deepEqual(sprintStatus(0, 5000, false), { active: false, remainingMs: 0, justFinished: false });
  assert.deepEqual(sprintStatus(0, 5000, true), { active: false, remainingMs: 0, justFinished: false });
  assert.deepEqual(sprintStatus(-10, 5000, true), { active: false, remainingMs: 0, justFinished: false });
  assert.deepEqual(sprintStatus(Number.NaN, 5000, true), { active: false, remainingMs: 0, justFinished: false });

  assert.deepEqual(sprintStatus(10_000, 4_000, false), {
    active: true,
    remainingMs: 6_000,
    justFinished: false,
  });
  assert.deepEqual(sprintStatus(10_000, 10_000, true), {
    active: false,
    remainingMs: 0,
    justFinished: true,
  });
  assert.deepEqual(sprintStatus(10_000, 12_000, true), {
    active: false,
    remainingMs: 0,
    justFinished: true,
  });
});

test('expired sprint on boot never reports justFinished and mid-sprint restart resumes cleanly', () => {
  // Expired before boot: wasActive starts false, so no phantom cheer.
  assert.deepEqual(sprintStatus(1000, 5000, false), {
    active: false,
    remainingMs: 0,
    justFinished: false,
  });

  // Restarted mid-sprint: resumes active, then finishes once with justFinished true.
  const endsAt = 100_000;
  let wasActive = false;
  const boot = sprintStatus(endsAt, 40_000, wasActive);
  assert.deepEqual(boot, { active: true, remainingMs: 60_000, justFinished: false });
  wasActive = boot.active;

  const done = sprintStatus(endsAt, 100_000, wasActive);
  assert.deepEqual(done, { active: false, remainingMs: 0, justFinished: true });
  wasActive = done.active;

  const after = sprintStatus(endsAt, 101_000, wasActive);
  assert.deepEqual(after, { active: false, remainingMs: 0, justFinished: false });
});

test('formatSprintLeft minutes and seconds', () => {
  assert.equal(formatSprintLeft(1_500_000), '25m');
  assert.equal(formatSprintLeft(60_001), '2m');
  assert.equal(formatSprintLeft(60_000), '1m');
  assert.equal(formatSprintLeft(59_000), '59s');
  assert.equal(formatSprintLeft(1_000), '1s');
  assert.equal(formatSprintLeft(250), '1s');
  assert.equal(formatSprintLeft(0), '0s');
  assert.equal(formatSprintLeft(-500), '0s');
  assert.equal(formatSprintLeft(Number.NaN), '0s');
});

test('mountSprintChip renders under feet, hides on null, and raises opacity on hover', () => {
  const host = makeFakeHost(900);
  const chip = mountSprintChip(host);
  assert.equal(host.children.length, 1);
  const el = host.children[0];
  assert.equal(el.hidden, true);
  assert.equal(el.style.opacity, '0.55');

  chip.update('24m', { x: 180, y: 800 });
  assert.equal(el.hidden, false);
  assert.equal(el.textContent, '24m');
  assert.match(el.style.transform, /translate\(180px, 804px\)/);

  el.dispatch('mouseenter');
  assert.equal(el.style.opacity, '1');
  el.dispatch('mouseleave');
  assert.equal(el.style.opacity, '0.55');

  chip.update(null, { x: 180, y: 800 });
  assert.equal(el.hidden, true);
});

test('15/25/50m focus presets, 5m break phase, and restart-safe sprintPhaseStatus', () => {
  assert.deepEqual(SPRINT_PRESETS, [15, 25, 50]);
  assert.equal(BREAK_MS, 300_000);
  assert.equal(presetDurationMs(15), 900_000);
  assert.equal(presetDurationMs(25), 1_500_000);
  assert.equal(presetDurationMs(50), 3_000_000);
  assert.equal(presetDurationMs(99), 1_500_000);
  assert.equal(normalizeSprintPreset(15), 15);
  assert.equal(normalizeSprintPreset('50'), 25);
  assert.equal(normalizeSprintPhase('break'), 'break');
  assert.equal(normalizeSprintPhase('other'), 'focus');

  const focus = startFocusSprint(10_000, 50);
  assert.deepEqual(focus, {
    sprintEndsAt: 3_010_000,
    sprintPreset: 50,
    sprintPhase: 'focus',
  });

  // Completing focus sprint offers 5m break once
  const midFocus = sprintPhaseStatus(focus.sprintEndsAt, 1_000_000, true, 'focus');
  assert.equal(midFocus.active, true);
  assert.equal(midFocus.offerBreak, false);
  assert.equal(midFocus.phase, 'focus');

  const doneFocus = sprintPhaseStatus(focus.sprintEndsAt, focus.sprintEndsAt, true, 'focus');
  assert.equal(doneFocus.active, false);
  assert.equal(doneFocus.justFinished, true);
  assert.equal(doneFocus.offerBreak, true);

  // Expired focus sprint on boot never fires phantom cheer or break offer
  const bootExpired = sprintPhaseStatus(focus.sprintEndsAt, focus.sprintEndsAt + 5000, false, 'focus');
  assert.equal(bootExpired.justFinished, false);
  assert.equal(bootExpired.offerBreak, false);

  // Break phase lasts 5m and does NOT offer another break upon finishing
  const brk = startBreakSprint(5_000_000);
  assert.deepEqual(brk, { sprintEndsAt: 5_300_000, sprintPhase: 'break' });
  assert.equal(formatSprintChipLabel(240_000, 'break'), 'break 4m');
  assert.equal(formatSprintChipLabel(900_000, 'focus'), '15m');

  const doneBreak = sprintPhaseStatus(brk.sprintEndsAt, brk.sprintEndsAt, true, 'break');
  assert.equal(doneBreak.justFinished, true);
  assert.equal(doneBreak.phase, 'break');
  assert.equal(doneBreak.offerBreak, false);

  // Pause & resume helpers and clock formatting
  assert.equal(formatSprintClock(125_000), '2:05');
  assert.equal(formatSprintClock(0), '0:00');
  const paused = pauseSprint(100_000, 40_000);
  assert.deepEqual(paused, { sprintEndsAt: 0, sprintPausedRemainingMs: 60_000 });
  const resumed = resumeSprint(paused.sprintPausedRemainingMs, 200_000);
  assert.deepEqual(resumed, { sprintEndsAt: 260_000, sprintPausedRemainingMs: 0 });

  // Chip resting opacity raises for offer-break and paused phases, and exposes cached box
  const host = makeFakeHost(900);
  const chip = mountSprintChip(host);
  chip.update('5m break', { x: 200, y: 700 }, 'offer-break');
  assert.equal(host.children[0].style.opacity, '0.92');
  const box = chip.getBox();
  assert.ok(box && box.w > 0 && box.h > 0);
  chip.update(null, { x: 200, y: 700 });
  assert.equal(chip.getBox(), null);
});
