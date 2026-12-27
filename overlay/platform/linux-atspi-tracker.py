#!/usr/bin/env python3
import hashlib
import json
import os
import re
import sys
import threading
import time

PROC_CACHE_TTL_S = 10.0
MAX_COORD_ABS = 1_000_000

REJECT_TOKEN_RE = re.compile(
    r"(?:tool|updater|update|crash|helper|broker|setup|install|daemon|server|plugin)",
    re.IGNORECASE,
)
SUBPROCESS_FLAG_RE = re.compile(r"--type=(?:renderer|gpu-process|utility)\b", re.IGNORECASE)
IDE_TOKEN_RE = re.compile(r"(?:^|[\s._-])ide(?:$|[\s._-])")
EXT_SUFFIX_RE = re.compile(r"\.(?:exe|app)$", re.IGNORECASE)

ROLE_MAP = {
    "entry": "Edit",
    "text": "Edit",
    "combo box": "ComboBox",
    "document web": "Document",
    "document frame": "Document",
    "page tab list": "Tab",
    "page tab": "TabItem",
    "push button": "Button",
    "toggle button": "Button",
    "panel": "Pane",
    "filler": "Pane",
    "scroll pane": "Pane",
    "split pane": "Pane",
    "grouping": "Group",
    "section": "Group",
    "tool bar": "ToolBar",
}

ALLOWED_ROLES = frozenset(ROLE_MAP.values())

PRUNED_RAW_ROLES = frozenset(
    {
        "tree",
        "menu bar",
        "menu",
        "status bar",
        "scroll bar",
    }
)

PRUNED_AIDS = frozenset(
    {
        "workbench.parts.titlebar",
        "workbench.parts.activitybar",
        "workbench.parts.sidebar",
        "workbench.parts.statusbar",
    }
)

PRUNED_CLASS_TOKENS = (
    "editor-instance",
    "monaco-list",
    "sticky-widget",
    "monaco-aria-container",
    "titlebar-drag-region",
    "part sidebar",
    "part activitybar",
    "minimap",
    "breadcrumbs",
)


def map_atspi_role(role_name):
    low = str(role_name or "").strip().lower()
    return ROLE_MAP.get(low, "")


def _classify_candidate(raw):
    low = EXT_SUFFIX_RE.sub("", str(raw or "").strip().lower())
    if not low or "antigravity" not in low:
        return ""
    if REJECT_TOKEN_RE.search(low):
        return ""
    if (
        low in ("antigravity ide", "antigravity-ide", "antigravity_ide", "com.google.antigravity.ide")
        or (low.startswith("antigravity") and IDE_TOKEN_RE.search(low))
    ):
        return "ide"
    if low in (
        "antigravity",
        "antigravity app",
        "antigravity-app",
        "antigravity_app",
        "antigravity desktop",
        "antigravity-desktop",
        "antigravity_desktop",
        "com.google.antigravity",
        "com.google.antigravity.app",
    ):
        return "app"
    return ""


def _extract_argv0(cmdline):
    raw = str(cmdline or "")
    if not raw.strip():
        return ""
    if "\x00" in raw:
        return raw.split("\x00", 1)[0].strip()
    return raw.strip().split(None, 1)[0]


def classify_antigravity_proc(comm="", cmdline="", app_name=""):
    cmd = str(cmdline or "").strip()
    if cmd and SUBPROCESS_FLAG_RE.search(cmd):
        return ""
    for candidate in (comm, app_name):
        text = str(candidate or "").strip()
        if text and "antigravity" in text.lower() and REJECT_TOKEN_RE.search(text):
            return ""
    argv0 = _extract_argv0(cmd) if cmd else ""
    if argv0 and "antigravity" in argv0.lower() and REJECT_TOKEN_RE.search(argv0):
        return ""
    for candidate in (comm, os.path.basename(argv0) if argv0 else "", app_name):
        kind = _classify_candidate(candidate)
        if kind:
            return kind
    return ""


def safe_rect(x, y, w, h):
    try:
        ix = int(x)
        iy = int(y)
        iw = int(w)
        ih = int(h)
    except (TypeError, ValueError, OverflowError):
        return None
    # Reject Chromium/GTK INT32_MIN/INT32_MAX sentinel rects.
    if abs(ix) >= MAX_COORD_ABS or abs(iy) >= MAX_COORD_ABS:
        return None
    if iw < 0 or ih < 0 or iw >= MAX_COORD_ABS or ih >= MAX_COORD_ABS:
        return None
    return (ix, iy, iw, ih)


def should_prune(raw_role, aid, cls):
    if raw_role in PRUNED_RAW_ROLES:
        return True
    if aid and aid in PRUNED_AIDS:
        return True
    if cls:
        for tok in PRUNED_CLASS_TOKENS:
            if tok in cls:
                return True
    return False


