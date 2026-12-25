import { redact } from './redact.mjs';

const LANG_MAP = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  py: 'python',
  json: 'json',
  css: 'css',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  ps1: 'powershell',
  sh: 'bash',
  md: 'markdown',
};

function normalizeNewlines(str) {
  return String(str || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function splitLines(str) {
  const norm = normalizeNewlines(str);
  if (!norm) return [];
  const lines = norm.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

export function shortFileName(filePath) {
  const parts = String(filePath || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  return parts.slice(-2).join('/') || String(filePath || '');
}

export function detectLang(filePath) {
  const clean = String(filePath || '').replace(/\\/g, '/');
  const dot = clean.lastIndexOf('.');
  if (dot === -1) return 'plaintext';
  const ext = clean.slice(dot + 1).toLowerCase();
  return LANG_MAP[ext] || 'plaintext';
}

export function lineDiff(before, after) {
  const a = splitLines(before);
  const b = splitLines(after);

  if (a.length > 300 || b.length > 300) {
    return [
      ...a.map((text) => ({ op: '-', text })),
      ...b.map((text) => ({ op: '+', text })),
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ op: ' ', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ op: '-', text: a[i] });
      i++;
    } else {
      out.push({ op: '+', text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ op: '-', text: a[i++] });
  }
  while (j < n) {
    out.push({ op: '+', text: b[j++] });
  }
  return out;
}

export function collapseDiff(lines, context = 2, max = 12) {
  if (!Array.isArray(lines) || lines.length === 0) return [];

  const keep = new Uint8Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const op = lines[i].op;
    if (op === '+' || op === '-' || op === '…') {
      const start = Math.max(0, i - context);
      const end = Math.min(lines.length - 1, i + context);
      for (let k = start; k <= end; k++) keep[k] = 1;
    }
  }

  const collapsed = [];
  let skipping = false;
  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      if (skipping && collapsed.length > 0 && collapsed[collapsed.length - 1].op !== '…') {
        collapsed.push({ op: '…', text: '' });
      }
      skipping = false;
      collapsed.push(lines[i]);
    } else {
      skipping = true;
    }
  }

  const result = collapsed.length ? collapsed : lines.slice(0, max);
  if (result.length > max) {
    return [...result.slice(0, Math.max(1, max - 1)), { op: '…', text: '' }];
  }
  return result;
}

export function cardTitle(item) {
  if (!item) return '';
  if (item.kind === 'edit') {
    return `${item.file || 'file'}  +${item.added || 0} −${item.removed || 0}`;
  }
  if (item.kind === 'write') {
    const lineCount = item.preview ? item.preview.split('\n').length : 0;
    return `${item.file || 'file'}  new · ${lineCount} ${lineCount === 1 ? 'line' : 'lines'}`;
  }
  if (item.kind === 'command') {
    const firstLine = normalizeNewlines(item.command || '').split('\n')[0].trim();
    const full = `$ ${firstLine}`;
    if (full.length > 48) {
      return `${full.slice(0, 47)}…`;
    }
    return full;
  }
  return item.file || '';
}

function isAbsolutePath(p) {
  const s = String(p || '').trim();
  return /^[a-zA-Z]:[\\/]/.test(s) || s.startsWith('\\\\') || s.startsWith('/');
}

export function resolveFullPath(rawPath, ws) {
  const clean = String(rawPath || '').trim();
  if (!clean) return '';
  if (isAbsolutePath(clean)) return clean;
  const base = typeof ws === 'string' ? ws.trim() : '';
  if (!base) return clean;
  const sep = base.includes('\\') ? '\\' : '/';
  const left = base.replace(/[\\/]+$/, '');
  const right = clean.replace(/^[\\/]+/, '').replace(/[\\/]+/g, sep);
  return `${left}${sep}${right}`;
}

export function firstDiffOffsets(before, after) {
  const hunk = lineDiff(before, after);
  let beforeIdx = 0;
  let afterIdx = 0;
  let foundChange = false;
  let beforeOffset = 0;
  let afterOffset = 0;
  let matchLine = '';
  let fallbackLine = '';

  for (const d of hunk) {
    if (!foundChange && (d.op === '+' || d.op === '-')) {
      foundChange = true;
      beforeOffset = beforeIdx;
      afterOffset = afterIdx;
    }
    if (d.op === '+') {
      const trimmed = d.text.trim();
      if (trimmed) {
        if (!fallbackLine) fallbackLine = trimmed;
        if (!matchLine && trimmed.length >= 4) matchLine = trimmed;
      }
      afterIdx++;
    } else if (d.op === '-') {
      beforeIdx++;
    } else if (d.op === ' ') {
      beforeIdx++;
      afterIdx++;
    }
  }

  return {
    beforeOffset,
    afterOffset,
    matchLine: (matchLine || fallbackLine).slice(0, 140),
  };
}

