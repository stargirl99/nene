param(
  [string]$OutPath = "docs\spikes\uia-dump.jsonl",
  [int]$MaxDepth = 12,
  [int]$MaxNodes = 1500,
  [int]$LoopSeconds = 0
)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Automation;

public class AgyUiaProbe {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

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

  public static IntPtr FindAntigravityHwnd() {
    IntPtr fg = GetForegroundWindow();
    if (fg != IntPtr.Zero && IsAntigravityWindow(fg)) return fg;
    IntPtr target = IntPtr.Zero;
    EnumWindows((hwnd, lp) => {
      if (IsAntigravityWindow(hwnd)) {
        RECT r;
        if (GetWindowRect(hwnd, out r) && (r.Right - r.Left) > 300 && (r.Bottom - r.Top) > 200) {
          target = hwnd;
          return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    return target;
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

  public static List<string> DumpOnce(int maxDepth, int maxNodes) {
    var lines = new List<string>();
    IntPtr hwnd = FindAntigravityHwnd();
    if (hwnd == IntPtr.Zero) return lines;

    RECT wr;
    int hr = DwmGetWindowAttribute(hwnd, 9, out wr, Marshal.SizeOf(typeof(RECT)));
    if (hr != 0) GetWindowRect(hwnd, out wr);
    lines.Add(string.Format(
      "{{\"meta\":true,\"win\":[{0},{1},{2},{3}]}}",
      wr.Left, wr.Top, Math.Max(0, wr.Right - wr.Left), Math.Max(0, wr.Bottom - wr.Top)
    ));

    AutomationElement root = null;
    try { root = AutomationElement.FromHandle(hwnd); } catch { return lines; }
    if (root == null) return lines;

    var walker = TreeWalker.ControlViewWalker;
    var stack = new Stack<Tuple<AutomationElement, int>>();
    stack.Push(Tuple.Create(root, 0));
    int visited = 0;

    while (stack.Count > 0 && visited < maxNodes) {
      var cur = stack.Pop();
      var el = cur.Item1;
      int depth = cur.Item2;
      visited++;

      string role = "";
      string name = "";
      string aid = "";
      string cls = "";
      int l = 0, t = 0, w = 0, h = 0;

      try {
        var ct = el.Current.ControlType;
        role = ct != null ? ct.ProgrammaticName : "";
        if (role.StartsWith("ControlType.")) role = role.Substring(12);
        name = el.Current.Name ?? "";
        if (name.Length > 120) name = name.Substring(0, 120);
        aid = el.Current.AutomationId ?? "";
        cls = el.Current.ClassName ?? "";
        Rect r = el.Current.BoundingRectangle;
        if (!r.IsEmpty && !double.IsInfinity(r.Left) && !double.IsNaN(r.Left)) {
          l = (int)Math.Round(r.Left);
          t = (int)Math.Round(r.Top);
          w = (int)Math.Round(r.Width);
          h = (int)Math.Round(r.Height);
        }
      } catch {
        continue;
      }

      lines.Add(string.Format(
        "{{\"depth\":{0},\"role\":\"{1}\",\"name\":\"{2}\",\"aid\":\"{3}\",\"cls\":\"{4}\",\"rect\":[{5},{6},{7},{8}]}}",
        depth, Esc(role), Esc(name), Esc(aid), Esc(cls), l, t, w, h
      ));

      // Prune heavy subtrees that never contain layout ledges or approval buttons.
      if (role == "Tree" || role == "MenuBar" || role == "StatusBar") continue;
      if (cls.Contains("editor-instance") || cls.Contains("monaco-list") || cls.Contains("sticky-widget")) continue;
      if (depth >= maxDepth) continue;

      var children = new List<AutomationElement>();
      try {
        AutomationElement child = walker.GetFirstChild(el);
        int guard = 0;
        while (child != null && guard < 250) {
          children.Add(child);
          child = walker.GetNextSibling(child);
          guard++;
        }
      } catch { }

      for (int i = children.Count - 1; i >= 0; i--) {
        stack.Push(Tuple.Create(children[i], depth + 1));
      }
    }

    return lines;
  }
}
"@ -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase

if ($LoopSeconds -gt 0) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $scans = 0
  $lastCount = 0
  while ($sw.Elapsed.TotalSeconds -lt $LoopSeconds) {
    $t0 = $sw.ElapsedMilliseconds
    $lines = [AgyUiaProbe]::DumpOnce($MaxDepth, $MaxNodes)
    $lastCount = $lines.Count
    $scans++
    $dt = $sw.ElapsedMilliseconds - $t0
    $wait = [Math]::Max(20, 500 - $dt)
    Start-Sleep -Milliseconds $wait
  }
  Write-Output "Loop scans: $scans, last node count: $lastCount"
} else {
  $dir = Split-Path -Parent $OutPath
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $lines = [AgyUiaProbe]::DumpOnce($MaxDepth, $MaxNodes)
  $sw.Stop()
  [System.IO.File]::WriteAllLines($OutPath, $lines, [System.Text.UTF8Encoding]::new($false))
  Write-Output "Wrote $($lines.Count) lines to $OutPath in $($sw.ElapsedMilliseconds)ms"
}