class ProcCache:
    def __init__(self, ttl=PROC_CACHE_TTL_S):
        self._ttl = ttl
        self._entries = {}

    def get(self, pid):
        if pid <= 0:
            return ("", "")
        now = time.monotonic()
        hit = self._entries.get(pid)
        if hit and (now - hit[2]) < self._ttl:
            return (hit[0], hit[1])
        if len(self._entries) > 256:
            self._entries.clear()
        comm = ""
        cmdline = ""
        try:
            with open(f"/proc/{pid}/comm", "rb") as f:
                comm = f.read(256).decode("utf-8", errors="ignore").strip()
        except OSError:
            pass
        try:
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                cmdline = f.read(4096).decode("utf-8", errors="ignore")
        except OSError:
            pass
        self._entries[pid] = (comm, cmdline, now)
        return (comm, cmdline)


class GiAtspiBackend:
    def __init__(self, atspi_mod):
        self.atspi = atspi_mod
        self.desktop = self.atspi.get_desktop(0)
        if self.desktop is None:
            raise RuntimeError("AT-SPI2 desktop unavailable")

    def get_children(self, node, limit=250):
        out = []
        try:
            count = min(int(node.get_child_count()), limit)
        except Exception:
            return out
        for i in range(count):
            try:
                child = node.get_child_at_index(i)
                if child is not None:
                    out.append(child)
            except Exception:
                continue
        return out

    def get_pid(self, app):
        try:
            return int(app.get_process_id())
        except Exception:
            return 0

    def get_name(self, node):
        try:
            name = node.get_name() or ""
            if not name:
                name = node.get_description() or ""
            return str(name)[:100]
        except Exception:
            return ""

    def get_role_name(self, node):
        try:
            return str(node.get_role_name() or "").strip().lower()
        except Exception:
            return ""

    def get_attributes(self, node):
        try:
            attrs = node.get_attributes()
            if isinstance(attrs, dict):
                return attrs
        except Exception:
            pass
        return {}

    def is_active_window(self, node):
        try:
            st = node.get_state_set()
            if st is None:
                return False
            return bool(
                st.contains(self.atspi.StateType.ACTIVE)
                or st.contains(self.atspi.StateType.FOCUSED)
            )
        except Exception:
            return False

    def get_extents(self, node):
        try:
            comp = node.get_component_iface()
            if comp is None:
                return None
            ext = comp.get_extents(self.atspi.CoordType.SCREEN)
            return safe_rect(ext.x, ext.y, ext.width, ext.height)
        except Exception:
            return None


class PyAtspiBackend:
    def __init__(self, pyatspi_mod):
        self.pyatspi = pyatspi_mod
        self.desktop = self.pyatspi.Registry.getDesktop(0)
        if self.desktop is None:
            raise RuntimeError("pyatspi desktop unavailable")

    def get_children(self, node, limit=250):
        out = []
        try:
            count = min(int(node.childCount), limit)
        except Exception:
            return out
        for i in range(count):
            try:
                child = node[i]
                if child is not None:
                    out.append(child)
            except Exception:
                continue
        return out

    def get_pid(self, app):
        try:
            return int(app.get_process_id())
        except Exception:
            return 0

    def get_name(self, node):
        try:
            name = getattr(node, "name", "") or ""
            if not name:
                name = getattr(node, "description", "") or ""
            return str(name)[:100]
        except Exception:
            return ""

    def get_role_name(self, node):
        try:
            return str(node.getRoleName() or "").strip().lower()
        except Exception:
            return ""

    def get_attributes(self, node):
        out = {}
        try:
            raw = node.getAttributes()
            if isinstance(raw, dict):
                return raw
            for item in raw or ():
                if ":" in item:
                    k, v = item.split(":", 1)
                    out[k.strip()] = v.strip()
        except Exception:
            pass
        return out

    def is_active_window(self, node):
        try:
            st = node.getState()
            return bool(
                st.contains(self.pyatspi.STATE_ACTIVE)
                or st.contains(self.pyatspi.STATE_FOCUSED)
            )
        except Exception:
            return False

    def get_extents(self, node):
        try:
            comp = node.queryComponent()
            ext = comp.getExtents(self.pyatspi.DESKTOP_COORDS)
            return safe_rect(ext.x, ext.y, ext.width, ext.height)
        except Exception:
            return None


def init_backend():
    try:
        import gi

        gi.require_version("Atspi", "2.0")
        from gi.repository import Atspi

        if Atspi.init() == 2:
            raise RuntimeError("AT-SPI2 bus unavailable")
        return GiAtspiBackend(Atspi)
    except Exception:
        pass
    try:
        import pyatspi

        return PyAtspiBackend(pyatspi)
    except Exception:
        return None


