import fs from 'node:fs';
import path from 'node:path';
import { parseRemoteWorkspace } from './remote-context.mjs';
import { isSensitiveFile, redact } from './redact.mjs';
import { extractEditPairs } from './work-items.mjs';

const WORKSPACE_CACHE = new Map();
const PROSE_WORD_CACHE = new Map();
const MAX_CACHED_WORKSPACES = 16;
const MAX_CACHED_PROSE_FILES = 16;
const MAX_PROSE_READ_BYTES = 256 * 1024;
const CACHE_TTL_MS = 15_000;
const MAX_READ_BYTES = 4096;
const MAX_DIR_ENTRIES = 120;

export const PROSE_FILE_EXT_RE = /\.(?:md|mdx|txt|fountain|tex|rst)$/i;
const EDIT_TOOL_RE = /edit_file|replace_file|multi_replace/i;
const WRITE_TOOL_RE = /write_file|write_to_file/i;
const WORD_TOKEN_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.nuxt',
  '.cache',
]);

function readBoundedText(filePath, maxBytes = MAX_READ_BYTES) {
  let fd;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.allocUnsafe(len);
    fd = fs.openSync(filePath, 'r');
    const n = fs.readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

function statMtime(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return -1;
  }
}

function readGitBranch(ws) {
  const dotGit = path.join(ws, '.git');
  let headPath = path.join(dotGit, 'HEAD');
  try {
    const st = fs.statSync(dotGit);
    if (st.isFile()) {
      const ptr = readBoundedText(dotGit, 256).trim();
      const m = ptr.match(/^gitdir:\s*(.+)$/i);
      if (m) {
        const gitDir = path.resolve(ws, m[1].trim());
        headPath = path.join(gitDir, 'HEAD');
      }
    }
  } catch {
    return '';
  }
  const head = readBoundedText(headPath, 256).trim();
  if (!head) return '';
  const refMatch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
  if (refMatch) return refMatch[1].trim().slice(0, 48);
  if (/^[0-9a-f]{7,40}$/i.test(head)) return head.slice(0, 7);
  return '';
}

