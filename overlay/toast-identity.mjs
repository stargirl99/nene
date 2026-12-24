import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const APP_USER_MODEL_ID = 'dev.muka-pet.overlay';
export const APP_DISPLAY_NAME = 'Nene & Muka';
export const APP_ICON_BG = 'FF161513';
export const ICON_FILENAME = 'nene-icon.png';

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
  aumid = APP_USER_MODEL_ID,
  displayName = APP_DISPLAY_NAME,
  platform = process.platform,
  runReg = defaultRunReg,
} = {}) {
  let iconPath = '';
  if (dataDir && typeof dataDir === 'string') {
    const candidate = path.join(dataDir, ICON_FILENAME);
    if (iconPng && (Buffer.isBuffer(iconPng) || iconPng instanceof Uint8Array) && iconPng.length > 0) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(candidate, iconPng);
        iconPath = candidate;
      } catch {
        // ignore icon write error
      }
    } else if (fs.existsSync(candidate)) {
      iconPath = candidate;
    }
  }

  if (platform !== 'win32') {
    return { registered: false, iconPath };
  }

  const cmds = buildToastRegCommands({ aumid, displayName, iconPath });
  for (const args of cmds) {
    try {
      runReg(args);
    } catch {
      // fail open
    }
  }
  return { registered: true, iconPath };
}

