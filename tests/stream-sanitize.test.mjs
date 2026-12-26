import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeCommandForStream,
  sanitizeGitDirtyForStream,
  sanitizeGitEventForStream,
  sanitizePrefsForStream,
  sanitizeReactionForStream,
  sanitizeRecapForStream,
  sanitizeSnapshotForStream,
  sanitizeTurnStepsForStream,
  sanitizeWorkForStream,
  sanitizeWorkUpdateForStream,
} from '../overlay/stream-sanitize.mjs';

test('sanitizeSnapshotForStream enforces allowlist and leaks zero private strings', () => {
  const secrets = [
    'C:\\Users\\alice\\secret-client-repo',
    'secret-client-repo',
    'transcript-9988.jsonl',
    'conv-private-77',
    'billing-prod.ts',
    'customer_ssn_table',
    'deploy-prod --token=xyz',
    'failed running secret-cmd',
    'parent-transcript-secret.jsonl',
    'psql postgres://prod_admin',
    'FATAL: password auth failed for prod_db',
    'private meeting notes',
    'const apiSecret = "top";',
    'failed: deploy-prod',
  ];

  const adversarialSnap = {
    now: 1700000000000,
    names: { girl: 'Nene', pet: 'Muka' },
    activeConv: 'conv-private-77',
    workspacePath: 'C:\\Users\\alice\\secret-client-repo',
    transcriptPath: 'C:\\Users\\alice\\.gemini\\transcript-9988.jsonl',
    state: 'coding',
    mood: 'focused',
    lockedIn: true,
    awaitingApproval: false,
    detail: 'editing C:\\Users\\alice\\secret-client-repo\\billing-prod.ts',
    reasoning: 'Inspecting customer_ssn_table schema',
    tool: 'edit_file',
    activeFile: {
      file: 'billing-prod.ts',
      fullPath: 'C:\\Users\\alice\\secret-client-repo\\billing-prod.ts',
      line: 14,
    },
    isPreview: false,
    idleSeconds: 2,
    stats: {
      affection: 82,
      energy: 90,
      xp: 120,
      level: 4,
      nextLevelXp: 250,
      stars: 75,
      ownedItems: ['scarf'],
      secretPath: 'C:\\Users\\alice\\secret-client-repo',
    },
    snacks: [{ id: 'matcha', label: 'Matcha' }],
    work: [
      {
        id: '100-edit_file-c1',
        ts: 100,
        conv: 'conv-private-77',
        kind: 'edit',
        file: 'src/billing-prod.ts',
        fullPath: 'C:\\Users\\alice\\secret-client-repo\\billing-prod.ts',
        diff: [{ op: '+', text: 'const apiSecret = "top";' }],
        added: 3,
        removed: 1,
      },
    ],
    commands: [
      {
        id: '200-run_command-c1',
        ts: 200,
        conv: 'conv-private-77',
        kind: 'command',
        command: 'psql postgres://prod_admin',
        status: 'error',
        exitCode: 1,
        output: 'FATAL: password auth failed for prod_db',
        error: 'exit 1: FATAL: password auth failed for prod_db',
        durationMs: 420,
      },
    ],
    recentFiles: [
      {
        id: 'rf-1',
        file: 'billing-prod.ts',
        fullPath: 'C:\\Users\\alice\\secret-client-repo\\billing-prod.ts',
      },
    ],
    turnDots: [{ error: false }, { error: true }],
    turnStartedAt: 1700000000000,
    babies: {
      'child-1': {
        label: 'verifier',
        phase: 'away',
        state: 'coding',
        spawnedAt: 1699999999000,
        parent: 'conv-private-77',
        parentTranscript: 'C:\\Users\\alice\\.gemini\\parent-transcript-secret.jsonl',
      },
    },
    reaction: {
      kind: 'error',
      ts: 1700000000000,
      text: 'failed running secret-cmd',
      streamText: 'hit a snag',
      mukaOverride: { wrench: true, secret: 'customer_ssn_table' },
    },
    log: [
      {
        id: 'log-1',
        ts: 100,
        detail: 'ran deploy-prod --token=xyz',
        fileTarget: { fullPath: 'C:\\Users\\alice\\secret-client-repo\\billing-prod.ts' },
      },
    ],
    recap: {
      kind: 'error',
      ts: 300,
      text: 'failed: deploy-prod',
      streamText: 'failed a step',
    },
    focusMode: false,
    sprint: { active: true, durationMs: 1500000, remainingMs: 900000 },
    notes: 'private meeting notes',
  };

  const sanitized = sanitizeSnapshotForStream(adversarialSnap);
  const serialized = JSON.stringify(sanitized);

  for (const leak of secrets) {
    assert.ok(!serialized.includes(leak), `stream snapshot leaked "${leak}"`);
  }

  assert.equal(sanitized.state, 'coding');
  assert.equal(sanitized.detail, 'coding');
  assert.equal(sanitized.reasoning, '');
  assert.equal(sanitized.activeFile, null);
  assert.deepEqual(sanitized.recentFiles, []);
  assert.deepEqual(sanitized.log, []);
  assert.equal('workspacePath' in sanitized, false);
  assert.equal('transcriptPath' in sanitized, false);
  assert.equal('notes' in sanitized, false);
  assert.equal(sanitized.stats.level, 4);
  assert.equal(sanitized.stats.stars, 75);
  assert.equal('secretPath' in sanitized.stats, false);
  assert.equal(sanitized.reaction.text, 'hit a snag');
  assert.deepEqual(sanitized.reaction.mukaOverride, { wrench: true });
  assert.equal(sanitized.recap.text, 'failed a step');
  assert.equal(sanitized.babies['child-1'].phase, 'away');
  assert.equal('parentTranscript' in sanitized.babies['child-1'], false);
  assert.equal(sanitized.work[0].added, 3);
  assert.equal(sanitized.work[0].removed, 1);
  assert.equal('file' in sanitized.work[0], false);
  assert.equal(sanitized.commands[0].exitCode, 1);
  assert.equal(sanitized.commands[0].durationMs, 420);
  assert.equal('command' in sanitized.commands[0], false);
  assert.equal('output' in sanitized.commands[0], false);
  assert.equal('error' in sanitized.commands[0], false);
});

