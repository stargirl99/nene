import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const testsDir = path.join(root, 'tests');

function expandTargets(rawArgs) {
  const flags = [];
  const files = [];

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg.startsWith('-')) {
      flags.push(arg);
      if (
        (arg === '--test-name-pattern' || arg === '--test-reporter' || arg === '-t') &&
        i + 1 < rawArgs.length
      ) {
        flags.push(rawArgs[++i]);
      }
      continue;
    }
    if (arg.includes('*')) {
      const normalized = arg.replace(/\\/g, '/');
      const dirPart = path.dirname(normalized);
      const basePattern = path.basename(normalized);
      const re = new RegExp(
        '^' + basePattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'
      );
      const absDir = path.resolve(root, dirPart);
      if (fs.existsSync(absDir)) {
        for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
          if (ent.isFile() && re.test(ent.name)) {
            files.push(path.join(absDir, ent.name));
          }
        }
      }
    } else {
      files.push(path.resolve(root, arg));
    }
  }

  if (files.length === 0 && fs.existsSync(testsDir)) {
    for (const ent of fs.readdirSync(testsDir, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.endsWith('.test.mjs')) {
        files.push(path.join(testsDir, ent.name));
      }
    }
  }

  files.sort();
  return { flags, files };
}

function resolveElectronBinary() {
  try {
    const req = createRequire(import.meta.url);
    const bin = req('electron');
    if (typeof bin === 'string' && fs.existsSync(bin)) return bin;
  } catch {
    // electron not installed or not downloaded yet
  }
  return '';
}

function buildEsbuildRegisterImport() {
  const hookSrc = `
    import fs from 'node:fs';
    import { fileURLToPath } from 'node:url';
    import { transformSync } from 'esbuild';
    export async function load(url, context, nextLoad) {
      if (url.startsWith('file:') && /\\.tsx?$/.test(url)) {
        const src = fs.readFileSync(fileURLToPath(url), 'utf8');
        const out = transformSync(src, { loader: 'ts', format: 'esm', target: 'node20', sourcefile: url });
        return { format: 'module', shortCircuit: true, source: out.code };
      }
      return nextLoad(url, context);
    }
  `;
  const regSrc = `
    import { register } from 'node:module';
    register(${JSON.stringify('data:text/javascript;base64,' + Buffer.from(hookSrc, 'utf8').toString('base64'))}, import.meta.url);
  `;
  return 'data:text/javascript;base64,' + Buffer.from(regSrc, 'utf8').toString('base64');
}

const { flags, files } = expandTargets(process.argv.slice(2));
if (files.length === 0) {
  console.error('No test files found.');
  process.exit(1);
}

const nodeMajor = Number(process.versions.node.split('.')[0]) || 0;
let cmd = process.execPath;
let cmdArgs = ['--test', ...flags, ...files];
const env = { ...process.env };

if (nodeMajor >= 22) {
  // Node 22+ strips TypeScript syntax natively.
} else {
  const electronBin = resolveElectronBinary();
  if (electronBin) {
    cmd = electronBin;
    env.ELECTRON_RUN_AS_NODE = '1';
  } else {
    cmdArgs = ['--import', buildEsbuildRegisterImport(), '--test', ...flags, ...files];
  }
}

const res = spawnSync(cmd, cmdArgs, {
  cwd: root,
  stdio: 'inherit',
  env,
});

process.exit(res.status ?? 1);
