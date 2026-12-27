#!/usr/bin/env python3
import collections
import ctypes
from ctypes import (
    CFUNCTYPE,
    POINTER,
    Structure,
    Union,
    byref,
    c_char,
    c_char_p,
    c_int,
    c_long,
    c_short,
    c_uint,
    c_ulong,
    c_void_p,
)
import json
import os
import re
import sys
import threading
import time

ANY_PROPERTY_TYPE = 0
XA_ATOM = 4
XA_CARDINAL = 6
XA_STRING = 31
XA_WINDOW = 33
CLIENT_MESSAGE = 33
SUBSTRUCTURE_NOTIFY_MASK = 1 << 19
SUBSTRUCTURE_REDIRECT_MASK = 1 << 20

PROC_CACHE_TTL_S = 10.0

REJECT_TOKEN_RE = re.compile(
    r"(?:tool|updater|update|crash|helper|broker|setup|install|daemon|server|plugin)",
    re.IGNORECASE,
)
SUBPROCESS_FLAG_RE = re.compile(r"--type=(?:renderer|gpu-process|utility)\b", re.IGNORECASE)
IDE_TOKEN_RE = re.compile(r"(?:^|[\s._-])ide(?:$|[\s._-])")
EXT_SUFFIX_RE = re.compile(r"\.(?:exe|app)$", re.IGNORECASE)

NOTIFICATION_DAEMONS = frozenset(
    {
        "dunst",
        "mako",
        "swaync",
        "xfce4-notifyd",
        "mate-notification-daemon",
        "notification-daemon",
        "notify-osd",
        # /proc/<pid>/comm truncates process names to 15 bytes on Linux.
        "mate-notificati",
        "notification-da",
    }
)


class XClientMessageData(Union):
    _fields_ = [
        ("b", c_char * 20),
        ("s", c_short * 10),
        ("l", c_long * 5),
    ]


class XClientMessageEvent(Structure):
    _fields_ = [
        ("type", c_int),
        ("serial", c_ulong),
        ("send_event", c_int),
        ("display", c_void_p),
        ("window", c_ulong),
        ("message_type", c_ulong),
        ("format", c_int),
        ("data", XClientMessageData),
    ]


class XEvent(Union):
    _fields_ = [
        ("type", c_int),
        ("xclient", XClientMessageEvent),
        ("pad", c_long * 24),
    ]


XERROR_HANDLER_TYPE = CFUNCTYPE(c_int, c_void_p, c_void_p)


def _ignore_x11_error(_dpy, _ev):
    return 0


# Keep a module-level reference so GC does not free the C callback while libX11 holds it.
_X11_ERROR_HANDLER_CB = XERROR_HANDLER_TYPE(_ignore_x11_error)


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
    trimmed = raw.strip()
    if trimmed and trimmed[0] in ("'", '"'):
        q = trimmed[0]
        end = trimmed.find(q, 1)
        if end > 1:
            return trimmed[1:end]
    return trimmed.split(None, 1)[0]


def classify_antigravity_proc(comm="", cmdline=""):
    name = str(comm or "").strip()
    cmd = str(cmdline or "").strip()
    if cmd and SUBPROCESS_FLAG_RE.search(cmd):
        return ""
    if "antigravity" in name.lower() and REJECT_TOKEN_RE.search(name):
        return ""

    argv0 = _extract_argv0(cmd) if cmd else ""
    if argv0 and "antigravity" in argv0.lower() and REJECT_TOKEN_RE.search(argv0):
        return ""

    kind = _classify_candidate(name)
    if kind:
        return kind
    if argv0:
        return _classify_candidate(os.path.basename(argv0))
    return ""


def is_own_nene_title(title):
    low = str(title or "").strip().lower()
    if not low:
        return False
    if low in ("nene & muka overlay", "nene & muka dock", "nene & muka stream"):
        return True
    return (
        low.startswith("nene & muka \u2014")
        or low.startswith("nene & muka -")
        or low.startswith("nene & muka agent")
    )


def is_notification_daemon(comm="", cmdline=""):
    c_low = str(comm or "").strip().lower()
    if c_low in NOTIFICATION_DAEMONS:
        return True
    argv0 = _extract_argv0(cmdline)
    if argv0 and os.path.basename(argv0).lower() in NOTIFICATION_DAEMONS:
        return True
    return False


