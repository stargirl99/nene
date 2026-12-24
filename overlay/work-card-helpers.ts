export interface DiffLine {
  op: ' ' | '+' | '-' | '…';
  text: string;
}

export interface WorkItem {
  id: string;
  ts: number;
  conv: string;
  kind: 'edit' | 'write' | 'command';
  file?: string;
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
      label: item.file || 'file',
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
      label: item.file || 'file',
      added: '',
      removed: '',
      badge: base,
    };
  }
  const firstLine = (item.command || '').replace(/\r\n/g, '\n').split('\n')[0].trim();
  const full = `$ ${firstLine}`;
  const label = full.length > 48 ? `${full.slice(0, 47)}…` : full;
  const badge = typeof item.exitCode === 'number' ? `exit ${item.exitCode}` : '';
  return { label, added: '', removed: '', badge };
}

export function trimCardIds(ids: string[], max = 3): { keep: string[]; evict: string[] } {
  return {
    keep: ids.slice(0, max),
    evict: ids.slice(max),
  };
}

