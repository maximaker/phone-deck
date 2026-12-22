// Phone Deck for macOS: a menu bar app that runs the Phone Deck server (bundled Node) and controls it.
// Built by build-mac.sh. Your layout and pairings live in ~/Library/Application Support/Phone Deck.
import Cocoa
import ServiceManagement

final class AppDelegate: NSObject, NSApplicationDelegate {
  let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
  var server: Process?
  let res = Bundle.main.resourceURL!
  let data = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Phone Deck")
  var logURL: URL { data.appendingPathComponent("phone-deck.log") }
  let pairURL = URL(string: "http://localhost:8777/pc")!

  let statusLine = NSMenuItem(title: "Phone Deck", action: nil, keyEquivalent: "")
  let toggle = NSMenuItem(title: "Stop", action: #selector(toggleServer), keyEquivalent: "")
  let restart = NSMenuItem(title: "Restart", action: #selector(restartServer), keyEquivalent: "r")
  let pair = NSMenuItem(title: "Pair a phone (QR code and PIN)", action: #selector(openPair), keyEquivalent: "p")
  let login = NSMenuItem(title: "Start at login", action: #selector(toggleLogin), keyEquivalent: "")

  func applicationDidFinishLaunching(_ n: Notification) {
    try? FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
    let menu = NSMenu()
    statusLine.isEnabled = false
    menu.addItem(statusLine); menu.addItem(.separator())
    pair.attributedTitle = NSAttributedString(string: pair.title, attributes: [.font: NSFont.boldSystemFont(ofSize: 13)])
    for i in [pair, toggle, restart] { i.target = self; menu.addItem(i) }
    menu.addItem(.separator())
    login.target = self; menu.addItem(login)
    for (t, s) in [("Open log", #selector(openLog)), ("Open data folder", #selector(openData)), ("Keys not working? Open Privacy settings", #selector(openPrivacy))] {
      let i = NSMenuItem(title: t, action: s, keyEquivalent: ""); i.target = self; menu.addItem(i)
    }
    menu.addItem(.separator())
    let quit = NSMenuItem(title: "Quit Phone Deck", action: #selector(quit), keyEquivalent: "q"); quit.target = self; menu.addItem(quit)
    item.menu = menu
    startServer()
    refresh()
    if !UserDefaults.standard.bool(forKey: "welcomed") { UserDefaults.standard.set(true, forKey: "welcomed"); welcome() }
    // keys and the pointer need Accessibility: macOS shows its own prompt, and the server restarts once it is allowed
    if !AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) {
      Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] t in
        if AXIsProcessTrusted() { t.invalidate(); self?.restartServer() }
      }
    }
  }

  func startServer() {
    guard server?.isRunning != true else { return }
    let p = Process()
    p.executableURL = res.appendingPathComponent("node/node")
    p.arguments = ["server.js"]
    p.currentDirectoryURL = res.appendingPathComponent("app")
    var env = ProcessInfo.processInfo.environment
    env["PHONE_DECK_DATA"] = data.path
    p.environment = env
    FileManager.default.createFile(atPath: logURL.path, contents: nil)
    if let h = try? FileHandle(forWritingTo: logURL) { p.standardOutput = h; p.standardError = h }
    p.terminationHandler = { [weak self] _ in DispatchQueue.main.async { self?.refresh() } }
    try? p.run()
    server = p
  }
  func stopServer() { server?.terminate(); server?.waitUntilExit(); server = nil }

  func refresh() {
    let on = server?.isRunning == true
    let img = NSImage(contentsOf: res.appendingPathComponent("menubar.png")) ?? NSImage(systemSymbolName: "square.grid.2x2.fill", accessibilityDescription: "Phone Deck")
    img?.size = NSSize(width: 18, height: 18)
    img?.isTemplate = true
    item.button?.image = img
    item.button?.appearsDisabled = !on
    statusLine.title = on ? (AXIsProcessTrusted() ? "Phone Deck: running" : "Running, but needs Accessibility permission") : "Phone Deck: stopped"
    toggle.title = on ? "Stop" : "Start"
    restart.isEnabled = on; pair.isEnabled = on
    if #available(macOS 13.0, *) { login.state = SMAppService.mainApp.status == .enabled ? .on : .off } else { login.isHidden = true }
  }

  func welcome() {
    let a = NSAlert()
    a.messageText = "Phone Deck is running"
    a.informativeText = "It lives in the menu bar (the 2×2 grid icon).\n\n1. Choose “Pair a phone” and scan the QR code with your phone (same Wi‑Fi).\n2. The first time a button sends keys, macOS asks to let Phone Deck control your Mac: allow it in System Settings → Privacy & Security → Accessibility. The trackpad's screen view also asks for Screen Recording.\n3. If macOS asks about incoming network connections, choose Allow."
    a.addButton(withTitle: "Pair a phone"); a.addButton(withTitle: "Later")
    NSApp.activate(ignoringOtherApps: true)
    if a.runModal() == .alertFirstButtonReturn { DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.openPair() } }
  }

  @objc func toggleServer() { if server?.isRunning == true { stopServer() } else { startServer() }; DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { self.refresh() } }
  @objc func restartServer() { stopServer(); startServer(); DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { self.refresh() } }
  @objc func openPair() { NSWorkspace.shared.open(pairURL) }
  @objc func openLog() { NSWorkspace.shared.open(logURL) }
  @objc func openData() { NSWorkspace.shared.open(data) }
  @objc func openPrivacy() { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!) }
  @objc func toggleLogin() {
    if #available(macOS 13.0, *) {
      let s = SMAppService.mainApp
      if s.status == .enabled { try? s.unregister() } else { try? s.register() }
      refresh()
    }
  }
  @objc func quit() { stopServer(); NSApp.terminate(nil) }
  func applicationWillTerminate(_ n: Notification) { stopServer() }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
