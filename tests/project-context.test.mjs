import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyFileRole,
  clearProjectContextCache,
  computeProseWordDelta,
  countWords,
  resolveProjectContext,
} from '../server/project-context.mjs';

test('resolveProjectContext detects Antigravity plugin/desktop app, git branch, file role, and diff symbol', () => {
  clearProjectContextCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ctx-plugin-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'plugin.json'),
      JSON.stringify({ displayName: 'Nene & Muka', description: 'Cozy companion overlay' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'muka-pet',
        dependencies: { '@modelcontextprotocol/sdk': '^1.0.0', three: '^0.188.0' },
        devDependencies: { electron: '^45.0.0', typescript: '^5.0.0' },
      }),
      'utf8'
    );
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/feat/swarm-ide\n', 'utf8');

    const ctx = resolveProjectContext(dir, {
      activeConv: 'c1',
      liveState: 'coding',
      lastUserInput: 'fix broken swarm detection bug',
      liveFile: { file: 'server/transcript.mjs', fullPath: path.join(dir, 'server', 'transcript.mjs') },
      work: {
        c1: [
          {
            kind: 'edit',
            file: 'server/transcript.mjs',
            fullPath: path.join(dir, 'server', 'transcript.mjs'),
            diff: [
              { op: ' ', text: 'export function findSpawnedConversation(p) {' },
              { op: '+', text: '  return findAllSpawnedConversations(p)[0] || null;' },
            ],
          },
        ],
      },
    });

    assert.equal(ctx.project.name, 'Nene & Muka');
    assert.equal(ctx.project.archetype, 'plugin');
    assert.equal(ctx.project.secondaryArchetype, 'desktop-app');
    assert.equal(ctx.project.branch, 'feat/swarm-ide');
    assert.ok(ctx.project.stack.includes('Electron'));
    assert.ok(ctx.project.stack.includes('MCP'));
    assert.equal(ctx.activity.intent, 'debugging');
    assert.equal(ctx.activity.fileRole, 'server-api');
    assert.equal(ctx.activity.targetSymbol, 'findSpawnedConversation');
    assert.match(ctx.activity.why, /fixing findSpawnedConversation in server\/transcript\.mjs/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveProjectContext adapts for novel/fiction projects and prose chapters', () => {
  clearProjectContextCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ctx-novel-'));
  try {
    fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'characters'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'synopsis.md'),
      '# Glass Lanterns\n\nA late-night mystery set inside a rain-soaked coastal archive.\n',
      'utf8'
    );

    const ctx = resolveProjectContext(dir, {
      activeConv: 'c1',
      liveState: 'coding',
      lastUserInput: 'rewrite chapter 3 dialogue',
      liveFile: { file: 'chapters/ch03-rain.md', fullPath: path.join(dir, 'chapters', 'ch03-rain.md') },
      work: {
        c1: [
          {
            kind: 'edit',
            file: 'chapters/ch03-rain.md',
            fullPath: path.join(dir, 'chapters', 'ch03-rain.md'),
            diff: [{ op: '+', text: '## Scene II: The Train Platform' }],
          },
        ],
      },
    });

    assert.equal(ctx.project.name, 'Glass Lanterns');
    assert.equal(ctx.project.archetype, 'novel-fiction');
    assert.equal(ctx.project.propHint, 'notebook-pen');
    assert.match(ctx.project.summary, /coastal archive/i);
    assert.equal(ctx.activity.fileRole, 'prose-chapter');
    assert.equal(ctx.activity.intent, 'writing');
    assert.equal(ctx.activity.targetSymbol, 'Scene II: The Train Platform');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveProjectContext detects ML/Python projects and caches repeated calls without disk reads', () => {
  clearProjectContextCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ctx-ml-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'pyproject.toml'),
      '[project]\nname = "vision-lab"\ndescription = "Lightweight image classifier"\ndependencies = ["torch", "transformers"]\n',
      'utf8'
    );
    const now = 1_766_735_000_000;
    const first = resolveProjectContext(dir, { liveState: 'reading' }, { now });
    assert.equal(first.project.name, 'vision-lab');
    assert.equal(first.project.archetype, 'ml-ai');
    assert.equal(first.project.propHint, 'research-books');

    // Within 15s TTL, readdirSync must not be called again.
    let readdirCalls = 0;
    const origReaddir = fs.readdirSync;
    fs.readdirSync = (...args) => {
      readdirCalls += 1;
      return origReaddir(...args);
    };
    try {
      const second = resolveProjectContext(dir, { liveState: 'coding' }, { now: now + 5000 });
      assert.equal(readdirCalls, 0);
      assert.equal(second.project.name, 'vision-lab');
    } finally {
      fs.readdirSync = origReaddir;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('classifyFileRole categorizes tests, styles, shaders, docs, and configs accurately', () => {
  assert.equal(classifyFileRole('tests/reducer.test.mjs'), 'test');
  assert.equal(classifyFileRole('overlay/overlay.css'), 'style');
  assert.equal(classifyFileRole('overlay/render/three/nene-model.ts'), 'shader-3d');
  assert.equal(classifyFileRole('README.md'), 'docs');
  assert.equal(classifyFileRole('package.json'), 'config');
  assert.equal(classifyFileRole('scripts/build-ui.mjs'), 'script-build');
});

test('countWords, computeProseWordDelta, and resolveProjectContext writing telemetry work for prose and stay null for code', () => {
  clearProjectContextCache();
  assert.equal(countWords('Hello world!\n```js\nconst ignored = 123;\n```\nThree more words.'), 5);

  const editDelta = computeProseWordDelta({
    kind: 'tool_pre',
    tool: 'edit_file',
    args: { Path: 'chapters/ch02.md', Target: 'One two.', Replacement: 'One two three four five.' },
  });
  assert.deepEqual(editDelta, { wordsAdded: 3, wordsNet: 3 });

  // Non-prose files return null
  assert.equal(
    computeProseWordDelta({
      kind: 'tool_pre',
      tool: 'edit_file',
      args: { Path: 'server/state.mjs', Target: 'a', Replacement: 'a b c' },
    }),
    null
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prose-ctx-'));
  try {
    fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true });
    const chFile = path.join(dir, 'chapters', 'ch01.md');
    fs.writeFileSync(chFile, '# Chapter One\n\nLate night rain drummed against the glass window.\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'index.ts'), 'export const ok = true;\n', 'utf8');

    const proseCtx = resolveProjectContext(
      dir,
      {
        liveState: 'coding',
        liveFile: { file: 'chapters/ch01.md', fullPath: chFile },
      },
      { diaryToday: { wordsWritten: 340, wordsNet: 295 } }
    );
    assert.deepEqual(proseCtx.writing, {
      activeFileWords: 10,
      wordsWrittenToday: 340,
      wordsNetToday: 295,
    });

    const codeCtx = resolveProjectContext(
      dir,
      {
        liveState: 'coding',
        liveFile: { file: 'index.ts', fullPath: path.join(dir, 'index.ts') },
      },
      { diaryToday: { wordsWritten: 0, wordsNet: 0 } }
    );
    assert.equal(codeCtx.writing, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
