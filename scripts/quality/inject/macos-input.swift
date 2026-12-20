// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
//
// Real OS input and the OS focus reader for the engine-switch quality runs on
// macOS (engine PLAN M4, plan 05 task Q4). Compiled and called by
// `scripts/quality/inject/index.mjs`; one command per process, one JSON object
// on stdout, exit 1 with `{"error": …}` on failure.
//
//   trust                                  {axTrusted, postEventAccess}
//   session                                {screenLocked, frontApp, frontPid}
//   activate  --pid P                      bring the app to the front
//   key       --code C [--mods m,…] [--pid P]   one key press (virtual key code)
//   text      --text T [--pid P]           type T as Unicode key events
//   move      --x X --y Y [--pid P]        pointer move (global points, top-left origin)
//   click     --x X --y Y [--pid P]        left click
//   drag      --x X --y Y --to-x X2 --to-y Y2 --ms MS --steps N [--pid P]
//   focused   --pid P                      the app's focused element (Accessibility API)
//
// Keys with --pid go to that process only (CGEvent.postToPid), so they can
// never land in another application the owner has in front. Pointer input
// always enters the HID stream (AppKit drops mouse events posted to a
// process); with --pid it is refused unless that process is frontmost and owns
// the topmost window at every point, and the pointer is put back afterwards.
// Without --pid, input enters the HID stream like a real keyboard and mouse. Both need the
// Accessibility permission for the calling app (System Settings › Privacy &
// Security › Accessibility); `trust` reports it.
//
// Key codes and modifier names are resolved by index.mjs; this file trusts
// only that they are integers and known modifier names.

import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

struct Failure: Error { let message: String }

func emit(_ object: [String: Any]) {
  let data = try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

func parseArgs(_ argv: [String]) throws -> (String, [String: String]) {
  guard argv.count >= 2 else { throw Failure(message: "usage: macos-input <command> [--name value]…") }
  var options: [String: String] = [:]
  var i = 2
  while i < argv.count {
    let name = argv[i]
    guard name.hasPrefix("--"), i + 1 < argv.count else { throw Failure(message: "expected --name value at \(name)") }
    options[String(name.dropFirst(2))] = argv[i + 1]
    i += 2
  }
  return (argv[1], options)
}

func int(_ options: [String: String], _ name: String) throws -> Int {
  guard let raw = options[name], let value = Int(raw) else { throw Failure(message: "--\(name) must be an integer") }
  return value
}

func double(_ options: [String: String], _ name: String) throws -> Double {
  guard let raw = options[name], let value = Double(raw), value.isFinite else { throw Failure(message: "--\(name) must be a number") }
  return value
}

func optionalPid(_ options: [String: String]) throws -> pid_t? {
  guard options["pid"] != nil else { return nil }
  let pid = try int(options, "pid")
  guard pid > 0 else { throw Failure(message: "--pid must be positive") }
  return pid_t(pid)
}

func post(_ event: CGEvent, _ pid: pid_t?) {
  if let pid = pid { event.postToPid(pid) } else { event.post(tap: .cghidEventTap) }
}

/// Modifier name → (flag, the modifier key's own virtual key code).
let modifiers: [String: (CGEventFlags, CGKeyCode)] = [
  "meta": (.maskCommand, 55),
  "shift": (.maskShift, 56),
  "alt": (.maskAlternate, 58),
  "ctrl": (.maskControl, 59)
]

func source() throws -> CGEventSource {
  guard let src = CGEventSource(stateID: .hidSystemState) else { throw Failure(message: "no event source") }
  return src
}

func keyEvent(_ src: CGEventSource, _ code: CGKeyCode, _ down: Bool, _ flags: CGEventFlags) throws -> CGEvent {
  guard let event = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: down) else { throw Failure(message: "cannot create key event") }
  event.flags = flags
  return event
}

/// A person holds a key for tens of milliseconds; a down and up with no gap between them can be dropped.
let keyHoldMicros: useconds_t = 20_000

