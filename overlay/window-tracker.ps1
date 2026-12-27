Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class AgyTracker {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [StructLayout(LayoutKind.Sequential)]
  public struct FLASHWINFO {
    public uint cbSize;
    public IntPtr hwnd;
    public uint dwFlags;
    public uint uCount;
    public uint dwTimeout;
  }

  private struct WinInfo {
    public IntPtr Hwnd;
    public string Kind;
    public string Title;
    public bool Minimized;
    public bool Focused;
    public int Left;
    public int Top;
    public int Width;
    public int Height;
  }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO pwfi);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

  private const uint GW_OWNER = 4;
  private const uint GA_ROOTOWNER = 3;
  private const int DWMWA_CLOAKED = 14;
  private const int GWL_EXSTYLE = -20;
  private const int WS_EX_TOOLWINDOW = 0x00000080;
  private const byte VK_MENU = 0x12;
  private const uint KEYEVENTF_KEYUP = 0x0002;
  private const long PROC_CACHE_TTL_MS = 10000;

  private static readonly Dictionary<uint, Tuple<string, long>> _procCache = new Dictionary<uint, Tuple<string, long>>();
  private static readonly Stopwatch _clock = Stopwatch.StartNew();
  private static readonly object _stateLock = new object();

  private static IntPtr _lastActiveHwnd = IntPtr.Zero;
  private static IntPtr _lastTargetHwnd = IntPtr.Zero;
  private static string _preferredWs = "";
  private static volatile bool _stopped = false;
  private static readonly AutoResetEvent _wakeEvent = new AutoResetEvent(false);

  public static void EnableDpiAwareness() {
    // Declare Per-Monitor v2 DPI awareness so DWM/GetWindowRect return physical coordinates on mixed-DPI displays.
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
  }

  private static string GetProcName(uint pid) {
    if (pid == 0) return "";
    long now = _clock.ElapsedMilliseconds;
    Tuple<string, long> cached;
    if (_procCache.TryGetValue(pid, out cached) && (now - cached.Item2) < PROC_CACHE_TTL_MS) {
      return cached.Item1;
    }
    if (_procCache.Count > 256) _procCache.Clear();
    string name = "";
    try {
      using (var p = Process.GetProcessById((int)pid)) {
        name = p.ProcessName ?? "";
      }
    } catch { }
    _procCache[pid] = Tuple.Create(name, now);
    return name;
  }

  private static string GetTitle(IntPtr hWnd) {
    int len = GetWindowTextLength(hWnd);
    if (len <= 0) return "";
    var sb = new StringBuilder(len + 1);
    GetWindowText(hWnd, sb, sb.Capacity);
    return sb.ToString();
  }

  private static string GetClass(IntPtr hWnd) {
    var sb = new StringBuilder(128);
    int len = GetClassName(hWnd, sb, sb.Capacity);
    return len > 0 ? sb.ToString() : "";
  }

  private static string Esc(string s) {
    if (string.IsNullOrEmpty(s)) return "";
    var sb = new StringBuilder(s.Length + 8);
    foreach (char c in s) {
      if (c == '\\') sb.Append("\\\\");
      else if (c == '"') sb.Append("\\\"");
      else if (c == '\n') sb.Append("\\n");
      else if (c == '\r') sb.Append("\\r");
      else if (c == '\t') sb.Append("\\t");
      else if (c >= 32) sb.Append(c);
    }
    return sb.ToString();
  }

  // Strict classifier: distinguishes Antigravity IDE vs Antigravity App while rejecting tools/updaters.
  private static string ClassifyAntigravityProc(string procName) {
    if (string.IsNullOrEmpty(procName)) return "";
    string low = procName.Trim().ToLowerInvariant();
    if (!low.Contains("antigravity")) return "";
    if (low.Contains("tool") || low.Contains("updater") || low.Contains("update") ||
        low.Contains("crash") || low.Contains("helper") || low.Contains("broker") ||
        low.Contains("setup") || low.Contains("install") || low.Contains("daemon") ||
        low.Contains("server") || low.Contains("plugin")) {
      return "";
    }
    if (low == "antigravity ide" || low == "antigravity-ide" || low == "antigravity_ide" ||
        (low.StartsWith("antigravity") && low.Contains("ide"))) {
      return "ide";
    }
    if (low == "antigravity" || low == "antigravity app" || low == "antigravity-app" || low == "antigravity_app" ||
        low == "antigravity desktop" || low == "antigravity-desktop" || low == "antigravity_desktop") {
      return "app";
    }
    return "";
  }

  private static bool IsOwnNeneTitle(string title) {
    if (string.IsNullOrEmpty(title)) return false;
    if (title.Equals("Nene & Muka Overlay", StringComparison.OrdinalIgnoreCase)) return true;
    if (title.Equals("Nene & Muka Dock", StringComparison.OrdinalIgnoreCase)) return true;
    if (title.Equals("Nene & Muka Stream", StringComparison.OrdinalIgnoreCase)) return true;
    if (title.StartsWith("Nene & Muka \u2014", StringComparison.OrdinalIgnoreCase)) return true;
    if (title.StartsWith("Nene & Muka -", StringComparison.OrdinalIgnoreCase)) return true;
    if (title.StartsWith("Nene & Muka Agent", StringComparison.OrdinalIgnoreCase)) return true;
    return false;
  }

  private static bool IsCloakedWindow(IntPtr hWnd) {
    int cloaked = 0;
    try {
      int hr = DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int)));
      return hr == 0 && cloaked != 0;
    } catch {
      return false;
    }
  }

  private static bool IsAntigravityWindow(IntPtr hWnd, out string kind, out string title) {
    kind = "";
    title = "";
    if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd)) return false;
    // Skip DWM-cloaked frames (virtual desktop / hidden UWP / WebView2 host shells).
    if (IsCloakedWindow(hWnd)) return false;
    // Ignore owned popups/dialogs and tool windows so App/IDE modals do not steal overlay bounds.
    if (GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return false;
    if ((GetWindowLong(hWnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return false;

    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    kind = ClassifyAntigravityProc(GetProcName(pid));
    if (kind.Length == 0) return false;

    title = GetTitle(hWnd);
    if (IsOwnNeneTitle(title)) return false;
    return true;
  }

  private static bool IsExcludedShellSurfaceTitle(string title) {
    if (string.IsNullOrEmpty(title)) return false;
    return title.Equals("Start", StringComparison.OrdinalIgnoreCase) ||
           title.Equals("Search", StringComparison.OrdinalIgnoreCase) ||
           title.Equals("Quick settings", StringComparison.OrdinalIgnoreCase) ||
           title.Equals("Control Center", StringComparison.OrdinalIgnoreCase) ||
           title.Equals("Action Center", StringComparison.OrdinalIgnoreCase) ||
           title.Equals("Task Switching", StringComparison.OrdinalIgnoreCase) ||
           title.Equals("Task View", StringComparison.OrdinalIgnoreCase);
  }

  private static bool IsNotificationShellWindow(IntPtr fg, uint fgPid) {
    if (fg == IntPtr.Zero) return false;
    string cls = GetClass(fg);
    if (cls.Equals("NotifyIconOverflowWindow", StringComparison.OrdinalIgnoreCase)) return true;

    string title = GetTitle(fg);
    if (IsExcludedShellSurfaceTitle(title)) return false;

    string proc = GetProcName(fgPid);
    bool isShellHost =
      proc.Equals("ShellExperienceHost", StringComparison.OrdinalIgnoreCase) ||
      proc.Equals("ShellHost", StringComparison.OrdinalIgnoreCase);

    if (cls.Equals("Windows.UI.Core.CoreWindow", StringComparison.OrdinalIgnoreCase)) {
      if (title.Equals("New notification", StringComparison.OrdinalIgnoreCase) ||
          title.Equals("Notification", StringComparison.OrdinalIgnoreCase) ||
          title.IndexOf("Nene & Muka", StringComparison.OrdinalIgnoreCase) >= 0) {
        return true;
      }
      // On Windows 11 23H2/24H2+, toast CoreWindow hosts can report full-height/full-screen rects.
      if (isShellHost) return true;
    }

    if (cls.Equals("Xaml_WindowedPopupClass", StringComparison.OrdinalIgnoreCase) && isShellHost) {
      return true;
    }
    return false;
  }

  private static bool IsOtherShellPopupWindow(IntPtr fg, uint fgPid) {
    if (fg == IntPtr.Zero) return false;
    string cls = GetClass(fg);
    if (cls.Equals("CabinetWClass", StringComparison.OrdinalIgnoreCase)) return false;
    if (cls.Equals("Shell_TrayWnd", StringComparison.OrdinalIgnoreCase) ||
        cls.Equals("Shell_SecondaryTrayWnd", StringComparison.OrdinalIgnoreCase) ||
        cls.Equals("TopLevelWindowForOverflowXamlIsland", StringComparison.OrdinalIgnoreCase) ||
        cls.Equals("Xaml_WindowedPopupClass", StringComparison.OrdinalIgnoreCase)) {
      return true;
    }
    string proc = GetProcName(fgPid);
    if (proc.Equals("ShellExperienceHost", StringComparison.OrdinalIgnoreCase) ||
        proc.Equals("ShellHost", StringComparison.OrdinalIgnoreCase) ||
        proc.Equals("ScreenClippingHost", StringComparison.OrdinalIgnoreCase)) {
      return true;
    }
    if ((proc.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase) ||
         proc.Equals("explorer", StringComparison.OrdinalIgnoreCase)) &&
        cls.Equals("Windows.UI.Core.CoreWindow", StringComparison.OrdinalIgnoreCase) &&
        GetTitle(fg).Length == 0) {
      return true;
    }
    return false;
  }

  private static bool GetWindowMetrics(IntPtr hwnd, string title, out bool minimized, out RECT rect) {
    minimized = IsIconic(hwnd);
    if (minimized) {
      rect = new RECT();
      return title.Length > 0;
    }
    int hr = DwmGetWindowAttribute(hwnd, 9, out rect, Marshal.SizeOf(typeof(RECT)));
    if (hr != 0 && !GetWindowRect(hwnd, out rect)) return false;
    return (rect.Right - rect.Left) > 300 && (rect.Bottom - rect.Top) > 200;
  }

  private static List<WinInfo> CollectWindows(IntPtr fg) {
    var list = new List<WinInfo>();
    EnumWindows((hwnd, lp) => {
      string kind, title;
      if (IsAntigravityWindow(hwnd, out kind, out title)) {
        bool minimized;
        RECT r;
        if (GetWindowMetrics(hwnd, title, out minimized, out r)) {
          list.Add(new WinInfo {
            Hwnd = hwnd,
            Kind = kind,
            Title = title,
            Minimized = minimized,
            Focused = (hwnd == fg),
            Left = r.Left,
            Top = r.Top,
            Width = Math.Max(0, r.Right - r.Left),
            Height = Math.Max(0, r.Bottom - r.Top)
          });
        }
      }
      return true;
    }, IntPtr.Zero);
    return list;
  }

  private static int SelectTargetIndex(List<WinInfo> wins, IntPtr fg) {
    if (wins.Count == 0) return -1;

    for (int i = 0; i < wins.Count; i++) {
      if (wins[i].Hwnd == fg) {
        lock (_stateLock) { _lastActiveHwnd = fg; }
        return i;
      }
    }

    string prefWs;
    IntPtr prevActive;
    lock (_stateLock) {
      prefWs = _preferredWs;
      prevActive = _lastActiveHwnd;
    }

    // Preserve the last Antigravity window the user was actively using when unfocused (App + IDE coexist cleanly).
    if (prevActive != IntPtr.Zero) {
      for (int i = 0; i < wins.Count; i++) {
        if (wins[i].Hwnd == prevActive) return i;
      }
    }

    if (!string.IsNullOrEmpty(prefWs)) {
      for (int i = 0; i < wins.Count; i++) {
        if (wins[i].Title.IndexOf(prefWs, StringComparison.OrdinalIgnoreCase) >= 0) return i;
      }
    }

    return 0;
  }

  public static bool FocusWindow(long requestedHwnd) {
    IntPtr target = requestedHwnd > 0 ? new IntPtr(requestedHwnd) : IntPtr.Zero;
    string kind, title;
    if (target == IntPtr.Zero || !IsWindow(target) || !IsAntigravityWindow(target, out kind, out title)) {
      lock (_stateLock) { target = _lastTargetHwnd; }
      if (target == IntPtr.Zero || !IsWindow(target) || !IsAntigravityWindow(target, out kind, out title)) {
        var wins = CollectWindows(GetForegroundWindow());
        int idx = SelectTargetIndex(wins, GetForegroundWindow());
        target = idx >= 0 ? wins[idx].Hwnd : IntPtr.Zero;
      }
    }
    if (target == IntPtr.Zero) return false;

    if (IsIconic(target)) {
      ShowWindow(target, 9);
    }

    IntPtr fg = GetForegroundWindow();
    if (fg == target) return true;

    uint fgPid = 0;
    uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
    uint myTid = GetCurrentThreadId();
    uint targetPid = 0;
    uint targetTid = GetWindowThreadProcessId(target, out targetPid);

    bool attachedFg = false;
    bool attachedTarget = false;
    try {
      if (fgTid != 0 && fgTid != myTid) attachedFg = AttachThreadInput(myTid, fgTid, true);
      if (targetTid != 0 && targetTid != myTid) attachedTarget = AttachThreadInput(myTid, targetTid, true);
      BringWindowToTop(target);
      if (!SetForegroundWindow(target)) {
        // Alt press/release unlocks SetForegroundWindow when invoked from a background process.
        keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
        keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        SetForegroundWindow(target);
      }
    } finally {
      if (attachedTarget) AttachThreadInput(myTid, targetTid, false);
      if (attachedFg) AttachThreadInput(myTid, fgTid, false);
    }

    if (GetForegroundWindow() == target) return true;

    var info = new FLASHWINFO();
    info.cbSize = (uint)Marshal.SizeOf(typeof(FLASHWINFO));
    info.hwnd = target;
    info.dwFlags = 3u | 12u;
    info.uCount = 4;
    info.dwTimeout = 0;
    FlashWindowEx(ref info);
    return false;
  }

  private static bool IsForegroundOwnedByTarget(IntPtr fg, uint fgPid, WinInfo target) {
    if (fg == IntPtr.Zero || target.Minimized) return false;
    if (fg == target.Hwnd) return true;
    try {
      if (GetWindow(fg, GW_OWNER) == target.Hwnd) return true;
      if (GetAncestor(fg, GA_ROOTOWNER) == target.Hwnd) return true;
    } catch { }
    // Antigravity App modals, WebView2 popups, or file/command dialogs can belong to the same app process.
    string fgProcKind = ClassifyAntigravityProc(GetProcName(fgPid));
    if (fgProcKind.Length > 0 && fgProcKind == target.Kind && !IsOwnNeneTitle(GetTitle(fg))) {
      return true;
    }
    return false;
  }

  public static string Poll(int selfPid) {
    IntPtr fg = GetForegroundWindow();
    uint fgPid = 0;
    if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fgPid);

    var wins = CollectWindows(fg);
    // If foreground is an owned popup/modal of one of our Antigravity windows, map focus to its owner.
    IntPtr effectiveFg = fg;
    if (fg != IntPtr.Zero && wins.Count > 0) {
      bool directMatch = false;
      for (int i = 0; i < wins.Count; i++) {
        if (wins[i].Hwnd == fg) { directMatch = true; break; }
      }
      if (!directMatch) {
        IntPtr owner = GetWindow(fg, GW_OWNER);
        IntPtr rootOwner = GetAncestor(fg, GA_ROOTOWNER);
        for (int i = 0; i < wins.Count; i++) {
          if (wins[i].Hwnd == owner || wins[i].Hwnd == rootOwner) {
            effectiveFg = wins[i].Hwnd;
            break;
          }
        }
      }
    }

    int idx = SelectTargetIndex(wins, effectiveFg);

    if (idx < 0) {
      lock (_stateLock) { _lastTargetHwnd = IntPtr.Zero; }
      return "{\"found\":false,\"windows\":[]}";
    }

    var target = wins[idx];
    lock (_stateLock) { _lastTargetHwnd = target.Hwnd; }

    bool selfFocused = ((int)fgPid == selfPid);
    bool targetOwnedFocused = target.Focused || IsForegroundOwnedByTarget(fg, fgPid, target);
    bool isShellToast = !targetOwnedFocused && !selfFocused && IsNotificationShellWindow(fg, fgPid);
    bool isShellOther = !targetOwnedFocused && !selfFocused && !isShellToast && IsOtherShellPopupWindow(fg, fgPid);

    string fgKind = targetOwnedFocused
      ? "target"
      : selfFocused
        ? "self"
        : isShellToast
          ? "shell-toast"
          : isShellOther
            ? "shell-other"
            : "other-app";

    // Preserve focused state when a transient Windows notification shell or owned App modal intercepts foreground.
    bool effectiveFocused = targetOwnedFocused || (isShellToast && !target.Minimized);

    var sb = new StringBuilder(512);
    sb.Append("{\"found\":true,\"hwnd\":").Append(target.Hwnd.ToInt64())
      .Append(",\"kind\":\"").Append(target.Kind)
      .Append("\",\"title\":\"").Append(Esc(target.Title))
      .Append("\",\"minimized\":").Append(target.Minimized ? "true" : "false")
      .Append(",\"focused\":").Append(effectiveFocused ? "true" : "false")
      .Append(",\"selfFocused\":").Append(selfFocused ? "true" : "false")
      .Append(",\"fgKind\":\"").Append(fgKind)
      .Append("\",\"left\":").Append(target.Left)
      .Append(",\"top\":").Append(target.Top)
      .Append(",\"width\":").Append(target.Width)
      .Append(",\"height\":").Append(target.Height)
      .Append(",\"windows\":[");

    for (int i = 0; i < wins.Count; i++) {
      if (i > 0) sb.Append(',');
      var w = wins[i];
      sb.Append("{\"hwnd\":").Append(w.Hwnd.ToInt64())
        .Append(",\"kind\":\"").Append(w.Kind)
        .Append("\",\"title\":\"").Append(Esc(w.Title))
        .Append("\",\"left\":").Append(w.Left)
        .Append(",\"top\":").Append(w.Top)
        .Append(",\"width\":").Append(w.Width)
        .Append(",\"height\":").Append(w.Height)
        .Append(",\"minimized\":").Append(w.Minimized ? "true" : "false")
        .Append(",\"focused\":").Append((w.Focused || (i == idx && effectiveFocused)) ? "true" : "false")
        .Append('}');
    }

    sb.Append("]}");
    return sb.ToString();
  }

  public static void RunLoop(int selfPid) {
    EnableDpiAwareness();
    Console.OutputEncoding = new UTF8Encoding(false);
    object outLock = new object();

    var reader = new Thread(() => {
      try {
        string line;
        while ((line = Console.In.ReadLine()) != null) {
          string cmd = line.Trim();
          if (cmd == "quit") {
            _stopped = true;
            _wakeEvent.Set();
            break;
          } else if (cmd.StartsWith("ws ")) {
            string wsName = cmd.Substring(3).Trim();
            lock (_stateLock) { _preferredWs = wsName; }
            _wakeEvent.Set();
          } else if (cmd == "focus" || cmd.StartsWith("focus ")) {
            long reqHwnd = 0;
            if (cmd.Length > 6) {
              long.TryParse(cmd.Substring(6).Trim(), out reqHwnd);
            }
            bool ok = FocusWindow(reqHwnd);
            long focusedHwnd;
            lock (_stateLock) { focusedHwnd = _lastTargetHwnd.ToInt64(); }
            lock (outLock) {
              Console.Out.WriteLine("{\"focusResult\":" + (ok ? "true" : "false") + ",\"hwnd\":" + focusedHwnd + "}");
              Console.Out.Flush();
            }
            _wakeEvent.Set();
          }
        }
      } catch { }
      _stopped = true;
      _wakeEvent.Set();
    });
    reader.IsBackground = true;
    reader.Start();

    string prev = "";
    int stableTicks = 0;

    while (!_stopped) {
      string line = Poll(selfPid);
      if (line != prev) {
        prev = line;
        stableTicks = 0;
        lock (outLock) {
          Console.Out.WriteLine(line);
          Console.Out.Flush();
        }
      } else if (stableTicks < 40) {
        stableTicks++;
      }
      // Adaptive backoff: 90ms during active resize/focus transitions, relaxing to 220ms when settled.
      int waitMs = stableTicks < 8 ? 90 : stableTicks < 24 ? 150 : 220;
      _wakeEvent.WaitOne(waitMs);
    }
  }
}
"@

$selfPid = if ($env:MUKA_SELF_PID) { [int]$env:MUKA_SELF_PID } else { 0 }
[AgyTracker]::RunLoop($selfPid)
