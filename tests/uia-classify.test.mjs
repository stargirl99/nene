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

test('classifyUia detects Antigravity IDE active-frame Agent pane when docked right or left', () => {
  const win = { x: 0, y: 0, width: 1920, height: 1032 };
  const ideRightEls = [
    { role: 'Document', name: 'Agent', aid: 'active-frame', cls: '', rect: [1211, 42, 707, 964] },
    { role: 'ComboBox', name: 'Message input', aid: '', cls: '', rect: [1236, 894, 657, 49] },
    { role: 'Tab', name: '', aid: '', cls: 'tabs-container', rect: [254, 42, 818, 36] },
    { role: 'TabItem', name: 'plan.json, preview', aid: '', cls: 'tab active', rect: [254, 42, 145, 36] },
    { role: 'Button', name: 'Allow', aid: '', cls: '', rect: [1500, 820, 80, 28] },
  ];
  const right = classifyUia(ideRightEls, win, DEFAULT_UIA_RULES, 1);
  assert.equal(right.sidePane?.x, 1211);
  assert.equal(right.chatInput?.x, 1236);
  assert.equal(right.editorTabs.length, 1);
  assert.equal(right.approval, true);

  // Left-docked Agent pane should still match sidePane and clip tabs against right edge of sidePane
  const ideLeftEls = [
    { role: 'Document', name: 'Agent', aid: 'active-frame', cls: '', rect: [50, 42, 600, 964] },
    { role: 'Tab', name: '', aid: '', cls: 'tabs-container', rect: [660, 42, 900, 36] },
    { role: 'TabItem', name: 'main.mjs', aid: '', cls: 'tab active', rect: [660, 42, 140, 36] },
    { role: 'Button', name: 'Approve', aid: '', cls: '', rect: [300, 820, 80, 28] },
  ];
  const left = classifyUia(ideLeftEls, win, DEFAULT_UIA_RULES, 1);
  assert.equal(left.sidePane?.x, 50);
  assert.equal(left.editorTabs.length, 1);
  assert.equal(left.editorTabs[0].label, 'main.mjs');
  assert.equal(left.approval, true);
});

test('classifyUia supports Antigravity App single-column chatInput and left-of-center approvals', () => {
  const win = { x: 0, y: 0, width: 1200, height: 840 };
  const appEls = [
    { role: 'Document', name: 'Antigravity', aid: 'RootWebArea', cls: '', rect: [0, 0, 1200, 840] },
    { role: 'Edit', name: 'Ask Antigravity anything', aid: '', cls: '', rect: [220, 740, 760, 48] },
    { role: 'Button', name: 'Allow', aid: '', cls: '', rect: [300, 560, 84, 30] },
  ];

  // In App mode, left-of-center approval button (cx=342, 28.5% width) is detected cleanly
  const appRes = classifyUia(appEls, win, DEFAULT_UIA_RULES, 1, { targetKind: 'app' });
  assert.equal(appRes.sidePane, undefined);
  assert.equal(appRes.chatInput?.x, 220);
  assert.equal(appRes.approval, true);

  // In IDE mode without sidePane, same left-half button stays ignored to prevent CodeLens false positives
  const ideRes = classifyUia(appEls, win, DEFAULT_UIA_RULES, 1, { targetKind: 'ide' });
  assert.equal(ideRes.approval, false);
});

test('classifyUia extracts sidebar, editorPane, and runningControl (Stop/Cancel) cleanly', () => {
  const win = { x: 0, y: 0, width: 1920, height: 1032 };
  const els = [
    { role: 'Group', name: 'Explorer', aid: 'workbench.parts.sidebar', cls: 'part sidebar', rect: [48, 35, 220, 975] },
    { role: 'Group', name: 'Editor', aid: 'workbench.parts.editor', cls: 'part editor', rect: [268, 35, 920, 975] },
    { role: 'Document', name: 'Agent', aid: 'active-frame', cls: '', rect: [1188, 35, 732, 975] },
    { role: 'Button', name: 'Stop generating', aid: '', cls: 'agy-btn', rect: [1820, 910, 44, 34] },
  ];
  const res = classifyUia(els, win, DEFAULT_UIA_RULES, 1, { targetKind: 'ide' });
  assert.equal(res.sidebar?.width, 220);
  assert.equal(res.editorPane?.width, 920);
  assert.equal(res.runningControl, true);

  // Stop button outside sidePane in IDE (e.g. debug toolbar) must not trigger runningControl
  const debugStop = [
    { role: 'Document', name: 'Agent', aid: 'active-frame', cls: '', rect: [1188, 35, 732, 975] },
    { role: 'Button', name: 'Stop', aid: '', cls: 'debug-action', rect: [540, 45, 32, 28] },
  ];
  assert.equal(classifyUia(debugStop, win, DEFAULT_UIA_RULES, 1, { targetKind: 'ide' }).runningControl, false);
});

