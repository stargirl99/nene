import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardTitle,
  collapseDiff,
  lineDiff,
  toWorkItem,
} from '../server/work-items.mjs';

test('edit_file single produces diff with added and removed counts', () => {
  const item = toWorkItem({
    v: 1,
    ts: 100,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'src/a.ts', Target: 'a\nb', Replacement: 'a\nc' },
  });
  assert.equal(item.kind, 'edit');
  assert.equal(item.file, 'src/a.ts');
  assert.equal(item.lang, 'typescript');
  assert.equal(item.added, 1);
  assert.equal(item.removed, 1);
  assert.ok(item.diff.some((d) => d.op === '-' && d.text === 'b'));
  assert.ok(item.diff.some((d) => d.op === '+' && d.text === 'c'));
});

test('edit_file multi joins hunks with ellipsis line', () => {
  const item = toWorkItem({
    v: 1,
    ts: 101,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: {
      Path: 'src/a.js',
      Edits: [
        { Target: 'one', Replacement: 'ONE' },
        { Target: 'two', Replacement: 'TWO' },
      ],
    },
  });
  assert.equal(item.kind, 'edit');
  assert.equal(item.lang, 'javascript');
  assert.equal(item.added, 2);
  assert.equal(item.removed, 2);
  assert.ok(item.diff.some((d) => d.op === '…'));
});

test('write_file previews first 40 lines and marks truncated', () => {
  const content = Array.from({ length: 55 }, (_, i) => `line ${i + 1}`).join('\n');
  const item = toWorkItem({
    v: 1,
    ts: 102,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'write_file',
    args: { Path: 'C:\\repo\\src\\new.py', Content: content },
  });
  assert.equal(item.kind, 'write');
  assert.equal(item.file, 'src/new.py');
  assert.equal(item.lang, 'python');
  assert.equal(item.preview.split('\n').length, 40);
  assert.equal(item.truncated, true);
});

test('run_command produces command work item', () => {
  const item = toWorkItem({
    v: 1,
    ts: 103,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'run_command',
    args: { CommandLine: 'npm test' },
  });
  assert.equal(item.kind, 'command');
  assert.equal(item.command, 'npm test');
});

test('read_file and tool_post return null', () => {
  assert.equal(
    toWorkItem({ v: 1, ts: 1, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: { Path: 'a.ts' } }),
    null
  );
  assert.equal(
    toWorkItem({ v: 1, ts: 2, kind: 'tool_post', conv: 'c1', tool: 'edit_file', args: { Path: 'a.ts' } }),
    null
  );
});

test('handles backslash paths and CRLF', () => {
  const item = toWorkItem({
    v: 1,
    ts: 104,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'C:\\a\\b\\x.ts', Target: 'l1\r\nl2\r\n', Replacement: 'l1\r\nl3\r\n' },
  });
  assert.equal(item.file, 'b/x.ts');
  assert.equal(item.lang, 'typescript');
  assert.deepEqual(lineDiff('l1\r\nl2', 'l1\r\nl3'), lineDiff('l1\nl2', 'l1\nl3'));
});

test('collapseDiff keeps +-2 context lines and caps at 12 with ellipsis', () => {
  const before = Array.from({ length: 30 }, (_, i) => `row ${i}`).join('\n');
  const afterArr = Array.from({ length: 30 }, (_, i) => `row ${i}`);
  afterArr[5] = 'row 5 changed';
  afterArr[24] = 'row 24 changed';
  const full = lineDiff(before, afterArr.join('\n'));
  const collapsed = collapseDiff(full, 2, 12);
  assert.ok(collapsed.length <= 12);
  assert.ok(collapsed.some((d) => d.op === '…'));
  assert.ok(collapsed.some((d) => d.op === '+' && d.text === 'row 5 changed'));
});

test('cardTitle formats edit, write, and command titles', () => {
  assert.equal(
    cardTitle({ id: '1', ts: 1, conv: 'c', kind: 'edit', file: 'b/x.ts', added: 1, removed: 1 }),
    'b/x.ts  +1 −1'
  );
  assert.equal(
    cardTitle({
      id: '2',
      ts: 1,
      conv: 'c',
      kind: 'write',
      file: 'b/x.ts',
      preview: Array.from({ length: 40 }, () => 'x').join('\n'),
    }),
    'b/x.ts  new · 40 lines'
  );
  assert.equal(
    cardTitle({ id: '3', ts: 1, conv: 'c', kind: 'command', command: 'npm test' }),
    '$ npm test'
  );
  const longCmd = 'node scripts/very-long-command-name-that-definitely-exceeds-forty-eight-chars.mjs';
  const title = cardTitle({ id: '4', ts: 1, conv: 'c', kind: 'command', command: longCmd });
  assert.equal(title.length, 48);
  assert.ok(title.endsWith('…'));

  assert.equal(
    cardTitle({
      id: '5',
      ts: 1,
      conv: 'c',
      kind: 'write',
      file: 'b/x.ts',
      truncated: true,
      preview: Array.from({ length: 40 }, () => 'x').join('\n'),
    }),
    'b/x.ts  new · 40+ lines'
  );
});

