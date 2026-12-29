// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
//
// Real OS input on macOS for the e2e suite: key and mouse events posted at the HID level
// (CGEventPost), as a keyboard and a mouse would – the macOS counterpart of `xdotool`.
// Built on demand by `e2e/utils/macosRealInput.ts`. Needs the PostEvent permission for the
// process that runs the tests (granted to the Tart guest agent in the e2e VM).
//
//   macos-real-input type <text> <delayMs>   – US-layout key presses for each character
//   macos-real-input key <combo>             – one press, e.g. cmd+a, return, escape, cmd+f
//   macos-real-input click <x> <y>           – left click at a global point (points)
//   macos-real-input rightclick <x> <y>      – right click at a global point (points)
//   macos-real-input move <x> <y>            – move the pointer to a global point (points)
//   macos-real-input down <x> <y>            – move there, then press the left button (a drag's start)
//   macos-real-input dragto <x> <y>          – move to a point with the left button held (a drag's step)
//   macos-real-input up <x> <y>              – release the left button at a point (a drag's end)
//   macos-real-input windows <pid>           – one line per on-screen window of the process:
//                                              <number> <layer> <x> <y> <width> <height> (points)
import CoreGraphics
import Foundation

let letters: [Character: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12,
  "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "o": 31, "u": 32, "i": 34, "p": 35, "l": 37, "j": 38,
  "k": 40, "n": 45, "m": 46,
]
// Unshifted and shifted characters of the US ANSI layout that a test URL can hold.
let plain: [Character: CGKeyCode] = [
  "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28,
  "0": 29, "]": 30, "[": 33, "'": 39, ";": 41, "\\": 42, ",": 43, "/": 44, ".": 47, " ": 49, "`": 50,
]
let shifted: [Character: CGKeyCode] = [
  ":": 41, "?": 44, "_": 27, "&": 26, "%": 23, "#": 20, "+": 24, "~": 50, "!": 18, "@": 19,
]
let named: [String: CGKeyCode] = ["return": 36, "enter": 36, "tab": 48, "escape": 53, "space": 49, "backspace": 51, "f12": 111]
let modifiers: [String: CGEventFlags] = [
  "cmd": .maskCommand, "ctrl": .maskControl, "shift": .maskShift, "alt": .maskAlternate,
]

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(2)
}

let source = CGEventSource(stateID: .hidSystemState)

func press(_ code: CGKeyCode, _ flags: CGEventFlags, _ text: String?) {
  for down in [true, false] {
    guard let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else {
      fail("could not create a key event")
    }
    event.flags = flags
    if let text = text {
      let units = Array(text.utf16)
      event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
    }
    event.post(tap: .cghidEventTap)
    // A 20 ms hold between down and up: a key with no hold lost presses on macOS (engine plan M4).
    usleep(20_000)
  }
}

func keyFor(_ ch: Character) -> (CGKeyCode, CGEventFlags) {
  if let code = letters[ch] { return (code, []) }
  if let lower = ch.lowercased().first, let code = letters[lower], ch.isUppercase { return (code, .maskShift) }
  if let code = plain[ch] { return (code, []) }
  if let code = shifted[ch] { return (code, .maskShift) }
  fail("no key for the character \(ch)")
}

let args = CommandLine.arguments
guard args.count >= 3 else { fail("usage: type <text> <delayMs> | key <combo> | click|rightclick|move|down|dragto|up <x> <y> | scroll <x> <y> <px> | windows <pid>") }
if args[1] == "windows" {
  // Read only: needs no PostEvent permission. Owner pid, layer and bounds need no Screen Recording grant either.
  guard let pid = Int(args[2]) else { fail("usage: windows <pid>") }
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  for info in list where (info[kCGWindowOwnerPID as String] as? Int) == pid {
    let number = info[kCGWindowNumber as String] as? Int ?? 0
    let layer = info[kCGWindowLayer as String] as? Int ?? 0
    var rect = CGRect.zero
    if let bounds = info[kCGWindowBounds as String] { rect = CGRect(dictionaryRepresentation: bounds as! CFDictionary) ?? .zero }
    print("\(number) \(layer) \(Int(rect.origin.x)) \(Int(rect.origin.y)) \(Int(rect.width)) \(Int(rect.height))")
  }
  exit(0)
}
if !CGPreflightPostEventAccess() { fail("this process may not post input events (PostEvent permission)") }

/** Post one left-button mouse event of `type` at `point`. */
func mouse(_ type: CGEventType, _ point: CGPoint) {
  guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left) else {
    fail("could not create a mouse event")
  }
  if type == .leftMouseDown || type == .leftMouseUp { event.setIntegerValueField(.mouseEventClickState, value: 1) }
  event.post(tap: .cghidEventTap)
}

switch args[1] {
case "type":
  let delay = UInt32(args.count > 3 ? (Int(args[3]) ?? 25) : 25) * 1000
  for ch in args[2] {
    let (code, flags) = keyFor(ch)
    press(code, flags, String(ch))
    usleep(delay)
  }
case "key":
  var flags: CGEventFlags = []
  let parts = args[2].lowercased().split(separator: "+").map(String.init)
  for part in parts.dropLast() {
    guard let flag = modifiers[part] else { fail("unknown modifier \(part)") }
    flags.insert(flag)
  }
  let last = parts.last!
  if let code = named[last] {
    press(code, flags, nil)
  } else if last.count == 1, let code = letters[last.first!] {
    press(code, flags, flags.isEmpty ? last : nil)
  } else {
    fail("unknown key \(last)")
  }
case "click", "rightclick":
  guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else { fail("usage: \(args[1]) <x> <y>") }
  let point = CGPoint(x: x, y: y)
  let right = args[1] == "rightclick"
  let types: [CGEventType] = right ? [.mouseMoved, .rightMouseDown, .rightMouseUp] : [.mouseMoved, .leftMouseDown, .leftMouseUp]
  for type in types {
    guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: right ? .right : .left) else {
      fail("could not create a mouse event")
    }
    event.post(tap: .cghidEventTap)
    usleep(30_000)
  }
case "scroll":
  guard args.count >= 5, let x = Double(args[2]), let y = Double(args[3]), let px = Int32(args[4]) else { fail("usage: scroll <x> <y> <px>") }
  CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)?.post(tap: .cghidEventTap)
  usleep(30_000)
  guard let wheel = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: -px, wheel2: 0, wheel3: 0) else { fail("no scroll event") }
  wheel.location = CGPoint(x: x, y: y)
  wheel.post(tap: .cghidEventTap)
case "move":
  guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else { fail("usage: move <x> <y>") }
  guard let event = CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left) else {
    fail("could not create a mouse event")
  }
  event.post(tap: .cghidEventTap)
  // As after every other mouse event here: the process does not exit in the moment it posted.
  usleep(30_000)
case "down", "dragto", "up":
  guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else { fail("usage: \(args[1]) <x> <y>") }
  let point = CGPoint(x: x, y: y)
  switch args[1] {
  case "down":
    mouse(.mouseMoved, point)
    usleep(30_000)
    mouse(.leftMouseDown, point)
  case "dragto":
    mouse(.leftMouseDragged, point)
  default:
    mouse(.leftMouseUp, point)
  }
  usleep(30_000)
default:
  fail("unknown command \(args[1])")
}