def find_focused_antigravity_window(backend, proc_cache):
    apps = backend.get_children(backend.desktop, limit=128)
    for app in apps:
        pid = backend.get_pid(app)
        app_name = backend.get_name(app)
        comm, cmdline = proc_cache.get(pid) if pid > 0 else ("", "")
        kind = classify_antigravity_proc(comm, cmdline, app_name)
        if not kind:
            continue
        for win in backend.get_children(app, limit=32):
            if not backend.is_active_window(win):
                continue
            ext = backend.get_extents(win)
            if not ext:
                continue
            l, t, w, h = ext
            if w > 300 and h > 200:
                return (win, kind, pid, (l, t, w, h))
    return None


def walk_tree(backend, root, win_rect, max_depth=24, max_nodes=1400):
    win_l, win_t, win_w, win_h = win_rect
    stack = [(root, 0)]
    els = []
    visited = 0

    while stack and visited < max_nodes:
        node, depth = stack.pop()
        visited += 1

        raw_role = backend.get_role_name(node)
        role = map_atspi_role(raw_role)
        attrs = backend.get_attributes(node)
        aid = str(attrs.get("id") or attrs.get("xml-id") or "")
        cls = str(attrs.get("class") or "")

        if role and role in ALLOWED_ROLES:
            ext = backend.get_extents(node)
            if ext:
                l, t, w, h = ext
                area = w * h if (w > 0 and h > 0) else 0
                in_win = (
                    w > 0
                    and h > 0
                    and l + w > win_l
                    and l < win_l + win_w
                    and t + h > win_t
                    and t < win_t + win_h
                )
                if area > 400 and in_win:
                    # Privacy: only read accessible name/description, never editable text contents.
                    name = backend.get_name(node)
                    els.append(
                        {
                            "role": role,
                            "name": name,
                            "aid": aid,
                            "cls": cls,
                            "rect": [l, t, w, h],
                        }
                    )

        if should_prune(raw_role, aid, cls):
            continue
        if depth >= max_depth:
            continue

        kids = backend.get_children(node, limit=250)
        for child in reversed(kids):
            stack.append((child, depth + 1))

    return els


def scan_foreground(backend, proc_cache, max_depth=24, max_nodes=1400):
    found = find_focused_antigravity_window(backend, proc_cache)
    if not found:
        return None
    win, kind, _pid, win_rect = found
    win_l, win_t, win_w, win_h = win_rect
    els = walk_tree(backend, win, win_rect, max_depth=max_depth, max_nodes=max_nodes)
    return {
        "coordSpace": "physical",
        "hwnd": 0,
        "kind": kind,
        "win": {"x": win_l, "y": win_t, "width": win_w, "height": win_h},
        "els": els,
    }


def main():
    # Fail open quietly with exit 0 when AT-SPI2 bindings or bus are unavailable.
    backend = init_backend()
    if backend is None:
        sys.exit(0)

    proc_cache = ProcCache()
    state_lock = threading.Lock()
    state = {"paused": True, "busy": False, "stopped": False}
    wake = threading.Event()

    def stdin_reader():
        try:
            for raw in sys.stdin:
                cmd = raw.strip()
                if not cmd:
                    continue
                with state_lock:
                    if cmd == "pause":
                        state["paused"] = True
                    elif cmd == "resume":
                        state["paused"] = False
                        wake.set()
                    elif cmd == "busy":
                        state["busy"] = True
                        wake.set()
                    elif cmd == "idle":
                        state["busy"] = False
                    elif cmd == "scan":
                        wake.set()
                    elif cmd == "quit":
                        state["stopped"] = True
                        wake.set()
                        return
        except Exception:
            pass
        with state_lock:
            state["stopped"] = True
        wake.set()

    reader = threading.Thread(target=stdin_reader, daemon=True)
    reader.start()

    prev_hash = ""

    while True:
        with state_lock:
            stopped = state["stopped"]
            paused = state["paused"]
            busy = state["busy"]

        if stopped:
            break
        if paused:
            wake.wait(0.25)
            wake.clear()
            continue

        t0 = time.monotonic()
        try:
            body = scan_foreground(backend, proc_cache, max_depth=24, max_nodes=1400)
        except Exception:
            body = None

        if body is not None:
            body_json = json.dumps(body, separators=(",", ":"), ensure_ascii=False)
            digest = hashlib.sha256(body_json.encode("utf-8")).hexdigest()
            if digest != prev_hash:
                prev_hash = digest
                payload = {"ts": int(time.time() * 1000), **body}
                try:
                    sys.stdout.write(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n")
                    sys.stdout.flush()
                except BrokenPipeError:
                    break

        elapsed_s = time.monotonic() - t0
        target_s = 1.2 if busy else 4.0
        sleep_s = max(0.25, target_s - elapsed_s)
        wake.wait(sleep_s)
        wake.clear()


if __name__ == "__main__":
    main()