function positiveInt(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 0;
}

export function extractEditPairs(args) {
  if (!args || typeof args !== 'object') return [];
  if (Array.isArray(args.Edits) && args.Edits.length) {
    return args.Edits.map((e) => [e?.Target ?? '', e?.Replacement ?? '']);
  }
  if (Array.isArray(args.ReplacementChunks) && args.ReplacementChunks.length) {
    return args.ReplacementChunks.map((e) => [e?.TargetContent ?? '', e?.ReplacementContent ?? '']);
  }
  if (args.Target !== undefined || args.Replacement !== undefined) {
    return [[args.Target ?? '', args.Replacement ?? '']];
  }
  if (args.TargetContent !== undefined || args.ReplacementContent !== undefined) {
    return [[args.TargetContent ?? '', args.ReplacementContent ?? '']];
  }
  return [];
}

function resolveEditLocation(rawPath, args, pairs, hidden) {
  const explicitLine =
    positiveInt(args.StartLine) ||
    positiveInt(args.startLine) ||
    positiveInt(args.ReplacementChunks?.[0]?.StartLine);
  const firstPair = pairs[0];
  if (!firstPair) {
    return { line: explicitLine || 1, matchLine: '' };
  }
  const [before, after] = firstPair;
  const offsets = firstDiffOffsets(String(before ?? ''), String(after ?? ''));
  let safeMatch = '';
  if (!hidden && offsets.matchLine) {
    const checked = redact(offsets.matchLine, rawPath);
    if (!checked.hidden && checked.text === offsets.matchLine) {
      safeMatch = offsets.matchLine;
    }
  }
  return {
    line: explicitLine || 1,
    matchLine: safeMatch,
  };
}

export function extractFileTarget(ev) {
  if (!ev || ev.kind !== 'tool_pre') return null;
  const tool = String(ev.tool || '').toLowerCase();
  const args = ev.args && typeof ev.args === 'object' ? ev.args : {};
  const ws = typeof ev.ws === 'string' ? ev.ws : '';

  if (
    tool.includes('edit_file') ||
    tool.includes('replace_file') ||
    tool.includes('multi_replace')
  ) {
    const rawPath = args.Path || args.path || args.TargetFile || args.AbsolutePath || '';
    const fullPath = resolveFullPath(rawPath, ws);
    if (!fullPath) return null;
    const hidden = redact('', rawPath).hidden;
    const pairs = extractEditPairs(args);
    const loc = resolveEditLocation(rawPath, args, pairs, hidden);
    return {
      fullPath,
      file: shortFileName(rawPath),
      line: loc.line,
      ...(loc.matchLine ? { matchLine: loc.matchLine } : {}),
    };
  }

  if (tool.includes('write_file') || tool.includes('write_to_file')) {
    const rawPath = args.Path || args.path || args.TargetFile || args.AbsolutePath || '';
    const fullPath = resolveFullPath(rawPath, ws);
    if (!fullPath) return null;
    return {
      fullPath,
      file: shortFileName(rawPath),
      line: 1,
    };
  }

  if (
    tool.includes('read_file') ||
    tool.includes('view_file') ||
    tool.includes('view_code')
  ) {
    const rawPath = args.Path || args.path || args.AbsolutePath || args.File || '';
    const fullPath = resolveFullPath(rawPath, ws);
    if (!fullPath) return null;
    const line = positiveInt(args.StartLine) || positiveInt(args.startLine) || positiveInt(args.start_line) || 1;
    const endLine = positiveInt(args.EndLine) || positiveInt(args.endLine) || positiveInt(args.end_line) || 0;
    return {
      fullPath,
      file: shortFileName(rawPath),
      line,
      ...(endLine >= line ? { endLine } : {}),
    };
  }

  if (tool.includes('grep') || tool.includes('analyze')) {
    const rawPath = args.Path || args.path || args.SearchPath || args.AbsolutePath || '';
    const fullPath = resolveFullPath(rawPath, ws);
    if (!fullPath) return null;
    if (!/\.[a-zA-Z0-9]{1,8}$/.test(fullPath)) return null;
    return {
      fullPath,
      file: shortFileName(rawPath),
      line: 1,
    };
  }

  return null;
}

