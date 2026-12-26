import AppKit
import ApplicationServices
import CommonCrypto
import Foundation

// Fail open silently when Accessibility permission has not been granted; never trigger an OS prompt.
if !AXIsProcessTrusted() {
  exit(0)
}

final class ScannerState: @unchecked Sendable {
  private let lock = NSLock()
  private let wakeSem = DispatchSemaphore(value: 0)
  private var paused = true
  private var busy = false
  private var stopped = false

  func setPaused(_ value: Bool) {
    lock.lock()
    paused = value
    lock.unlock()
    if !value { wakeSem.signal() }
  }

  func setBusy(_ value: Bool) {
    lock.lock()
    busy = value
    lock.unlock()
    if value { wakeSem.signal() }
  }

  func wake() {
    wakeSem.signal()
  }

  func stop() {
    lock.lock()
    stopped = true
    lock.unlock()
    wakeSem.signal()
  }

  func snapshot() -> (paused: Bool, busy: Bool, stopped: Bool) {
    lock.lock()
    let s = (paused, busy, stopped)
    lock.unlock()
    return s
  }

  func wait(ms: Int) {
    _ = wakeSem.wait(timeout: .now() + .milliseconds(max(1, ms)))
  }
}

private let rejectTokens = [
  "tool", "updater", "update", "crash", "helper", "broker",
  "setup", "install", "daemon", "server", "plugin",
]

private let allowedRoles: Set<String> = [
  "Edit", "ComboBox", "Document", "Tab", "TabItem",
  "Pane", "Group", "Button", "ToolBar", "Custom",
]

private let prunedAids: Set<String> = [
  "workbench.parts.titlebar",
  "workbench.parts.activitybar",
  "workbench.parts.sidebar",
  "workbench.parts.statusbar",
]

private let prunedClassTokens = [
  "editor-instance",
  "monaco-list",
  "sticky-widget",
  "monaco-aria-container",
  "titlebar-drag-region",
  "part sidebar",
  "part activitybar",
  "minimap",
  "breadcrumbs",
]

private func containsRejectToken(_ low: String) -> Bool {
  for tok in rejectTokens where low.contains(tok) {
    return true
  }
  return false
}

private func hasIdeBoundaryToken(_ low: String) -> Bool {
  let parts = low.split { ch in
    ch == " " || ch == "\t" || ch == "." || ch == "_" || ch == "-"
  }
  return parts.contains("ide")
}

private func stripExt(_ raw: String) -> String {
  if raw.hasSuffix(".app") { return String(raw.dropLast(4)) }
  if raw.hasSuffix(".exe") { return String(raw.dropLast(4)) }
  return raw
}

