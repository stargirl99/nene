import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  APPROVAL_MAX_MS,
  APPROVAL_PRE_EVENT,
  APPROVAL_WAIT_MS,
  approvalSignal,
  classifyAutoExecutionPolicy,
  isAgentDrivenMode,
  isAwaitingApproval,
  readAutoExecutionMode,
  resolveAwaitingApproval,
} from '../server/approval.mjs';

test('approvalSignal returns maybe when run_command tool_pre is open >= 4000ms and pre-event is enabled', () => {
  const events = [
    { v: 1, ts: 1000, kind: 'invoke', conv: 'c1', inv: 0 },
    { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'rm x' } },
  ];
  assert.equal(approvalSignal(events, 'c1', 2000 + APPROVAL_WAIT_MS - 1, true), 'none');
  assert.equal(approvalSignal(events, 'c1', 2000 + APPROVAL_WAIT_MS, true), 'maybe');
});

test('approvalSignal returns none after tool_post, stop, or for non-command tools', () => {
  const withPost = [
    { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command' },
    { v: 1, ts: 3000, kind: 'tool_post', conv: 'c1', tool: 'run_command' },
  ];
  assert.equal(approvalSignal(withPost, 'c1', 10000, true), 'none');

  const withStop = [
    { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command' },
    { v: 1, ts: 3000, kind: 'stop', conv: 'c1', reason: 'USER_CANCELED' },
  ];
  assert.equal(approvalSignal(withStop, 'c1', 10000, true), 'none');

  const editOnly = [{ v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'edit_file' }];
  assert.equal(approvalSignal(editOnly, 'c1', 10000, true), 'none');
});

test('approvalSignal always returns none when pre-event flag is false', () => {
  const events = [{ v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command' }];
  assert.equal(approvalSignal(events, 'c1', 20000, false), 'none');
  assert.equal(typeof APPROVAL_PRE_EVENT, 'boolean');
});

test('isAwaitingApproval expires after APPROVAL_MAX_MS and rejects non-finite timestamps', () => {
  assert.equal(isAwaitingApproval(1000, 1000 + APPROVAL_WAIT_MS, true), true);
  assert.equal(isAwaitingApproval(1000, 1000 + APPROVAL_MAX_MS + 1, true), false);
  assert.equal(isAwaitingApproval(Infinity, 10000, true), false);
});

test('readAutoExecutionMode auto-detects Agent-Driven (eager), Agent-Assisted (auto), and Review-Driven (off)', () => {
  assert.equal(classifyAutoExecutionPolicy('CASCADE_COMMANDS_AUTO_EXECUTION_EAGER'), 'eager');
  assert.equal(classifyAutoExecutionPolicy('CASCADE_COMMANDS_AUTO_EXECUTION_AUTO'), 'auto');
  assert.equal(classifyAutoExecutionPolicy('CASCADE_COMMANDS_AUTO_EXECUTION_OFF'), 'off');
  assert.equal(classifyAutoExecutionPolicy(''), 'unknown');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-agcfg-'));
  const cfgPath = path.join(dir, 'config.json');
  try {
    assert.equal(readAutoExecutionMode(cfgPath), 'unknown');

    fs.writeFileSync(
      cfgPath,
      JSON.stringify({ userSettings: { autoExecutionPolicy: 'CASCADE_COMMANDS_AUTO_EXECUTION_EAGER' } }),
      'utf8'
    );
    assert.equal(readAutoExecutionMode(cfgPath), 'eager');
    assert.equal(isAgentDrivenMode(cfgPath), true);

    // Updating the file refreshes the cached mode automatically
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({ userSettings: { autoExecutionPolicy: 'CASCADE_COMMANDS_AUTO_EXECUTION_OFF' } }),
      'utf8'
    );
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(cfgPath, future, future);
    assert.equal(readAutoExecutionMode(cfgPath), 'off');
    assert.equal(isAgentDrivenMode(cfgPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveAwaitingApproval suppresses false approval prompts in Agent-Driven mode and scopes UIA to lockedIn', () => {
  const now = 1000 + APPROVAL_WAIT_MS + 500;
  // Agent-Driven (eager): neither 4s timer nor UIA fires
  assert.equal(
    resolveAwaitingApproval({ pendingRunCmdAt: 1000, uiaApproval: true, lockedIn: true, autoExecMode: 'eager', now }),
    false
  );
  // Agent-Assisted (auto): 4s timer suppressed, real UIA button while lockedIn fires
  assert.equal(
    resolveAwaitingApproval({ pendingRunCmdAt: 1000, uiaApproval: false, lockedIn: true, autoExecMode: 'auto', now }),
    false
  );
  assert.equal(
    resolveAwaitingApproval({ pendingRunCmdAt: 0, uiaApproval: true, lockedIn: true, autoExecMode: 'auto', now }),
    true
  );
  assert.equal(
    resolveAwaitingApproval({ pendingRunCmdAt: 0, uiaApproval: true, lockedIn: false, autoExecMode: 'auto', now }),
    false
  );
  // Review-Driven (off): both 4s timer and lockedIn UIA fire
  assert.equal(
    resolveAwaitingApproval({ pendingRunCmdAt: 1000, uiaApproval: false, lockedIn: true, autoExecMode: 'off', now }),
    true
  );
});

test('readAutoExecutionMode honors per-project override in projects/*.json over global config.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-projcfg-'));
  const cfgPath = path.join(dir, 'config.json');
  const projDir = path.join(dir, 'projects');
  fs.mkdirSync(projDir, { recursive: true });
  try {
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({ userSettings: { autoExecutionPolicy: 'CASCADE_COMMANDS_AUTO_EXECUTION_EAGER' } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(projDir, 'abc.json'),
      JSON.stringify({
        workspacePath: 'F:\\Archive v4\\Projects\\strict-app',
        autoExecutionPolicy: 'CASCADE_COMMANDS_AUTO_EXECUTION_OFF',
      }),
      'utf8'
    );
    assert.equal(readAutoExecutionMode(cfgPath, 'f:/Archive v4/Projects/strict-app'), 'off');
    assert.equal(readAutoExecutionMode(cfgPath, 'f:/Archive v4/Projects/other-app'), 'eager');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


