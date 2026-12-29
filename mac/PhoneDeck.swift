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
  let pair = NSMenuItem(title: "Set up and pair a phone", action: #selector(openPair), keyEquivalent: "p")
  let update = NSMenuItem(title: "Check for updates", action: #selector(updateTapped), keyEquivalent: "u")
  var newVersion: String?      // set when a newer version is out
  var updating = false
  let login = NSMenuItem(title: "Start at login", action: #selector(toggleLogin), keyEquivalent: "")

  func applicationDidFinishLaunching(_ n: Notification) {
    try? FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
    let menu = NSMenu()
    statusLine.isEnabled = false
    menu.addItem(statusLine); menu.addItem(.separator())
    pair.attributedTitle = NSAttributedString(string: pair.title, attributes: [.font: NSFont.boldSystemFont(ofSize: 13)])
    for i in [pair, toggle, restart] { i.target = self; menu.addItem(i) }
    menu.addItem(.separator())
    update.target = self; menu.addItem(update)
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
    // the server asks GitHub now and then; the menu shows what it found
    DispatchQueue.main.asyncAfter(deadline: .now() + 40) { self.lookForUpdate() }
    Timer.scheduledTimer(withTimeInterval: 3 * 3600, repeats: true) { [weak self] _ in self?.lookForUpdate() }
    if UserDefaults.standard.bool(forKey: "updateNow") { DispatchQueue.main.asyncAfter(deadline: .now() + 6) { self.installUpdate() } }   // for test-mac.sh: open … --args -updateNow YES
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

  // first start: the Phone Deck page has the setup checklist and the pairing code; open it once the server answers
  func welcome(_ tries: Int = 20) {
    URLSession.shared.dataTask(with: pairURL) { _, r, _ in
      DispatchQueue.main.async {
        if r != nil || tries == 0 { self.openPair() } else { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.welcome(tries - 1) } }
      }
    }.resume()
  }

  // ---- updates: one click downloads the new version, checks its signature, swaps the app and opens it again (update.sh is docs/mac.sh)
  func lookForUpdate(now: Bool = false, done: ((Bool) -> Void)? = nil) {
    let u = URL(string: "http://localhost:8777/api/update" + (now ? "?check=1" : ""))!
    URLSession.shared.dataTask(with: u) { d, _, _ in
      let j = d.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
      DispatchQueue.main.async {
        if j != nil { self.newVersion = (j?["update"] as? [String: Any])?["version"] as? String }
        self.showUpdate(); done?(j != nil)
      }
    }.resume()
  }
  func showUpdate() {
    let t = updating ? "Updating…" : newVersion.map { "Update to version \($0)" } ?? "Check for updates"
    update.attributedTitle = NSAttributedString(string: t, attributes: [.font: newVersion != nil || updating ? NSFont.boldSystemFont(ofSize: 13) : NSFont.menuFont(ofSize: 13)])
    item.length = newVersion == nil && !updating ? NSStatusItem.squareLength : NSStatusItem.variableLength   // a small arrow beside the icon while there is something new
    item.button?.imagePosition = .imageLeading
    item.button?.title = newVersion == nil && !updating ? "" : "↑"
  }
  @objc func updateTapped() {
    if updating { return }
    if newVersion != nil { return installUpdate() }
    lookForUpdate(now: true) { answered in
      let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
      if !answered { self.say("Couldn’t check for updates", "Phone Deck isn’t running. Choose Start in its menu, then try again.") }
      else if let n = self.newVersion { if self.say("Version \(n) is out", "You have \(v). Your buttons and paired phones stay.", ["Update", "Later"]) { self.installUpdate() } }
      else { self.say("You have the newest version", "Phone Deck \(v)") }
    }
  }
  func installUpdate() {
    guard !updating else { return }
    updating = true; showUpdate()
    let log = data.appendingPathComponent("update.log")
    FileManager.default.createFile(atPath: log.path, contents: nil)
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = [res.appendingPathComponent("update.sh").path]
    var env = ProcessInfo.processInfo.environment
    if let from = UserDefaults.standard.string(forKey: "updateFrom") { env["PHONE_DECK_DMG"] = from }   // for test-mac.sh; the signature is checked either way
    p.environment = env
    p.standardInput = FileHandle.nullDevice
    if let h = try? FileHandle(forWritingTo: log) { p.standardOutput = h; p.standardError = h }
    // when it works, the script closes this app, so this only runs after a failure
    p.terminationHandler = { _ in DispatchQueue.main.async { self.failed(log) } }
    do { try p.run() } catch { failed(log) }
  }
  func failed(_ log: URL) {
    updating = false; showUpdate()
    if say("The update didn’t work", "You still have the version you had. Check your internet connection and try again.", ["OK", "Show details"]) == false { NSWorkspace.shared.open(log) }
  }
  @discardableResult func say(_ title: String, _ text: String, _ buttons: [String] = ["OK"]) -> Bool {
    let a = NSAlert(); a.messageText = title; a.informativeText = text
    for b in buttons { a.addButton(withTitle: b) }
    NSApp.activate(ignoringOtherApps: true)
    return a.runModal() == .alertFirstButtonReturn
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
