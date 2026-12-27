// The fast half of the macOS helper: keys, typing, pointer, scrolling, the app in front and the screen view.
// helper-mac.js starts it once and passes it the same line protocol helper.ps1 speaks; replies go to stdout.
// It needs Accessibility (keys, pointer) and Screen Recording (screen view), granted to Phone Deck.app.
import Cocoa
import ImageIO
import UniformTypeIdentifiers

setvbuf(stdout, nil, _IOLBF, 0)
let outLock = NSLock()
func out(_ s: String) { outLock.lock(); print(s); fflush(stdout); outLock.unlock() }
func json(_ o: [String: String]) -> String { (try? JSONSerialization.data(withJSONObject: o))?.base64EncodedString() ?? "e30=" }
func unb64(_ s: String) -> String { Data(base64Encoded: s).flatMap { String(data: $0, encoding: .utf8) } ?? "" }

let src = CGEventSource(stateID: .combinedSessionState)

// ---------- keys (Windows key codes in, macOS key codes out) ----------
let KEY: [Int: CGKeyCode] = [
  0x41: 0, 0x53: 1, 0x44: 2, 0x46: 3, 0x48: 4, 0x47: 5, 0x5A: 6, 0x58: 7, 0x43: 8, 0x56: 9, 0x42: 11, 0x51: 12,
  0x57: 13, 0x45: 14, 0x52: 15, 0x59: 16, 0x54: 17, 0x31: 18, 0x32: 19, 0x33: 20, 0x34: 21, 0x36: 22, 0x35: 23,
  0xBB: 24, 0x39: 25, 0x37: 26, 0xBD: 27, 0x38: 28, 0x30: 29, 0xDD: 30, 0x4F: 31, 0x55: 32, 0xDB: 33, 0x49: 34,
  0x50: 35, 0x0D: 36, 0x4C: 37, 0x4A: 38, 0xDE: 39, 0x4B: 40, 0xBA: 41, 0xDC: 42, 0xBC: 43, 0xBF: 44, 0x4E: 45,
  0x4D: 46, 0xBE: 47, 0x09: 48, 0x20: 49, 0xC0: 50, 0x08: 51, 0x1B: 53,
  0x70: 122, 0x71: 120, 0x72: 99, 0x73: 118, 0x74: 96, 0x75: 97, 0x76: 98, 0x77: 100, 0x78: 101, 0x79: 109,
  0x7A: 103, 0x7B: 111, 0x7C: 105, 0x7D: 107, 0x7E: 113, 0x7F: 106, 0x80: 64, 0x81: 79, 0x82: 80, 0x83: 90,
  0x24: 115, 0x21: 116, 0x2E: 117, 0x23: 119, 0x22: 121, 0x25: 123, 0x27: 124, 0x28: 125, 0x26: 126,
  0x6E: 65, 0x6A: 67, 0x6B: 69, 0x6F: 75, 0x6D: 78, 0x60: 82, 0x61: 83, 0x62: 84, 0x63: 85, 0x64: 86,
  0x65: 87, 0x66: 88, 0x67: 89, 0x68: 91, 0x69: 92,
]
let MOD: [Int: (CGKeyCode, CGEventFlags)] = [
  0x11: (59, .maskControl), 0x10: (56, .maskShift), 0x12: (58, .maskAlternate), 0x5B: (55, .maskCommand),
]
let MEDIA: [Int: Int] = [0xB3: 16, 0xB0: 17, 0xB1: 18]

func post(_ code: CGKeyCode, _ down: Bool, _ flags: CGEventFlags) {
  let e = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: down)
  e?.flags = flags
  e?.post(tap: .cghidEventTap)
}
func media(_ code: Int) {
  for down in [true, false] {
    let s = down ? 0xa : 0xb
    NSEvent.otherEvent(with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(s << 8)), timestamp: 0,
                       windowNumber: 0, context: nil, subtype: 8, data1: (code << 16) | (s << 8), data2: -1)?.cgEvent?.post(tap: .cghidEventTap)
  }
}
func press(_ vks: [Int]) {
  if vks.count == 1, let m = MEDIA[vks[0]] { return media(m) }
  let mods = vks.compactMap { MOD[$0] }
  guard let vk = vks.last(where: { MOD[$0] == nil }), let key = KEY[vk] else { return }
  var flags: CGEventFlags = []
  for (code, f) in mods { flags.insert(f); post(code, true, flags) }
  // real keyboards mark arrows, function keys and the navigation keys this way; system shortcuts look for it
  var k = flags
  if (0x21...0x28).contains(vk) || vk == 0x2E || (0x70...0x87).contains(vk) { k.insert(.maskSecondaryFn) }
  if (0x25...0x28).contains(vk) || (0x60...0x6F).contains(vk) { k.insert(.maskNumericPad) }
  post(key, true, k); usleep(8000); post(key, false, k)
  for (code, f) in mods.reversed() { flags.remove(f); post(code, false, flags) }
}
func type(_ text: String) {
  func send(_ s: String) {
    let u = Array(s.utf16)
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: down)
      e?.flags = []
      e?.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u)
      e?.post(tap: .cghidEventTap)
    }
    usleep(4000)
  }
  for c in text {
    if c == "\n" || c == "\r\n" { press([0x0D]); usleep(4000) } else if c == "\t" { press([0x09]); usleep(4000) } else { send(String(c)) }
  }
}