def select_target_index(wins, last_active_hwnd=0, preferred_ws=""):
    if not wins:
        return -1
    for i, w in enumerate(wins):
        if w.get("focused"):
            return i
    if last_active_hwnd > 0:
        for i, w in enumerate(wins):
            if w.get("hwnd") == last_active_hwnd:
                return i
    if preferred_ws:
        needle = preferred_ws.lower()
        for i, w in enumerate(wins):
            title = w.get("title") or ""
            if needle in title.lower():
                return i
    for i, w in enumerate(wins):
        if not w.get("minimized"):
            return i
    return 0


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


def load_libx11():
    lib = ctypes.CDLL("libX11.so.6")
    lib.XOpenDisplay.argtypes = [c_char_p]
    lib.XOpenDisplay.restype = c_void_p

    lib.XCloseDisplay.argtypes = [c_void_p]
    lib.XCloseDisplay.restype = c_int

    lib.XDefaultRootWindow.argtypes = [c_void_p]
    lib.XDefaultRootWindow.restype = c_ulong

    lib.XInternAtom.argtypes = [c_void_p, c_char_p, c_int]
    lib.XInternAtom.restype = c_ulong

    lib.XGetWindowProperty.argtypes = [
        c_void_p,
        c_ulong,
        c_ulong,
        c_long,
        c_long,
        c_int,
        c_ulong,
        POINTER(c_ulong),
        POINTER(c_int),
        POINTER(c_ulong),
        POINTER(c_ulong),
        POINTER(c_void_p),
    ]
    lib.XGetWindowProperty.restype = c_int

    lib.XFree.argtypes = [c_void_p]
    lib.XFree.restype = c_int

    lib.XGetGeometry.argtypes = [
        c_void_p,
        c_ulong,
        POINTER(c_ulong),
        POINTER(c_int),
        POINTER(c_int),
        POINTER(c_uint),
        POINTER(c_uint),
        POINTER(c_uint),
        POINTER(c_uint),
    ]
    lib.XGetGeometry.restype = c_int

    lib.XTranslateCoordinates.argtypes = [
        c_void_p,
        c_ulong,
        c_ulong,
        c_int,
        c_int,
        POINTER(c_int),
        POINTER(c_int),
        POINTER(c_ulong),
    ]
    lib.XTranslateCoordinates.restype = c_int

    lib.XSendEvent.argtypes = [c_void_p, c_ulong, c_int, c_long, c_void_p]
    lib.XSendEvent.restype = c_int

    lib.XMapRaised.argtypes = [c_void_p, c_ulong]
    lib.XMapRaised.restype = c_int

    lib.XFlush.argtypes = [c_void_p]
    lib.XFlush.restype = c_int

    lib.XSetErrorHandler.argtypes = [c_void_p]
    lib.XSetErrorHandler.restype = c_void_p
    return lib