test('sanitizeGitEventForStream strips commit messages, branches, and files', () => {
  const gitEv = {
    kind: 'checkout',
    ts: 5000,
    from: 'secret-client-branch',
    to: 'feat/billing-leak',
    msg: 'moving from secret-client-branch to feat/billing-leak',
    files: ['src/secret.ts'],
    added: 12,
  };
  const safe = sanitizeGitEventForStream(gitEv);
  const serialized = JSON.stringify(safe);
  assert.ok(!serialized.includes('secret-client-branch'));
  assert.ok(!serialized.includes('billing-leak'));
  assert.ok(!serialized.includes('src/secret.ts'));
  assert.deepEqual(safe, { kind: 'checkout', ts: 5000, added: 12 });
});

test('sanitizeTurnStepsForStream strips fileTarget, reason, error, command, and output', () => {
  const steps = [
    {
      ts: 1000,
      state: 'coding',
      tool: 'edit_file',
      reason: 'fixing secret-auth.ts token parsing',
      fileTarget: { file: 'secret-auth.ts', fullPath: 'C:\\repo\\secret-auth.ts', line: 9 },
      work: {
        id: '1',
        ts: 1000,
        kind: 'edit',
        file: 'secret-auth.ts',
        fullPath: 'C:\\repo\\secret-auth.ts',
        added: 2,
        removed: 1,
      },
    },
    {
      ts: 2000,
      state: 'error',
      tool: 'run_command',
      reason: 'running curl -H secret',
      error: 'ECONNREFUSED internal.corp.local',
      work: {
        id: '2',
        ts: 2000,
        kind: 'command',
        command: 'curl https://internal.corp.local',
        output: 'secret-token-output',
        exitCode: 1,
      },
    },
  ];

  const safe = sanitizeTurnStepsForStream(steps);
  const serialized = JSON.stringify(safe);
  for (const forbidden of ['secret-auth.ts', 'internal.corp.local', 'curl', 'secret-token-output', 'fixing']) {
    assert.ok(!serialized.includes(forbidden), `turn steps leaked "${forbidden}"`);
  }
  assert.equal(safe.length, 2);
  assert.equal(safe[0].status, 'ok');
  assert.equal(safe[0].tool, 'edit_file');
  assert.equal(safe[1].status, 'error');
  assert.equal(safe[1].work.exitCode, 1);
});

