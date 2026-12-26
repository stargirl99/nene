import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPresenceDebouncer,
  isToastGraceActive,
  isUserViewingAntigravity,
  nextPresence,
  shouldQuitForMissingAg,
  TOAST_HARD_GRACE_MS,
  TOAST_SHELL_GRACE_MS,
} from '../overlay/presence.mjs';

test('nextPresence follows rule priority', () => {
  // 1. userHidden always wins
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: false,
      agFocused: true,
      overlayFocused: true,
      userHidden: true,
      dockEnabled: true,
    }),
    'hidden'
  );

  // 2. ag visible & focused (or overlay focused) -> stage
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: false,
      agFocused: true,
      overlayFocused: false,
      userHidden: false,
      dockEnabled: true,
    }),
    'stage'
  );
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: false,
      agFocused: false,
      overlayFocused: true,
      userHidden: false,
      dockEnabled: true,
    }),
    'stage'
  );

  // 3. unfocused or minimized while Antigravity is still open -> dock; closed (agFound=false) -> hidden
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: true,
      agFocused: true,
      overlayFocused: false,
      userHidden: false,
      dockEnabled: true,
    }),
    'dock'
  );
  assert.equal(
    nextPresence({
      agFound: false,
      agMinimized: false,
      agFocused: false,
      overlayFocused: false,
      userHidden: false,
      dockEnabled: true,
    }),
    'hidden'
  );

  // 4. dock disabled & unfocused -> hidden
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: false,
      agFocused: false,
      overlayFocused: false,
      userHidden: false,
      dockEnabled: false,
    }),
    'hidden'
  );

  // 5. onlyInAntigravity=false keeps stage visible while unfocused (unless minimized or userHidden)
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: false,
      agFocused: false,
      overlayFocused: false,
      userHidden: false,
      dockEnabled: true,
      onlyInAntigravity: false,
    }),
    'stage'
  );
  assert.equal(
    nextPresence({
      agFound: true,
      agMinimized: true,
      agFocused: false,
      overlayFocused: false,
      userHidden: false,
      dockEnabled: true,
      onlyInAntigravity: false,
    }),
    'dock'
  );
});

test('debounces flapping within 250ms', () => {
  const deb = createPresenceDebouncer(250);
  assert.equal(deb('stage', 1000), 'stage');
  // Rapid stage -> dock -> stage within 200ms emits nothing new
  assert.equal(deb('dock', 1050), null);
  assert.equal(deb('stage', 1180), null);
  assert.equal(deb('stage', 1500), null);

  // Stable transition to dock for >= 250ms emits 'dock' once
  assert.equal(deb('dock', 2000), null);
  assert.equal(deb('dock', 2150), null);
  assert.equal(deb('dock', 2250), 'dock');
  assert.equal(deb('dock', 2600), null);

  // reset syncs state immediately without waiting
  deb.reset('hidden');
  assert.equal(deb('hidden', 2610), null);
  assert.equal(deb('dock', 2620), null);
  assert.equal(deb('dock', 2870), 'dock');
});

test('shouldQuitForMissingAg enforces 2.5s missing grace and 20s cold-boot grace', () => {
  // While Antigravity is currently found (even if no new edge-triggered update arrived for minutes), never quit.
  assert.equal(
    shouldQuitForMissingAg({ startedAt: 0, agFound: true, missingSince: null, now: 600_000 }),
    false
  );
  // Once Antigravity transitions to missing, quit after 2 500ms continuously missing.
  assert.equal(
    shouldQuitForMissingAg({ startedAt: 0, agFound: false, missingSince: 100_000, now: 102_499 }),
    false
  );
  assert.equal(
    shouldQuitForMissingAg({ startedAt: 0, agFound: false, missingSince: 100_000, now: 102_500 }),
    true
  );
  // Cold boot (never seen yet: agFound=false, missingSince=null): 20s grace.
  assert.equal(
    shouldQuitForMissingAg({ startedAt: 10_000, agFound: false, missingSince: null, now: 29_999 }),
    false
  );
  assert.equal(
    shouldQuitForMissingAg({ startedAt: 10_000, agFound: false, missingSince: null, now: 30_000 }),
    true
  );
});

