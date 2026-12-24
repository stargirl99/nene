Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;

public class AgyUiaScanner {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

  private static readonly HashSet<string> AllowedRoles = new HashSet<string>(StringComparer.Ordinal) {
    "Edit", "ComboBox", "Document", "Tab", "TabItem", "Pane", "Group", "Button", "ToolBar", "Custom"
  };

  private static volatile bool _paused = true;
  private static volatile bool _stopped = false;

  private static bool IsAntigravityWindow(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd)) return false;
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
    return procName.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0 ||
           title.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0;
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

  private static string ScanForeground(int maxDepth, int maxNodes) {
    IntPtr fg = GetForegroundWindow();
    if (!IsAntigravityWindow(fg)) return null;

    RECT wr;
    int hr = DwmGetWindowAttribute(fg, 9, out wr, Marshal.SizeOf(typeof(RECT)));
    if (hr != 0) GetWindowRect(fg, out wr);
    int winL = wr.Left;
    int winT = wr.Top;
    int winW = Math.Max(0, wr.Right - wr.Left);
    int winH = Math.Max(0, wr.Bottom - wr.Top);
    if (winW <= 300 || winH <= 200) return null;

    AutomationElement root = null;
    try { root = AutomationElement.FromHandle(fg); } catch { return null; }
    if (root == null) return null;

    var walker = TreeWalker.ControlViewWalker;
    var stack = new Stack<Tuple<AutomationElement, int>>();
    stack.Push(Tuple.Create(root, 0));

    var els = new StringBuilder(4096);
    els.Append('[');
    bool first = true;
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
        if (name.Length > 100) name = name.Substring(0, 100);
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

      long area = (w > 0 && h > 0) ? (long)w * (long)h : 0;
      bool inWin = w > 0 && h > 0 && l + w > winL && l < winL + winW && t + h > winT && t < winT + winH;
      if (AllowedRoles.Contains(role) && area > 400 && inWin) {
        if (!first) els.Append(',');
        first = false;
        els.Append("{\"role\":\"").Append(Esc(role))
           .Append("\",\"name\":\"").Append(Esc(name))
           .Append("\",\"aid\":\"").Append(Esc(aid))
           .Append("\",\"cls\":\"").Append(Esc(cls))
           .Append("\",\"rect\":[").Append(l).Append(',').Append(t).Append(',').Append(w).Append(',').Append(h).Append("]}");
      }

      // Prune heavy non-layout subtrees to stay well under the 3% CPU budget.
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

    els.Append(']');
    return string.Format(
      "{{\"win\":{{\"x\":{0},\"y\":{1},\"width\":{2},\"height\":{3}}},\"els\":{4}}}",
      winL, winT, winW, winH, els.ToString()
    );
  }

  public static void RunLoop() {
    // Declare Per-Monitor v2 DPI awareness so DWM and UIA rects share true physical coordinates.
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    Console.OutputEncoding = new UTF8Encoding(false);
    var reader = new Thread(() => {
      try {
        string line;
        while ((line = Console.In.ReadLine()) != null) {
          string cmd = line.Trim();
          if (cmd == "pause") _paused = true;
          else if (cmd == "resume") _paused = false;
          else if (cmd == "quit") { _stopped = true; break; }
        }
      } catch { }
      _stopped = true;
    });
    reader.IsBackground = true;
    reader.Start();

    string prevHash = "";
    var sha = SHA256.Create();
    var sw = new Stopwatch();

    while (!_stopped) {
      if (_paused) {
        Thread.Sleep(100);
        continue;
      }

      sw.Restart();
      string body = null;
      try { body = ScanForeground(24, 1500); } catch { body = null; }
      if (body != null) {
        string hash = Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(body)));
        if (hash != prevHash) {
          prevHash = hash;
          long ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
          Console.Out.WriteLine("{\"ts\":" + ts + "," + body.Substring(1));
          Console.Out.Flush();
        }
      }
      sw.Stop();
      int sleepMs = (int)Math.Max(50, 500 - sw.ElapsedMilliseconds);
      Thread.Sleep(sleepMs);
    }
  }
}
"@ -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase

[AgyUiaScanner]::RunLoop()