private func classifyCandidate(_ raw: String) -> String {
  let low = stripExt(raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
  if low.isEmpty || !low.contains("antigravity") { return "" }
  if containsRejectToken(low) { return "" }

  if low == "antigravity ide" || low == "antigravity-ide" || low == "antigravity_ide" ||
     low == "com.google.antigravity.ide" ||
     (low.hasPrefix("antigravity") && hasIdeBoundaryToken(low)) {
    return "ide"
  }
  if low == "antigravity" || low == "antigravity app" || low == "antigravity-app" ||
     low == "antigravity_app" || low == "com.google.antigravity" ||
     low == "com.google.antigravity.app" {
    return "app"
  }
  return ""
}

private func classifyAntigravityApp(name: String, bundleId: String) -> String {
  let nLow = name.lowercased()
  let bLow = bundleId.lowercased()
  if nLow.contains("antigravity") && containsRejectToken(nLow) { return "" }
  if bLow.contains("antigravity") && containsRejectToken(bLow) { return "" }
  let byName = classifyCandidate(name)
  if !byName.isEmpty { return byName }
  return classifyCandidate(bundleId)
}

private func mapMacAxRole(_ axRole: String, _ axSubrole: String) -> String {
  let role = axRole.trimmingCharacters(in: .whitespacesAndNewlines)
  let sub = axSubrole.trimmingCharacters(in: .whitespacesAndNewlines)
  if role.isEmpty { return "" }
  if sub == "AXTabButton" { return "TabItem" }

  switch role {
  case "AXTextArea", "AXTextField", "AXSearchField":
    return "Edit"
  case "AXComboBox", "AXPopUpButton":
    return "ComboBox"
  case "AXWebArea", "AXDocument":
    return "Document"
  case "AXTabGroup":
    return "Tab"
  case "AXTab":
    return "TabItem"
  case "AXSplitGroup", "AXScrollArea", "AXSheet", "AXPopover", "AXLayoutArea":
    return "Pane"
  case "AXGroup", "AXSection", "AXBox", "AXRegion", "AXList", "AXOutline":
    return "Group"
  case "AXButton", "AXMenuButton", "AXCheckBox", "AXDisclosureTriangle", "AXRadioButton":
    return "Button"
  case "AXToolbar":
    return "ToolBar"
  case "AXUnknown", "AXGenericElement", "AXCustom":
    return "Custom"
  default:
    return ""
  }
}

private func jsonEscape(_ s: String) -> String {
  if s.isEmpty { return "" }
  var out = ""
  out.reserveCapacity(s.count + 8)
  for scalar in s.unicodeScalars {
    switch scalar.value {
    case 0x5C: out.append("\\\\")
    case 0x22: out.append("\\\"")
    case 0x0A: out.append("\\n")
    case 0x0D: out.append("\\r")
    case 0x09: out.append("\\t")
    case 0x20...: out.append(Character(scalar))
    default: continue
    }
  }
  return out
}

private func sha256Hex(_ text: String) -> String {
  let data = Data(text.utf8)
  var digest = [UInt8](repeating: 0, count: Int(CC_SHA256_DIGEST_LENGTH))
  data.withUnsafeBytes { raw in
    _ = CC_SHA256(raw.baseAddress, CC_LONG(data.count), &digest)
  }
  return digest.map { String(format: "%02x", $0) }.joined()
}

private func copyAttr(_ el: AXUIElement, _ attr: String) -> AnyObject? {
  var value: CFTypeRef?
  let err = AXUIElementCopyAttributeValue(el, attr as CFString, &value)
  if err != .success { return nil }
  return value
}

private func copyStringAttr(_ el: AXUIElement, _ attr: String) -> String {
  return (copyAttr(el, attr) as? String) ?? ""
}

private func copyPointAttr(_ el: AXUIElement, _ attr: String) -> CGPoint? {
  guard let raw = copyAttr(el, attr), CFGetTypeID(raw) == AXValueGetTypeID() else { return nil }
  let axVal = raw as! AXValue
  guard AXValueGetType(axVal) == .cgPoint else { return nil }
  var pt = CGPoint.zero
  return AXValueGetValue(axVal, .cgPoint, &pt) ? pt : nil
}

private func copySizeAttr(_ el: AXUIElement, _ attr: String) -> CGSize? {
  guard let raw = copyAttr(el, attr), CFGetTypeID(raw) == AXValueGetTypeID() else { return nil }
  let axVal = raw as! AXValue
  guard AXValueGetType(axVal) == .cgSize else { return nil }
  var sz = CGSize.zero
  return AXValueGetValue(axVal, .cgSize, &sz) ? sz : nil
}

private func copyClassList(_ el: AXUIElement) -> String {
  if let arr = copyAttr(el, "AXDOMClassList") as? [String], !arr.isEmpty {
    return arr.joined(separator: " ")
  }
  if let str = copyAttr(el, "AXDOMClassList") as? String {
    return str
  }
  return ""
}

private func copyElementName(_ el: AXUIElement) -> String {
  for attr in [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute] {
    let v = copyStringAttr(el, attr)
    if !v.isEmpty {
      return v.count > 100 ? String(v.prefix(100)) : v
    }
  }
  return ""
}

private func shouldPrune(axRole: String, aid: String, cls: String) -> Bool {
  if axRole == "AXOutline" || axRole == "AXMenuBar" || axRole == "AXMenu" || axRole == "AXScrollBar" {
    return true
  }
  if !aid.isEmpty && prunedAids.contains(aid) { return true }
  if cls.isEmpty { return false }
  for tok in prunedClassTokens where cls.contains(tok) {
    return true
  }
  return false
}

private let maxCoordAbs: CGFloat = 1_000_000

// Chromium AX nodes can report huge sentinel floats; clamp range before Int conversion to avoid traps.
private func safeRect(_ pt: CGPoint, _ sz: CGSize) -> (l: Int, t: Int, w: Int, h: Int)? {
  guard pt.x.isFinite, pt.y.isFinite, sz.width.isFinite, sz.height.isFinite else { return nil }
  guard abs(pt.x) < maxCoordAbs, abs(pt.y) < maxCoordAbs else { return nil }
  guard sz.width >= 0, sz.height >= 0, sz.width < maxCoordAbs, sz.height < maxCoordAbs else { return nil }
  return (
    Int(pt.x.rounded()),
    Int(pt.y.rounded()),
    Int(sz.width.rounded()),
    Int(sz.height.rounded())
  )
}

private func findWindowId(pid: pid_t, x: Int, y: Int, w: Int, h: Int) -> Int {
  let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
  guard let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] else {
    return Int(pid)
  }
  var bestId = Int(pid)
  var bestDist = Int.max
  for info in list {
    guard let ownerPid = (info[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value, ownerPid == pid else { continue }
    guard let layer = (info[kCGWindowLayer as String] as? NSNumber)?.intValue, layer == 0 else { continue }
    guard let wid = (info[kCGWindowNumber as String] as? NSNumber)?.intValue, wid > 0 else { continue }
    var dist = 0
    if let b = info[kCGWindowBounds as String] as? [String: Any] {
      let rx = (b["X"] as? NSNumber)?.doubleValue ?? 0
      let ry = (b["Y"] as? NSNumber)?.doubleValue ?? 0
      let rw = (b["Width"] as? NSNumber)?.doubleValue ?? 0
      let rh = (b["Height"] as? NSNumber)?.doubleValue ?? 0
      if let r = safeRect(CGPoint(x: rx, y: ry), CGSize(width: rw, height: rh)) {
        dist = abs(r.l - x) + abs(r.t - y) + abs(r.w - w) + abs(r.h - h)
      }
    }
    if dist < bestDist {
      bestDist = dist
      bestId = wid
    }
  }
  return bestId
}

private func walkTree(
  root: AXUIElement,
  winL: Int,
  winT: Int,
  winW: Int,
  winH: Int,
  maxDepth: Int,
  maxNodes: Int
) -> String {
  var stack: [(AXUIElement, Int)] = [(root, 0)]
  var out = "["
  out.reserveCapacity(4096)
  var first = true
  var visited = 0

  while !stack.isEmpty && visited < maxNodes {
    let (el, depth) = stack.removeLast()
    visited += 1

    let axRole = copyStringAttr(el, kAXRoleAttribute)
    let axSubrole = copyStringAttr(el, kAXSubroleAttribute)
    let role = mapMacAxRole(axRole, axSubrole)
    let aidRaw = copyStringAttr(el, "AXDOMIdentifier")
    let aid = aidRaw.isEmpty ? copyStringAttr(el, kAXIdentifierAttribute) : aidRaw
    let cls = copyClassList(el)

    if !role.isEmpty && allowedRoles.contains(role) {
      if let pt = copyPointAttr(el, kAXPositionAttribute),
         let sz = copySizeAttr(el, kAXSizeAttribute),
         let rect = safeRect(pt, sz) {
        let l = rect.l
        let t = rect.t
        let w = rect.w
        let h = rect.h
        let area = w > 0 && h > 0 ? w * h : 0
        let inWin = w > 0 && h > 0 && l + w > winL && l < winL + winW && t + h > winT && t < winT + winH
        if area > 400 && inWin {
          let name = copyElementName(el)
          if !first { out.append(",") }
          first = false
          out.append("{\"role\":\"")
          out.append(jsonEscape(role))
          out.append("\",\"name\":\"")
          out.append(jsonEscape(name))
          out.append("\",\"aid\":\"")
          out.append(jsonEscape(aid))
          out.append("\",\"cls\":\"")
          out.append(jsonEscape(cls))
          out.append("\",\"rect\":[")
          out.append("\(l),\(t),\(w),\(h)]}")
        }
      }
    }

    if shouldPrune(axRole: axRole, aid: aid, cls: cls) { continue }
    if depth >= maxDepth { continue }

    if let kids = copyAttr(el, kAXChildrenAttribute) as? [AXUIElement], !kids.isEmpty {
      let count = min(kids.count, 250)
      var idx = count - 1
      while idx >= 0 {
        stack.append((kids[idx], depth + 1))
        idx -= 1
      }
    }
  }

  out.append("]")
  return out
}

private func scanForeground(maxDepth: Int = 24, maxNodes: Int = 1400) -> String? {
  guard let front = NSWorkspace.shared.frontmostApplication else { return nil }
  let name = front.localizedName ?? ""
  let bundleId = front.bundleIdentifier ?? ""
  let kind = classifyAntigravityApp(name: name, bundleId: bundleId)
  if kind.isEmpty { return nil }

  let pid = front.processIdentifier
  let appEl = AXUIElementCreateApplication(pid)

  var winEl: AXUIElement?
  if let focused = copyAttr(appEl, kAXFocusedWindowAttribute),
     CFGetTypeID(focused) == AXUIElementGetTypeID() {
    winEl = (focused as! AXUIElement)
  } else if let windows = copyAttr(appEl, kAXWindowsAttribute) as? [AXUIElement], let first = windows.first {
    winEl = first
  }
  guard let targetWin = winEl else { return nil }

  guard let pt = copyPointAttr(targetWin, kAXPositionAttribute),
        let sz = copySizeAttr(targetWin, kAXSizeAttribute),
        let winRect = safeRect(pt, sz) else {
    return nil
  }
  let winL = winRect.l
  let winT = winRect.t
  let winW = winRect.w
  let winH = winRect.h
  if winW <= 300 || winH <= 200 { return nil }

  let hwnd = findWindowId(pid: pid, x: winL, y: winT, w: winW, h: winH)
  let elsJson = walkTree(
    root: targetWin,
    winL: winL,
    winT: winT,
    winW: winW,
    winH: winH,
    maxDepth: maxDepth,
    maxNodes: maxNodes
  )
  if elsJson.count < 2 { return nil }

  return "\"coordSpace\":\"dip\",\"hwnd\":\(hwnd),\"kind\":\"\(kind)\",\"win\":{\"x\":\(winL),\"y\":\(winT),\"width\":\(winW),\"height\":\(winH)},\"els\":\(elsJson)"
}

let state = ScannerState()

DispatchQueue.global(qos: .utility).async {
  while let line = readLine(strippingNewline: true) {
    let cmd = line.trimmingCharacters(in: .whitespacesAndNewlines)
    switch cmd {
    case "pause":
      state.setPaused(true)
    case "resume":
      state.setPaused(false)
    case "busy":
      state.setBusy(true)
    case "idle":
      state.setBusy(false)
    case "scan":
      state.wake()
    case "quit":
      state.stop()
      return
    default:
      break
    }
  }
  state.stop()
}

var prevHash = ""

while true {
  let snap = state.snapshot()
  if snap.stopped { break }
  if snap.paused {
    state.wait(ms: 250)
    continue
  }

  if !AXIsProcessTrusted() {
    exit(0)
  }

  let startTime = Date()
  var body: String?
  autoreleasepool {
    body = scanForeground(maxDepth: 24, maxNodes: 1400)
  }

  if let payload = body {
    let hash = sha256Hex(payload)
    if hash != prevHash {
      prevHash = hash
      let ts = Int64(Date().timeIntervalSince1970 * 1000.0)
      let line = "{\"ts\":\(ts),\(payload)}\n"
      fputs(line, stdout)
      fflush(stdout)
    }
  }

  let elapsedMs = Int(Date().timeIntervalSince(startTime) * 1000.0)
  let targetPeriod = state.snapshot().busy ? 1200 : 4000
  let sleepMs = max(250, targetPeriod - elapsedMs)
  state.wait(ms: sleepMs)
}
