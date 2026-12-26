import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import { mapMacAxRole, resolveMacAxBinary } from '../overlay/platform/macos-ax-runner.mjs';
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
    const failingPartialCompile = (_cmd, args) => {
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

test('macos-window-helper.js has valid syntax and satisfies NDJSON, permission, and shell-toast contracts', () => {
  const src = fs.readFileSync(path.resolve('overlay/platform/macos-window-helper.js'), 'utf8');
  assert.doesNotThrow(() => new Function(src));
  assert.match(src, /ObjC\.import\(['"]AppKit['"]\)/);
  assert.match(src, /ObjC\.import\(['"]CoreGraphics['"]\)/);
  assert.match(src, /ObjC\.import\(['"]CoreFoundation['"]\)/);
  assert.match(src, /ObjC\.import\(['"]ApplicationServices['"]\)/);
  assert.match(src, /ObjC\.import\(['"]Foundation['"]\)/);
  assert.doesNotMatch(src, /ObjC\.import\(['"]fcntl['"]\)/);
  assert.match(src, /ObjC\.bindFunction\(['"]fcntl['"]/);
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

test('macos-ax-helper.swift satisfies AX trust gate, role mapping, bounds, and stdin command contracts', () => {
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

  const $ = {
    F_GETFL: 3,
    F_SETFL: 4,
    O_NONBLOCK: 4,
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
        initWithDataEncoding(buf) {
          return Buffer.from(buf).toString('utf8');
        },
      },
    },
    NSMakeRange(loc, len) {
      return { loc, len };
    },
    NSMutableData: {
      dataWithLength(len) {
        const backing = Buffer.alloc(len);
        return {
          mutableBytes: backing,
          subdataWithRange(range) {
            return backing.subarray(range.loc, range.loc + range.len);
          },
        };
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
        } else if (tick > 20) {
          stdinChunks.push('quit\n');
        }
      },
    },
    fcntl() {
      return 0;
    },
    getppid() {
      return 5555;
    },
    read(_fd, buf) {
      if (stdinChunks.length === 0) return -1;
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

test('macos-window-helper.js exits cleanly on stdin EOF and on parent death when non-blocking stdin fails', () => {
  const src = fs.readFileSync(path.resolve('overlay/platform/macos-window-helper.js'), 'utf8');

  function runWith({ fcntlOk, readFn, getppidFn }) {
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
      F_GETFL: 3,
      F_SETFL: 4,
      O_NONBLOCK: 4,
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
        alloc: { initWithDataEncoding: (buf) => Buffer.from(buf).toString('utf8') },
      },
      NSMakeRange: (loc, len) => ({ loc, len }),
      NSMutableData: {
        dataWithLength: (len) => {
          const backing = Buffer.alloc(len);
          return {
            mutableBytes: backing,
            subdataWithRange: (r) => backing.subarray(r.loc, r.loc + r.len),
          };
        },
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
      fcntl() {
        if (!fcntlOk) throw new Error('fcntl unavailable');
        return 0;
      },
      read: readFn,
      getppid: getppidFn,
      AXIsProcessTrusted: () => false,
      CGWindowListCopyWindowInfo: () => [],
      CFRelease() {},
    };
    vm.runInNewContext(src, { ObjC, $, Date, Math, Number, String, Boolean, JSON, Array, parseInt, isFinite });
    return { emitted, sleeps };
  }

  // Case 1: stdin EOF (read returns 0) terminates immediately after first poll.
  let readCalls = 0;
  const eofRes = runWith({
    fcntlOk: true,
    readFn: () => {
      readCalls++;
      return readCalls === 1 ? -1 : 0;
    },
    getppidFn: () => 5555,
  });
  assert.equal(eofRes.emitted.length, 1);
  assert.equal(eofRes.emitted[0].found, false);
  assert.ok(eofRes.sleeps <= 2);

  // Case 2: initNonBlockingStdin fails -> getppid() <= 1 terminates cleanly without orphaning.
  let ppidCalls = 0;
  const orphanRes = runWith({
    fcntlOk: false,
    readFn: () => -1,
    getppidFn: () => {
      ppidCalls++;
      return ppidCalls >= 2 ? 1 : 5555;
    },
  });
  assert.equal(orphanRes.emitted.length, 1);
  assert.ok(orphanRes.sleeps <= 6);
});