test('isToastGraceActive protects stage against shell-other and brief unrecognized toast hosts without blocking real Alt-Tab', () => {
  const t0 = 50_000;
  assert.equal(TOAST_SHELL_GRACE_MS, 7_500);
  const graceUntil = t0 + TOAST_SHELL_GRACE_MS;

  // Within first 1200ms after showing a toast: protects even unrecognized host (other-app) if not minimized
  assert.equal(
    isToastGraceActive({ now: t0 + 800, toastShownAt: t0, toastGraceUntil: graceUntil, presence: 'stage', minimized: false, fgKind: 'other-app' }),
    true
  );
  // After 1200ms, real Alt-Tab to other-app is allowed to drop to Dock cleanly
  assert.equal(
    isToastGraceActive({ now: t0 + TOAST_HARD_GRACE_MS, toastShownAt: t0, toastGraceUntil: graceUntil, presence: 'stage', minimized: false, fgKind: 'other-app' }),
    false
  );
  // shell-other (Windows shell popup/toast host) stays protected for full 7500ms Windows 11 toast display duration
  assert.equal(
    isToastGraceActive({ now: t0 + 6500, toastShownAt: t0, toastGraceUntil: graceUntil, presence: 'stage', minimized: false, fgKind: 'shell-other' }),
    true
  );
  // After full 7500ms, shell-other is no longer held
  assert.equal(
    isToastGraceActive({ now: graceUntil, toastShownAt: t0, toastGraceUntil: graceUntil, presence: 'stage', minimized: false, fgKind: 'shell-other' }),
    false
  );
  // Minimized target or off-stage never holds grace
  assert.equal(
    isToastGraceActive({ now: t0 + 200, toastShownAt: t0, toastGraceUntil: graceUntil, presence: 'stage', minimized: true, fgKind: 'shell-other' }),
    false
  );
  assert.equal(
    isToastGraceActive({ now: t0 + 200, toastShownAt: t0, toastGraceUntil: graceUntil, presence: 'dock', minimized: false, fgKind: 'shell-other' }),
    false
  );
});

test('isUserViewingAntigravity suppresses OS toasts when on stage, focused, in menu, or during shell-toast', () => {
  // Missing or minimized Antigravity -> not viewing
  assert.equal(isUserViewingAntigravity({ agFound: false, presence: 'stage', agFocused: true }), false);
  assert.equal(isUserViewingAntigravity({ agFound: true, agMinimized: true, presence: 'stage', agFocused: true }), false);

  // On stage while Antigravity is visible -> always viewing (never pop redundant OS toast over Nene)
  assert.equal(isUserViewingAntigravity({ agFound: true, agMinimized: false, agFocused: false, presence: 'stage' }), true);

  // Menu open, calibration, menu grace, or overlay selfFocused -> viewing
  assert.equal(isUserViewingAntigravity({ agFound: true, presence: 'dock', menuOpen: true }), true);
  assert.equal(isUserViewingAntigravity({ agFound: true, presence: 'dock', isCalibrating: true }), true);
  assert.equal(isUserViewingAntigravity({ agFound: true, presence: 'dock', inMenuGrace: true }), true);
  assert.equal(isUserViewingAntigravity({ agFound: true, presence: 'dock', selfFocused: true }), true);
  assert.equal(isUserViewingAntigravity({ agFound: true, presence: 'dock', fgKind: 'shell-toast' }), true);

  // Tabbed out to another app on Dock or hidden -> NOT viewing (OS toasts allowed)
  assert.equal(
    isUserViewingAntigravity({ agFound: true, agMinimized: false, agFocused: false, presence: 'dock', fgKind: 'other-app' }),
    false
  );
  assert.equal(
    isUserViewingAntigravity({ agFound: true, agMinimized: false, agFocused: false, presence: 'hidden', fgKind: 'other-app' }),
    false
  );
});
