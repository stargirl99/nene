const REJECT_TOKEN_RE =
  /(?:tool|updater|update|crash|helper|broker|setup|install|daemon|server|plugin)/i;
const SUBPROCESS_FLAG_RE = /--type=(?:renderer|gpu-process|utility)\b/i;
const IDE_TOKEN_RE = /(?:^|[\s._-])ide(?:$|[\s._-])/;

function stripExecutableExt(value) {
  return value.replace(/\.(?:exe|app)$/i, '');
}

function classifyCandidate(raw) {
  const low = stripExecutableExt(String(raw || '').trim().toLowerCase());
  if (!low || !low.includes('antigravity')) return '';
  if (REJECT_TOKEN_RE.test(low)) return '';

  if (
    low === 'antigravity ide' ||
    low === 'antigravity-ide' ||
    low === 'antigravity_ide' ||
    low === 'com.google.antigravity.ide' ||
    (low.startsWith('antigravity') && IDE_TOKEN_RE.test(low))
  ) {
    return 'ide';
  }
  if (
    low === 'antigravity' ||
    low === 'antigravity app' ||
    low === 'antigravity-app' ||
    low === 'antigravity_app' ||
    low === 'antigravity desktop' ||
    low === 'antigravity-desktop' ||
    low === 'antigravity_desktop' ||
    low === 'com.google.antigravity' ||
    low === 'com.google.antigravity.app'
  ) {
    return 'app';
  }
  return '';
}

function extractArgv0(cmdline) {
  const raw = String(cmdline || '');
  if (!raw.trim()) return '';
  if (raw.includes('\0')) {
    return raw.split('\0')[0].trim();
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const quote = trimmed[0];
    const end = trimmed.indexOf(quote, 1);
    if (end > 1) return trimmed.slice(1, end);
  }
  // macOS .app paths can contain spaces and hyphens (e.g. "Antigravity IDE.app/Contents/MacOS/Antigravity-IDE").
  const macAppMatch = trimmed.match(/^(.*?\.app\/Contents\/MacOS\/.+?)(?:\s+--|\s+-|$)/i);
  if (macAppMatch) return macAppMatch[1].trim();
  return trimmed.split(/\s+/)[0];
}

function basenameOf(exePath) {
  const parts = String(exePath || '').split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

export function classifyAntigravityProcess(proc) {
  if (!proc || typeof proc !== 'object') return '';
  const name = String(proc.name || '').trim();
  const bundleId = String(proc.bundleId || '').trim();
  const cmdline = String(proc.cmdline || '').trim();

  if (cmdline && SUBPROCESS_FLAG_RE.test(cmdline)) return '';

  // Reject explicit helper/tool process names or bundle IDs before inspecting other fields.
  if (name.toLowerCase().includes('antigravity') && REJECT_TOKEN_RE.test(name)) return '';
  if (bundleId.toLowerCase().includes('antigravity') && REJECT_TOKEN_RE.test(bundleId)) return '';

  const fromName = classifyCandidate(name);
  if (fromName) return fromName;

  const fromBundle = classifyCandidate(bundleId);
  if (fromBundle) return fromBundle;

  if (cmdline) {
    const argv0 = extractArgv0(cmdline);
    if (argv0.toLowerCase().includes('antigravity') && REJECT_TOKEN_RE.test(argv0)) return '';
    const fromBase = classifyCandidate(basenameOf(argv0));
    if (fromBase) return fromBase;
  }

  return '';
}

export function isOwnNeneTitle(title) {
  const low = String(title || '').trim().toLowerCase();
  if (!low) return false;
  if (
    low === 'nene & muka overlay' ||
    low === 'nene & muka dock' ||
    low === 'nene & muka stream'
  ) {
    return true;
  }
  return (
    low.startsWith('nene & muka \u2014') ||
    low.startsWith('nene & muka -') ||
    low.startsWith('nene & muka agent')
  );
}

export function detectLinuxSession(env = process.env) {
  const e = env && typeof env === 'object' ? env : {};
  if (e.HYPRLAND_INSTANCE_SIGNATURE) return 'wayland-hyprland';
  if (e.SWAYSOCK) return 'wayland-sway';
  if (String(e.XDG_SESSION_TYPE || '').trim().toLowerCase() === 'wayland' || Boolean(e.WAYLAND_DISPLAY)) {
    return 'wayland-generic';
  }
  return 'x11';
}

export function formatAccelLabel(accel, platform = process.platform) {
  const raw = String(accel || '');
  if (!raw) return '';
  const isMac = platform === 'darwin';
  return raw
    .split('+')
    .map((part) => {
      const low = part.trim().toLowerCase();
      if (low === 'commandorcontrol' || low === 'cmdorctrl') {
        return isMac ? 'Cmd' : 'Ctrl';
      }
      if (low === 'ctrl' || low === 'control') {
        return isMac ? 'Cmd' : 'Ctrl';
      }
      if (low === 'alt') {
        return isMac ? 'Opt' : 'Alt';
      }
      return part.trim();
    })
    .join('+');
}