func pressKey(_ options: [String: String]) throws -> [String: Any] {
  let code = try int(options, "code")
  guard (0...127).contains(code) else { throw Failure(message: "--code out of range") }
  let names = (options["mods"] ?? "").split(separator: ",").map(String.init).filter { !$0.isEmpty }
  var held: [(CGEventFlags, CGKeyCode)] = []
  for name in names {
    guard let mod = modifiers[name] else { throw Failure(message: "unknown modifier \(name)") }
    held.append(mod)
  }
  let pid = try optionalPid(options)
  let src = try source()
  var flags: CGEventFlags = []
  for (flag, modCode) in held {
    flags.insert(flag)
    post(try keyEvent(src, modCode, true, flags), pid)
  }
  post(try keyEvent(src, CGKeyCode(code), true, flags), pid)
  usleep(keyHoldMicros)
  post(try keyEvent(src, CGKeyCode(code), false, flags), pid)
  for (flag, modCode) in held.reversed() {
    flags.remove(flag)
    post(try keyEvent(src, modCode, false, flags), pid)
  }
  return ["ok": true, "code": code, "mods": names, "target": pid.map { Int($0) } as Any? ?? NSNull()]
}

func typeText(_ options: [String: String]) throws -> [String: Any] {
  guard let text = options["text"], !text.isEmpty else { throw Failure(message: "--text must not be empty") }
  let pid = try optionalPid(options)
  let src = try source()
  for unit in text.utf16 {
    var chars = [unit]
    for down in [true, false] {
      let event = try keyEvent(src, 0, down, [])
      event.keyboardSetUnicodeString(stringLength: 1, unicodeString: &chars)
      post(event, pid)
      usleep(keyHoldMicros)
    }
  }
  return ["ok": true, "length": text.count]
}

func mouse(_ type: CGEventType, _ point: CGPoint, _ src: CGEventSource) throws -> CGEvent {
  guard let event = CGEvent(mouseEventSource: src, mouseType: type, mouseCursorPosition: point, mouseButton: .left) else {
    throw Failure(message: "cannot create mouse event")
  }
  return event
}

func postPointer(_ event: CGEvent) { event.post(tap: .cghidEventTap) }

/// The owner of the topmost normal window at `at`.
func topmostOwner(at: CGPoint) -> pid_t? {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
  for info in list {
    guard (info[kCGWindowLayer as String] as? Int) == 0,
          let boundsDict = info[kCGWindowBounds as String] as? NSDictionary,
          let bounds = CGRect(dictionaryRepresentation: boundsDict),
          bounds.contains(at),
          let owner = info[kCGWindowOwnerPID as String] as? Int else { continue }
    return pid_t(owner)
  }
  return nil
}

/// AppKit does not deliver mouse events posted to a process (measured on
/// macOS 27.2: a click posted with CGEventPostToPid reached neither the page
/// nor Erfana's window, with or without the window number set). So pointer
/// input always enters the HID stream; with --pid it is guarded: refused
/// unless `pid` is the frontmost app AND owns the topmost window at the point,
/// so it cannot land in another application.
func guardPointer(_ pid: pid_t?, _ points: [CGPoint]) throws {
  guard let pid = pid else { return }
  let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
  guard front == pid else { throw Failure(message: "process \(pid) is not frontmost (front: \(front.map { String($0) } ?? "none")); refusing pointer input") }
  for at in points where topmostOwner(at: at) != pid {
    throw Failure(message: "the topmost window at \(at.x),\(at.y) is not process \(pid)'s; refusing pointer input")
  }
}

/// Where the pointer is now, to put it back after the input.
func pointerNow() -> CGPoint? { CGEvent(source: nil)?.location }

func restorePointer(_ at: CGPoint?, _ src: CGEventSource) {
  guard let at = at, let event = CGEvent(mouseEventSource: src, mouseType: .mouseMoved, mouseCursorPosition: at, mouseButton: .left) else { return }
  event.post(tap: .cghidEventTap)
}

func point(_ options: [String: String], _ x: String, _ y: String) throws -> CGPoint {
  CGPoint(x: try double(options, x), y: try double(options, y))
}

func move(_ options: [String: String]) throws -> [String: Any] {
  let at = try point(options, "x", "y")
  try guardPointer(try optionalPid(options), [at])
  postPointer(try mouse(.mouseMoved, at, try source()))
  return ["ok": true, "x": at.x, "y": at.y]
}

func click(_ options: [String: String]) throws -> [String: Any] {
  let at = try point(options, "x", "y")
  try guardPointer(try optionalPid(options), [at])
  let src = try source()
  let before = pointerNow()
  postPointer(try mouse(.mouseMoved, at, src))
  usleep(keyHoldMicros)
  let down = try mouse(.leftMouseDown, at, src)
  down.setIntegerValueField(.mouseEventClickState, value: 1)
  postPointer(down)
  usleep(keyHoldMicros)
  let up = try mouse(.leftMouseUp, at, src)
  up.setIntegerValueField(.mouseEventClickState, value: 1)
  postPointer(up)
  usleep(keyHoldMicros)
  restorePointer(before, src)
  return ["ok": true, "x": at.x, "y": at.y]
}

