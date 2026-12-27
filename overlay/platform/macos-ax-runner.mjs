import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BIN_PREFIX = 'muka-mac-ax-';
const BIN_NAME_RE = /^muka-mac-ax-[0-9a-f]{8}$/;

const ROLE_MAP = Object.freeze({
  AXTextArea: 'Edit',
  AXTextField: 'Edit',
  AXSearchField: 'Edit',
  AXComboBox: 'ComboBox',
  AXPopUpButton: 'ComboBox',
  AXWebArea: 'Document',
  AXDocument: 'Document',
  AXTabGroup: 'Tab',
  AXTab: 'TabItem',
  AXSplitGroup: 'Pane',
  AXScrollArea: 'Pane',
  AXSheet: 'Pane',
  AXPopover: 'Pane',
  AXLayoutArea: 'Pane',
  AXGroup: 'Group',
  AXSection: 'Group',
  AXBox: 'Group',
  AXRegion: 'Group',
  AXList: 'Group',
  AXOutline: 'Group',
  AXButton: 'Button',
  AXMenuButton: 'Button',
  AXCheckBox: 'Button',
  AXDisclosureTriangle: 'Button',
  AXRadioButton: 'Button',
  AXToolbar: 'ToolBar',
  AXUnknown: 'Custom',
  AXGenericElement: 'Custom',
  AXCustom: 'Custom',
});

export function mapMacAxRole(axRole, subrole = '') {
  const role = String(axRole || '').trim();
  const sub = String(subrole || '').trim();
  if (!role) return '';
  // Chromium exposes ARIA role="tab" on macOS as AXRadioButton + AXTabButton subrole.
  if (sub === 'AXTabButton') return 'TabItem';
  return ROLE_MAP[role] || '';
}

function pruneStaleBinaries(binDir, keepName) {
  try {
    const entries = fs.readdirSync(binDir);
    for (const name of entries) {
      if (!BIN_NAME_RE.test(name) || name === keepName) continue;
      try {
        fs.unlinkSync(path.join(binDir, name));
      } catch {
        // Ignore busy binaries held open by another running instance.
      }
    }
  } catch {
    // ignore
  }
}

export function resolveMacAxBinary({
  scriptPath,
  dataDir,
  platform = process.platform,
  execFileSyncFn = execFileSync,
  existsSync = fs.existsSync,
} = {}) {
  if (!scriptPath || !dataDir) return null;

  let src;
  try {
    src = fs.readFileSync(scriptPath);
  } catch {
    return null;
  }

  const hash8 = crypto.createHash('sha256').update(src).digest('hex').slice(0, 8);
  const binDir = path.join(dataDir, 'bin');
  const binName = `${BIN_PREFIX}${hash8}`;
  const binPath = path.join(binDir, binName);

  if (existsSync(binPath)) {
    return { binPath };
  }

  // On macOS, /usr/bin/swiftc is a shim that pops up a GUI install prompt if CLT are missing.
  if (platform === 'darwin') {
    try {
      execFileSyncFn('xcode-select', ['-p'], { stdio: 'ignore', timeout: 2000 });
    } catch {
      return null;
    }
  }

  try {
    fs.mkdirSync(binDir, { recursive: true });
  } catch {
    return null;
  }

  const tmpPath = `${binPath}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    execFileSyncFn(
      'swiftc',
      ['-O', '-framework', 'AppKit', '-framework', 'ApplicationServices', scriptPath, '-o', tmpPath],
      { stdio: 'ignore', timeout: 60_000 }
    );
    if (!existsSync(tmpPath)) {
      return null;
    }
    fs.renameSync(tmpPath, binPath);
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    return null;
  }

  if (!existsSync(binPath)) {
    return null;
  }

  pruneStaleBinaries(binDir, binName);
  return { binPath };
}
