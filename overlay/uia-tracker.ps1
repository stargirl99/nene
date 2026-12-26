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

  public delegate bool EnumChildProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWndParent, EnumChildProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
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

  private static readonly Dictionary<uint, Tuple<string, long>> _procCache = new Dictionary<uint, Tuple<string, long>>();
  private static readonly Stopwatch _clock = Stopwatch.StartNew();
  private static readonly AutoResetEvent _wake = new AutoResetEvent(false);

  private static volatile bool _paused = true;
  private static volatile bool _busy = false;
  private static volatile bool _stopped = false;

  private static string GetProcName(uint pid) {
    if (pid == 0) return "";
    long now = _clock.ElapsedMilliseconds;
    Tuple<string, long> cached;
    if (_procCache.TryGetValue(pid, out cached) && (now - cached.Item2) < 10000) return cached.Item1;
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
    if (low == "antigravity" || low == "antigravity app" || low == "antigravity-app" || low == "antigravity_app") {
      return "app";
    }
    return "";
  }

  private static string ClassifyAntigravityWindow(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd)) return "";
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    return ClassifyAntigravityProc(GetProcName(pid));
  }

  private static IntPtr FindLargestRenderHost(IntPtr parent) {
    IntPtr best = IntPtr.Zero;
    long bestArea = 0;
    var clsBuf = new StringBuilder(128);
    EnumChildWindows(parent, (child, lp) => {
      if (!IsWindowVisible(child)) return true;
      clsBuf.Clear();
      int n = GetClassName(child, clsBuf, clsBuf.Capacity);
      if (n <= 0) return true;
      if (clsBuf.ToString().Equals("Chrome_RenderWidgetHostHWND", StringComparison.Ordinal)) {
        RECT r;
        if (GetWindowRect(child, out r)) {
          long area = (long)Math.Max(0, r.Right - r.Left) * Math.Max(0, r.Bottom - r.Top);
          if (area > bestArea) {
            bestArea = area;
            best = child;
          }
        }
      }
      return true;
    }, IntPtr.Zero);
    return best;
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

  private static bool ShouldPrune(string role, string aid, string cls) {
    if (role == "Tree" || role == "MenuBar" || role == "StatusBar") return true;
    if (aid == "workbench.parts.titlebar" || aid == "workbench.parts.activitybar" || aid == "workbench.parts.sidebar" || aid == "workbench.parts.statusbar") return true;
    if (cls.Length == 0) return false;
    if (cls.Contains("editor-instance") || cls.Contains("monaco-list") || cls.Contains("sticky-widget") ||
        cls.Contains("monaco-aria-container") || cls.Contains("titlebar-drag-region") ||
        cls.Contains("part sidebar") || cls.Contains("part activitybar") ||
        cls.Contains("minimap") || cls.Contains("breadcrumbs")) return true;
    return false;
  }

  private static int WalkFromHwnd(IntPtr scanHwnd, int winL, int winT, int winW, int winH, int maxDepth, int maxNodes, StringBuilder els) {
    // Batch-fetch element + direct children properties in one COM round-trip per expanded parent.
    var cacheReq = new CacheRequest();
    cacheReq.Add(AutomationElement.ControlTypeProperty);
    cacheReq.Add(AutomationElement.NameProperty);
    cacheReq.Add(AutomationElement.AutomationIdProperty);
    cacheReq.Add(AutomationElement.ClassNameProperty);
    cacheReq.Add(AutomationElement.BoundingRectangleProperty);
    cacheReq.TreeScope = TreeScope.Element | TreeScope.Children;
    cacheReq.TreeFilter = Automation.ControlViewCondition;

    AutomationElement root = null;
    try {
      using (cacheReq.Activate()) {
        root = AutomationElement.FromHandle(scanHwnd);
      }
    } catch { return 0; }
    if (root == null) return 0;

    var stack = new Stack<Tuple<AutomationElement, int, bool>>();
    stack.Push(Tuple.Create(root, 0, true));

    els.Clear();
    els.Append('[');
    bool first = true;
    int visited = 0;
    int emitted = 0;

    while (stack.Count > 0 && visited < maxNodes) {
      var cur = stack.Pop();
      var el = cur.Item1;
      int depth = cur.Item2;
      bool hasChildrenCached = cur.Item3;
      visited++;

      string role = "";
      string name = "";
      string aid = "";
      string cls = "";
      int l = 0, t = 0, w = 0, h = 0;

      try {
        var ct = el.Cached.ControlType;
        role = ct != null ? ct.ProgrammaticName : "";
        if (role.StartsWith("ControlType.")) role = role.Substring(12);
        name = el.Cached.Name ?? "";
        if (name.Length > 100) name = name.Substring(0, 100);
        aid = el.Cached.AutomationId ?? "";
        cls = el.Cached.ClassName ?? "";
        Rect r = el.Cached.BoundingRectangle;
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
        emitted++;
        els.Append("{\"role\":\"").Append(Esc(role))
           .Append("\",\"name\":\"").Append(Esc(name))
           .Append("\",\"aid\":\"").Append(Esc(aid))
           .Append("\",\"cls\":\"").Append(Esc(cls))
           .Append("\",\"rect\":[").Append(l).Append(',').Append(t).Append(',').Append(w).Append(',').Append(h).Append("]}");
      }

      if (ShouldPrune(role, aid, cls)) continue;
      if (depth >= maxDepth) continue;

      AutomationElementCollection kids = null;
      try {
        if (hasChildrenCached) {
          kids = el.CachedChildren;
        } else {
          var updated = el.GetUpdatedCache(cacheReq);
          kids = updated.CachedChildren;
        }
      } catch { }

      if (kids != null) {
        int count = Math.Min(kids.Count, 250);
        for (int i = count - 1; i >= 0; i--) {
          stack.Push(Tuple.Create(kids[i], depth + 1, false));
        }
      }
    }

    els.Append(']');
    return emitted;
  }

  private static string ScanForeground(int maxDepth, int maxNodes) {
    IntPtr fg = GetForegroundWindow();
    string kind = ClassifyAntigravityWindow(fg);
    if (kind.Length == 0) return null;

    RECT wr;
    int hr = DwmGetWindowAttribute(fg, 9, out wr, Marshal.SizeOf(typeof(RECT)));
    if (hr != 0) GetWindowRect(fg, out wr);
    int winL = wr.Left;
    int winT = wr.Top;
    int winW = Math.Max(0, wr.Right - wr.Left);
    int winH = Math.Max(0, wr.Bottom - wr.Top);
    if (winW <= 300 || winH <= 200) return null;

    // Search all descendant HWNDs (works for both Electron IDE direct children and nested WebView2 App hosts).
    IntPtr renderHwnd = FindLargestRenderHost(fg);
    var els = new StringBuilder(4096);
    int emitted = 0;
    if (renderHwnd != IntPtr.Zero) {
      emitted = WalkFromHwnd(renderHwnd, winL, winT, winW, winH, maxDepth, maxNodes, els);
    }
    if (emitted < 5) {
      emitted = WalkFromHwnd(fg, winL, winT, winW, winH, maxDepth, maxNodes, els);
    }
    if (els.Length < 2) return null;

    return string.Format(
      "{{\"hwnd\":{0},\"kind\":\"{1}\",\"win\":{{\"x\":{2},\"y\":{3},\"width\":{4},\"height\":{5}}},\"els\":{6}}}",
      fg.ToInt64(), kind, winL, winT, winW, winH, els.ToString()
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
          if (cmd == "pause") { _paused = true; }
          else if (cmd == "resume") { _paused = false; _wake.Set(); }
          else if (cmd == "busy") { _busy = true; _wake.Set(); }
          else if (cmd == "idle") { _busy = false; }
          else if (cmd == "scan") { _wake.Set(); }
          else if (cmd == "quit") { _stopped = true; _wake.Set(); break; }
        }
      } catch { }
      _stopped = true;
      _wake.Set();
    });
    reader.IsBackground = true;
    reader.Start();

    string prevHash = "";
    var sha = SHA256.Create();
    var sw = new Stopwatch();
    int scanCount = 0;

    while (!_stopped) {
      if (_paused) {
        _wake.WaitOne(250);
        continue;
      }

      sw.Restart();
      string body = null;
      // Depth 24 from Chrome_RenderWidgetHostHWND reaches depth 32 from window root (catches IDE Agent & App chatInput/approvals).
      try { body = ScanForeground(24, 1400); } catch { body = null; }
      scanCount++;
      if (scanCount >= 25) {
        scanCount = 0;
        // Periodically reclaim transient UIA COM RCW wrappers so scanner working set stays bounded.
        try {
          GC.Collect();
          GC.WaitForPendingFinalizers();
        } catch { }
      }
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
      int targetPeriod = _busy ? 1200 : 4000;
      int sleepMs = (int)Math.Max(250, targetPeriod - sw.ElapsedMilliseconds);
      _wake.WaitOne(sleepMs);
    }
  }
}
"@ -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase

[AgyUiaScanner]::RunLoop()