class X11Client:
    def __init__(self):
        self.lib = load_libx11()
        self.lib.XSetErrorHandler(ctypes.cast(_X11_ERROR_HANDLER_CB, c_void_p))
        self.dpy = self.lib.XOpenDisplay(None)
        if not self.dpy:
            raise RuntimeError("XOpenDisplay failed")
        self.root = self.lib.XDefaultRootWindow(self.dpy)
        self.atoms = {
            name: self.lib.XInternAtom(self.dpy, name.encode("ascii"), 0)
            for name in (
                "_NET_CLIENT_LIST",
                "_NET_ACTIVE_WINDOW",
                "_NET_WM_PID",
                "_NET_WM_NAME",
                "UTF8_STRING",
                "WM_NAME",
                "_NET_WM_STATE",
                "_NET_WM_STATE_HIDDEN",
                "_NET_WM_WINDOW_TYPE",
                "_NET_WM_WINDOW_TYPE_NOTIFICATION",
                "_NET_FRAME_EXTENTS",
                "WM_TRANSIENT_FOR",
            )
        }

    def close(self):
        if self.dpy:
            try:
                self.lib.XCloseDisplay(self.dpy)
            except Exception:
                pass
            self.dpy = None

    def _get_prop(self, win, prop_atom, req_type=ANY_PROPERTY_TYPE, max_words=1024):
        actual_type = c_ulong(0)
        actual_fmt = c_int(0)
        nitems = c_ulong(0)
        bytes_after = c_ulong(0)
        prop_ptr = c_void_p(None)
        status = self.lib.XGetWindowProperty(
            self.dpy,
            c_ulong(win),
            c_ulong(prop_atom),
            0,
            max_words,
            0,
            c_ulong(req_type),
            byref(actual_type),
            byref(actual_fmt),
            byref(nitems),
            byref(bytes_after),
            byref(prop_ptr),
        )
        try:
            if status != 0 or not prop_ptr.value or nitems.value == 0:
                return (0, 0, None)
            fmt = actual_fmt.value
            count = nitems.value
            if fmt == 32:
                # Xlib unpacks 32-bit properties into unsigned long elements on 64-bit hosts.
                arr = ctypes.cast(prop_ptr, POINTER(c_ulong))
                return (actual_type.value, fmt, [int(arr[i]) for i in range(count)])
            if fmt == 8:
                raw = ctypes.string_at(prop_ptr, count)
                return (actual_type.value, fmt, raw)
            return (actual_type.value, fmt, None)
        finally:
            if prop_ptr.value:
                self.lib.XFree(prop_ptr)

    def get_client_list(self):
        _, _, vals = self._get_prop(self.root, self.atoms["_NET_CLIENT_LIST"], XA_WINDOW, 4096)
        return vals if isinstance(vals, list) else []

    def get_active_window(self):
        _, _, vals = self._get_prop(self.root, self.atoms["_NET_ACTIVE_WINDOW"], XA_WINDOW, 2)
        if isinstance(vals, list) and vals:
            return int(vals[0])
        return 0

    def get_pid(self, win):
        _, _, vals = self._get_prop(win, self.atoms["_NET_WM_PID"], XA_CARDINAL, 2)
        if isinstance(vals, list) and vals:
            return int(vals[0])
        return 0

    def get_transient_for(self, win):
        _, _, vals = self._get_prop(win, self.atoms["WM_TRANSIENT_FOR"], XA_WINDOW, 2)
        if isinstance(vals, list) and vals:
            return int(vals[0])
        return 0

    def get_title(self, win):
        _, fmt, raw = self._get_prop(win, self.atoms["_NET_WM_NAME"], self.atoms["UTF8_STRING"], 256)
        if fmt == 8 and isinstance(raw, bytes):
            return raw.decode("utf-8", errors="ignore").rstrip("\x00")
        _, fmt, raw = self._get_prop(win, self.atoms["WM_NAME"], ANY_PROPERTY_TYPE, 256)
        if fmt == 8 and isinstance(raw, bytes):
            return raw.decode("utf-8", errors="ignore").rstrip("\x00")
        return ""

    def get_atom_list(self, win, atom_name):
        _, _, vals = self._get_prop(win, self.atoms[atom_name], XA_ATOM, 64)
        return vals if isinstance(vals, list) else []

    def get_frame_extents(self, win):
        _, _, vals = self._get_prop(win, self.atoms["_NET_FRAME_EXTENTS"], XA_CARDINAL, 4)
        if isinstance(vals, list) and len(vals) >= 4:
            # Clamp suspicious WM values so corrupted extents cannot explode overlay bounds.
            ext = [v if 0 <= v < 200 else 0 for v in vals[:4]]
            return (ext[0], ext[1], ext[2], ext[3])
        return (0, 0, 0, 0)

    def get_rect(self, win):
        root_ret = c_ulong(0)
        x_ret = c_int(0)
        y_ret = c_int(0)
        w_ret = c_uint(0)
        h_ret = c_uint(0)
        bw_ret = c_uint(0)
        depth_ret = c_uint(0)
        ok = self.lib.XGetGeometry(
            self.dpy,
            c_ulong(win),
            byref(root_ret),
            byref(x_ret),
            byref(y_ret),
            byref(w_ret),
            byref(h_ret),
            byref(bw_ret),
            byref(depth_ret),
        )
        if not ok:
            return None
        dest_x = c_int(0)
        dest_y = c_int(0)
        child_ret = c_ulong(0)
        translated = self.lib.XTranslateCoordinates(
            self.dpy,
            c_ulong(win),
            c_ulong(self.root),
            0,
            0,
            byref(dest_x),
            byref(dest_y),
            byref(child_ret),
        )
        if not translated:
            return None
        ext_l, ext_r, ext_t, ext_b = self.get_frame_extents(win)
        left = int(dest_x.value) - ext_l
        top = int(dest_y.value) - ext_t
        width = int(w_ret.value) + ext_l + ext_r
        height = int(h_ret.value) + ext_t + ext_b
        return (left, top, width, height)

    def activate_window(self, target_xid, active_xid=0, minimized=False):
        if target_xid <= 0:
            return False
        if minimized:
            self.lib.XMapRaised(self.dpy, c_ulong(target_xid))
        ev = XEvent()
        ev.xclient.type = CLIENT_MESSAGE
        ev.xclient.serial = 0
        ev.xclient.send_event = 1
        ev.xclient.display = self.dpy
        ev.xclient.window = c_ulong(target_xid)
        ev.xclient.message_type = c_ulong(self.atoms["_NET_ACTIVE_WINDOW"])
        ev.xclient.format = 32
        ev.xclient.data.l[0] = 1
        ev.xclient.data.l[1] = 0
        ev.xclient.data.l[2] = int(active_xid) if active_xid > 0 else 0
        ev.xclient.data.l[3] = 0
        ev.xclient.data.l[4] = 0
        mask = SUBSTRUCTURE_REDIRECT_MASK | SUBSTRUCTURE_NOTIFY_MASK
        sent = self.lib.XSendEvent(self.dpy, c_ulong(self.root), 0, mask, byref(ev))
        self.lib.XFlush(self.dpy)
        return bool(sent)


