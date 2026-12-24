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
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [StructLayout(LayoutKind.Sequential)]
  public struct FLASHWINFO {
    public uint cbSize;
    public IntPtr hwnd;
    public uint dwFlags;
    public uint uCount;
    public uint dwTimeout;
  }

  [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO pwfi);

  private static bool IsAntigravityWindow(IntPtr hWnd) {
    if (!IsWindowVisible(hWnd)) return false;
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    string procName = "";
    try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { }
    int len = GetWindowTextLength(hWnd);
    string title = "";
    if (len > 0) {
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      title = sb.ToString();
    }
    if (title.Equals("Nene & Muka Overlay", StringComparison.OrdinalIgnoreCase)) return false;
    if (title.Equals("Nene & Muka Dock", StringComparison.OrdinalIgnoreCase)) return false;
    bool matchProc = procName.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0;
    bool matchTitle = title.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0;
    return matchProc || matchTitle;
  }

  public static long[] FindTarget() {
    IntPtr target = IntPtr.Zero;
    uint targetPid = 0;
    EnumWindows((hwnd, lp) => {
      if (IsAntigravityWindow(hwnd)) {
        RECT r;
        bool bigEnough = IsIconic(hwnd) || (GetWindowRect(hwnd, out r) && (r.Right - r.Left) > 300 && (r.Bottom - r.Top) > 200);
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

$found = [AgyFocus]::FindTarget()
$hwnd = [IntPtr]::new($found[0])
$pidVal = [int]$found[1]
if ($hwnd -eq [IntPtr]::Zero -or $pidVal -le 0) {
  Write-Output "NOT_FOUND"
  exit 0
}
if ([AgyFocus]::IsIconic($hwnd)) {
  [void][AgyFocus]::ShowWindow($hwnd, 9)
}
$wshell = New-Object -ComObject WScript.Shell
$ok = $wshell.AppActivate($pidVal)
if (-not $ok) {
  [AgyFocus]::Flash($hwnd)
  Write-Output "FLASHED"
} else {
  Write-Output "FOCUSED"
}

