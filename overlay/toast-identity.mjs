import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const APP_USER_MODEL_ID = 'dev.muka-pet.overlay';
export const APP_DISPLAY_NAME = 'Nene & Muka';
export const APP_ICON_BG = 'FF161513';
export const ICON_FILENAME = 'nene-icon.png';

const HASHED_ICON_RE = /^nene-toast-[a-z0-9_-]+\.png$/i;
const registeredState = new Map();

function xmlEscape(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildToastXml({ title = APP_DISPLAY_NAME, body = '', iconPath = '' } = {}) {
  if (!iconPath || typeof iconPath !== 'string') return '';
  const cleanPath = iconPath.replace(/\\/g, '/');
  const fileUri = cleanPath.startsWith('file://') ? cleanPath : `file:///${cleanPath.replace(/^\/+/, '')}`;
  return [
    '<toast>',
    '  <visual>',
    '    <binding template="ToastGeneric">',
    `      <text>${xmlEscape(title)}</text>`,
    `      <text>${xmlEscape(body)}</text>`,
    `      <image placement="appLogoOverride" hint-crop="circle" src="${xmlEscape(fileUri)}"/>`,
    '    </binding>',
    '  </visual>',
    '</toast>',
  ].join('\n');
}

export function buildToastRegCommands({
  aumid = APP_USER_MODEL_ID,
  displayName = APP_DISPLAY_NAME,
  iconPath = '',
  iconBg = APP_ICON_BG,
} = {}) {
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${aumid}`;
  const cmds = [
    ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', displayName, '/f'],
    ['add', key, '/v', 'IconBackgroundColor', '/t', 'REG_SZ', '/d', iconBg, '/f'],
  ];
  if (iconPath) {
    cmds.push(['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', iconPath, '/f']);
  }
  return cmds;
}

export function pruneOldToastIcons(dataDir, keepFilename = '') {
  if (!dataDir || typeof dataDir !== 'string') return 0;
  let removed = 0;
  try {
    for (const ent of fs.readdirSync(dataDir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      if (!HASHED_ICON_RE.test(ent.name)) continue;
      if (keepFilename && ent.name === keepFilename) continue;
      try {
        fs.unlinkSync(path.join(dataDir, ent.name));
        removed++;
      } catch {
        // file may still be held briefly by Windows Action Center
      }
    }
  } catch {
    // ignore missing dir
  }
  return removed;
}

function defaultRunReg(args) {
  try {
    const child = execFile('reg.exe', args, { windowsHide: true }, () => {});
    child.unref?.();
  } catch {
    // fail open on restricted environments
  }
}

export function registerToastIdentity({
  dataDir,
  iconPng = null,
  iconHash = '',
  aumid = APP_USER_MODEL_ID,
  displayName = APP_DISPLAY_NAME,
  platform = process.platform,
  runReg = defaultRunReg,
  force = false,
} = {}) {
  const safeHash =
    typeof iconHash === 'string' ? iconHash.replace(/[^a-z0-9_-]/gi, '').slice(0, 24) : '';
  const filename = safeHash ? `nene-toast-${safeHash}.png` : ICON_FILENAME;

  let iconPath = '';
  if (dataDir && typeof dataDir === 'string') {
    const candidate = path.join(dataDir, filename);
    if (iconPng && (Buffer.isBuffer(iconPng) || iconPng instanceof Uint8Array) && iconPng.length > 0) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        if (!fs.existsSync(candidate) || !safeHash) {
          fs.writeFileSync(candidate, iconPng);
        }
        iconPath = candidate;
        if (safeHash) {
          pruneOldToastIcons(dataDir, filename);
        }
      } catch {
        // ignore icon write error
      }
    } else if (fs.existsSync(candidate)) {
      iconPath = candidate;
    } else if (safeHash) {
      const fallback = path.join(dataDir, ICON_FILENAME);
      if (fs.existsSync(fallback)) iconPath = fallback;
    }
  }

  if (platform !== 'win32') {
    return { registered: false, iconPath };
  }

  const isDefaultRunner = runReg === defaultRunReg;
  const prev = isDefaultRunner ? registeredState.get(aumid) : null;
  if (!force && prev && prev.displayName === displayName && prev.iconPath === iconPath) {
    return { registered: true, iconPath, skipped: true };
  }

  const cmds =
    !force && prev && prev.displayName === displayName && iconPath
      ? [['add', `HKCU\\Software\\Classes\\AppUserModelId\\${aumid}`, '/v', 'IconUri', '/t', 'REG_SZ', '/d', iconPath, '/f']]
      : buildToastRegCommands({ aumid, displayName, iconPath });

  for (const args of cmds) {
    try {
      runReg(args);
    } catch {
      // fail open
    }
  }
  if (isDefaultRunner) {
    registeredState.set(aumid, { displayName, iconPath });
  }
  return { registered: true, iconPath };
}