// ---------- pointer ----------
var pos = CGPoint.zero, posAt = Date.distantPast      // the system reports a move a moment late, so remember our own
var held: CGMouseButton?
var lastClick = Date.distantPast, lastSpot = CGPoint.zero, clicks: Int64 = 1
func here() -> CGPoint { Date().timeIntervalSince(posAt) < 0.15 ? pos : (CGEvent(source: nil)?.location ?? pos) }
func display(at p: CGPoint) -> CGRect? {
  var id = CGDirectDisplayID(), n: UInt32 = 0
  return CGGetDisplaysWithPoint(p, 1, &id, &n) == .success && n > 0 ? CGDisplayBounds(id) : nil
}
func move(to target: CGPoint) {
  let from = here(); var p = target
  if display(at: p) == nil {
    let b = display(at: from) ?? CGDisplayBounds(CGMainDisplayID())
    p.x = min(max(p.x, b.minX), b.maxX - 1); p.y = min(max(p.y, b.minY), b.maxY - 1)
  }
  let kind: CGEventType = held == nil ? .mouseMoved : held == .left ? .leftMouseDragged : held == .right ? .rightMouseDragged : .otherMouseDragged
  let e = CGEvent(mouseEventSource: src, mouseType: kind, mouseCursorPosition: p, mouseButton: held ?? .left)
  e?.setIntegerValueField(.mouseEventDeltaX, value: Int64(p.x - from.x))
  e?.setIntegerValueField(.mouseEventDeltaY, value: Int64(p.y - from.y))
  e?.post(tap: .cghidEventTap)
  pos = p; posAt = Date()
}
func button(_ b: String, _ a: String) {
  let btn: CGMouseButton = b == "r" ? .right : b == "m" ? .center : .left
  let dn: CGEventType = b == "r" ? .rightMouseDown : b == "m" ? .otherMouseDown : .leftMouseDown
  let up: CGEventType = b == "r" ? .rightMouseUp : b == "m" ? .otherMouseUp : .leftMouseUp
  let p = here()
  func send(_ t: CGEventType) {
    let e = CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: p, mouseButton: btn)
    e?.setIntegerValueField(.mouseEventClickState, value: clicks)
    e?.post(tap: .cghidEventTap)
  }
  if a != "u" {
    let again = Date().timeIntervalSince(lastClick) < NSEvent.doubleClickInterval && hypot(p.x - lastSpot.x, p.y - lastSpot.y) < 5
    clicks = again ? clicks + 1 : 1
    lastClick = Date(); lastSpot = p
    send(dn); held = btn
  }
  if a == "c" { usleep(15000) }
  if a != "d" { send(up); held = nil }
}

// ---------- screen view ----------
let shots = DispatchQueue(label: "shots")
var askedScreen = false
func screen(_ w: Int, _ cw: Int, _ ch: Int) {
  if !askedScreen { askedScreen = true; if !CGPreflightScreenCaptureAccess() { CGRequestScreenCaptureAccess() } }
  let b = CGDisplayBounds(CGMainDisplayID()), c = CGEvent(source: nil)?.location ?? .zero
  let full = cw == 0 || ch == 0
  let W = full ? b.width : min(CGFloat(cw), b.width), H = full ? b.height : min(CGFloat(ch), b.height)
  let l = (max(0, min(c.x - W / 2, b.width - W))).rounded(), t = (max(0, min(c.y - H / 2, b.height - H))).rounded()
  let file = NSTemporaryDirectory() + "phone-deck-screen-\(getpid()).png"
  let url = URL(fileURLWithPath: file)
  let p = Process()
  p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  p.arguments = ["-x", "-t", "png", "-R", "\(Int(l)),\(Int(t)),\(Int(W)),\(Int(H))", file]
  p.standardError = FileHandle.nullDevice
  var b64 = ""
  if (try? p.run()) != nil {
    p.waitUntilExit()
    let opt: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                kCGImageSourceThumbnailMaxPixelSize: Int(CGFloat(w) * max(1, H / W))]
    if let s = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateThumbnailAtIndex(s, 0, opt as CFDictionary) {
      let d = NSMutableData()
      if let o = CGImageDestinationCreateWithData(d, UTType.jpeg.identifier as CFString, 1, nil) {
        CGImageDestinationAddImage(o, img, [kCGImageDestinationLossyCompressionQuality: 0.7] as CFDictionary)
        if CGImageDestinationFinalize(o) { b64 = (d as Data).base64EncodedString() }
      }
    }
    try? FileManager.default.removeItem(at: url)
  }
  out("sc \(Int(c.x - l)) \(Int(c.y - t)) \(Int(W)) \(Int(H)) \(Int(c.x)) \(Int(c.y)) \(Int(b.width)) \(Int(b.height)) \(b64)")
}

