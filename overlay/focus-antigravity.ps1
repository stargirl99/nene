param(
  [long]$TargetHwnd = 0
)

Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public class AgyFocus {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();

  [StructLayout(LayoutKind.Sequential)]
  public struct FLASHWINFO {
    public uint cbSize;
    public IntPtr hwnd;
    public uint dwFlags;
    public uint uCount;
    public uint dwTimeout;
  }

  [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO pwfi);

  private static bool IsAntigravityProc(string procName) {
    if (string.IsNullOrEmpty(procName)) return false;
    string low = procName.Trim().ToLowerInvariant();
    if (!low.Contains("antigravity")) return false;
    if (low.Contains("tool") || low.Contains("updater") || low.Contains("update") ||
        low.Contains("crash") || low.Contains("helper") || low.Contains("broker") ||
        low.Contains("setup") || low.Contains("install") || low.Contains("daemon") ||
        low.Contains("server") || low.Contains("plugin")) {
      return false;
    }
    return low == "antigravity" || low == "antigravity ide" || low == "antigravity-ide" ||
           low == "antigravity_ide" || low == "antigravity app" || low == "antigravity-app" ||
           low == "antigravity_app" || (low.StartsWith("antigravity") && low.Contains("ide"));
  }

  private static bool IsAntigravityWindow(IntPtr hWnd) {
    if (!IsWindowVisible(hWnd)) return false;
    if (GetWindow(hWnd, 4) != IntPtr.Zero) return false;
    if ((GetWindowLong(hWnd, -20) & 0x00000080) != 0) return false;
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    string procName = "";
    try {
      using (var p = Process.GetProcessById((int)pid)) {
        procName = p.ProcessName ?? "";
      }
    } catch { }
    if (!IsAntigravityProc(procName)) return false;
    int len = GetWindowTextLength(hWnd);
    if (len > 0) {
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString();
      if (title.Equals("Nene & Muka Overlay", StringComparison.OrdinalIgnoreCase)) return false;
      if (title.Equals("Nene & Muka Dock", StringComparison.OrdinalIgnoreCase)) return false;
      if (title.Equals("Nene & Muka Stream", StringComparison.OrdinalIgnoreCase)) return false;
      if (title.StartsWith("Nene & Muka \u2014", StringComparison.OrdinalIgnoreCase)) return false;
      if (title.StartsWith("Nene & Muka -", StringComparison.OrdinalIgnoreCase)) return false;
      if (title.StartsWith("Nene & Muka Agent", StringComparison.OrdinalIgnoreCase)) return false;
    }
    return true;
  }

  public static long[] FindTarget() {
    IntPtr target = IntPtr.Zero;
    uint targetPid = 0;
    EnumWindows((hwnd, lp) => {
      if (IsAntigravityWindow(hwnd)) {
        RECT r;
        bool iconic = IsIconic(hwnd) && GetWindowTextLength(hwnd) > 0;
        bool bigEnough = iconic || (GetWindowRect(hwnd, out r) && (r.Right - r.Left) > 300 && (r.Bottom - r.Top) > 200);
        if (bigEnough) {
          uint pid = 0;
          GetWindowThreadProcessId(hwnd, out pid);
          target = hwnd;
          targetPid = pid;
          return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    return new long[] { target.ToInt64(), (long)targetPid };
  }

  public static long[] ResolveTarget(long requestedHwnd) {
    if (requestedHwnd > 0) {
      IntPtr h = new IntPtr(requestedHwnd);
      if (IsWindow(h) && IsAntigravityWindow(h)) {
        uint pid = 0;
        GetWindowThreadProcessId(h, out pid);
        if (pid > 0) {
          return new long[] { h.ToInt64(), (long)pid };
        }
      }
    }
    return FindTarget();
  }

  public static bool Activate(IntPtr hwnd) {
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
    IntPtr fg = GetForegroundWindow();
    if (fg == hwnd) return true;
    uint fgPid = 0;
    uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
    uint myTid = GetCurrentThreadId();
    uint tPid = 0;
    uint tTid = GetWindowThreadProcessId(hwnd, out tPid);
    bool a1 = false, a2 = false;
    try {
      if (fgTid != 0 && fgTid != myTid) a1 = AttachThreadInput(myTid, fgTid, true);
      if (tTid != 0 && tTid != myTid) a2 = AttachThreadInput(myTid, tTid, true);
      BringWindowToTop(hwnd);
      if (!SetForegroundWindow(hwnd)) {
        keybd_event(0x12, 0, 0, UIntPtr.Zero);
        keybd_event(0x12, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(hwnd);
      }
    } finally {
      if (a2) AttachThreadInput(myTid, tTid, false);
      if (a1) AttachThreadInput(myTid, fgTid, false);
    }
    return GetForegroundWindow() == hwnd;
  }

  public static void Flash(IntPtr hWnd) {
    var info = new FLASHWINFO();
    info.cbSize = (uint)Marshal.SizeOf(typeof(FLASHWINFO));
    info.hwnd = hWnd;
    info.dwFlags = 3u | 12u; // FLASHW_ALL | FLASHW_TIMERNOFG
    info.uCount = 4;
    info.dwTimeout = 0;
    FlashWindowEx(ref info);
  }
}
"@

$found = [AgyFocus]::ResolveTarget($TargetHwnd)
$hwnd = [IntPtr]::new($found[0])
$pidVal = [int]$found[1]
if ($hwnd -eq [IntPtr]::Zero -or $pidVal -le 0) {
  Write-Output "NOT_FOUND"
  exit 0
}
if ([AgyFocus]::Activate($hwnd)) {
  Write-Output "FOCUSED"
  exit 0
}
$wshell = New-Object -ComObject WScript.Shell
$ok = $wshell.AppActivate($pidVal)
if (-not $ok) {
  [AgyFocus]::Flash($hwnd)
  Write-Output "FLASHED"
} else {
  Write-Output "FOCUSED"
}