def emit_json(obj):
    try:
        sys.stdout.write(json.dumps(obj, separators=(",", ":"), ensure_ascii=False) + "\n")
        sys.stdout.flush()
        return True
    except BrokenPipeError:
        return False


def main():
    try:
        self_pid = int(os.environ.get("MUKA_SELF_PID", "0") or "0")
    except ValueError:
        self_pid = 0

    try:
        x11 = X11Client()
    except Exception:
        sys.exit(1)

    proc_cache = ProcCache()
    cmd_lock = threading.Lock()
    cmd_queue = collections.deque()
    wake_event = threading.Event()
    stopped = threading.Event()

    def stdin_reader():
        try:
            for raw in sys.stdin:
                cmd = raw.strip()
                if not cmd:
                    continue
                if cmd == "quit":
                    stopped.set()
                    wake_event.set()
                    return
                with cmd_lock:
                    cmd_queue.append(cmd)
                wake_event.set()
        except Exception:
            pass
        stopped.set()
        wake_event.set()

    reader = threading.Thread(target=stdin_reader, daemon=True)
    reader.start()

    preferred_ws = ""
    last_active_hwnd = 0
    last_target_hwnd = 0
    prev_line = ""
    stable_ticks = 0

    def collect_windows(active_xid):
        wins = []
        win_map = {}
        hidden_atom = x11.atoms["_NET_WM_STATE_HIDDEN"]
        for xid in x11.get_client_list():
            if xid <= 0:
                continue
            pid = x11.get_pid(xid)
            if pid <= 0 or (self_pid > 0 and pid == self_pid):
                continue
            comm, cmdline = proc_cache.get(pid)
            kind = classify_antigravity_proc(comm, cmdline)
            if not kind:
                continue
            title = x11.get_title(xid)
            if is_own_nene_title(title):
                continue
            states = x11.get_atom_list(xid, "_NET_WM_STATE")
            minimized = hidden_atom in states
            if minimized:
                left = top = width = height = 0
            else:
                rect = x11.get_rect(xid)
                if not rect:
                    continue
                left, top, width, height = rect
                if width < 260 or height < 180:
                    continue
            entry = {
                "hwnd": int(xid),
                "pid": pid,
                "kind": kind,
                "title": title,
                "minimized": minimized,
                "focused": (int(xid) == active_xid and not minimized),
                "left": left,
                "top": top,
                "width": width,
                "height": height,
            }
            wins.append(entry)
            win_map[int(xid)] = entry
        return wins, win_map

    def is_fg_owned_by_target(active_xid, fg_pid, target):
        if active_xid <= 0 or target["minimized"]:
            return False
        if active_xid == target["hwnd"]:
            return True
        if is_own_nene_title(x11.get_title(active_xid)):
            return False
        transient = x11.get_transient_for(active_xid)
        if transient > 0 and transient == target["hwnd"]:
            return True
        if fg_pid > 0 and fg_pid == target["pid"]:
            return True
        if fg_pid > 0:
            comm, cmdline = proc_cache.get(fg_pid)
            if classify_antigravity_proc(comm, cmdline) == target["kind"]:
                return True
        return False

    def is_fg_notification(active_xid, fg_pid):
        if active_xid > 0:
            wtypes = x11.get_atom_list(active_xid, "_NET_WM_WINDOW_TYPE")
            if x11.atoms["_NET_WM_WINDOW_TYPE_NOTIFICATION"] in wtypes:
                return True
        if fg_pid > 0:
            comm, cmdline = proc_cache.get(fg_pid)
            if is_notification_daemon(comm, cmdline):
                return True
        return False

    try:
        while not stopped.is_set():
            cmds = []
            with cmd_lock:
                while cmd_queue:
                    cmds.append(cmd_queue.popleft())

            for cmd in cmds:
                if cmd.startswith("ws "):
                    preferred_ws = cmd[3:].strip()
                    stable_ticks = 0
                elif cmd == "focus" or cmd.startswith("focus "):
                    req = 0
                    if len(cmd) > 6:
                        try:
                            req = int(cmd[6:].strip())
                        except ValueError:
                            req = 0
                    active_xid = x11.get_active_window()
                    wins, win_map = collect_windows(active_xid)
                    target = win_map.get(req) if req > 0 else None
                    if not target and last_target_hwnd > 0:
                        target = win_map.get(last_target_hwnd)
                    if not target and wins:
                        idx = select_target_index(wins, last_active_hwnd, preferred_ws)
                        if idx >= 0:
                            target = wins[idx]
                    if target:
                        ok = x11.activate_window(target["hwnd"], active_xid, target["minimized"])
                        if ok:
                            last_target_hwnd = target["hwnd"]
                            last_active_hwnd = target["hwnd"]
                        emit_json({"focusResult": ok, "hwnd": target["hwnd"]})
                    else:
                        emit_json({"focusResult": False, "hwnd": last_target_hwnd})
                    stable_ticks = 0

            if stopped.is_set():
                break

            active_xid = x11.get_active_window()
            wins, _ = collect_windows(active_xid)
            idx = select_target_index(wins, last_active_hwnd, preferred_ws)

            if idx < 0:
                last_target_hwnd = 0
                payload = {"found": False, "coordSpace": "physical", "windows": []}
            else:
                target = wins[idx]
                if target["focused"]:
                    last_active_hwnd = target["hwnd"]
                last_target_hwnd = target["hwnd"]

                fg_pid = x11.get_pid(active_xid) if active_xid > 0 else 0
                self_focused = self_pid > 0 and fg_pid == self_pid
                owned_popup = (not target["focused"]) and (not self_focused) and is_fg_owned_by_target(active_xid, fg_pid, target)
                is_toast = (not target["focused"]) and (not self_focused) and (not owned_popup) and is_fg_notification(active_xid, fg_pid)

                if target["focused"] or owned_popup:
                    fg_kind = "target"
                elif self_focused:
                    fg_kind = "self"
                elif is_toast:
                    fg_kind = "shell-toast"
                else:
                    fg_kind = "other-app"

                effective_focused = target["focused"] or owned_popup or (is_toast and not target["minimized"])
                out_wins = [
                    {
                        "hwnd": w["hwnd"],
                        "kind": w["kind"],
                        "title": w["title"],
                        "left": w["left"],
                        "top": w["top"],
                        "width": w["width"],
                        "height": w["height"],
                        "minimized": w["minimized"],
                        "focused": bool(w["focused"] or (i == idx and effective_focused)),
                    }
                    for i, w in enumerate(wins)
                ]
                payload = {
                    "found": True,
                    "hwnd": target["hwnd"],
                    "kind": target["kind"],
                    "title": target["title"],
                    "minimized": target["minimized"],
                    "focused": effective_focused,
                    "selfFocused": self_focused,
                    "fgKind": fg_kind,
                    "coordSpace": "physical",
                    "left": target["left"],
                    "top": target["top"],
                    "width": target["width"],
                    "height": target["height"],
                    "windows": out_wins,
                }

            line = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
            if line != prev_line:
                prev_line = line
                stable_ticks = 0
                try:
                    sys.stdout.write(line + "\n")
                    sys.stdout.flush()
                except BrokenPipeError:
                    break
            elif stable_ticks < 40:
                stable_ticks += 1

            wait_s = 0.09 if stable_ticks < 8 else (0.15 if stable_ticks < 24 else 0.22)
            wake_event.wait(wait_s)
            wake_event.clear()
    finally:
        x11.close()


if __name__ == "__main__":
    main()