function cleanMarkdownSummary(raw) {
  if (!raw) return '';
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let h1 = '';
  let inCode = false;
  const paraLines = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (!line) {
      if (paraLines.length) break;
      continue;
    }
    if (!h1 && /^#\s+/.test(line)) {
      h1 = line.replace(/^#+\s+/, '').replace(/`([^`]+)`/g, '$1').replace(/[*_~]/g, '').trim();
      continue;
    }
    // Skip headings, badges, HTML blocks, tables, blockquotes, horizontal rules.
    if (
      /^#{1,6}\s/.test(line) ||
      /^\[?!\[/.test(line) ||
      /^</.test(line) ||
      /^\|/.test(line) ||
      /^>/.test(line) ||
      /^[-*_]{3,}$/.test(line)
    ) {
      if (paraLines.length) break;
      continue;
    }
    paraLines.push(line);
    if (paraLines.join(' ').length >= 160) break;
  }

  let summary = paraLines
    .join(' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (summary.length > 140) {
    summary = `${summary.slice(0, 139).trimEnd()}…`;
  }
  return { h1: redact(h1).text.slice(0, 60), summary: redact(summary).text };
}

function parseTomlField(text, key) {
  const m = text.match(new RegExp(`^\\s*${key}\\s*=\\s*["']([^"'\\r\\n]+)["']`, 'm'));
  return m ? m[1].trim() : '';
}

function addScore(scores, key, pts) {
  scores[key] = (scores[key] || 0) + pts;
}

function propHintForArchetype(archetype) {
  switch (archetype) {
    case 'novel-fiction':
    case 'docs-notes':
      return 'notebook-pen';
    case 'research-data':
    case 'ml-ai':
      return 'research-books';
    case 'plugin':
    case 'cli-tool':
    case 'infra-devops':
    case 'backend-api':
      return 'terminal';
    case 'library-sdk':
      return 'clipboard';
    default:
      return 'coffee-code';
  }
}

function scanWorkspaceFingerprint(ws) {
  const remoteInfo = parseRemoteWorkspace(ws);
  if (remoteInfo.isRemote) {
    const label = remoteInfo.projectName || remoteInfo.host || 'remote';
    const stack = remoteInfo.kind && remoteInfo.kind !== 'remote' ? [remoteInfo.kind] : ['Remote'];
    return {
      project: {
        name: label,
        rootName: label,
        archetype: 'code',
        summary: remoteInfo.host ? `remote workspace on ${remoteInfo.host}` : 'remote workspace',
        stack,
        branch: '',
        propHint: 'coffee-code',
        remote: true,
        remoteHost: remoteInfo.host || '',
      },
      mtimes: {},
    };
  }
  const rootName = path.basename(ws.replace(/[\\/]+$/, '')) || 'workspace';
  const entries = [];
  const fileNames = new Set();
  const dirNames = new Set();
  const extCounts = Object.create(null);

  try {
    const rawEntries = fs.readdirSync(ws, { withFileTypes: true });
    for (let i = 0; i < rawEntries.length && entries.length < MAX_DIR_ENTRIES; i++) {
      const e = rawEntries[i];
      if (IGNORED_DIRS.has(e.name)) continue;
      entries.push(e);
      const lower = e.name.toLowerCase();
      if (e.isDirectory()) {
        dirNames.add(lower);
      } else if (e.isFile()) {
        fileNames.add(lower);
        const ext = path.extname(lower);
        if (ext) extCounts[ext] = (extCounts[ext] || 0) + 1;
      }
    }
  } catch {
    return {
      project: {
        name: redact(rootName).text,
        rootName: redact(rootName).text,
        archetype: 'code',
        summary: '',
        stack: [],
        branch: '',
        propHint: 'coffee-code',
      },
      mtimes: {},
    };
  }

  const scores = Object.create(null);
  const stack = new Set();
  let name = '';
  let summary = '';
  const mtimes = {
    root: statMtime(ws),
    head: statMtime(path.join(ws, '.git', 'HEAD')),
  };

  if (fileNames.has('plugin.json') || fileNames.has('hooks.json') || fileNames.has('mcp_config.json')) {
    addScore(scores, 'plugin', 7);
    if (fileNames.has('mcp_config.json')) stack.add('MCP');
    const pjPath = path.join(ws, 'plugin.json');
    mtimes.plugin = statMtime(pjPath);
    try {
      const pj = JSON.parse(readBoundedText(pjPath));
      if (pj.displayName || pj.name) name = String(pj.displayName || pj.name);
      if (pj.description) summary = String(pj.description);
    } catch {
      // ignore invalid plugin.json
    }
  }

  if (fileNames.has('package.json')) {
    const pkgPath = path.join(ws, 'package.json');
    mtimes.pkg = statMtime(pkgPath);
    try {
      const pkg = JSON.parse(readBoundedText(pkgPath));
      if (!name && pkg.name) name = String(pkg.name);
      if (!summary && pkg.description) summary = String(pkg.description);
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      const hasDep = (k) => k in deps;

      if (pkg.engines?.vscode) {
        addScore(scores, 'plugin', 7);
        stack.add('VS Code');
      }
      if (hasDep('electron') || hasDep('@tauri-apps/api') || hasDep('@tauri-apps/cli')) {
        addScore(scores, 'desktop-app', 6);
        stack.add(hasDep('electron') ? 'Electron' : 'Tauri');
      }
      if (hasDep('three') || hasDep('phaser') || hasDep('pixi.js') || hasDep('babylonjs')) {
        addScore(scores, 'game', hasDep('electron') ? 2 : 5);
        if (hasDep('three')) stack.add('Three.js');
      }
      if (hasDep('react') || hasDep('next') || hasDep('vue') || hasDep('nuxt') || hasDep('svelte') || hasDep('astro') || hasDep('@angular/core')) {
        addScore(scores, 'web-app', 6);
        if (hasDep('next')) stack.add('Next.js');
        else if (hasDep('react')) stack.add('React');
        else if (hasDep('vue')) stack.add('Vue');
        else if (hasDep('svelte')) stack.add('Svelte');
      }
      if (hasDep('react-native') || hasDep('expo')) {
        addScore(scores, 'mobile-app', 8);
        stack.add('React Native');
      }
      if (hasDep('express') || hasDep('fastify') || hasDep('hono') || hasDep('koa') || hasDep('@nestjs/core')) {
        addScore(scores, 'backend-api', 5);
        stack.add('Node');
      }
      if (hasDep('@modelcontextprotocol/sdk')) {
        addScore(scores, 'plugin', 3);
        stack.add('MCP');
      }
      if (hasDep('typescript') || fileNames.has('tsconfig.json') || extCounts['.ts']) {
        stack.add('TypeScript');
      } else {
        stack.add('JavaScript');
      }
      if (pkg.bin && !hasDep('react') && !hasDep('electron')) {
        addScore(scores, 'cli-tool', 5);
      }
      if ((pkg.exports || pkg.main) && !hasDep('react') && !hasDep('electron') && !hasDep('express') && !pkg.bin) {
        addScore(scores, 'library-sdk', 3);
      }
    } catch {
      // ignore invalid package.json
    }
  }

  if (fileNames.has('pyproject.toml') || fileNames.has('requirements.txt')) {
    stack.add('Python');
    const pyPath = path.join(ws, fileNames.has('pyproject.toml') ? 'pyproject.toml' : 'requirements.txt');
    mtimes.py = statMtime(pyPath);
    const pyText = readBoundedText(pyPath);
    if (!name && fileNames.has('pyproject.toml')) name = parseTomlField(pyText, 'name');
    if (!summary && fileNames.has('pyproject.toml')) summary = parseTomlField(pyText, 'description');
    if (/\b(?:torch|tensorflow|jax|transformers|diffusers|vllm|langchain)\b/i.test(pyText)) {
      addScore(scores, 'ml-ai', 7);
      if (/\btorch\b/i.test(pyText)) stack.add('PyTorch');
    }
    if (/\b(?:fastapi|django|flask|starlette|uvicorn)\b/i.test(pyText)) {
      addScore(scores, 'backend-api', 6);
    }
    if (/\b(?:pyqt|pyside|customtkinter|tkinter|wxpython)\b/i.test(pyText)) {
      addScore(scores, 'desktop-app', 6);
    }
    if (/\b(?:pygame|arcade|panda3d)\b/i.test(pyText)) {
      addScore(scores, 'game', 6);
    }
    if (/\b(?:pandas|scipy|jupyter|matplotlib|scikit-learn)\b/i.test(pyText)) {
      addScore(scores, 'research-data', 5);
    }
    if (/\b(?:click|typer|argparse)\b/i.test(pyText)) {
      addScore(scores, 'cli-tool', 3);
    }
  }

  if (fileNames.has('cargo.toml')) {
    stack.add('Rust');
    const cargoPath = path.join(ws, 'Cargo.toml');
    mtimes.cargo = statMtime(cargoPath);
    const cargo = readBoundedText(cargoPath);
    if (!name) name = parseTomlField(cargo, 'name');
    if (!summary) summary = parseTomlField(cargo, 'description');
    if (/\bbevy\b/i.test(cargo)) addScore(scores, 'game', 7);
    if (/\b(?:axum|actix-web|rocket|warp)\b/i.test(cargo)) addScore(scores, 'backend-api', 6);
    if (/\bclap\b/i.test(cargo)) addScore(scores, 'cli-tool', 5);
    if (/\btauri\b/i.test(cargo)) addScore(scores, 'desktop-app', 6);
  }

  if (fileNames.has('go.mod')) {
    stack.add('Go');
    addScore(scores, 'backend-api', 3);
    if (dirNames.has('cmd')) addScore(scores, 'cli-tool', 4);
  }

  if (fileNames.has('pubspec.yaml')) {
    stack.add('Flutter');
    addScore(scores, 'mobile-app', 7);
  }

  if (fileNames.has('project.godot') || (dirNames.has('assets') && dirNames.has('projectsettings')) || extCounts['.uproject'] || extCounts['.rpy']) {
    addScore(scores, 'game', 9);
    if (fileNames.has('project.godot')) stack.add('Godot');
    else if (extCounts['.rpy']) stack.add('RenPy');
  }

  const fictionDirs = ['chapters', 'manuscript', 'drafts', 'characters', 'worldbuilding', 'scenes', 'story'];
  let fictionHits = 0;
  for (const d of fictionDirs) {
    if (dirNames.has(d)) fictionHits += 1;
  }
  if (fileNames.has('book.toml') || fileNames.has('synopsis.md') || fileNames.has('outline.md') || extCounts['.fountain'] || extCounts['.scriv']) {
    fictionHits += 2;
  }
  const proseFiles = (extCounts['.md'] || 0) + (extCounts['.txt'] || 0) + (extCounts['.docx'] || 0);
  const totalFiles = Object.values(extCounts).reduce((a, b) => a + b, 0);
  if (fictionHits >= 1) {
    addScore(scores, 'novel-fiction', 5 + fictionHits * 2);
    stack.add('Writing');
  } else if (totalFiles >= 3 && proseFiles / totalFiles >= 0.7 && !fileNames.has('package.json') && !fileNames.has('pyproject.toml')) {
    addScore(scores, 'docs-notes', 5);
    stack.add('Markdown');
  }

  if (extCounts['.ipynb'] || extCounts['.tex'] || extCounts['.bib'] || dirNames.has('notebooks') || dirNames.has('experiments') || dirNames.has('datasets')) {
    addScore(scores, 'research-data', 6);
    if (extCounts['.ipynb']) stack.add('Jupyter');
    if (extCounts['.tex']) stack.add('LaTeX');
  }

  if (fileNames.has('mkdocs.yml') || fileNames.has('docusaurus.config.js') || fileNames.has('docusaurus.config.ts') || dirNames.has('.obsidian')) {
    addScore(scores, 'docs-notes', 7);
    stack.add('Docs');
  }

  if (fileNames.has('dockerfile') || fileNames.has('docker-compose.yml') || fileNames.has('docker-compose.yaml') || extCounts['.tf'] || dirNames.has('helm') || dirNames.has('k8s')) {
    addScore(scores, 'infra-devops', 4);
    if (fileNames.has('dockerfile')) stack.add('Docker');
  }

  // README / synopsis fallback for name & one-line summary.
  const readmeCandidates = ['README.md', 'readme.md', 'README.txt', 'synopsis.md', 'outline.md', 'SUMMARY.md'];
  for (const cand of readmeCandidates) {
    if (!fileNames.has(cand.toLowerCase())) continue;
    const p = path.join(ws, cand);
    mtimes.readme = statMtime(p);
    const parsed = cleanMarkdownSummary(readBoundedText(p));
    if (parsed) {
      if (!name && parsed.h1) name = parsed.h1;
      if (!summary && parsed.summary) summary = parsed.summary;
    }
    break;
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const archetype = ranked[0]?.[0] || 'code';
  const secondaryArchetype = ranked[1] && ranked[1][1] >= 4 ? ranked[1][0] : undefined;

function truncateWords(str, maxLen) {
  if (!str || str.length <= maxLen) return str;
  const cut = str.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace >= Math.floor(maxLen * 0.6) ? cut.slice(0, lastSpace) : cut;
  return `${base.trimEnd()}…`;
}

  const cleanName = redact((name || rootName).trim()).text.slice(0, 60) || rootName;
  const cleanSummary = truncateWords(redact(summary.trim().replace(/\s+/g, ' ')).text, 140);
  const branch = redact(readGitBranch(ws)).text;

  return {
    project: {
      name: cleanName,
      rootName: redact(rootName).text.slice(0, 48),
      archetype,
      ...(secondaryArchetype ? { secondaryArchetype } : {}),
      summary: cleanSummary,
      stack: Array.from(stack).slice(0, 4),
      branch,
      propHint: propHintForArchetype(archetype),
    },
    mtimes,
  };
}

function getWorkspaceFingerprint(ws, opts = {}) {
  const cleanWs = typeof ws === 'string' ? ws.trim() : '';
  if (!cleanWs) {
    return {
      name: '',
      rootName: '',
      archetype: 'code',
      summary: '',
      stack: [],
      branch: '',
      propHint: 'coffee-code',
    };
  }

  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const key = process.platform === 'win32' ? cleanWs.toLowerCase() : cleanWs;
  const cached = !opts.bypassCache ? WORKSPACE_CACHE.get(key) : null;

  if (cached && now - cached.checkedAt < CACHE_TTL_MS) {
    return cached.project;
  }

  if (cached) {
    const sameRoot = statMtime(cleanWs) === cached.mtimes.root;
    const sameHead = statMtime(path.join(cleanWs, '.git', 'HEAD')) === cached.mtimes.head;
    const samePkg = cached.mtimes.pkg === undefined || statMtime(path.join(cleanWs, 'package.json')) === cached.mtimes.pkg;
    if (sameRoot && sameHead && samePkg) {
      cached.checkedAt = now;
      return cached.project;
    }
  }

  const scanned = scanWorkspaceFingerprint(cleanWs);
  WORKSPACE_CACHE.delete(key);
  WORKSPACE_CACHE.set(key, { checkedAt: now, mtimes: scanned.mtimes, project: scanned.project });
  if (WORKSPACE_CACHE.size > MAX_CACHED_WORKSPACES) {
    const oldest = WORKSPACE_CACHE.keys().next().value;
    if (oldest !== undefined) WORKSPACE_CACHE.delete(oldest);
  }
  return scanned.project;
}

export function classifyFileRole(filePath, projectArchetype = 'code') {
  const norm = String(filePath || '').replace(/\\/g, '/').toLowerCase();
  if (!norm) return 'code';
  const base = norm.split('/').pop() || '';
  const ext = path.posix.extname(base);

  if (/(?:^|\/)(?:tests?|__tests__|spec)\/|\.(?:test|spec)\.[a-z0-9]+$|^test_[^/]+\.py$/.test(norm)) {
    return 'test';
  }
  if (ext === '.css' || ext === '.scss' || ext === '.sass' || ext === '.less' || base.includes('tokens')) {
    return 'style';
  }
  if (ext === '.glsl' || ext === '.wgsl' || ext === '.frag' || ext === '.vert' || /(?:^|\/)(?:three|render|shaders?)\//.test(norm)) {
    return 'shader-3d';
  }
  if (
    ext === '.fountain' ||
    /(?:^|\/)(?:chapters?|manuscript|scenes?|drafts?|story)\//.test(norm) ||
    /^(?:ch(?:apter)?[-_\s]?\d+|prologue|epilogue|scene[-_\s]?\d+)/.test(base) ||
    (projectArchetype === 'novel-fiction' && (ext === '.md' || ext === '.txt'))
  ) {
    return 'prose-chapter';
  }
  if (ext === '.md' || ext === '.mdx' || ext === '.rst' || ext === '.txt' || /(?:^|\/)docs?\//.test(norm) || /^readme/.test(base)) {
    return 'docs';
  }
  if (ext === '.html' || ext === '.tsx' || ext === '.jsx' || ext === '.vue' || ext === '.svelte' || /(?:^|\/)(?:ui|components|pages|views)\//.test(norm)) {
    return 'ui-view';
  }
  if (/(?:^|\/)(?:server|api|routes|controllers|handlers|hooks)\//.test(norm)) {
    return 'server-api';
  }
  if (ext === '.sql' || ext === '.proto' || ext === '.graphql' || /(?:^|\/)(?:migrations?|schema)\//.test(norm)) {
    return 'data-schema';
  }
  if (ext === '.ps1' || ext === '.sh' || ext === '.bat' || ext === '.cmd' || base === 'dockerfile' || base === 'makefile' || /(?:^|\/)scripts?\//.test(norm)) {
    return 'script-build';
  }
  if (ext === '.json' || ext === '.toml' || ext === '.yaml' || ext === '.yml' || ext === '.ini' || base.includes('config')) {
    return 'config';
  }
  return 'code';
}

const SYMBOL_PATTERNS = [
  /(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]{1,40})/,
  /(?:export\s+)?class\s+([A-Za-z_$][\w$]{1,40})/,
  /(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]{1,40})\s*=\s*(?:async\s*)?(?:\(|function\b)/,
  /(?:async\s+)?def\s+([A-Za-z_]\w{1,40})\s*\(/,
  /(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w{1,40})\s*[<(]/,
  /^#{1,3}\s+(.{2,44})$/,
];

function extractTargetSymbol(workItem) {
  if (!workItem || workItem.hidden) return '';
  if (workItem.kind === 'edit' && Array.isArray(workItem.diff)) {
    for (const line of workItem.diff) {
      if (!line || (line.op !== '+' && line.op !== '-' && line.op !== ' ')) continue;
      const text = String(line.text || '').trim();
      if (!text) continue;
      for (const re of SYMBOL_PATTERNS) {
        const m = text.match(re);
        if (m && m[1]) {
          return redact(m[1].trim()).text.slice(0, 44);
        }
      }
    }
  }
  if (workItem.kind === 'write' && typeof workItem.preview === 'string') {
    for (const raw of workItem.preview.split('\n').slice(0, 20)) {
      const text = raw.trim();
      for (const re of SYMBOL_PATTERNS) {
        const m = text.match(re);
        if (m && m[1]) {
          return redact(m[1].trim()).text.slice(0, 44);
        }
      }
    }
  }
  return '';
}

function classifyIntent(promptText, liveState, fileRole, latestCmd) {
  const p = String(promptText || '').toLowerCase();
  if (liveState === 'error') return 'debugging';
  if (liveState === 'running') {
    const cmd = String(latestCmd?.command || '').toLowerCase();
    if (/\b(?:test|pytest|vitest|jest|cargo\s+test|go\s+test)\b/.test(cmd)) return 'testing';
    if (/\b(?:build|compile|bundle|tsc|esbuild|vite)\b/.test(cmd)) return 'building';
  }
  if (fileRole === 'prose-chapter') return 'writing';
  if (fileRole === 'test' && liveState === 'coding') return 'testing';

  if (/\b(?:fix|bug|broken|crash|error|fail|broken|debug|doesn'?t work|missing|sync)\b/.test(p)) return 'debugging';
  if (/\b(?:faster|perf|optimi[zs]|speed|lag|jank|smooth|memory|latency)\b/.test(p)) return 'optimizing';
  if (/\b(?:write|chapter|scene|dialogue|draft|story|novel|prose|rewrite)\b/.test(p)) return 'writing';
  if (/\b(?:style|ui|ux|menu|css|polish|design|layout|theme|clothes|visual|3d|2d|animat)\b/.test(p)) return 'polishing';
  if (/\b(?:refactor|clean|rename|split|simplif|reorg)\b/.test(p)) return 'refactoring';
  if (/\b(?:test|verify|assert|coverage|spec)\b/.test(p)) return 'testing';
  if (/\b(?:audit|inspect|check|review|investigat|explore|understand|why)\b/.test(p)) return 'investigating';
  if (/\b(?:doc|readme|explain|comment|guide)\b/.test(p)) return 'documenting';
  if (/\b(?:add|create|build|implement|feature|new|make)\b/.test(p)) return 'building';

  if (liveState === 'reading' || liveState === 'analyzing') return 'investigating';
  if (liveState === 'coding') return fileRole === 'style' ? 'polishing' : fileRole === 'docs' ? 'documenting' : 'building';
  return 'building';
}

function refinePropHint(projectHint, liveState, fileRole, intent) {
  if (fileRole === 'prose-chapter' || intent === 'writing') return 'notebook-pen';
  if (liveState === 'running') return 'terminal';
  if (liveState === 'reading' || liveState === 'analyzing' || intent === 'investigating') return 'research-books';
  if (intent === 'testing' || fileRole === 'test' || fileRole === 'config') return 'clipboard';
  if (liveState === 'coding') return projectHint === 'notebook-pen' ? 'notebook-pen' : 'coffee-code';
  return projectHint;
}

function buildWhyPhrase({ intent, fileRole, activeFile, targetSymbol, liveState, detail, latestCmd }) {
  const fileLabel = activeFile || '';
  if (liveState === 'running' && latestCmd?.command) {
    const cmd = latestCmd.command.split('\n')[0].trim().slice(0, 44);
    return redact(`${intent === 'testing' ? 'verifying' : 'running'} ${cmd}`).text.slice(0, 90);
  }
  const verbMap = {
    debugging: 'fixing',
    building: 'building',
    optimizing: 'optimizing',
    refactoring: 'refactoring',
    testing: 'testing',
    polishing: 'polishing',
    writing: 'drafting',
    investigating: 'inspecting',
    documenting: 'documenting',
  };
  const verb = verbMap[intent] || 'working on';
  if (targetSymbol && fileLabel) {
    return redact(`${verb} ${targetSymbol} in ${fileLabel}`).text.slice(0, 90);
  }
  if (fileLabel) {
    const roleTag = fileRole === 'prose-chapter' ? 'chapter ' : '';
    return redact(`${verb} ${roleTag}${fileLabel}`).text.slice(0, 90);
  }
  return redact(String(detail || `${verb} workspace`)).text.slice(0, 90);
}

export function countWords(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  // Strip fenced code blocks so markdown docs count prose rather than embedded code snippets.
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ');
  const matches = cleaned.match(WORD_TOKEN_RE);
  return matches ? matches.length : 0;
}

export function computeProseWordDelta(ev) {
  if (!ev || ev.kind !== 'tool_pre') return null;
  const tool = String(ev.tool || '');
  const args = ev.args && typeof ev.args === 'object' ? ev.args : {};
  const rawPath = String(args.Path || args.path || args.TargetFile || args.AbsolutePath || args.File || '').trim();
  if (!rawPath || !PROSE_FILE_EXT_RE.test(rawPath) || isSensitiveFile(rawPath)) return null;

  if (EDIT_TOOL_RE.test(tool)) {
    const pairs = extractEditPairs(args);
    if (!pairs.length) return null;
    let wordsAdded = 0;
    let wordsNet = 0;
    for (const [before, after] of pairs) {
      const bCount = countWords(String(before ?? ''));
      const aCount = countWords(String(after ?? ''));
      const delta = aCount - bCount;
      wordsNet += delta;
      if (delta > 0) wordsAdded += delta;
    }
    if (wordsAdded === 0 && wordsNet === 0) return null;
    return { wordsAdded, wordsNet };
  }

  if (WRITE_TOOL_RE.test(tool)) {
    let content = String(args.Content ?? args.CodeContent ?? '');
    if (content.endsWith('\n…[truncated]')) {
      content = content.slice(0, -'\n…[truncated]'.length);
    }
    const count = countWords(content);
    if (count === 0) return null;
    return { wordsAdded: count, wordsNet: count };
  }

  return null;
}

function readProseFileWordsCached(filePath) {
  if (!filePath || typeof filePath !== 'string' || !PROSE_FILE_EXT_RE.test(filePath) || isSensitiveFile(filePath)) {
    return 0;
  }
  let st;
  try {
    st = fs.statSync(filePath);
  } catch {
    PROSE_WORD_CACHE.delete(filePath);
    return 0;
  }
  if (!st.isFile() || st.size === 0) return 0;

  const hit = PROSE_WORD_CACHE.get(filePath);
  if (hit && hit.ino === st.ino && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
    PROSE_WORD_CACHE.delete(filePath);
    PROSE_WORD_CACHE.set(filePath, hit);
    return hit.words;
  }

  const text = readBoundedText(filePath, MAX_PROSE_READ_BYTES);
  const words = countWords(text);
  PROSE_WORD_CACHE.delete(filePath);
  PROSE_WORD_CACHE.set(filePath, { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, words });
  if (PROSE_WORD_CACHE.size > MAX_CACHED_PROSE_FILES) {
    const oldest = PROSE_WORD_CACHE.keys().next().value;
    if (oldest !== undefined) PROSE_WORD_CACHE.delete(oldest);
  }
  return words;
}

export function clearProjectContextCache() {
  WORKSPACE_CACHE.clear();
  PROSE_WORD_CACHE.clear();
}

export function resolveProjectContext(workspacePath, state = {}, opts = {}) {
  const baseProject = getWorkspaceFingerprint(workspacePath || state?.workspacePath || '', opts);
  const conv = state?.activeConv || '';
  const latestWork = Array.isArray(state?.work?.[conv]) ? state.work[conv][0] : null;
  const latestCmd = Array.isArray(state?.commands?.[conv]) ? state.commands[conv][0] : null;
  const liveFile = state?.liveFile || null;
  const activeFilePath = liveFile?.fullPath || latestWork?.fullPath || '';
  const activeFile = liveFile?.file || latestWork?.file || '';
  const liveState = state?.liveState || 'idle';

  const fileRole = classifyFileRole(activeFilePath || activeFile, baseProject.archetype);
  const intent = classifyIntent(state?.lastUserInput || '', liveState, fileRole, latestCmd);
  const targetSymbol = latestWork && (!activeFile || latestWork.file === activeFile) ? extractTargetSymbol(latestWork) : '';
  const propHint = refinePropHint(baseProject.propHint, liveState, fileRole, intent);
  const why = buildWhyPhrase({
    intent,
    fileRole,
    activeFile,
    targetSymbol,
    liveState,
    detail: state?.liveDetail || '',
    latestCmd,
  });

  const isProseActive = fileRole === 'prose-chapter' || fileRole === 'docs';
  const isProseProject = baseProject.archetype === 'novel-fiction' || baseProject.archetype === 'docs-notes';
  const wordsWrittenToday = Math.max(0, Math.floor(Number(opts.diaryToday?.wordsWritten) || 0));
  const wordsNetToday = Math.floor(Number(opts.diaryToday?.wordsNet) || 0);
  const activeFileWords = isProseActive && activeFilePath ? readProseFileWordsCached(activeFilePath) : 0;
  const writing =
    isProseActive || (isProseProject && (wordsWrittenToday > 0 || activeFileWords > 0))
      ? { activeFileWords, wordsWrittenToday, wordsNetToday }
      : null;

  return {
    project: {
      ...baseProject,
      propHint,
    },
    activity: {
      intent,
      fileRole,
      activeFile,
      targetSymbol,
      why,
    },
    writing,
  };
}
