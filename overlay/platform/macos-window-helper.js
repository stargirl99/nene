ObjC.import('AppKit');
ObjC.import('CoreGraphics');
ObjC.import('CoreFoundation');
ObjC.import('ApplicationServices');
ObjC.import('Foundation');
ObjC.import('stdlib');
ObjC.import('unistd');

if (typeof ObjC.bindFunction === 'function') {
  // Use non-variadic poll() rather than variadic fcntl() so arm64 ABI stays sound.
  if (typeof $.poll !== 'function') {
    ObjC.bindFunction('poll', ['int', ['void *', 'unsigned int', 'int']]);
  }
  if (typeof $.read !== 'function') {
    ObjC.bindFunction('read', ['long', ['int', 'void *', 'unsigned long']]);
  }
  if (typeof $.getppid !== 'function') {
    ObjC.bindFunction('getppid', ['int', []]);
  }
}

(function () {
  var REJECT_TOKEN_RE =
    /(?:tool|updater|update|crash|helper|broker|setup|install|daemon|server|plugin)/i;
  var IDE_TOKEN_RE = /(?:^|[\s._-])ide(?:$|[\s._-])/;

  var CG_OPT_ALL = 0;
  var CG_OPT_ON_SCREEN = 1;
  var CG_OPT_EXCLUDE_DESKTOP = 16;
  var CG_NULL_WINDOW_ID = 0;

  // Darwin <sys/poll.h> constants and little-endian struct pollfd { int32 fd=0; int16 events=POLLIN; int16 revents=0; }.
  var STDIN_FD = 0;
  var POLLIN = 0x0001;
  var POLLERR = 0x0008;
  var POLLHUP = 0x0010;
  var POLLNVAL = 0x0020;
  var POLLFD_INIT_B64 = 'AAAAAAEAAAA=';
  var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var NS_ACTIVATE_IGNORING_OTHER_APPS = 2;

  var stdoutHandle = $.NSFileHandle.fileHandleWithStandardOutput;
  var stdinScratch = $.NSMutableData.dataWithLength(4096);
  var pollfdTemplate = null;
  var pollfdData = null;
  var stdinLineBuf = '';
  var stdinPollReady = false;

  var preferredWs = '';
  var lastActiveHwnd = 0;
  var lastTargetHwnd = 0;
  var widToPid = {};
  var stopped = false;

  var lastAxCheckMs = 0;
  var cachedAxTrusted = false;

  function unwrapStr(obj) {
    if (!obj) return '';
    try {
      var val = ObjC.unwrap(obj);
      return val == null ? '' : String(val);
    } catch (e) {
      return '';
    }
  }

  function writeLine(str) {
    try {
      var ns = $.NSString.stringWithUTF8String(str + '\n');
      if (!ns) return;
      var data = ns.dataUsingEncoding($.NSUTF8StringEncoding);
      if (data) stdoutHandle.writeData(data);
    } catch (e) {
      // ignore broken pipe on shutdown
    }
  }

  function readSelfPid() {
    try {
      var env = $.NSProcessInfo.processInfo.environment;
      var val = env ? unwrapStr(env.objectForKey('MUKA_SELF_PID')) : '';
      var n = parseInt(val, 10);
      return isFinite(n) && n > 0 ? n : 0;
    } catch (e) {
      return 0;
    }
  }

  function initStdinPoll() {
    try {
      if (typeof $.poll !== 'function' || typeof $.read !== 'function') {
        stdinPollReady = false;
        return;
      }
      pollfdTemplate = $.NSData.alloc.initWithBase64EncodedStringOptions(POLLFD_INIT_B64, 0);
      pollfdData = pollfdTemplate ? $.NSMutableData.dataWithData(pollfdTemplate) : null;
      stdinPollReady = Boolean(pollfdTemplate && pollfdData);
    } catch (e) {
      stdinPollReady = false;
    }
  }

  function decodeUint16LEBase64(b64) {
    if (!b64 || b64.length < 3) return 0;
    var a = B64_CHARS.indexOf(b64.charAt(0));
    var b = B64_CHARS.indexOf(b64.charAt(1));
    var c = B64_CHARS.indexOf(b64.charAt(2));
    if (a < 0 || b < 0 || c < 0) return 0;
    var lo = ((a << 2) | (b >> 4)) & 0xff;
    var hi = (((b & 0x0f) << 4) | (c >> 2)) & 0xff;
    return lo | (hi << 8);
  }

  function readPollRevents() {
    try {
      var slice = pollfdData.subdataWithRange($.NSMakeRange(6, 2));
      return decodeUint16LEBase64(unwrapStr(slice.base64EncodedStringWithOptions(0)));
    } catch (e) {
      return 0;
    }
  }

  function isParentGone() {
    try {
      return typeof $.getppid === 'function' && Number($.getppid()) <= 1;
    } catch (e) {
      return false;
    }
  }

  function drainStdinCommands() {
    if (!stdinPollReady || !pollfdData || !pollfdTemplate) return [];
    var cmds = [];
    for (var reads = 0; reads < 16; reads++) {
      pollfdData.setData(pollfdTemplate);
      var rc = -1;
      try {
        rc = Number($.poll(pollfdData.mutableBytes, 1, 0));
      } catch (e) {
        stdinPollReady = false;
        break;
      }
      if (rc === 0) {
        break;
      }
      if (rc < 0) {
        break;
      }

      var revents = readPollRevents();
      var hasData = (revents & POLLIN) !== 0;
      var hasHup = (revents & POLLHUP) !== 0;
      var hasErr = (revents & (POLLERR | POLLNVAL)) !== 0;

      if (hasData || hasHup) {
        var n = -1;
        try {
          n = Number($.read(STDIN_FD, stdinScratch.mutableBytes, 4096));
        } catch (e) {
          if (hasHup || hasErr) stopped = true;
          break;
        }
        if (n === 0) {
          stopped = true;
          break;
        }
        if (n < 0) {
          if (hasHup || hasErr) stopped = true;
          break;
        }
        var slice = stdinScratch.subdataWithRange($.NSMakeRange(0, n));
        var chunk = $.NSString.alloc.initWithDataEncoding(slice, $.NSUTF8StringEncoding);
        if (chunk) {
          stdinLineBuf += unwrapStr(chunk);
        }
      } else if (hasErr) {
        stopped = true;
        break;
      } else {
        break;
      }
    }

    var idx = stdinLineBuf.indexOf('\n');
    while (idx >= 0) {
      var line = stdinLineBuf.slice(0, idx).replace(/\r$/, '').trim();
      stdinLineBuf = stdinLineBuf.slice(idx + 1);
      if (line) cmds.push(line);
      idx = stdinLineBuf.indexOf('\n');
    }
    return cmds;
  }

  function stripExecutableExt(value) {
    return String(value || '').replace(/\.(?:exe|app)$/i, '');
  }

  function classifyCandidate(raw) {
    var low = stripExecutableExt(String(raw || '').trim().toLowerCase());
    if (!low || low.indexOf('antigravity') < 0) return '';
    if (REJECT_TOKEN_RE.test(low)) return '';

    if (
      low === 'antigravity ide' ||
      low === 'antigravity-ide' ||
      low === 'antigravity_ide' ||
      low === 'com.google.antigravity.ide' ||
      (low.indexOf('antigravity') === 0 && IDE_TOKEN_RE.test(low))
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

  function classifyAntigravityApp(name, bundleId) {
    var n = String(name || '').trim();
    var b = String(bundleId || '').trim();
    if (n.toLowerCase().indexOf('antigravity') >= 0 && REJECT_TOKEN_RE.test(n)) return '';
    if (b.toLowerCase().indexOf('antigravity') >= 0 && REJECT_TOKEN_RE.test(b)) return '';
    return classifyCandidate(n) || classifyCandidate(b);
  }

  function isOwnNeneTitle(title) {
    var low = String(title || '').trim().toLowerCase();
    if (!low) return false;
    if (
      low === 'nene & muka overlay' ||
      low === 'nene & muka dock' ||
      low === 'nene & muka stream'
    ) {
      return true;
    }
    return (
      low.indexOf('nene & muka \u2014') === 0 ||
      low.indexOf('nene & muka -') === 0 ||
      low.indexOf('nene & muka agent') === 0
    );
  }

  function isAccessibilityTrusted() {
    var now = Date.now();
    if (lastAxCheckMs > 0 && now - lastAxCheckMs < 2000) {
      return cachedAxTrusted;
    }
    lastAxCheckMs = now;
    try {
      cachedAxTrusted = Boolean($.AXIsProcessTrusted());
    } catch (e) {
      cachedAxTrusted = false;
    }
    return cachedAxTrusted;
  }

  function copyWindowList(options) {
    var raw = null;
    try {
      raw = $.CGWindowListCopyWindowInfo(options, CG_NULL_WINDOW_ID);
      if (!raw) return [];
      var obj = ObjC.castRefToObject(raw);
      if (!obj) return [];
      var arr = ObjC.deepUnwrap(obj);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    } finally {
      if (raw && typeof $.CFRelease === 'function') {
        try {
          $.CFRelease(raw);
        } catch (e) {
          // ignore
        }
      }
    }
  }

  function getRunningAntigravityApps(selfPid) {
    var ws = $.NSWorkspace.sharedWorkspace;
    var apps = ws.runningApplications;
    var count = apps ? Number(apps.count) : 0;
    var byPid = {};
    var pids = [];

    for (var i = 0; i < count; i++) {
      var app = apps.objectAtIndex(i);
      if (!app) continue;
      var pid = Number(app.processIdentifier) || 0;
      if (pid <= 0 || pid === selfPid) continue;
      var name = unwrapStr(app.localizedName);
      var bundleId = unwrapStr(app.bundleIdentifier);
      var kind = classifyAntigravityApp(name, bundleId);
      if (!kind) continue;
      byPid[pid] = {
        pid: pid,
        name: name,
        bundleId: bundleId,
        kind: kind,
        hidden: Boolean(app.isHidden),
        activationPolicy: Number(app.activationPolicy),
      };
      pids.push(pid);
    }

    var frontApp = ws.frontmostApplication;
    var fgPid = frontApp ? Number(frontApp.processIdentifier) || 0 : 0;
    var fgBundleId = frontApp ? unwrapStr(frontApp.bundleIdentifier) : '';

    return {
      byPid: byPid,
      pids: pids,
      fgPid: fgPid,
      fgBundleId: fgBundleId,
    };
  }

  function collectWindows(selfPid) {
    var state = getRunningAntigravityApps(selfPid);
    var wins = [];
    var nextWidToPid = {};
    var visibleCountByPid = {};

    if (state.pids.length === 0) {
      widToPid = nextWidToPid;
      return { wins: wins, fgPid: state.fgPid, fgBundleId: state.fgBundleId };
    }

    var onScreen = copyWindowList(CG_OPT_ON_SCREEN | CG_OPT_EXCLUDE_DESKTOP);
    var fgFirstSeen = false;

    for (var i = 0; i < onScreen.length; i++) {
      var w = onScreen[i];
      if (!w) continue;
      var layer = Number(w.kCGWindowLayer);
      if (layer !== 0) continue;
      var pid = Number(w.kCGWindowOwnerPID) || 0;
      var appInfo = state.byPid[pid];
      if (!appInfo) continue;

      if (typeof w.kCGWindowAlpha === 'number' && w.kCGWindowAlpha <= 0) continue;
      var bounds = w.kCGWindowBounds;
      if (!bounds) continue;
      var width = Math.round(Number(bounds.Width) || 0);
      var height = Math.round(Number(bounds.Height) || 0);
      if (width < 260 || height < 180) continue;

      // kCGWindowName may be empty when Screen Recording permission is not granted.
      var title = typeof w.kCGWindowName === 'string' ? w.kCGWindowName : '';
      if (title && isOwnNeneTitle(title)) continue;

      var wid = Number(w.kCGWindowNumber) || 0;
      if (wid <= 0) continue;

      var focused = false;
      if (pid === state.fgPid && !fgFirstSeen) {
        focused = true;
        fgFirstSeen = true;
      }

      wins.push({
        hwnd: wid,
        pid: pid,
        kind: appInfo.kind,
        title: title,
        minimized: false,
        focused: focused,
        left: Math.round(Number(bounds.X) || 0),
        top: Math.round(Number(bounds.Y) || 0),
        width: width,
        height: height,
      });
      nextWidToPid[wid] = pid;
      visibleCountByPid[pid] = (visibleCountByPid[pid] || 0) + 1;
    }

    // Check for minimized or hidden windows only for classified apps with zero visible layer-0 windows.
    var missingPids = {};
    var needMinimizedScan = false;
    for (var p = 0; p < state.pids.length; p++) {
      var agPid = state.pids[p];
      if (!visibleCountByPid[agPid]) {
        missingPids[agPid] = true;
        needMinimizedScan = true;
      }
    }

    if (needMinimizedScan) {
      var allWins = copyWindowList(CG_OPT_ALL | CG_OPT_EXCLUDE_DESKTOP);
      var offscreenFoundByPid = {};

      for (var j = 0; j < allWins.length; j++) {
        var aw = allWins[j];
        if (!aw) continue;
        if (Number(aw.kCGWindowLayer) !== 0) continue;
        var aPid = Number(aw.kCGWindowOwnerPID) || 0;
        if (!missingPids[aPid]) continue;
        var aInfo = state.byPid[aPid];
        if (!aInfo) continue;

        var ab = aw.kCGWindowBounds;
        var awW = ab ? Math.round(Number(ab.Width) || 0) : 0;
        var awH = ab ? Math.round(Number(ab.Height) || 0) : 0;
        if (awW < 260 || awH < 180) continue;

        var aTitle = typeof aw.kCGWindowName === 'string' ? aw.kCGWindowName : '';
        if (aTitle && isOwnNeneTitle(aTitle)) continue;

        var aWid = Number(aw.kCGWindowNumber) || 0;
        if (aWid <= 0 || nextWidToPid[aWid]) continue;

        wins.push({
          hwnd: aWid,
          pid: aPid,
          kind: aInfo.kind,
          title: aTitle,
          minimized: true,
          focused: false,
          left: 0,
          top: 0,
          width: 0,
          height: 0,
        });
        nextWidToPid[aWid] = aPid;
        offscreenFoundByPid[aPid] = true;
      }

      // If a regular GUI Antigravity app is hidden (Cmd+H) with no reported layer-0 entries, keep it tracked as minimized.
      for (var k = 0; k < state.pids.length; k++) {
        var hPid = state.pids[k];
        if (!missingPids[hPid] || offscreenFoundByPid[hPid]) continue;
        var hInfo = state.byPid[hPid];
        if (hInfo && (hInfo.hidden || hInfo.activationPolicy === 0)) {
          wins.push({
            hwnd: hPid,
            pid: hPid,
            kind: hInfo.kind,
            title: '',
            minimized: true,
            focused: false,
            left: 0,
            top: 0,
            width: 0,
            height: 0,
          });
          nextWidToPid[hPid] = hPid;
        }
      }
    }

    widToPid = nextWidToPid;
    return { wins: wins, fgPid: state.fgPid, fgBundleId: state.fgBundleId };
  }

  function selectTargetIndex(wins) {
    if (wins.length === 0) return -1;

    for (var i = 0; i < wins.length; i++) {
      if (wins[i].focused) {
        lastActiveHwnd = wins[i].hwnd;
        return i;
      }
    }

    if (lastActiveHwnd > 0) {
      for (var j = 0; j < wins.length; j++) {
        if (wins[j].hwnd === lastActiveHwnd) return j;
      }
    }

    if (preferredWs) {
      var needle = preferredWs.toLowerCase();
      for (var k = 0; k < wins.length; k++) {
        if (wins[k].title && wins[k].title.toLowerCase().indexOf(needle) >= 0) {
          return k;
        }
      }
    }

    for (var m = 0; m < wins.length; m++) {
      if (!wins[m].minimized) return m;
    }

    return 0;
  }

  function isShellToastBundle(bundleId) {
    return bundleId === 'com.apple.notificationcenterui';
  }

  function isShellOtherBundle(bundleId) {
    return bundleId === 'com.apple.Spotlight' || bundleId === 'com.apple.controlcenter';
  }

  function focusWindow(requestedWid, selfPid) {
    var targetWid = requestedWid > 0 ? requestedWid : lastTargetHwnd;
    var pid = targetWid > 0 ? widToPid[targetWid] || 0 : 0;

    if (pid <= 0) {
      var res = collectWindows(selfPid);
      if (targetWid > 0 && widToPid[targetWid]) {
        pid = widToPid[targetWid];
      } else {
        var idx = selectTargetIndex(res.wins);
        if (idx >= 0) {
          targetWid = res.wins[idx].hwnd;
          pid = res.wins[idx].pid;
        }
      }
    }

    if (pid <= 0) {
      return { ok: false, hwnd: lastTargetHwnd };
    }

    var ok = false;
    try {
      var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
      if (app) {
        if (app.isHidden && typeof app.unhide === 'function') {
          app.unhide();
        }
        ok = Boolean(app.activateWithOptions(NS_ACTIVATE_IGNORING_OTHER_APPS));
        if (!ok) {
          ok = Boolean(app.activateWithOptions(0));
        }
      }
    } catch (e) {
      ok = false;
    }

    if (ok && targetWid > 0) {
      lastTargetHwnd = targetWid;
      lastActiveHwnd = targetWid;
    }
    return { ok: ok, hwnd: targetWid > 0 ? targetWid : lastTargetHwnd };
  }

  function pollSnapshot(selfPid) {
    var axTrusted = isAccessibilityTrusted();
    var res = collectWindows(selfPid);
    var wins = res.wins;
    var idx = selectTargetIndex(wins);

    if (idx < 0) {
      lastTargetHwnd = 0;
      return JSON.stringify({
        found: false,
        coordSpace: 'dip',
        permissions: { accessibility: axTrusted },
        windows: [],
      });
    }

    var target = wins[idx];
    lastTargetHwnd = target.hwnd;

    var selfFocused = selfPid > 0 && res.fgPid === selfPid;
    var isShellToast = !target.focused && !selfFocused && isShellToastBundle(res.fgBundleId);
    var isShellOther =
      !target.focused && !selfFocused && !isShellToast && isShellOtherBundle(res.fgBundleId);

    var fgKind = target.focused
      ? 'target'
      : selfFocused
        ? 'self'
        : isShellToast
          ? 'shell-toast'
          : isShellOther
            ? 'shell-other'
            : 'other-app';

    // Keep Nene docked inside the IDE when macOS Notification Center banners take focus briefly.
    var effectiveFocused = target.focused || (isShellToast && !target.minimized);

    var outWindows = [];
    for (var i = 0; i < wins.length; i++) {
      var w = wins[i];
      outWindows.push({
        hwnd: w.hwnd,
        kind: w.kind,
        title: w.title,
        left: w.left,
        top: w.top,
        width: w.width,
        height: w.height,
        minimized: w.minimized,
        focused: w.focused || (i === idx && effectiveFocused),
      });
    }

    return JSON.stringify({
      found: true,
      hwnd: target.hwnd,
      kind: target.kind,
      title: target.title,
      minimized: target.minimized,
      focused: effectiveFocused,
      selfFocused: selfFocused,
      fgKind: fgKind,
      coordSpace: 'dip',
      permissions: { accessibility: axTrusted },
      left: target.left,
      top: target.top,
      width: target.width,
      height: target.height,
      windows: outWindows,
    });
  }

  function handleCommands(cmds, selfPid) {
    var woke = false;
    for (var i = 0; i < cmds.length; i++) {
      var cmd = cmds[i];
      if (cmd === 'quit') {
        stopped = true;
        return true;
      }
      if (cmd.indexOf('ws ') === 0) {
        preferredWs = cmd.slice(3).trim();
        woke = true;
      } else if (cmd === 'focus' || cmd.indexOf('focus ') === 0) {
        var reqWid = cmd.length > 6 ? parseInt(cmd.slice(6).trim(), 10) || 0 : 0;
        var result = focusWindow(reqWid, selfPid);
        writeLine(JSON.stringify({ focusResult: result.ok, hwnd: result.hwnd }));
        woke = true;
      }
    }
    return woke;
  }

  function run() {
    var selfPid = readSelfPid();
    initStdinPoll();

    var prev = '';
    var stableTicks = 0;

    while (!stopped) {
      if (!stdinPollReady && isParentGone()) {
        stopped = true;
        break;
      }
      var pool = $.NSAutoreleasePool.alloc.init;
      try {
        handleCommands(drainStdinCommands(), selfPid);
        if (stopped) break;

        var line = pollSnapshot(selfPid);
        if (line !== prev) {
          prev = line;
          stableTicks = 0;
          writeLine(line);
        } else if (stableTicks < 40) {
          stableTicks++;
        }
      } finally {
        if (pool && typeof pool.drain === 'function') {
          pool.drain();
        }
      }

      // Adaptive backoff: 90ms during active moves/focus changes, relaxing to 220ms when settled.
      var waitMs = stableTicks < 8 ? 90 : stableTicks < 24 ? 150 : 220;
      var elapsed = 0;
      while (!stopped && elapsed < waitMs) {
        var step = Math.min(45, waitMs - elapsed);
        $.NSThread.sleepForTimeInterval(step / 1000.0);
        elapsed += step;
        var midCmds = drainStdinCommands();
        if (midCmds.length > 0 && handleCommands(midCmds, selfPid)) {
          stableTicks = 0;
          break;
        }
      }
    }
  }

  run();
})();
