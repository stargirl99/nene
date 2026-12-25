import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ERROR_DIGEST_RULES,
  STREAM_SAFE_ERROR_DIGEST,
  digestError,
  extractErrorLocation,
} from '../server/error-digest.mjs';

test('extractErrorLocation parses Node, TypeScript, Python, Rust, Go, and PowerShell stack traces', () => {
  // Node / V8 Windows stack ignoring node_modules and node:internal
  const nodeTrace = [
    'TypeError: Cannot read properties of undefined (reading "id")',
    '    at internalFn (node:internal/process/task_queues:95:5)',
    '    at depFn (C:\\proj\\app\\node_modules\\pkg\\index.js:12:4)',
    '    at handleReq (C:\\proj\\app\\src\\auth.ts:42:17)',
    '    at run (C:\\proj\\app\\src\\index.ts:10:3)',
  ].join('\n');
  assert.deepEqual(extractErrorLocation(nodeTrace, 'C:\\proj\\app'), {
    file: 'C:/proj/app/src/auth.ts',
    line: 42,
  });

  // Node ESM file:/// URL
  const esmTrace = [
    'Error: boom',
    '    at run (file:///C:/proj/app/server/state.mjs:88:11)',
  ].join('\n');
  assert.deepEqual(extractErrorLocation(esmTrace, 'C:\\proj\\app'), {
    file: 'C:/proj/app/server/state.mjs',
    line: 88,
  });

  // TypeScript tsc parenthesized error format
  const tscOut = 'src/components/Button.tsx(19,8): error TS2322: Type string is not assignable.';
  assert.deepEqual(extractErrorLocation(tscOut, '/home/user/repo'), {
    file: '/home/user/repo/src/components/Button.tsx',
    line: 19,
  });

  // Python traceback skipping stdlib / site-packages
  const pyTrace = [
    'Traceback (most recent call last):',
    '  File "/usr/lib/python3.12/json/__init__.py", line 346, in loads',
    '  File "/repo/.venv/lib/python3.12/site-packages/requests/api.py", line 59, in request',
    '  File "/repo/app/worker.py", line 73, in sync_job',
    'ValueError: bad payload',
  ].join('\n');
  assert.deepEqual(extractErrorLocation(pyTrace, '/repo'), {
    file: '/repo/app/worker.py',
    line: 73,
  });

  // Rust compiler arrow + panic
  const rustOut = [
    'error[E0382]: borrow of moved value: `cfg`',
    ' --> src/engine/runner.rs:104:18',
  ].join('\n');
  assert.deepEqual(extractErrorLocation(rustOut, '/work/crate'), {
    file: '/work/crate/src/engine/runner.rs',
    line: 104,
  });

  const rustPanic = "thread 'main' panicked at src/lib.rs:27:9: index out of bounds";
  assert.deepEqual(extractErrorLocation(rustPanic, '/work/crate'), {
    file: '/work/crate/src/lib.rs',
    line: 27,
  });

  // Go stack trace ignoring stdlib
  const goTrace = [
    'panic: runtime error: invalid memory address',
    '\t/usr/local/go/src/runtime/panic.go:770 +0x132',
    '\t/work/svc/internal/http/handler.go:61 +0x44',
  ].join('\n');
  assert.deepEqual(extractErrorLocation(goTrace, '/work/svc'), {
    file: '/work/svc/internal/http/handler.go',
    line: 61,
  });

  // PowerShell error frames
  const psOut = [
    'At C:\\proj\\scripts\\deploy.ps1:31 char:9',
    '+         throw "missing env"',
  ].join('\n');
  assert.deepEqual(extractErrorLocation(psOut, 'C:\\proj'), {
    file: 'C:/proj/scripts/deploy.ps1',
    line: 31,
  });

  const psStack = 'at <ScriptBlock>, C:\\proj\\scripts\\check.ps1: line 15';
  assert.deepEqual(extractErrorLocation(psStack, 'C:\\proj'), {
    file: 'C:/proj/scripts/check.ps1',
    line: 15,
  });
});

test('extractErrorLocation filters out external paths, stdlib, and invalid input', () => {
  assert.equal(extractErrorLocation('', '/repo'), null);
  assert.equal(extractErrorLocation(null, '/repo'), null);

  // Outside workspace path is ignored
  const outside = '    at fn (/other/project/src/index.js:12:3)';
  assert.equal(extractErrorLocation(outside, '/repo'), null);

  // Path traversal outside workspace is rejected
  const traversal = '    at fn (../../etc/passwd.js:4:1)';
  assert.equal(extractErrorLocation(traversal, '/repo/app'), null);

  // Only node_modules frames -> null
  const onlyDeps = '    at foo (/repo/node_modules/chalk/index.js:5:2)';
  assert.equal(extractErrorLocation(onlyDeps, '/repo'), null);

  // Without workspacePath, still returns relative/absolute non-stdlib frame
  assert.deepEqual(extractErrorLocation('--> src/main.rs:8:1'), {
    file: 'src/main.rs',
    line: 8,
  });
});

test('digestError maps common failures to short lowercase plain-ASCII Nene glosses', () => {
  const cases = [
    ['Error: listen EADDRINUSE: address already in use :::3000', 'that port is already in use'],
    ["Error: Cannot find module './missing.mjs'", 'missing a module or dependency'],
    ['ModuleNotFoundError: No module named "httpx"', 'missing a module or dependency'],
    ["ENOENT: no such file or directory, open 'config.json'", 'a file or path is missing'],
    ['EACCES: permission denied, unlink /var/run/app.pid', 'blocked by a permission error'],
    ['Error: connect ECONNREFUSED 127.0.0.1:5432', 'nothing is listening on that port'],
    ['FetchError: request timed out after 30s', 'that request timed out'],
    ['CONFLICT (content): Merge conflict in server/index.mjs', 'git hit a merge conflict'],
    ['HTTP 401 Unauthorized: invalid token', 'auth rejected - check token or permissions'],
    ["'pnpm' is not recognized as an internal or external command", 'command not found on path'],
    ['FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', 'ran out of memory'],
    ['src/a.ts(3,1): error TS2345: Argument of type number', 'typescript type check failed'],
    ['error[E0502]: cannot borrow `x` as mutable', 'rust borrow checker is unhappy'],
    ['SyntaxError: Unexpected token } in JSON', 'syntax error - check brackets or typos'],
    ['AssertionError [ERR_ASSERTION]: 1 == 2', 'a test assertion failed'],
    ['TypeError: foo is not a function', 'type mismatch or undefined value'],
    ['ReferenceError: bar is not defined', 'using a variable that is not defined'],
  ];

  for (const [sample, expected] of cases) {
    assert.equal(digestError(sample), expected);
  }

  assert.equal(digestError(''), null);
  assert.equal(digestError('all good, nothing failed'), null);

  // Validate every rule gloss meets copy constraints
  for (const { gloss } of [...ERROR_DIGEST_RULES, { gloss: STREAM_SAFE_ERROR_DIGEST }]) {
    assert.equal(gloss, gloss.toLowerCase(), `gloss must be lowercase: ${gloss}`);
    assert.ok(gloss.length > 0 && gloss.length <= 60, `gloss too long (${gloss.length}): ${gloss}`);
    assert.match(gloss, /^[\x20-\x7e]+$/, `gloss must be plain ASCII: ${gloss}`);
  }
});
