import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import { mapMacAxRole, resolveMacAxBinary } from '../overlay/platform/macos-ax-runner.mjs';
import {
  focusWaylandWindow,
  parseHyprlandState,
  parseSwayTree,
  pollGenericWayland,
} from '../overlay/platform/linux-wayland-tracker.mjs';
import { classifyUia } from '../overlay/uia-classify.mjs';

test('mapMacAxRole normalizes macOS AX roles so DEFAULT_UIA_RULES classify IDE & App regions', () => {
  assert.equal(mapMacAxRole('AXTextArea'), 'Edit');
  assert.equal(mapMacAxRole('AXTextField'), 'Edit');
  assert.equal(mapMacAxRole('AXSearchField'), 'Edit');
  assert.equal(mapMacAxRole('AXComboBox'), 'ComboBox');
  assert.equal(mapMacAxRole('AXPopUpButton'), 'ComboBox');
  assert.equal(mapMacAxRole('AXWebArea'), 'Document');
  assert.equal(mapMacAxRole('AXDocument'), 'Document');
  assert.equal(mapMacAxRole('AXTabGroup'), 'Tab');
  assert.equal(mapMacAxRole('AXRadioButton', 'AXTabButton'), 'TabItem');
  assert.equal(mapMacAxRole('AXTab'), 'TabItem');
  assert.equal(mapMacAxRole('AXButton'), 'Button');
  assert.equal(mapMacAxRole('AXRadioButton'), 'Button');
  assert.equal(mapMacAxRole('AXGroup'), 'Group');
  assert.equal(mapMacAxRole('AXSplitGroup'), 'Pane');
  assert.equal(mapMacAxRole('AXScrollArea'), 'Pane');
  assert.equal(mapMacAxRole('AXToolbar'), 'ToolBar');
  assert.equal(mapMacAxRole('AXUnknown'), 'Custom');
  assert.equal(mapMacAxRole('AXStaticText'), '');
  assert.equal(mapMacAxRole(''), '');

  const win = { x: 0, y: 0, width: 1400, height: 900 };
  const ideEls = [
    { role: mapMacAxRole('AXTabGroup'), name: '', aid: '', cls: 'tabs-container', rect: [240, 32, 700, 36] },
    { role: mapMacAxRole('AXRadioButton', 'AXTabButton'), name: 'main.mjs', aid: '', cls: 'tab active', rect: [250, 34, 140, 32] },
    { role: mapMacAxRole('AXWebArea'), name: 'Agent', aid: 'active-frame', cls: '', rect: [950, 40, 440, 840] },
    { role: mapMacAxRole('AXTextArea'), name: 'Ask anything', aid: '', cls: '', rect: [970, 760, 400, 70] },
    { role: mapMacAxRole('AXSplitGroup'), name: 'Terminal', aid: 'workbench.parts.panel', cls: '', rect: [240, 620, 700, 260] },
    { role: mapMacAxRole('AXButton'), name: 'Accept', aid: '', cls: '', rect: [1200, 680, 80, 28] },
  ];
  const ideLayout = classifyUia(ideEls, win, undefined, 1, { targetKind: 'ide' });
  assert.ok(ideLayout.sidePane);
  assert.ok(ideLayout.chatInput);
  assert.ok(ideLayout.terminal);
  assert.equal(ideLayout.editorTabs.length, 1);
  assert.equal(ideLayout.editorTabs[0].label, 'main.mjs');
  assert.equal(ideLayout.approval, true);

  const appEls = [
    { role: mapMacAxRole('AXTextArea'), name: 'Message Antigravity', aid: '', cls: '', rect: [300, 780, 800, 64] },
    { role: mapMacAxRole('AXButton'), name: 'Approve', aid: '', cls: '', rect: [600, 520, 96, 32] },
  ];
  const appLayout = classifyUia(appEls, win, undefined, 1, { targetKind: 'app' });
  assert.ok(appLayout.chatInput);
  assert.equal(appLayout.approval, true);
});

