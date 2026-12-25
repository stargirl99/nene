import path from 'node:path';

const IGNORED_PATH_RE =
  /(?:^|\/)(?:node_modules|site-packages|dist-packages|\.cargo|rustc|go\/pkg\/mod|usr\/lib\/python[^/]*|usr\/local\/go\/src|library\/(?:core|std|alloc))(?:\/|$)|^node:|^internal\/|<anonymous>|<eval>|<module>|\/python\d*\/lib\//i;

const CODE_FILE_RE =
  /\.(?:[cm]?[jt]sx?|py|rs|go|ps1|psm1|psd1|sh|bash|zsh|rb|php|java|kt|cs|cpp|cc|c|h|hpp|swift|scala|lua|sql|json|ya?ml|toml|css|scss|html|svelte|vue)$/i;

const LOCATION_PATTERNS = [
  // Node / TS / V8 stack: at fn (C:\path\file.ts:42:10) or at file:///C:/path/file.ts:42:10
  /\bat\s+(?:[^(]+\()?(file:\/\/\/(?:\/?[A-Za-z]:)?[^\s):]+|(?:[A-Za-z]:)?[^()\s:]+):(\d+)(?::\d+)?\)?/,
  // Python traceback: File "/path/app.py", line 42
  /File\s+"([^"]+)",\s+line\s+(\d+)/,
  // Rust compiler arrow: --> src/main.rs:42:5
  /-->\s+([^\s:]+):(\d+)(?::\d+)?/,
  // Rust panic: panicked at src/lib.rs:42:9
  /panicked at\s+(?:'[^']+',\s+)?([^\s:]+):(\d+)(?::\d+)?/,
  // PowerShell: At C:\proj\run.ps1:42 char:5
  /\bAt\s+((?:[A-Za-z]:)?[^\r\n:]+?\.ps[dm]?1):(\d+)\s+char:\d+/i,
  // PowerShell stack: at <ScriptBlock>, C:\proj\run.ps1: line 42
  /,\s+((?:[A-Za-z]:)?[^\r\n:]+?\.ps[dm]?1):\s+line\s+(\d+)/i,
  // TypeScript tsc paren format: src/app.ts(42,10): error TS...
  /^\s*((?:[A-Za-z]:)?[^\s()]+)\((\d+),\d+\):\s*(?:error|warning)/i,
  // Generic file:line(:col) (Go, tsc, gcc, node top frame)
  /(?:^|[\s(])(file:\/\/\/(?:\/?[A-Za-z]:)?[^\s):]+|(?:[A-Za-z]:)?[^\s():"']+):(\d+)(?::\d+)?(?=\s|:|\)|$|\+)/,
];

function stripFileScheme(raw) {
  let s = String(raw || '').trim();
  if (/^file:\/\//i.test(s)) {
    s = s.replace(/^file:\/\//i, '');
    if (/^\/[A-Za-z]:/.test(s)) {
      s = s.slice(1);
    }
    try {
      s = decodeURIComponent(s);
    } catch {
      // keep raw path if percent-encoding is malformed
    }
  }
  return s.replace(/^['"]|['"]$/g, '');
}

function normalizeSlashes(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/');
}

function isAbsolutePath(p) {
  return /^[A-Za-z]:\//.test(p) || p.startsWith('/');
}

function compareKey(p) {
  const norm = normalizeSlashes(p).replace(/\/$/, '');
  return /^[A-Za-z]:/.test(norm) ? norm.toLowerCase() : norm;
}

function resolveCandidate(rawFile, workspacePath) {
  const cleaned = stripFileScheme(rawFile);
  if (!cleaned) return null;
  const norm = normalizeSlashes(cleaned);

  if (IGNORED_PATH_RE.test(norm)) return null;
  if (!CODE_FILE_RE.test(norm)) return null;

  const ws = typeof workspacePath === 'string' && workspacePath.trim() ? workspacePath.trim() : '';
  if (!ws) {
    return norm;
  }

  const wsNorm = normalizeSlashes(ws).replace(/\/$/, '');
  const wsKey = compareKey(wsNorm);

  if (isAbsolutePath(norm)) {
    const fileKey = compareKey(norm);
    if (fileKey === wsKey || fileKey.startsWith(`${wsKey}/`)) {
      return norm;
    }
    return null;
  }

  const resolved = normalizeSlashes(path.posix.normalize(`${wsNorm}/${norm.replace(/^\.\//, '')}`));
  const resolvedKey = compareKey(resolved);
  if (resolvedKey === wsKey || resolvedKey.startsWith(`${wsKey}/`)) {
    return resolved;
  }
  return null;
}

export function extractErrorLocation(output, workspacePath = '') {
  if (typeof output !== 'string' || !output.trim()) return null;

  const lines = output.split(/\r?\n/);
  for (const rawLine of lines) {
    const lineText = rawLine.trim();
    if (!lineText) continue;

    for (const re of LOCATION_PATTERNS) {
      const m = lineText.match(re);
      if (!m) continue;
      const lineNum = Number.parseInt(m[2], 10);
      if (!Number.isFinite(lineNum) || lineNum <= 0) continue;

      const resolved = resolveCandidate(m[1], workspacePath);
      if (resolved) {
        return { file: resolved, line: lineNum };
      }
    }
  }

  return null;
}

export const ERROR_DIGEST_RULES = [
  { re: /\bEADDRINUSE\b|address already in use/i, gloss: 'that port is already in use' },
  {
    re: /cannot find module|ERR_MODULE_NOT_FOUND|ModuleNotFoundError|no module named|cannot find package/i,
    gloss: 'missing a module or dependency',
  },
  { re: /\bENOENT\b|no such file or directory|FileNotFoundError/i, gloss: 'a file or path is missing' },
  { re: /\bEACCES\b|\bEPERM\b|permission denied|access is denied/i, gloss: 'blocked by a permission error' },
  { re: /\bECONNREFUSED\b|connection refused/i, gloss: 'nothing is listening on that port' },
  { re: /\bETIMEDOUT\b|\btimed out\b|timeout exceeded/i, gloss: 'that request timed out' },
  {
    re: /\bmerge conflict\b|CONFLICT \(content\)|^<{7}\s/m,
    gloss: 'git hit a merge conflict',
  },
  {
    re: /\b(?:401|403)\b|unauthorized|forbidden|authentication failed/i,
    gloss: 'auth rejected - check token or permissions',
  },
  {
    re: /command not found|is not recognized as (?:an internal or external command|the name of a cmdlet)/i,
    gloss: 'command not found on path',
  },
  {
    re: /out of memory|\bENOMEM\b|heap limit allocation failed/i,
    gloss: 'ran out of memory',
  },
  {
    re: /\berror TS\d{4}:|\bTS\d{4}:/i,
    gloss: 'typescript type check failed',
  },
  {
    re: /cannot borrow|does not live long enough|borrowed value/i,
    gloss: 'rust borrow checker is unhappy',
  },
  {
    re: /\bSyntaxError\b|unexpected token|parsing error/i,
    gloss: 'syntax error - check brackets or typos',
  },
  { re: /\bAssertionError\b|\bERR_ASSERTION\b/i, gloss: 'a test assertion failed' },
  { re: /\bTypeError\b/, gloss: 'type mismatch or undefined value' },
  { re: /\bReferenceError\b|\bNameError\b/, gloss: 'using a variable that is not defined' },
];

export const STREAM_SAFE_ERROR_DIGEST = 'command hit an error';

export function digestError(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  for (const rule of ERROR_DIGEST_RULES) {
    if (rule.re.test(text)) {
      return rule.gloss;
    }
  }
  return null;
}