test('sanitizeWorkUpdateForStream and sanitizeCommandForStream strip output and command text', () => {
  const upd = sanitizeWorkUpdateForStream({
    id: 'cmd-1',
    exitCode: 0,
    output: 'leaked stdout line',
    item: { id: 'cmd-1', kind: 'command', ts: 10, command: 'cat /etc/passwd', exitCode: 0 },
  });
  const serialized = JSON.stringify(upd);
  assert.ok(!serialized.includes('leaked stdout'));
  assert.ok(!serialized.includes('/etc/passwd'));
  assert.equal(upd.output, '');
  assert.equal(upd.exitCode, 0);

  const cmd = sanitizeCommandForStream({
    id: 'cmd-2',
    ts: 20,
    kind: 'command',
    command: 'npm publish',
    output: 'secret',
    error: 'auth failed',
    status: 'error',
    exitCode: 1,
  });
  assert.deepEqual(cmd, { id: 'cmd-2', ts: 20, kind: 'command', status: 'error', exitCode: 1 });
  assert.equal(sanitizeWorkForStream(null), null);
  assert.equal(sanitizeReactionForStream(null), null);
});

test('sanitizeSnapshotForStream preserves real overlay/prefs.mjs keys and strips unknown pref fields', () => {
  const sanitized = sanitizeSnapshotForStream({
    state: 'idle',
    prefs: {
      focusMode: false,
      dockEnabled: true,
      voice: true,
      foley: false,
      volume: 0.4,
      renderer: '3d',
      roam: true,
      bubble: true,
      breakNudges: true,
      autostart: false,
      sprintEndsAt: 1700001000000,
      outfit: { head: 'beanie', neck: null, muka: null, hoodie: 'hoodie-sage' },
      layout: { chatInput: { x: 0.5, y: 0.9, w: 0.4, h: 0.1 } },
      secretNote: 'do-not-leak',
    },
  });
  assert.equal(sanitized.prefs.bubble, true);
  assert.equal(sanitized.prefs.roam, true);
  assert.equal(sanitized.prefs.voice, true);
  assert.equal(sanitized.prefs.foley, false);
  assert.equal(sanitized.prefs.volume, 0.4);
  assert.equal(sanitized.prefs.breakNudges, true);
  assert.equal(sanitized.prefs.autostart, false);
  assert.equal(sanitized.prefs.sprintEndsAt, 1700001000000);
  assert.equal(sanitized.prefs.outfit.head, 'beanie');
  assert.equal('layout' in sanitized.prefs, false);
  assert.equal('secretNote' in sanitized.prefs, false);
});

test('stream sanitization strips errorLocation, errorDigest, and notes[] while preserving gitDirtyCount', () => {
  const upd = sanitizeWorkUpdateForStream({
    id: 'cmd-err-1',
    exitCode: 1,
    output: 'Error at C:\\repo\\secret.ts:42',
    errorLocation: { file: 'C:\\repo\\secret.ts', line: 42 },
    errorLoc: { file: 'C:\\repo\\secret.ts', line: 42 },
    errorDigest: 'syntax error - check brackets or typos',
    item: {
      id: 'cmd-err-1',
      kind: 'command',
      ts: 50,
      command: 'node secret.ts',
      exitCode: 1,
      errorLocation: { file: 'C:\\repo\\secret.ts', line: 42 },
      errorDigest: 'syntax error - check brackets or typos',
    },
  });
  const updJson = JSON.stringify(upd);
  assert.ok(!updJson.includes('secret.ts'));
  assert.ok(!updJson.includes('syntax error'));
  assert.equal('errorLocation' in upd, false);
  assert.equal('errorDigest' in upd, false);

  const snap = sanitizeSnapshotForStream({
    state: 'running',
    gitDirtyCount: 7,
    longRunningMs: 145_000,
    notes: [
      { id: 'n1', text: 'call boss about launch', done: false, ts: 10 },
      { id: 'n2', text: 'rotate prod key', done: true, ts: 20 },
    ],
  });
  const snapJson = JSON.stringify(snap);
  assert.ok(!snapJson.includes('call boss'));
  assert.ok(!snapJson.includes('rotate prod key'));
  assert.equal('notes' in snap, false);
  assert.equal(snap.gitDirtyCount, 7);
  assert.equal(snap.longRunningMs, 145_000);

  assert.deepEqual(sanitizeGitDirtyForStream({ count: 3, files: ['secret.ts'] }), { count: 3 });
  assert.deepEqual(sanitizeGitDirtyForStream({ count: -2 }), { count: 0 });
});