export function toWorkItem(ev) {
  if (!ev || ev.kind !== 'tool_pre') return null;
  const tool = String(ev.tool || '').toLowerCase();
  const args = ev.args && typeof ev.args === 'object' ? ev.args : {};
  const ws = typeof ev.ws === 'string' ? ev.ws : '';
  const id = `${ev.ts}-${tool}-${ev.conv || 'x'}`;

  if (
    tool.includes('edit_file') ||
    tool.includes('replace_file') ||
    tool.includes('multi_replace')
  ) {
    const rawPath = args.Path || args.path || args.TargetFile || args.AbsolutePath || '';
    const fullPath = resolveFullPath(rawPath, ws);
    const file = shortFileName(rawPath);
    const lang = detectLang(rawPath);
    const pairs = extractEditPairs(args);

    const fileCheck = redact('', rawPath);
    const loc = resolveEditLocation(rawPath, args, pairs, fileCheck.hidden);
    if (fileCheck.hidden) {
      let added = 0;
      let removed = 0;
      for (const [before, after] of pairs) {
        for (const d of lineDiff(before, after)) {
          if (d.op === '+') added++;
          else if (d.op === '-') removed++;
        }
      }
      return {
        id,
        ts: ev.ts,
        conv: ev.conv || '',
        kind: 'edit',
        file,
        ...(fullPath ? { fullPath } : {}),
        line: loc.line,
        lang,
        diff: [{ op: ' ', text: fileCheck.text }],
        added,
        removed,
        hidden: true,
      };
    }

    // Redact full before/after strings prior to lineDiff so multi-line PEM blocks are fully masked.
    const diff = [];
    let added = 0;
    let removed = 0;
    pairs.forEach(([before, after], idx) => {
      if (idx > 0) diff.push({ op: '…', text: '' });
      const safeBefore = redact(String(before ?? ''), rawPath).text;
      const safeAfter = redact(String(after ?? ''), rawPath).text;
      const hunk = lineDiff(safeBefore, safeAfter);
      for (const d of hunk) {
        if (d.op === '+') added++;
        else if (d.op === '-') removed++;
        diff.push(d);
      }
    });

    return {
      id,
      ts: ev.ts,
      conv: ev.conv || '',
      kind: 'edit',
      file,
      ...(fullPath ? { fullPath } : {}),
      line: loc.line,
      ...(loc.matchLine ? { matchLine: loc.matchLine } : {}),
      lang,
      diff,
      added,
      removed,
    };
  }

  if (tool.includes('write_file') || tool.includes('write_to_file')) {
    const rawPath = args.Path || args.path || args.TargetFile || args.AbsolutePath || '';
    const fullPath = resolveFullPath(rawPath, ws);
    const file = shortFileName(rawPath);
    const lang = detectLang(rawPath);
    const rawContent = normalizeNewlines(args.Content ?? args.CodeContent ?? '');
    const wasArgTruncated = rawContent.endsWith('\n…[truncated]');
    const cleanContent = wasArgTruncated ? rawContent.slice(0, -'\n…[truncated]'.length) : rawContent;
    const allLines = cleanContent ? cleanContent.split('\n') : [];
    const truncated = wasArgTruncated || allLines.length > 40;
    const preview = allLines.slice(0, 40).join('\n');

    const redacted = redact(preview, rawPath);
    return {
      id,
      ts: ev.ts,
      conv: ev.conv || '',
      kind: 'write',
      file,
      ...(fullPath ? { fullPath } : {}),
      line: 1,
      lang,
      preview: redacted.text,
      truncated: redacted.hidden ? false : truncated,
      ...(redacted.hidden ? { hidden: true } : {}),
    };
  }

  if (tool.includes('run_command')) {
    const command = normalizeNewlines(args.CommandLine || args.command || '').trim();
    if (!command) return null;
    return {
      id,
      ts: ev.ts,
      conv: ev.conv || '',
      kind: 'command',
      command: redact(command).text,
    };
  }

  return null;
}