// ---------- apps ----------
func inTextField() -> Bool {
  var el: CFTypeRef?, role: CFTypeRef?
  // ask the app in front; the system-wide question often goes unanswered
  guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier else { return false }
  let front = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(front, 1)
  guard AXUIElementCopyAttributeValue(front, kAXFocusedUIElementAttribute as CFString, &el) == .success, let e = el else { return false }
  AXUIElementCopyAttributeValue(e as! AXUIElement, kAXRoleAttribute as CFString, &role)
  return ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(role as? String ?? "")
}
func appInfo(_ name: String) -> [String: String] {
  guard let a = NSWorkspace.shared.runningApplications.first(where: { $0.localizedName == name }), let u = a.bundleURL else { return [:] }
  var r = ["path": u.path, "desc": name]
  if let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 96, pixelsHigh: 96, bitsPerSample: 8, samplesPerPixel: 4,
                                hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) {
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSWorkspace.shared.icon(forFile: u.path).draw(in: NSRect(x: 0, y: 0, width: 96, height: 96))
    NSGraphicsContext.restoreGraphicsState()
    if let d = rep.representation(using: .png, properties: [:]) { r["icon"] = d.base64EncodedString() }
  }
  return r
}

func handle(_ line: String) {
  let p = line.split(separator: " ").map(String.init)
  func n(_ i: Int) -> Int { p.count > i ? Int(p[i]) ?? 0 : 0 }
  switch p.first ?? "" {
  case "k": if p.count > 1 { press(p[1].split(separator: ",").compactMap { Int($0) }) }
  case "t": if p.count > 1 { type(unb64(p[1])) }
  case "m", "mx": let h = here(); move(to: CGPoint(x: h.x + CGFloat(n(1)), y: h.y + CGFloat(n(2))))
  case "ma": move(to: CGPoint(x: n(1), y: n(2)))
  case "b": if p.count > 2 { button(p[1], p[2]) }
  case "wh": CGEvent(scrollWheelEvent2Source: src, units: .pixel, wheelCount: 2, wheel1: Int32(n(1)), wheel2: Int32(n(2)), wheel3: 0)?.post(tap: .cghidEventTap)
  case "sc": let a = n(1), b = n(2), c = n(3); shots.async { screen(a, b, c) }
  case "f": DispatchQueue.main.async { out("fg " + (NSWorkspace.shared.frontmostApplication?.localizedName ?? "")) }
  case "fx": DispatchQueue.main.async { out("fx " + (inTextField() ? "1" : "0")) }
  case "x": let name = p.count > 1 ? unb64(p[1]) : ""; DispatchQueue.main.async { out("xi " + json(appInfo(name))) }
  case "ra": DispatchQueue.main.async {   // the apps that are open, so Home isn't empty on the first day
    let names = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.compactMap { $0.localizedName }
    out("ra " + ((try? JSONSerialization.data(withJSONObject: names))?.base64EncodedString() ?? "W10="))
  }
  case "pos": let h = here(); out("pos \(Int(h.x)) \(Int(h.y))")
  case "ax": out("ax \(AXIsProcessTrusted() ? 1 : 0) \(CGPreflightScreenCaptureAccess() ? 1 : 0)")
  default: break
  }
}

// one answer and out, for the setup checklist: a fresh process sees a permission as soon as it is given
if CommandLine.arguments.contains("--ask-screen") { CGRequestScreenCaptureAccess(); exit(0) }
if CommandLine.arguments.contains("--check") { handle("ax"); exit(0) }

Thread.detachNewThread {
  while let line = readLine() { autoreleasepool { handle(line) } }
  exit(0)
}
let app = NSApplication.shared      // the run loop keeps "the app in front" up to date
app.setActivationPolicy(.prohibited)
app.run()
