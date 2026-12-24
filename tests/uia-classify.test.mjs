import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyUia } from '../overlay/uia-classify.mjs';
import { DEFAULT_UIA_RULES } from '../overlay/uia-rules.mjs';

const fixture = JSON.parse(fs.readFileSync('tests/fixtures/uia-dump.json', 'utf8'));

test('classifyUia finds all 4 regions and editor tab file names in uia-dump.json fixture', () => {
  const named = classifyUia(fixture.els, fixture.win, DEFAULT_UIA_RULES, fixture.scale || 1);

  assert.ok(named.chatInput, 'expected chatInput rect');
  assert.ok(named.chatInput.width > 200);
  assert.ok(named.sidePane, 'expected sidePane rect');
  assert.ok(named.sidePane.x > 1000);
  assert.ok(named.terminal, 'expected terminal rect');
  assert.ok(named.terminal.y > 500);
  assert.ok(named.editorTabs.length >= 3, `expected >= 3 editorTabs, got ${named.editorTabs.length}`);
  assert.ok(
    named.editorTabs.some((t) => t.label.includes('package.json')),
    'expected package.json in editorTabs'
  );
  assert.equal(named.approval, false);
});

test('classifyUia sets approval true when a visible Accept/Allow/Run button is present', () => {
  const withAccept = [
    ...fixture.els,
    {
      role: 'Button',
      name: 'Accept',
      aid: '',
      cls: 'agy-button',
      rect: [1500, 820, 80, 28],
    },
  ];
  const named = classifyUia(withAccept, fixture.win, DEFAULT_UIA_RULES, 1);
  assert.equal(named.approval, true);

  // Offscreen button outside window bounds must not trigger approval
  const offscreen = [
    ...fixture.els,
    {
      role: 'Button',
      name: 'Allow Once',
      aid: '',
      cls: 'agy-button',
      rect: [2400, 820, 80, 28],
    },
  ];
  assert.equal(classifyUia(offscreen, fixture.win, DEFAULT_UIA_RULES, 1).approval, false);

  // Editor-side button named "Run" outside sidePane must NOT falsely trigger approval
  const editorRun = [
    ...fixture.els,
    {
      role: 'Button',
      name: 'Run Test',
      aid: '',
      cls: 'codelens-button',
      rect: [520, 220, 80, 24],
    },
  ];
  assert.equal(classifyUia(editorRun, fixture.win, DEFAULT_UIA_RULES, 1).approval, false);
});

test('classifyUia clips occluded scrolled editorTabs that overflow tabs-container into sidePane', () => {
  const named = classifyUia(fixture.els, fixture.win, DEFAULT_UIA_RULES, fixture.scale || 1);
  // In uia-dump.json, tabs-container ends at x=1165 and sidePane starts at x=1386.
  // three-renderer.ts (x=1520..1679) is scrolled past tabs-container and must be excluded.
  assert.ok(
    !named.editorTabs.some((t) => t.label === 'three-renderer.ts'),
    `expected scrolled tab three-renderer.ts to be clipped, got: ${named.editorTabs.map((t) => t.label).join(', ')}`
  );
  for (const t of named.editorTabs) {
    assert.ok(t.rect.x < 1386, `tab ${t.label} leaked over sidePane at x=${t.rect.x}`);
  }
});

