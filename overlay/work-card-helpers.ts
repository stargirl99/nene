export interface DiffLine {
  op: ' ' | '+' | '-' | '…';
  text: string;
}

export interface FileTarget {
  fullPath: string;
  file: string;
  line: number;
  endLine?: number;
  matchLine?: string;
}

export interface OpenFileRequest {
  filePath: string;
  line?: number;
  matchLine?: string;
}

export interface ErrorLocation {
  file: string;
  line: number;
}

export interface WorkItem {
  id: string;
  ts: number;
  conv: string;
  kind: 'edit' | 'write' | 'read' | 'command';
  file?: string;
  fullPath?: string;
  line?: number;
  endLine?: number;
  matchLine?: string;
  lang?: string;
  diff?: DiffLine[];
  added?: number;
  removed?: number;
  preview?: string;
  command?: string;
  truncated?: boolean;
  hidden?: boolean;
  exitCode?: number;
  output?: string;
  errorLocation?: ErrorLocation | null;
  errorLoc?: ErrorLocation | null;
  errorDigest?: string | null;
}

export function formatFileLabel(file?: string, line?: number): string {
  const base = file || 'file';
  if (typeof line === 'number' && Number.isFinite(line) && line > 1) {
    return `${base}:${Math.floor(line)}`;
  }
  return base;
}

export interface HeaderMeta {
  label: string;
  added: string;
  removed: string;
  badge: string;
}

export function formatHeaderMeta(item: WorkItem): HeaderMeta {
  if (item.kind === 'edit') {
    return {
      label: formatFileLabel(item.file, item.line),
      added: `+${item.added || 0}`,
      removed: `−${item.removed || 0}`,
      badge: item.hidden ? 'hidden' : '',
    };
  }
  if (item.kind === 'write') {
    const count = item.preview ? item.preview.split('\n').length : 0;
    const base = item.hidden
      ? 'hidden'
      : `new · ${count} ${count === 1 ? 'line' : 'lines'}${item.truncated ? ' · truncated' : ''}`;
    return {
      label: formatFileLabel(item.file, item.line),
      added: '',
      removed: '',
      badge: base,
    };
  }
  if (item.kind === 'read') {
    const badge =
      typeof item.endLine === 'number' && item.endLine > (item.line || 1)
        ? `read L${item.line || 1}–${item.endLine}`
        : 'read';
    return {
      label: formatFileLabel(item.file, item.line),
      added: '',
      removed: '',
      badge,
    };
  }
  const firstLine = (item.command || '').replace(/\r\n/g, '\n').split('\n')[0].trim();
  const full = `$ ${firstLine}`;
  const label = full.length > 48 ? `${full.slice(0, 47)}…` : full;
  const badge = typeof item.exitCode === 'number' ? `exit ${item.exitCode}` : '';
  return { label, added: '', removed: '', badge };
}

export function streamSafeActionLabel(kind: WorkItem['kind']): string {
  if (kind === 'edit') return 'editing';
  if (kind === 'write') return 'writing';
  if (kind === 'read') return 'reading';
  return 'running';
}

export function formatWorkCardCopyPayload(item: WorkItem): string {
  if (item.kind === 'edit') {
    const rawDiff = Array.isArray(item.diff) ? item.diff : [];
    const lines = rawDiff.map((l) => (l.op === '…' ? '…' : `${l.op} ${l.text}`)).join('\n');
    return [item.file || '', lines].filter(Boolean).join('\n');
  }
  if (item.kind === 'write') {
    return item.preview || item.file || '';
  }
  if (item.kind === 'command') {
    return [item.command ? `$ ${item.command}` : '', item.output || ''].filter(Boolean).join('\n');
  }
  return item.file || '';
}

export function trimCardIds(ids: string[], max = 3): { keep: string[]; evict: string[] } {
  return {
    keep: ids.slice(0, max),
    evict: ids.slice(max),
  };
}