test('stream sanitization strips private project context, usage costs, swarm title, baby detail, and raw recap errors', () => {
  const snap = sanitizeSnapshotForStream({
    state: 'coding',
    context: {
      project: {
        name: 'top-secret-client',
        rootName: 'top-secret-client',
        archetype: 'web-app',
        summary: 'confidential fintech dashboard',
        stack: ['next'],
        branch: 'feat/secret-branch',
        propHint: 'coffee-code',
      },
      activity: {
        intent: 'debugging',
        fileRole: 'test',
        activeFile: 'secret-auth.ts',
        targetSymbol: 'decryptSecret',
        why: 'fixing prod token leak',
      },
    },
    usage: {
      model: 'gemini-4',
      contextLeftPct: 72,
      contextUsedPct: 28,
      estimated: false,
      sessionCostUsd: 4.52,
      daily: { costUsd: 12.34, calls: 90, tokens: 900000 },
    },
    swarm: { active: true, title: 'Secret client migration', total: 3, working: 2, waiting: 1, done: 0 },
    babies: {
      w1: {
        id: 'w1',
        label: 'worker-1',
        role: 'worker',
        kind: 'swarm',
        phase: 'working',
        state: 'coding',
        workerStatus: 'working',
        detail: 'editing secret-auth.ts',
      },
    },
  });

  const serialized = JSON.stringify(snap);
  for (const secret of [
    'top-secret-client',
    'confidential fintech',
    'feat/secret-branch',
    'secret-auth.ts',
    'decryptSecret',
    'prod token leak',
    'Secret client migration',
    '12.34',
    '4.52',
  ]) {
    assert.ok(!serialized.includes(secret), `leaked "${secret}"`);
  }
  assert.equal(snap.context.project.archetype, 'web-app');
  assert.equal(snap.context.project.propHint, 'coffee-code');
  assert.equal(snap.context.activity.intent, 'debugging');
  assert.equal(snap.usage.contextLeftPct, 72);
  assert.equal(snap.swarm.working, 2);
  assert.equal('title' in snap.swarm, false);
  assert.equal(snap.babies.w1.workerStatus, 'working');
  assert.equal('detail' in snap.babies.w1, false);

  // Recap without streamText still stays stream-safe
  assert.deepEqual(
    sanitizeRecapForStream({ kind: 'error', text: 'failed: psql secret_db', ts: 9 }),
    { kind: 'error', ts: 9, text: 'failed a step' }
  );
  assert.deepEqual(
    sanitizeRecapForStream({ kind: 'done', text: '3 files · +40 −12 · tests green', ts: 10 }),
    { kind: 'done', ts: 10, text: '3 files · +40 −12 · tests green' }
  );

  // Exported sanitizePrefsForStream strips layout & pinnedNoteId while preserving outerwear
  const safePrefs = sanitizePrefsForStream({
    focusMode: true,
    outfit: { outerwear: 'winter-coat', neck: 'scarf' },
    layout: { chatInput: { x: 0, y: 0, w: 1, h: 1 } },
    pinnedNoteId: 'secret-note-id',
  });
  assert.equal(safePrefs.outfit.outerwear, 'winter-coat');
  assert.equal('layout' in safePrefs, false);
  assert.equal('pinnedNoteId' in safePrefs, false);

  // knownAgents & babies redact worker labels/roles to generic 'copy' / 'copy N' so worker names never leak
  const withKnown = sanitizeSnapshotForStream({
    state: 'coding',
    babies: {
      w1: {
        id: 'w1',
        label: 'core-arch',
        role: 'arch',
        kind: 'swarm',
        phase: 'working',
        state: 'coding',
        workerStatus: 'working',
        detail: 'secret-worker-detail',
        recalled: true,
      },
      w2: {
        id: 'w2',
        label: 'overlay-sys',
        role: 'backend',
        kind: 'swarm',
        phase: 'working',
        state: 'coding',
        workerStatus: 'working',
      },
    },
    knownAgents: [
      {
        id: 'w1',
        label: 'core-arch',
        role: 'arch',
        kind: 'swarm',
        model: 'secret-internal-model',
        workerStatus: 'working',
        state: 'coding',
        detail: 'editing secret-auth.ts',
        resultStatus: 'ok',
        active: true,
      },
      {
        id: 'w2',
        label: 'overlay-sys',
        role: 'backend',
        kind: 'swarm',
        workerStatus: 'done',
        state: 'idle',
        active: false,
      },
    ],
    dismissedBabies: ['w2'],
    recalledBabies: ['w1'],
  });
  const knownJson = JSON.stringify(withKnown);
  assert.ok(!knownJson.includes('secret-worker-detail'));
  assert.ok(!knownJson.includes('editing secret-auth.ts'));
  assert.ok(!knownJson.includes('secret-internal-model'));
  assert.ok(!knownJson.includes('core-arch'), 'worker name core-arch must never leak in stream mode');
  assert.ok(!knownJson.includes('overlay-sys'), 'worker name overlay-sys must never leak in stream mode');
  assert.ok(!knownJson.includes('"arch"'), 'worker role must be redacted in stream mode');
  assert.equal(withKnown.babies.w1.label, 'copy 1');
  assert.equal(withKnown.babies.w2.label, 'copy 2');
  assert.equal(withKnown.babies.w1.role, 'copy');
  assert.equal(withKnown.babies.w1.recalled, true);
  assert.equal(withKnown.knownAgents.length, 2);
  assert.equal(withKnown.knownAgents[0].label, 'copy 1');
  assert.equal(withKnown.knownAgents[1].label, 'copy 2');
  assert.equal(withKnown.knownAgents[0].role, 'copy');
  assert.equal(withKnown.knownAgents[0].workerStatus, 'working');
  assert.equal(withKnown.knownAgents[0].active, true);
  assert.deepEqual(withKnown.dismissedBabies, ['w2']);
  assert.deepEqual(withKnown.recalledBabies, ['w1']);

  // lastWorkerEvent replaces label and role with generic copy and preserves turnCompletion / activeWorkersCount
  const withWorkerEvent = sanitizeSnapshotForStream({
    state: 'thinking',
    turnCompletion: 'waiting_for_team',
    activeWorkersCount: 2,
    lastWorkerEvent: {
      id: 'w9',
      label: 'secret-billing-agent',
      role: 'security-auditor',
      kind: 'swarm',
      status: 'done',
      remainingWorkers: 2,
      ts: 12345,
    },
  });
  const evJson = JSON.stringify(withWorkerEvent);
  assert.ok(!evJson.includes('secret-billing-agent'));
  assert.ok(!evJson.includes('security-auditor'));
  assert.equal(withWorkerEvent.turnCompletion, 'waiting_for_team');
  assert.equal(withWorkerEvent.activeWorkersCount, 2);
  assert.equal(withWorkerEvent.lastWorkerEvent.label, 'a copy');
  assert.equal(withWorkerEvent.lastWorkerEvent.role, 'copy');
  assert.equal(withWorkerEvent.lastWorkerEvent.status, 'done');
  assert.equal(withWorkerEvent.lastWorkerEvent.remainingWorkers, 2);

  // Phase 8: avatarScale & face slot preserved; context.writing & usage.byProject stripped; turnsLeftEst & cacheHitPct preserved
  const p8Stream = sanitizeSnapshotForStream({
    state: 'coding',
    prefs: {
      avatarScale: 1.25,
      outfit: { head: 'beret', face: 'glasses-half', hoodie: 'hoodie-matcha' },
    },
    context: {
      project: { name: 'secret-novel', archetype: 'docs-prose', propHint: 'tea-notebook' },
      activity: { intent: 'writing', fileRole: 'prose' },
      writing: { fileWords: 4200, wordsWrittenToday: 850, readingMinutes: 21, secretTitle: 'chapter-3' },
    },
    usage: {
      contextLeftPct: 64,
      contextUsedPct: 36,
      turnsLeftEst: 12,
      cacheHitPct: 87.6,
      byProject: { 'secret-client-repo': { costUsd: 9.12, calls: 44 } },
    },
  });
  const p8Json = JSON.stringify(p8Stream);
  assert.ok(!p8Json.includes('secret-novel'));
  assert.ok(!p8Json.includes('chapter-3'));
  assert.ok(!p8Json.includes('secret-client-repo'));
  assert.equal('writing' in p8Stream.context, false);
  assert.equal('byProject' in p8Stream.usage, false);
  assert.equal(p8Stream.usage.turnsLeftEst, 12);
  assert.equal(p8Stream.usage.cacheHitPct, 88);
  assert.equal(p8Stream.prefs.avatarScale, 1.25);
  assert.equal(p8Stream.prefs.outfit.face, 'glasses-half');
});
