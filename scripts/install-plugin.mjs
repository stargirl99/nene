import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const pluginDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'muka-pet');

function readGitText(args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 4000,
    }).trim();
  } catch {
    return '';
  }
}

function readPackageVersion() {
  for (const rel of ['package.json', 'plugin.json']) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
      if (typeof parsed?.version === 'string' && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // try next manifest
    }
  }
  return '';
}

const dirsToCopy = ['server', 'hooks', 'dist', 'assets'];
const filesToCopy = ['plugin.json', 'mcp_config.json', 'hooks.json', 'README.md'];
const overlayRuntimeExts = new Set(['.mjs', '.cjs', '.ps1']);
const platformRuntimeExts = new Set(['.mjs', '.js', '.py', '.swift', '.sh', '.ps1']);
const posixExecExts = new Set(['.py', '.sh']);

function copyPlatformDir(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  let dstCreated = false;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '__pycache__') continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyPlatformDir(srcPath, dstPath);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!platformRuntimeExts.has(ext)) continue;
    if (!dstCreated) {
      fs.mkdirSync(dstDir, { recursive: true });
      dstCreated = true;
    }
    fs.copyFileSync(srcPath, dstPath);
    if (process.platform !== 'win32' && posixExecExts.has(ext)) {
      try {
        fs.chmodSync(dstPath, 0o755);
      } catch {
        // ignore chmod failures on restricted filesystems
      }
    }
  }
}

function resolveFallbackElectronBin(repoRoot, platform = process.platform) {
  if (platform === 'win32') {
    return path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
  }
  if (platform === 'darwin') {
    return path.join(repoRoot, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron');
  }
  return path.join(repoRoot, 'node_modules', 'electron', 'dist', 'electron');
}

fs.mkdirSync(pluginDir, { recursive: true });

for (const dir of dirsToCopy) {
  const src = path.join(root, dir);
  const dst = path.join(pluginDir, dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dst, { recursive: true, force: true });
  }
}

for (const file of filesToCopy) {
  const src = path.join(root, file);
  const dst = path.join(pluginDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
  }
}

// Copy overlay runtime scripts only (bundled HTML/JS/CSS already live in dist/).
const overlaySrc = path.join(root, 'overlay');
const overlayDst = path.join(pluginDir, 'overlay');
fs.mkdirSync(overlayDst, { recursive: true });
for (const entry of fs.readdirSync(overlaySrc, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  if (!overlayRuntimeExts.has(path.extname(entry.name).toLowerCase())) continue;
  fs.copyFileSync(path.join(overlaySrc, entry.name), path.join(overlayDst, entry.name));
}
copyPlatformDir(path.join(overlaySrc, 'platform'), path.join(overlayDst, 'platform'));

// Copy shared runtime .mjs modules imported by unbundled overlay/server scripts (e.g. wardrobe-palettes.mjs, appearance.mjs).
const sharedSrc = path.join(root, 'ui-shared');
const sharedDst = path.join(pluginDir, 'ui-shared');
if (fs.existsSync(sharedSrc)) {
  fs.mkdirSync(sharedDst, { recursive: true });
  for (const entry of fs.readdirSync(sharedSrc, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (path.extname(entry.name).toLowerCase() !== '.mjs') continue;
    fs.copyFileSync(path.join(sharedSrc, entry.name), path.join(sharedDst, entry.name));
  }
}

// Point launcher.json at this repo's Electron binary so autostart works without copying Electron.
const req = createRequire(import.meta.url);
let electronPath = '';
try {
  const resolved = req('electron');
  if (typeof resolved === 'string' && fs.existsSync(resolved)) {
    electronPath = resolved;
  }
} catch {
  // handled below
}
if (!electronPath) {
  const directBin = resolveFallbackElectronBin(root, process.platform);
  if (fs.existsSync(directBin)) {
    electronPath = directBin;
  }
}

const launcherPath = path.join(pluginDir, 'launcher.json');
if (electronPath) {
  const installedCommit = readGitText(['rev-parse', 'HEAD']);
  const installedShort = installedCommit ? installedCommit.slice(0, 7) : '';
  const detectedBranch = readGitText(['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = detectedBranch && detectedBranch !== 'HEAD' ? detectedBranch : 'main';
  const repoUrl = readGitText(['remote', 'get-url', 'origin']) || 'https://github.com/stargirl99/nene.git';
  const installedVersion = readPackageVersion();
  fs.writeFileSync(
    launcherPath,
    JSON.stringify(
      {
        electronPath,
        mainPath: path.join(overlayDst, 'main.mjs'),
        repoRoot: root,
        repoUrl,
        branch,
        installedCommit,
        installedShort,
        installedVersion,
        installedAt: Date.now(),
      },
      null,
      2
    ),
    'utf8'
  );
} else {
  console.warn('Warning: could not resolve electron binary; skipping launcher.json (autostart will report missing-electron).');
  try {
    fs.unlinkSync(launcherPath);
  } catch {
    // ignore
  }
}

console.log(`Installed plugin bundle to ${pluginDir}`);