func drag(_ options: [String: String]) throws -> [String: Any] {
  let from = try point(options, "x", "y")
  let to = try point(options, "to-x", "to-y")
  let steps = try int(options, "steps")
  let ms = try int(options, "ms")
  guard steps >= 1, steps <= 10_000, ms >= 0, ms <= 600_000 else { throw Failure(message: "--steps 1..10000, --ms 0..600000") }
  try guardPointer(try optionalPid(options), [from, to])
  let src = try source()
  let before = pointerNow()
  postPointer(try mouse(.mouseMoved, from, src))
  postPointer(try mouse(.leftMouseDown, from, src))
  let pause = useconds_t(ms * 1000 / steps)
  for step in 1...steps {
    let f = Double(step) / Double(steps)
    let at = CGPoint(x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f)
    usleep(pause)
    postPointer(try mouse(.leftMouseDragged, at, src))
  }
  postPointer(try mouse(.leftMouseUp, to, src))
  restorePointer(before, src)
  return ["ok": true, "steps": steps, "ms": ms]
}

func session() -> [String: Any] {
  var locked: Any = NSNull()
  if let dict = CGSessionCopyCurrentDictionary() as? [String: Any] {
    locked = (dict["CGSSessionScreenIsLocked"] as? Bool) ?? false
  }
  let front = NSWorkspace.shared.frontmostApplication
  return [
    "screenLocked": locked,
    "frontApp": front?.localizedName as Any? ?? NSNull(),
    "frontPid": front.map { Int($0.processIdentifier) } as Any? ?? NSNull()
  ]
}

func activate(_ options: [String: String]) throws -> [String: Any] {
  guard let pid = try optionalPid(options) else { throw Failure(message: "--pid is required") }
  guard let app = NSRunningApplication(processIdentifier: pid) else { throw Failure(message: "no running app with pid \(pid)") }
  let done = app.activate(options: [.activateAllWindows])
  return ["ok": done]
}

func attribute(_ element: AXUIElement, _ name: String) -> Any? {
  var value: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
  return value
}

func focused(_ options: [String: String]) throws -> [String: Any] {
  guard let pid = try optionalPid(options) else { throw Failure(message: "--pid is required") }
  let app = AXUIElementCreateApplication(pid)
  // Chromium builds its accessibility tree only for a client that asks;
  // Electron honours AXManualAccessibility for that (no VoiceOver needed).
  let enable = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  var value: CFTypeRef?
  let read = AXUIElementCopyAttributeValue(app, kAXFocusedUIElementAttribute as CFString, &value)
  guard read == .success, let raw = value else {
    return ["found": false, "axEnableError": Int(enable.rawValue), "axReadError": Int(read.rawValue)]
  }
  let element = raw as! AXUIElement
  var out: [String: Any] = ["found": true]
  for (key, name) in [
    ("role", kAXRoleAttribute as String), ("subrole", kAXSubroleAttribute as String),
    ("title", kAXTitleAttribute as String), ("description", kAXDescriptionAttribute as String),
    ("domId", "AXDOMIdentifier"), ("identifier", kAXIdentifierAttribute as String)
  ] {
    if let value = attribute(element, name) as? String, !value.isEmpty { out[key] = value }
  }
  var elementPid: pid_t = 0
  if AXUIElementGetPid(element, &elementPid) == .success { out["pid"] = Int(elementPid) }
  return out
}

func run() throws -> [String: Any] {
  let (command, options) = try parseArgs(CommandLine.arguments)
  switch command {
  case "trust":
    var post = false
    if #available(macOS 10.15, *) { post = CGPreflightPostEventAccess() }
    return ["axTrusted": AXIsProcessTrusted(), "postEventAccess": post]
  case "session": return session()
  case "activate": return try activate(options)
  case "key": return try pressKey(options)
  case "text": return try typeText(options)
  case "move": return try move(options)
  case "click": return try click(options)
  case "drag": return try drag(options)
  case "focused": return try focused(options)
  default: throw Failure(message: "unknown command \(command)")
  }
}

do {
  emit(try run())
} catch let failure as Failure {
  emit(["error": failure.message])
  exit(1)
} catch {
  emit(["error": "\(error)"])
  exit(1)
}