test('resolveMacAxBinary caches compiled binary by script hash, prunes stale hashes, and fails open without swiftc', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-mac-ax-'));
  try {
    const script = path.join(dir, 'macos-ax-helper.swift');
    fs.writeFileSync(script, 'print("v1")\n', 'utf8');

    // Missing script or dataDir fails open cleanly.
    assert.equal(resolveMacAxBinary({ scriptPath: path.join(dir, 'missing.swift'), dataDir: dir }), null);
    assert.equal(resolveMacAxBinary({ scriptPath: script, dataDir: '' }), null);

    // Missing swiftc fails open without throwing.
    const missing = resolveMacAxBinary({
      scriptPath: script,
      dataDir: dir,
      execFileSyncFn: () => {
        const err = new Error('ENOENT');
        err.code = 'ENOENT';
        throw err;
      },
    });
    assert.equal(missing, null);

    // Compiles once with expected swiftc flags and reuses cached binary on second call.
    const calls = [];
    const fakeCompile = (cmd, args) => {
      if (cmd === 'xcode-select') return '';
      calls.push({ cmd, args: [...args] });
      const outIdx = args.indexOf('-o');
      fs.writeFileSync(args[outIdx + 1], 'binary', 'utf8');
    };
    const r1 = resolveMacAxBinary({ scriptPath: script, dataDir: dir, execFileSyncFn: fakeCompile });
    const r2 = resolveMacAxBinary({ scriptPath: script, dataDir: dir, execFileSyncFn: fakeCompile });
    assert.ok(r1?.binPath);
    assert.equal(r1.binPath, r2?.binPath);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'swiftc');
    assert.ok(calls[0].args.includes('-O'));
    assert.ok(calls[0].args.includes('AppKit'));
    assert.ok(calls[0].args.includes('ApplicationServices'));
    assert.match(path.basename(r1.binPath), /^muka-mac-ax-[0-9a-f]{8}$/);

    // Unrelated files and in-flight .tmp-* files are preserved while stale hashes are pruned on rebuild.
    const binDir = path.join(dir, 'bin');
    const unrelated = path.join(binDir, 'keep-me');
    const inFlightTmp = path.join(binDir, 'muka-mac-ax-deadbeef.tmp-999-123');
    fs.writeFileSync(unrelated, 'keep', 'utf8');
    fs.writeFileSync(inFlightTmp, 'partial', 'utf8');

    fs.writeFileSync(script, 'print("v2")\n', 'utf8');
    const r3 = resolveMacAxBinary({ scriptPath: script, dataDir: dir, execFileSyncFn: fakeCompile });
    assert.ok(r3?.binPath);
    assert.notEqual(r3.binPath, r1.binPath);
    assert.equal(calls.length, 2);
    assert.match(calls[1].args[calls[1].args.indexOf('-o') + 1], /\.tmp-/);
    assert.equal(fs.existsSync(r3.binPath), true);
    assert.equal(fs.existsSync(r1.binPath), false);
    assert.equal(fs.existsSync(unrelated), true);
    assert.equal(fs.existsSync(inFlightTmp), true);

    // Failed swiftc that writes partial output must leave neither binPath nor .tmp-* behind.
    fs.writeFileSync(script, 'print("v3-broken")\n', 'utf8');
    let writtenTmp = '';
    const failingPartialCompile = (cmd, args) => {
      if (cmd === 'xcode-select') return '';
      writtenTmp = args[args.indexOf('-o') + 1];
      fs.writeFileSync(writtenTmp, 'corrupt-partial', 'utf8');
      throw new Error('compile failed');
    };
    const r4 = resolveMacAxBinary({
      scriptPath: script,
      dataDir: dir,
      execFileSyncFn: failingPartialCompile,
    });
    assert.equal(r4, null);
    assert.ok(writtenTmp);
    assert.equal(fs.existsSync(writtenTmp), false);
    const remaining = fs.readdirSync(binDir);
    assert.equal(remaining.filter((f) => f === path.basename(writtenTmp)).length, 0);
    // Only the v2 binary + our unrelated/inFlightTmp fixtures remain (no v3 binary).
    assert.equal(
      remaining.filter((f) => /^muka-mac-ax-[0-9a-f]{8}$/.test(f)).length,
      1
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveMacAxBinary gates swiftc behind xcode-select -p on darwin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-mac-clt-'));
  try {
    const script = path.join(dir, 'macos-ax-helper.swift');
    fs.writeFileSync(script, 'print("clt-check")\n', 'utf8');

    // When xcode-select -p fails on darwin, swiftc must never be invoked.
    const cmdsWithoutClt = [];
    const noClt = resolveMacAxBinary({
      scriptPath: script,
      dataDir: dir,
      platform: 'darwin',
      execFileSyncFn: (cmd, args) => {
        cmdsWithoutClt.push({ cmd, args: [...args] });
        if (cmd === 'xcode-select') {
          const err = new Error('xcode-select: error: unable to get active developer directory');
          err.status = 2;
          throw err;
        }
        throw new Error('swiftc must not be called when CLT is absent');
      },
    });
    assert.equal(noClt, null);
    assert.deepEqual(cmdsWithoutClt, [{ cmd: 'xcode-select', args: ['-p'] }]);

    // When xcode-select -p succeeds on darwin, swiftc runs after it and produces the binary.
    const cmdsWithClt = [];
    const withClt = resolveMacAxBinary({
      scriptPath: script,
      dataDir: dir,
      platform: 'darwin',
      execFileSyncFn: (cmd, args) => {
        cmdsWithClt.push({ cmd, args: [...args] });
        if (cmd === 'xcode-select') return '/Library/Developer/CommandLineTools\n';
        const outIdx = args.indexOf('-o');
        fs.writeFileSync(args[outIdx + 1], 'binary', 'utf8');
      },
    });
    assert.ok(withClt?.binPath);
    assert.equal(cmdsWithClt.length, 2);
    assert.deepEqual(cmdsWithClt[0], { cmd: 'xcode-select', args: ['-p'] });
    assert.equal(cmdsWithClt[1].cmd, 'swiftc');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('macos-window-helper.js has valid syntax and satisfies NDJSON, permission, and shell-toast contracts', () => {
  const src = fs.readFileSync(path.resolve('overlay/platform/macos-window-helper.js'), 'utf8');
  assert.doesNotThrow(() => new Function(src));
  assert.match(src, /ObjC\.import\(['"]AppKit['"]\)/);
  assert.match(src, /ObjC\.import\(['"]CoreGraphics['"]\)/);
  assert.match(src, /ObjC\.import\(['"]CoreFoundation['"]\)/);
  assert.match(src, /ObjC\.import\(['"]ApplicationServices['"]\)/);
  assert.match(src, /ObjC\.import\(['"]Foundation['"]\)/);
  assert.doesNotMatch(src, /ObjC\.import\(['"]fcntl['"]\)/);
  assert.doesNotMatch(src, /ObjC\.bindFunction\(['"]fcntl['"]/);
  assert.match(src, /ObjC\.bindFunction\(['"]poll['"]/);
  assert.match(src, /ObjC\.bindFunction\(['"]read['"]/);
  assert.match(src, /ObjC\.bindFunction\(['"]getppid['"]/);
  assert.match(src, /CFRelease/);
  assert.match(src, /\.isHidden\b/);
  assert.match(src, /CGWindowListCopyWindowInfo/);
  assert.match(src, /coordSpace['"]?\s*:\s*['"]dip['"]/);
  assert.match(src, /com\.apple\.notificationcenterui/i);
  assert.match(src, /shell-toast/);
  assert.match(src, /com\.apple\.Spotlight/);
  assert.match(src, /com\.apple\.controlcenter/);
  assert.match(src, /shell-other/);
  assert.match(src, /AXIsProcessTrusted/);
  assert.match(src, /MUKA_SELF_PID/);
  assert.match(src, /focusResult/);
});

test('macos-ax-helper.swift satisfies AX trust gate, role mapping, bounds, hwnd fallback, and stdin command contracts', () => {
  const src = fs.readFileSync(path.resolve('overlay/platform/macos-ax-helper.swift'), 'utf8');
  assert.match(src, /AXIsProcessTrusted\(\)/);
  assert.match(src, /AXUIElementCopyAttributeValue/);
  assert.match(src, /coordSpace.*dip/);
  assert.match(src, /AXTextArea/);
  assert.match(src, /AXWebArea/);
  assert.match(src, /AXTabButton/);
  assert.match(src, /maxDepth.*24|24/);
  assert.match(src, /maxNodes.*1400|1400/);
  assert.match(src, /1_000_000/);
  assert.match(src, /"pause"/);
  assert.match(src, /"resume"/);
  assert.match(src, /"busy"/);
  assert.match(src, /"idle"/);
  assert.match(src, /"scan"/);
  assert.match(src, /"quit"/);
  const findWinMatch = src.match(/private func findWindowId[\s\S]*?return bestId\s*\}/);
  assert.ok(findWinMatch, 'findWindowId function must exist');
  assert.match(findWinMatch[0], /return 0\b/);
  assert.match(findWinMatch[0], /var bestId = 0\b/);
  assert.doesNotMatch(findWinMatch[0], /Int\(pid\)/);
});

test('macos-window-helper.js runtime handles empty titles, shell-toast, minimized apps, focus, and quit', () => {
  const src = fs.readFileSync(path.resolve('overlay/platform/macos-window-helper.js'), 'utf8');

  const emitted = [];
  const activated = [];
  const stdinChunks = [];
  let unhideCount = 0;
  let cgCopyCount = 0;
  let cfReleaseCount = 0;
  let tick = 0;

  const ideApp = {
    processIdentifier: 2001,
    localizedName: 'Antigravity IDE',
    bundleIdentifier: 'com.google.antigravity.ide',
    isHidden: false,
    activationPolicy: 0,
    unhide() {
      unhideCount++;
      this.isHidden = false;
    },
    activateWithOptions(opts) {
      activated.push({ pid: 2001, opts });
      return true;
    },
  };
  const helperApp = {
    processIdentifier: 2002,
    localizedName: 'Antigravity Helper (Renderer)',
    bundleIdentifier: 'com.google.antigravity.helper',
    isHidden: false,
    activationPolicy: 2,
  };
  const toastApp = {
    processIdentifier: 3001,
    localizedName: 'NotificationCenter',
    bundleIdentifier: 'com.apple.notificationcenterui',
    isHidden: false,
    activationPolicy: 1,
  };
  const spotlightApp = {
    processIdentifier: 3002,
    localizedName: 'Spotlight',
    bundleIdentifier: 'com.apple.Spotlight',
    isHidden: false,
    activationPolicy: 1,
  };
  const selfApp = {
    processIdentifier: 9999,
    localizedName: 'Electron',
    bundleIdentifier: 'com.github.Electron',
    isHidden: false,
    activationPolicy: 1,
  };

  let runningApps = [ideApp, helperApp, selfApp];
  let frontApp = ideApp;
  let onScreenWins = [
    // Empty kCGWindowName simulates missing Screen Recording permission.
    {
      kCGWindowNumber: 410,
      kCGWindowOwnerPID: 2001,
      kCGWindowLayer: 0,
      kCGWindowName: '',
      kCGWindowAlpha: 1,
      kCGWindowBounds: { X: 120, Y: 60, Width: 1280, Height: 820 },
    },
    // Helper process window must be ignored.
    {
      kCGWindowNumber: 411,
      kCGWindowOwnerPID: 2002,
      kCGWindowLayer: 0,
      kCGWindowName: 'Helper',
      kCGWindowAlpha: 1,
      kCGWindowBounds: { X: 0, Y: 0, Width: 800, Height: 600 },
    },
    // Own Nene overlay window must be ignored even if owned by same app.
    {
      kCGWindowNumber: 412,
      kCGWindowOwnerPID: 2001,
      kCGWindowLayer: 0,
      kCGWindowName: 'Nene & Muka Overlay',
      kCGWindowAlpha: 1,
      kCGWindowBounds: { X: 120, Y: 60, Width: 1280, Height: 820 },
    },
  ];
  let allWins = [...onScreenWins];
  let axTrusted = false;

  const ObjC = {
    import() {},
    bindFunction() {},
    unwrap(v) {
      return v;
    },
    castRefToObject(v) {
      return v;
    },
    deepUnwrap(v) {
      return v;
    },
  };

  function wrapMockData(backing) {
    return {
      _buf: backing,
      mutableBytes: backing,
      setData(other) {
        other._buf.copy(backing, 0);
      },
      subdataWithRange(range) {
        return wrapMockData(backing.subarray(range.loc, range.loc + range.len));
      },
      base64EncodedStringWithOptions() {
        return backing.toString('base64');
      },
    };
  }

  let pollCalls = 0;
  let readCalls = 0;

  const $ = {
    NSUTF8StringEncoding: 4,
    NSAutoreleasePool: {
      alloc: {
        init: {
          drain() {},
        },
      },
    },
    NSProcessInfo: {
      processInfo: {
        environment: {
          objectForKey(k) {
            return k === 'MUKA_SELF_PID' ? '9999' : null;
          },
        },
      },
    },
    NSFileHandle: {
      fileHandleWithStandardOutput: {
        writeData(data) {
          for (const line of String(data).split('\n')) {
            if (line.trim()) emitted.push(JSON.parse(line));
          }
        },
      },
    },
    NSString: {
      stringWithUTF8String(s) {
        return {
          dataUsingEncoding() {
            return s;
          },
        };
      },
      alloc: {
        initWithDataEncoding(data) {
          return Buffer.from(data._buf || data).toString('utf8');
        },
      },
    },
    NSData: {
      alloc: {
        initWithBase64EncodedStringOptions(b64) {
          return wrapMockData(Buffer.from(String(b64), 'base64'));
        },
      },
    },
    NSMakeRange(loc, len) {
      return { loc, len };
    },
    NSMutableData: {
      dataWithLength(len) {
        return wrapMockData(Buffer.alloc(len));
      },
      dataWithData(other) {
        return wrapMockData(Buffer.from(other._buf));
      },
    },
    NSWorkspace: {
      sharedWorkspace: {
        get runningApplications() {
          return {
            count: runningApps.length,
            objectAtIndex(i) {
              return runningApps[i];
            },
          };
        },
        get frontmostApplication() {
          return frontApp;
        },
      },
    },
    NSRunningApplication: {
      runningApplicationWithProcessIdentifier(pid) {
        return runningApps.find((a) => a.processIdentifier === pid) || null;
      },
    },
    NSThread: {
      sleepForTimeInterval() {
        tick++;
        if (tick === 1) {
          // NotificationCenter banner takes foreground -> shell-toast keeps focused=true.
          frontApp = toastApp;
        } else if (tick === 3) {
          // Spotlight takes foreground -> shell-other sets focused=false.
          frontApp = spotlightApp;
        } else if (tick === 5) {
          // Self overlay takes foreground -> selfFocused=true, fgKind=self.
          frontApp = selfApp;
        } else if (tick === 7) {
          // Minimize/hide Antigravity IDE: 0 visible layer-0 windows, offscreen window in OptionAll.
          ideApp.isHidden = true;
          onScreenWins = [];
          allWins = [
            {
              kCGWindowNumber: 410,
              kCGWindowOwnerPID: 2001,
              kCGWindowLayer: 0,
              kCGWindowName: '',
              kCGWindowAlpha: 1,
              kCGWindowBounds: { X: 120, Y: 60, Width: 1280, Height: 820 },
            },
          ];
          axTrusted = true;
        } else if (tick === 9) {
          stdinChunks.push('focus 410\n');
        } else if (tick === 11) {
          stdinChunks.push('quit\n');
        } else if (tick > 40) {
          throw new Error('macos-window-helper loop did not exit');
        } else if (tick > 20) {
          stdinChunks.push('quit\n');
        }
      },
    },
    poll(pollfdBuf, nfds, timeout) {
      pollCalls++;
      assert.equal(nfds, 1);
      assert.equal(timeout, 0);
      assert.equal(pollfdBuf.readInt32LE(0), 0);
      assert.equal(pollfdBuf.readInt16LE(4), 1);
      if (stdinChunks.length === 0) {
        pollfdBuf.writeInt16LE(0, 6);
        return 0;
      }
      pollfdBuf.writeInt16LE(0x0001, 6);
      return 1;
    },
    getppid() {
      return 5555;
    },
    read(_fd, buf) {
      readCalls++;
      if (stdinChunks.length === 0) return 0;
      const chunk = stdinChunks.shift();
      const bytes = Buffer.from(chunk, 'utf8');
      bytes.copy(buf, 0);
      return bytes.length;
    },
    AXIsProcessTrusted() {
      return axTrusted;
    },
    CGWindowListCopyWindowInfo(opts) {
      cgCopyCount++;
      return opts & 1 ? onScreenWins : allWins;
    },
    CFRelease() {
      cfReleaseCount++;
    },
  };

  vm.runInNewContext(src, { ObjC, $, Date, Math, Number, String, Boolean, JSON, Array, parseInt, isFinite });

  // poll() must gate read() so read() is only invoked for actual ready chunks.
  assert.ok(pollCalls > readCalls);
  assert.equal(readCalls, 2);

  const snapshots = emitted.filter((e) => !('focusResult' in e));
  const focusResults = emitted.filter((e) => 'focusResult' in e);

  // Initial snapshot: found with empty title, coordSpace=dip, accessibility=false.
  assert.equal(snapshots[0].found, true);
  assert.equal(snapshots[0].hwnd, 410);
  assert.equal(snapshots[0].kind, 'ide');
  assert.equal(snapshots[0].title, '');
  assert.equal(snapshots[0].coordSpace, 'dip');
  assert.deepEqual(snapshots[0].permissions, { accessibility: false });
  assert.equal(snapshots[0].focused, true);
  assert.equal(snapshots[0].fgKind, 'target');
  assert.equal(snapshots[0].windows.length, 1);

  // NotificationCenter -> shell-toast preserves focused=true.
  const toastSnap = snapshots.find((s) => s.fgKind === 'shell-toast');
  assert.ok(toastSnap);
  assert.equal(toastSnap.focused, true);

  // Spotlight -> shell-other drops focus.
  const spotSnap = snapshots.find((s) => s.fgKind === 'shell-other');
  assert.ok(spotSnap);
  assert.equal(spotSnap.focused, false);

  // Self overlay -> selfFocused=true, fgKind=self.
  const selfSnap = snapshots.find((s) => s.fgKind === 'self');
  assert.ok(selfSnap);
  assert.equal(selfSnap.selfFocused, true);

  // Minimized Antigravity app detected via OptionAll when 0 on-screen windows remain.
  const minSnap = snapshots.find((s) => s.minimized === true);
  assert.ok(minSnap);
  assert.equal(minSnap.found, true);
  assert.equal(minSnap.hwnd, 410);

  // focus 410 unhid and activated PID 2001 and emitted focusResult=true.
  assert.equal(focusResults.length, 1);
  assert.deepEqual(focusResults[0], { focusResult: true, hwnd: 410 });
  assert.equal(activated.length, 1);
  assert.equal(activated[0].pid, 2001);
  assert.equal(unhideCount, 1);

  // Every CGWindowListCopyWindowInfo result must be balanced with CFRelease.
  assert.ok(cgCopyCount > 0);
  assert.equal(cfReleaseCount, cgCopyCount);
});

test('macos-window-helper.js exits cleanly on poll EOF/POLLHUP and on parent death when poll is unavailable', () => {
  const src = fs.readFileSync(path.resolve('overlay/platform/macos-window-helper.js'), 'utf8');

  function wrapMockData(backing) {
    return {
      _buf: backing,
      mutableBytes: backing,
      setData(other) {
        other._buf.copy(backing, 0);
      },
      subdataWithRange(range) {
        return wrapMockData(backing.subarray(range.loc, range.loc + range.len));
      },
      base64EncodedStringWithOptions() {
        return backing.toString('base64');
      },
    };
  }

  function runWith({ pollFn, readFn, getppidFn }) {
    const emitted = [];
    let sleeps = 0;
    const ObjC = {
      import() {},
      bindFunction() {},
      unwrap: (v) => v,
      castRefToObject: (v) => v,
      deepUnwrap: (v) => v,
    };
    const $ = {
      NSUTF8StringEncoding: 4,
      NSAutoreleasePool: { alloc: { init: { drain() {} } } },
      NSProcessInfo: { processInfo: { environment: { objectForKey: () => null } } },
      NSFileHandle: {
        fileHandleWithStandardOutput: {
          writeData(d) {
            for (const line of String(d).split('\n')) {
              if (line.trim()) emitted.push(JSON.parse(line));
            }
          },
        },
      },
      NSString: {
        stringWithUTF8String: (s) => ({ dataUsingEncoding: () => s }),
        alloc: { initWithDataEncoding: (data) => Buffer.from(data._buf || data).toString('utf8') },
      },
      NSData: {
        alloc: {
          initWithBase64EncodedStringOptions: (b64) => wrapMockData(Buffer.from(String(b64), 'base64')),
        },
      },
      NSMakeRange: (loc, len) => ({ loc, len }),
      NSMutableData: {
        dataWithLength: (len) => wrapMockData(Buffer.alloc(len)),
        dataWithData: (other) => wrapMockData(Buffer.from(other._buf)),
      },
      NSWorkspace: {
        sharedWorkspace: {
          runningApplications: { count: 0, objectAtIndex: () => null },
          frontmostApplication: null,
        },
      },
      NSThread: {
        sleepForTimeInterval() {
          sleeps++;
          if (sleeps > 20) throw new Error('did not exit');
        },
      },
      ...(pollFn ? { poll: pollFn } : {}),
      read: readFn,
      getppid: getppidFn,
      AXIsProcessTrusted: () => false,
      CGWindowListCopyWindowInfo: () => [],
      CFRelease() {},
    };
    vm.runInNewContext(src, { ObjC, $, Date, Math, Number, String, Boolean, JSON, Array, parseInt, isFinite });
    return { emitted, sleeps };
  }

  // Case 1: poll returns POLLIN then read returns 0 (EOF) -> exits immediately after first poll.
  let pollTicks1 = 0;
  const eofRes = runWith({
    pollFn: (buf) => {
      pollTicks1++;
      if (pollTicks1 === 1) {
        buf.writeInt16LE(0, 6);
        return 0;
      }
      buf.writeInt16LE(0x0001, 6);
      return 1;
    },
    readFn: () => 0,
    getppidFn: () => 5555,
  });
  assert.equal(eofRes.emitted.length, 1);
  assert.equal(eofRes.emitted[0].found, false);
  assert.ok(eofRes.sleeps <= 2);

  // Case 2: poll returns POLLHUP (0x0010) -> reads 0 and exits cleanly.
  let pollTicks2 = 0;
  let readCalledOnHup = 0;
  const hupRes = runWith({
    pollFn: (buf) => {
      pollTicks2++;
      if (pollTicks2 === 1) {
        buf.writeInt16LE(0, 6);
        return 0;
      }
      buf.writeInt16LE(0x0010, 6);
      return 1;
    },
    readFn: () => {
      readCalledOnHup++;
      return 0;
    },
    getppidFn: () => 5555,
  });
  assert.equal(hupRes.emitted.length, 1);
  assert.equal(readCalledOnHup, 1);
  assert.ok(hupRes.sleeps <= 2);

  // Case 3: poll binding unavailable -> never calls read() and exits cleanly via getppid() <= 1.
  let ppidCalls = 0;
  let readCalledWithoutPoll = 0;
  const orphanRes = runWith({
    pollFn: null,
    readFn: () => {
      readCalledWithoutPoll++;
      return 0;
    },
    getppidFn: () => {
      ppidCalls++;
      return ppidCalls >= 2 ? 1 : 5555;
    },
  });
  assert.equal(orphanRes.emitted.length, 1);
  assert.equal(readCalledWithoutPoll, 0);
  assert.ok(orphanRes.sleeps <= 6);
});

test('parseHyprlandState selects focused Antigravity window, handles shell-toast, and ignores own windows', () => {
  const clients = [
    {
      address: '0x55a1b2c3d4e0',
      at: [100, 50],
      size: [1400, 900],
      class: 'antigravity-ide',
      title: 'main.mjs - nene - Antigravity IDE',
      pid: 1001,
      hidden: false,
      mapped: true,
      workspace: { id: 1, name: '1' },
    },
    {
      address: '0x55a1b2c3d4f0',
      at: [200, 100],
      size: [1000, 700],
      class: 'Antigravity',
      title: 'Antigravity',
      pid: 1002,
      hidden: false,
      mapped: true,
      workspace: { id: 1, name: '1' },
    },
    {
      address: '0x55a1b2c3d500',
      at: [0, 0],
      size: [1400, 900],
      class: 'antigravity-ide',
      title: 'Nene & Muka Overlay',
      pid: 9999,
      hidden: false,
      mapped: true,
      workspace: { id: 1, name: '1' },
    },
    {
      address: '0x55a1b2c3d510',
      at: [10, 10],
      size: [800, 600],
      class: 'antigravity-helper',
      title: 'Helper',
      pid: 1003,
      hidden: false,
      mapped: true,
      workspace: { id: 1, name: '1' },
    },
  ];

  // Focused IDE window
  const s1 = parseHyprlandState(
    clients,
    { address: '0x55a1b2c3d4e0', pid: 1001, class: 'antigravity-ide' },
    9999,
    ''
  );
  assert.equal(s1.found, true);
  assert.equal(s1.kind, 'ide');
  assert.equal(s1.focused, true);
  assert.equal(s1.selfFocused, false);
  assert.equal(s1.fgKind, 'target');
  assert.equal(s1.coordSpace, 'dip');
  assert.ok(Number.isSafeInteger(s1.hwnd) && s1.hwnd > 0);
  assert.equal(s1.left, 100);
  assert.equal(s1.top, 50);
  assert.equal(s1.width, 1400);
  assert.equal(s1.height, 900);
  assert.equal(s1.windows.length, 2);

  // Another app focused -> focused=false, prefers preferredWs match
  const s2 = parseHyprlandState(
    clients,
    { address: '0x99999999', pid: 5000, class: 'firefox' },
    9999,
    'nene'
  );
  assert.equal(s2.found, true);
  assert.equal(s2.kind, 'ide');
  assert.equal(s2.focused, false);
  assert.equal(s2.fgKind, 'other-app');

  // Notification daemon focused -> shell-toast preserves focused=true
  const s3 = parseHyprlandState(
    clients,
    { address: '0x88888888', pid: 6000, class: 'dunst' },
    9999,
    'nene'
  );
  assert.equal(s3.found, true);
  assert.equal(s3.fgKind, 'shell-toast');
  assert.equal(s3.focused, true);

  // Self overlay focused
  const s4 = parseHyprlandState(
    clients,
    { address: '0x55a1b2c3d500', pid: 9999, class: 'electron' },
    9999,
    ''
  );
  assert.equal(s4.found, true);
  assert.equal(s4.selfFocused, true);
  assert.equal(s4.fgKind, 'self');

  // No Antigravity clients
  const s5 = parseHyprlandState([], {}, 9999, '');
  assert.equal(s5.found, false);
  assert.deepEqual(s5.windows, []);
});

test('parseSwayTree walks nested nodes and floating_nodes and distinguishes IDE vs App', () => {
  const tree = {
    id: 1,
    type: 'root',
    nodes: [
      {
        id: 2,
        type: 'output',
        nodes: [
          {
            id: 3,
            type: 'workspace',
            name: '1',
            nodes: [
              {
                id: 101,
                type: 'con',
                pid: 2001,
                app_id: 'antigravity-ide',
                name: 'index.ts - core - Antigravity IDE',
                focused: false,
                visible: true,
                rect: { x: 0, y: 24, width: 1280, height: 760 },
                nodes: [],
                floating_nodes: [],
              },
              {
                id: 102,
                type: 'con',
                pid: 9999,
                app_id: 'electron',
                name: 'Nene & Muka Overlay',
                focused: false,
                visible: true,
                rect: { x: 0, y: 24, width: 1280, height: 760 },
                nodes: [],
                floating_nodes: [],
              },
            ],
            floating_nodes: [
              {
                id: 103,
                type: 'floating_con',
                pid: 2002,
                window_properties: { class: 'Antigravity', instance: 'antigravity' },
                name: 'Antigravity',
                focused: true,
                visible: true,
                rect: { x: 300, y: 120, width: 960, height: 680 },
                nodes: [],
                floating_nodes: [],
              },
            ],
          },
        ],
        floating_nodes: [],
      },
    ],
    floating_nodes: [],
  };

  const s1 = parseSwayTree(tree, 9999, '');
  assert.equal(s1.found, true);
  assert.equal(s1.hwnd, 103);
  assert.equal(s1.kind, 'app');
  assert.equal(s1.focused, true);
  assert.equal(s1.fgKind, 'target');
  assert.equal(s1.coordSpace, 'dip');
  assert.equal(s1.left, 300);
  assert.equal(s1.top, 120);
  assert.equal(s1.width, 960);
  assert.equal(s1.height, 680);
  assert.equal(s1.windows.length, 2);

  // Switch focus away to self overlay, prefer workspace "core"
  tree.nodes[0].nodes[0].floating_nodes[0].focused = false;
  tree.nodes[0].nodes[0].nodes[1].focused = true;
  const s2 = parseSwayTree(tree, 9999, 'core');
  assert.equal(s2.found, true);
  assert.equal(s2.hwnd, 101);
  assert.equal(s2.kind, 'ide');
  assert.equal(s2.selfFocused, true);
  assert.equal(s2.fgKind, 'self');
  assert.equal(s2.focused, false);

  const empty = parseSwayTree({ id: 1, nodes: [], floating_nodes: [] }, 9999, '');
  assert.equal(empty.found, false);
  assert.deepEqual(empty.windows, []);
});

test('pollGenericWayland emits waylandFallback while Antigravity runs and found:false when stopped', () => {
  // Review Focus #4: GNOME/KDE Wayland must keep Nene alive while Antigravity process exists.
  const alive = pollGenericWayland({
    selfPid: 9999,
    scanProcs: () => [
      { pid: 9999, name: 'electron', cmdline: '/usr/bin/electron overlay/main.mjs' },
      { pid: 3001, name: 'antigravity-ide', cmdline: '/opt/antigravity/antigravity-ide --type=renderer' },
      { pid: 3002, name: 'antigravity-ide', cmdline: '/opt/antigravity/antigravity-ide' },
    ],
  });
  assert.deepEqual(alive, {
    found: true,
    hwnd: 1,
    kind: 'ide',
    title: '',
    minimized: false,
    focused: true,
    selfFocused: false,
    fgKind: 'target',
    coordSpace: 'dip',
    waylandFallback: true,
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    windows: [],
  });

  const appAlive = pollGenericWayland({
    selfPid: 9999,
    scanProcs: () => [{ pid: 3005, name: 'antigravity', cmdline: '/usr/bin/antigravity' }],
  });
  assert.equal(appAlive.found, true);
  assert.equal(appAlive.kind, 'app');
  assert.equal(appAlive.waylandFallback, true);

  const gone = pollGenericWayland({
    selfPid: 9999,
    scanProcs: () => [
      { pid: 9999, name: 'electron', cmdline: '/usr/bin/electron overlay/main.mjs' },
      { pid: 4000, name: 'antigravity-tools', cmdline: '/usr/bin/antigravity-tools' },
    ],
  });
  assert.deepEqual(gone, { found: false, windows: [] });
});

test('focusWaylandWindow resolves Hyprland hwnd/hex addresses and validates hyprctl and swaymsg stdout', async () => {
  const state = { lastActiveHwnd: 0, lastTargetHwnd: 0, hwndToAddr: new Map() };
  const snap = parseHyprlandState(
    [
      {
        address: '0x55a1b2c3d4e0',
        at: [100, 50],
        size: [1400, 900],
        class: 'antigravity-ide',
        title: 'main.mjs - Antigravity IDE',
        pid: 1001,
        hidden: false,
        mapped: true,
        workspace: { id: 1, name: '1' },
      },
    ],
    { address: '0x55a1b2c3d4e0', pid: 1001, class: 'antigravity-ide' },
    9999,
    '',
    state
  );

  // focus <hwnd> resolves via state.hwndToAddr and succeeds on "ok" stdout.
  const calls = [];
  const resByHwnd = await focusWaylandWindow({
    session: 'wayland-hyprland',
    rawArg: String(snap.hwnd),
    state,
    execFileFn: async (cmd, args) => {
      calls.push({ cmd, args });
      return { stdout: 'ok\n' };
    },
  });
  assert.deepEqual(resByHwnd, { focusResult: true, hwnd: snap.hwnd });
  assert.deepEqual(calls[0], {
    cmd: 'hyprctl',
    args: ['dispatch', 'focuswindow', 'address:0x55a1b2c3d4e0'],
  });

  // focus 0x... uses the validated hex address directly and returns its hashed hwnd.
  const resByHex = await focusWaylandWindow({
    session: 'wayland-hyprland',
    rawArg: '0x55a1b2c3d4e0',
    state: { lastTargetHwnd: 0, hwndToAddr: new Map() },
    execFileFn: async (cmd, args) => {
      calls.push({ cmd, args });
      return { stdout: '' };
    },
  });
  assert.deepEqual(resByHex, { focusResult: true, hwnd: snap.hwnd });
  assert.deepEqual(calls[1], {
    cmd: 'hyprctl',
    args: ['dispatch', 'focuswindow', 'address:0x55a1b2c3d4e0'],
  });

  // Non-empty hyprctl error stdout returns focusResult: false even if exit code is 0.
  for (const errOut of ['Window not found\n', 'No such window found\n', 'Invalid dispatcher\n']) {
    const resErr = await focusWaylandWindow({
      session: 'wayland-hyprland',
      rawArg: '0x55a1b2c3d4e0',
      state,
      execFileFn: async () => ({ stdout: errOut }),
    });
    assert.deepEqual(resErr, { focusResult: false, hwnd: snap.hwnd });
  }

  // Invalid hex injection attempt is rejected without spawning hyprctl.
  let spawned = false;
  const resBad = await focusWaylandWindow({
    session: 'wayland-hyprland',
    rawArg: '0x1234;rm -rf /',
    state: { lastTargetHwnd: 0, hwndToAddr: new Map() },
    execFileFn: async () => {
      spawned = true;
      return { stdout: 'ok\n' };
    },
  });
  assert.equal(spawned, false);
  assert.deepEqual(resBad, { focusResult: false, hwnd: 0 });

  // Sway checks JSON success:true and rejects success:false.
  const swayOk = await focusWaylandWindow({
    session: 'wayland-sway',
    rawArg: '103',
    state: { lastTargetHwnd: 0 },
    execFileFn: async () => ({ stdout: '[{"success":true}]\n' }),
  });
  assert.deepEqual(swayOk, { focusResult: true, hwnd: 103 });

  const swayFail = await focusWaylandWindow({
    session: 'wayland-sway',
    rawArg: '103',
    state: { lastTargetHwnd: 0 },
    execFileFn: async () => ({ stdout: '[{"success":false,"error":"no match"}]\n' }),
  });
  assert.deepEqual(swayFail, { focusResult: false, hwnd: 103 });
});

function findPythonBinary() {
  for (const bin of ['python3', 'python']) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 5000 });
      return bin;
    } catch {
      // try next
    }
  }
  return null;
}

function pyCompileClean(py, scriptPath) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-pyc-'));
  try {
    const outPyc = path.join(dir, 'out.pyc');
    execFileSync(
      py,
      ['-B', '-c', 'import py_compile, sys; py_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True)', scriptPath, outPyc],
      { stdio: 'pipe', timeout: 10000 }
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('linux-x11-tracker.py satisfies libX11, EWMH, notification daemon, and syntax contracts', () => {
  const scriptPath = path.resolve('overlay/platform/linux-x11-tracker.py');
  const src = fs.readFileSync(scriptPath, 'utf8');

  assert.match(src, /libX11\.so\.6/);
  assert.match(src, /argtypes/);
  assert.match(src, /restype/);
  assert.match(src, /XFree/);
  assert.match(src, /_NET_CLIENT_LIST/);
  assert.match(src, /_NET_ACTIVE_WINDOW/);
  assert.match(src, /_NET_WM_PID/);
  assert.match(src, /_NET_WM_NAME/);
  assert.match(src, /UTF8_STRING/);
  assert.match(src, /WM_NAME/);
  assert.match(src, /_NET_WM_STATE/);
  assert.match(src, /_NET_WM_STATE_HIDDEN/);
  assert.match(src, /_NET_WM_WINDOW_TYPE/);
  assert.match(src, /_NET_WM_WINDOW_TYPE_NOTIFICATION/);
  assert.match(src, /_NET_FRAME_EXTENTS/);
  assert.match(src, /WM_TRANSIENT_FOR/);
  assert.match(src, /is_fg_owned_by_target/);
  assert.match(src, /XGetGeometry/);
  assert.match(src, /XTranslateCoordinates/);
  assert.match(src, /XSendEvent/);
  assert.match(src, /XFlush/);
  assert.match(src, /dunst/);
  assert.match(src, /mako/);
  assert.match(src, /swaync/);
  assert.match(src, /xfce4-notifyd/);
  assert.match(src, /mate-notification-daemon/);
  assert.match(src, /notification-daemon/);
  assert.match(src, /notify-osd/);
  assert.match(src, /shell-toast/);
  assert.match(src, /coordSpace.*physical/);
  assert.match(src, /focusResult/);
  assert.match(src, /MUKA_SELF_PID/);

  const py = findPythonBinary();
  if (py) {
    assert.doesNotThrow(() => pyCompileClean(py, scriptPath));
    // Verify pure Python classifier and notification daemon helpers directly.
    const checkCode = [
      'import importlib.util, json, sys',
      'spec = importlib.util.spec_from_file_location("x11", sys.argv[1])',
      'mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)',
      'print(json.dumps({',
      '  "ide": mod.classify_antigravity_proc("antigravity-ide", "/opt/antigravity-ide/antigravity-ide"),',
      '  "app": mod.classify_antigravity_proc("antigravity", "/usr/bin/antigravity"),',
      '  "renderer": mod.classify_antigravity_proc("antigravity-ide", "/opt/antigravity-ide/antigravity-ide --type=renderer"),',
      '  "helper": mod.classify_antigravity_proc("antigravity-helper", ""),',
      '  "own": mod.is_own_nene_title("Nene & Muka Overlay"),',
      '  "toast": mod.is_notification_daemon("dunst", ""),',
      '  "toastTrunc": mod.is_notification_daemon("mate-notificati", "/usr/libexec/mate-notification-daemon"),',
      '}))',
    ].join('\n');
    const out = execFileSync(py, ['-B', '-c', checkCode, scriptPath], { encoding: 'utf8', timeout: 10000 });
    assert.deepEqual(JSON.parse(out), {
      ide: 'ide',
      app: 'app',
      renderer: '',
      helper: '',
      own: true,
      toast: true,
      toastTrunc: true,
    });
  }
});

test('linux-atspi-tracker.py satisfies AT-SPI2 role map, privacy, stdin protocol, and syntax contracts', () => {
  const scriptPath = path.resolve('overlay/platform/linux-atspi-tracker.py');
  const src = fs.readFileSync(scriptPath, 'utf8');

  assert.match(src, /Atspi/);
  assert.match(src, /pyatspi/);
  assert.match(src, /coordSpace.*physical/);
  assert.match(src, /entry/);
  assert.match(src, /combo box/);
  assert.match(src, /document web/);
  assert.match(src, /document frame/);
  assert.match(src, /page tab list/);
  assert.match(src, /page tab/);
  assert.match(src, /push button/);
  assert.match(src, /scroll pane/);
  assert.match(src, /grouping/);
  assert.match(src, /tool bar/);
  assert.match(src, /"pause"|'pause'/);
  assert.match(src, /"resume"|'resume'/);
  assert.match(src, /"busy"|'busy'/);
  assert.match(src, /"idle"|'idle'/);
  assert.match(src, /"scan"|'scan'/);
  assert.match(src, /"quit"|'quit'/);
  // Privacy invariant: AT-SPI2 scanner must never read text field contents.
  assert.doesNotMatch(src, /get_text\s*\(/);
  assert.match(src, /Atspi\.init\(\)\s*==\s*2/);
  assert.match(src, /safe_rect/);
  assert.match(src, /"hwnd"\s*:\s*0/);

  const py = findPythonBinary();
  if (py) {
    assert.doesNotThrow(() => pyCompileClean(py, scriptPath));
    // Verify AT-SPI2 role normalization, safe_rect sentinel rejection, and hwnd=0 scan payload directly.
    const checkCode = [
      'import importlib.util, json, sys',
      'spec = importlib.util.spec_from_file_location("atspi", sys.argv[1])',
      'mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)',
      'roles = ["entry", "text", "combo box", "document web", "document frame", "page tab list", "page tab", "push button", "panel", "scroll pane", "grouping", "tool bar"]',
      'class StubNode:',
      '  def __init__(self, pid=0, name="", role="", active=False, ext=None, kids=None):',
      '    self.pid, self.name, self.role, self.active, self.ext, self.kids = pid, name, role, active, ext, kids or []',
      'class StubBackend:',
      '  def __init__(self, desktop): self.desktop = desktop',
      '  def get_children(self, n, limit=250): return n.kids[:limit]',
      '  def get_pid(self, n): return n.pid',
      '  def get_name(self, n): return n.name',
      '  def get_role_name(self, n): return n.role',
      '  def get_attributes(self, n): return {}',
      '  def is_active_window(self, n): return n.active',
      '  def get_extents(self, n): return n.ext',
      'class StubCache:',
      '  def get(self, pid): return ("antigravity-ide", "/opt/antigravity/antigravity-ide")',
      'btn = StubNode(name="Approve", role="push button", ext=(100, 100, 80, 30))',
      'win = StubNode(name="Antigravity IDE", role="frame", active=True, ext=(0, 0, 1200, 800), kids=[btn])',
      'app = StubNode(pid=4321, name="antigravity-ide", kids=[win])',
      'scan = mod.scan_foreground(StubBackend(StubNode(kids=[app])), StubCache())',
      'print(json.dumps({',
      '  "roles": {r: mod.map_atspi_role(r) for r in roles},',
      '  "rectOk": mod.safe_rect(100, 50, 400, 200),',
      '  "rectNegOrigin": mod.safe_rect(-1200, 20, 800, 600),',
      '  "rectIntMin": mod.safe_rect(-2147483648, 0, 100, 100),',
      '  "rectIntMax": mod.safe_rect(0, 2147483647, 100, 100),',
      '  "rectNegSize": mod.safe_rect(10, 10, -5, 40),',
      '  "rectHugeSize": mod.safe_rect(10, 10, 1000000, 40),',
      '  "scan": scan,',
      '}))',
    ].join('\n');
    const result = JSON.parse(
      execFileSync(py, ['-B', '-c', checkCode, scriptPath], { encoding: 'utf8', timeout: 10000 })
    );
    assert.equal(result.scan.hwnd, 0);
    assert.equal(result.scan.kind, 'ide');
    assert.equal(result.scan.coordSpace, 'physical');
    assert.equal(result.scan.els.length, 1);
    const mapped = result.roles;
    assert.deepEqual(result.rectOk, [100, 50, 400, 200]);
    assert.deepEqual(result.rectNegOrigin, [-1200, 20, 800, 600]);
    assert.equal(result.rectIntMin, null);
    assert.equal(result.rectIntMax, null);
    assert.equal(result.rectNegSize, null);
    assert.equal(result.rectHugeSize, null);
    assert.equal(mapped['entry'], 'Edit');
    assert.equal(mapped['text'], 'Edit');
    assert.equal(mapped['combo box'], 'ComboBox');
    assert.equal(mapped['document web'], 'Document');
    assert.equal(mapped['document frame'], 'Document');
    assert.equal(mapped['page tab list'], 'Tab');
    assert.equal(mapped['page tab'], 'TabItem');
    assert.equal(mapped['push button'], 'Button');
    assert.equal(mapped['panel'], 'Pane');
    assert.equal(mapped['scroll pane'], 'Pane');
    assert.equal(mapped['grouping'], 'Group');
    assert.equal(mapped['tool bar'], 'ToolBar');

    const win = { x: 0, y: 0, width: 1400, height: 900 };
    const layout = classifyUia(
      [
        { role: mapped['page tab list'], name: '', aid: '', cls: 'tabs-container', rect: [240, 32, 700, 36] },
        { role: mapped['page tab'], name: 'app.ts', aid: '', cls: 'tab active', rect: [250, 34, 140, 32] },
        { role: mapped['document web'], name: 'Agent', aid: 'active-frame', cls: '', rect: [950, 40, 440, 840] },
        { role: mapped['entry'], name: 'Ask anything', aid: '', cls: '', rect: [970, 760, 400, 70] },
        { role: mapped['panel'], name: 'Terminal', aid: 'workbench.parts.panel', cls: '', rect: [240, 620, 700, 260] },
        { role: mapped['push button'], name: 'Allow', aid: '', cls: '', rect: [1200, 680, 80, 28] },
      ],
      win,
      undefined,
      1,
      { targetKind: 'ide' }
    );
    assert.ok(layout.sidePane);
    assert.ok(layout.chatInput);
    assert.ok(layout.terminal);
    assert.equal(layout.editorTabs.length, 1);
    assert.equal(layout.editorTabs[0].label, 'app.ts');
    assert.equal(layout.approval, true);
  }
});
