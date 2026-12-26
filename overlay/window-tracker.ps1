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

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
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

  private const uint GW_OWNER = 4;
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

  private static bool IsAntigravityWindow(IntPtr hWnd, out string title) {
    title = "";
    if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd)) return false;
    // Ignore owned popups/dialogs and tool windows so IDE modals do not steal overlay bounds.
    if (GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return false;
    if ((GetWindowLong(hWnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return false;

    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    string procName = GetProcName(pid);
    if (procName.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) < 0) return false;

    title = GetTitle(hWnd);
    if (title.Equals("Nene & Muka Overlay", StringComparison.OrdinalIgnoreCase)) return false;
    if (title.Equals("Nene & Muka Dock", StringComparison.OrdinalIgnoreCase)) return false;
    if (title.Equals("Nene & Muka Stream", StringComparison.OrdinalIgnoreCase)) return false;
    if (title.StartsWith("Nene & Muka \u2014", StringComparison.OrdinalIgnoreCase)) return false;
    if (title.StartsWith("Nene & Muka -", StringComparison.OrdinalIgnoreCase)) return false;
    if (title.StartsWith("Nene & Muka Agent", StringComparison.OrdinalIgnoreCase)) return false;
    return true;
  }

  private static bool IsSizedOrTitled(IntPtr hwnd, string title) {
    if (IsIconic(hwnd)) return title.Length > 0;
    RECT r;
    return GetWindowRect(hwnd, out r) && (r.Right - r.Left) > 300 && (r.Bottom - r.Top) > 200;
  }

  private static IntPtr SelectTarget(IntPtr fg) {
    string fgTitle;
    if (fg != IntPtr.Zero && IsAntigravityWindow(fg, out fgTitle) && IsSizedOrTitled(fg, fgTitle)) {
      lock (_stateLock) { _lastActiveHwnd = fg; }
      return fg;
    }

    string prefWs;
    IntPtr prevActive;
    lock (_stateLock) {
      prefWs = _preferredWs;
      prevActive = _lastActiveHwnd;
    }

    IntPtr wsMatch = IntPtr.Zero;
    IntPtr activeMatch = IntPtr.Zero;
    IntPtr fallback = IntPtr.Zero;

    EnumWindows((hwnd, lp) => {
      string title;
      if (IsAntigravityWindow(hwnd, out title) && IsSizedOrTitled(hwnd, title)) {
        if (!string.IsNullOrEmpty(prefWs) && title.IndexOf(prefWs, StringComparison.OrdinalIgnoreCase) >= 0) {
          if (wsMatch == IntPtr.Zero) wsMatch = hwnd;
        }
        if (hwnd == prevActive) {
          activeMatch = hwnd;
        }
        if (fallback == IntPtr.Zero) {
          fallback = hwnd;
        }
      }
      return true;
    }, IntPtr.Zero);

    if (wsMatch != IntPtr.Zero) return wsMatch;
    if (activeMatch != IntPtr.Zero) return activeMatch;
    return fallback;
  }

  public static bool FocusWindow(long requestedHwnd) {
    IntPtr target = requestedHwnd > 0 ? new IntPtr(requestedHwnd) : IntPtr.Zero;
    string title;
    if (target == IntPtr.Zero || !IsWindow(target) || !IsAntigravityWindow(target, out title)) {
      lock (_stateLock) { target = _lastTargetHwnd; }
      if (target == IntPtr.Zero || !IsWindow(target) || !IsAntigravityWindow(target, out title)) {
        target = SelectTarget(GetForegroundWindow());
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

  public static string Poll(int selfPid) {
    IntPtr fg = GetForegroundWindow();
    uint fgPid = 0;
    if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fgPid);

    IntPtr target = SelectTarget(fg);
    lock (_stateLock) { _lastTargetHwnd = target; }

    if (target == IntPtr.Zero) {
      return "{\"found\":false}";
    }

    bool minimized = IsIconic(target);
    RECT rect;
    int hr = DwmGetWindowAttribute(target, 9, out rect, Marshal.SizeOf(typeof(RECT)));
    if (hr != 0) GetWindowRect(target, out rect);

    bool focused = (fg == target);
    bool selfFocused = ((int)fgPid == selfPid);
    int winW = Math.Max(0, rect.Right - rect.Left);
    int winH = Math.Max(0, rect.Bottom - rect.Top);

    return string.Format(
      "{{\"found\":true,\"hwnd\":{0},\"minimized\":{1},\"focused\":{2},\"selfFocused\":{3},\"left\":{4},\"top\":{5},\"width\":{6},\"height\":{7}}}",
      target.ToInt64(),
      minimized ? "true" : "false",
      focused ? "true" : "false",
      selfFocused ? "true" : "false",
      rect.Left, rect.Top, winW, winH
    );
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
