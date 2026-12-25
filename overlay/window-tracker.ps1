Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public class AgyTracker {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

  public static void EnableDpiAwareness() {
    // Declare Per-Monitor v2 DPI awareness so DWM/GetWindowRect return physical coordinates on mixed-DPI displays.
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
  }

  private static readonly Dictionary<uint, string> _procCache = new Dictionary<uint, string>();

  private static string GetProcName(uint pid) {
    if (pid == 0) return "";
    string cached;
    if (_procCache.TryGetValue(pid, out cached)) return cached;
    if (_procCache.Count > 256) _procCache.Clear();
    string name = "";
    try {
      using (var p = Process.GetProcessById((int)pid)) {
        name = p.ProcessName ?? "";
      }
    } catch { }
    _procCache[pid] = name;
    return name;
  }

  private static bool IsAntigravityWindow(IntPtr hWnd) {
    if (!IsWindowVisible(hWnd)) return false;
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    // Match strictly by Antigravity process name so browser tabs mentioning "Antigravity" never match.
    string procName = GetProcName(pid);
    if (procName.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) < 0) return false;
    int len = GetWindowTextLength(hWnd);
    if (len > 0) {
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString();
      if (title.Equals("Nene & Muka Overlay", StringComparison.OrdinalIgnoreCase)) return false;
      if (title.Equals("Nene & Muka Dock", StringComparison.OrdinalIgnoreCase)) return false;
    }
    return true;
  }

  public static string Poll(int selfPid) {
    IntPtr fg = GetForegroundWindow();
    uint fgPid = 0;
    if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fgPid);

    IntPtr target = IntPtr.Zero;
    if (fg != IntPtr.Zero && IsAntigravityWindow(fg)) {
      target = fg;
    } else {
      EnumWindows((hwnd, lp) => {
        if (IsAntigravityWindow(hwnd)) {
          RECT r;
          bool iconic = IsIconic(hwnd) && GetWindowTextLength(hwnd) > 0;
          if (iconic || (GetWindowRect(hwnd, out r) && (r.Right - r.Left) > 300 && (r.Bottom - r.Top) > 200)) {
            target = hwnd;
            return false;
          }
        }
        return true;
      }, IntPtr.Zero);
    }

    if (target == IntPtr.Zero) {
      return "{\"found\":false}";
    }

    bool minimized = IsIconic(target);
    RECT rect;
    int hr = DwmGetWindowAttribute(target, 9, out rect, Marshal.SizeOf(typeof(RECT)));
    if (hr != 0) GetWindowRect(target, out rect);

    // Report focused strictly for Antigravity's own HWND; selfFocused is separate so focusing
    // the dock window never masquerades as Antigravity being focused.
    bool focused = (fg == target);
    bool selfFocused = ((int)fgPid == selfPid);
    int winW = Math.Max(0, rect.Right - rect.Left);
    int winH = Math.Max(0, rect.Bottom - rect.Top);

    return string.Format(
      "{{\"found\":true,\"minimized\":{0},\"focused\":{1},\"selfFocused\":{2},\"left\":{3},\"top\":{4},\"width\":{5},\"height\":{6}}}",
      minimized ? "true" : "false",
      focused ? "true" : "false",
      selfFocused ? "true" : "false",
      rect.Left, rect.Top, winW, winH
    );
  }
}
"@

[AgyTracker]::EnableDpiAwareness()
$selfPid = if ($env:MUKA_SELF_PID) { [int]$env:MUKA_SELF_PID } else { 0 }
$prev = ""
while ($true) {
  $line = [AgyTracker]::Poll($selfPid)
  if ($line -ne $prev) {
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
    $prev = $line
  }
  Start-Sleep -Milliseconds 140
}
