// PhoneDeckSetup.exe: one small window that installs or updates Phone Deck for the current user (no admin needed).
// Built by build.ps1 with the C# compiler that comes with Windows (C# 5). The app itself is inside, as app.zip.
//   /quiet   installs without a window; exit code 0 when it worked
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Management;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using Microsoft.Win32;
using IOPath = System.IO.Path;

static class Installer {
  public static readonly string App = IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Phone Deck");
  const string Url = "http://127.0.0.1:8777";
  const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\PhoneDeck";
  public static string Version { get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); } }
  public static bool Installed { get { return File.Exists(IOPath.Combine(App, "server.js")); } }
  public static string OldVersion() {
    try { using (var k = Registry.CurrentUser.OpenSubKey(Key)) return k == null ? null : k.GetValue("DisplayVersion") as string; } catch { return null; }
  }

  // progress: 0 to 1
  public static void Run(Action<double> progress) {
    bool update = Installed;
    string fresh = App + ".new", old = App + ".old";
    Wipe(fresh); Wipe(old);
    // unpack beside the running copy first: if this fails, nothing has changed
    Directory.CreateDirectory(fresh);
    using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
    using (var zip = new ZipArchive(s)) {
      int n = 0, all = zip.Entries.Count;
      foreach (var e in zip.Entries) {
        string to = IOPath.Combine(fresh, e.FullName.Replace('/', '\\'));
        if (to.EndsWith("\\")) Directory.CreateDirectory(to);
        else { Directory.CreateDirectory(IOPath.GetDirectoryName(to)); e.ExtractToFile(to, true); }
        if (++n % 20 == 0) progress(.75 * n / all);
      }
    }
    StopRunning();
    progress(.8);
    // swap what is in the folder, not the folder: an app opened from the phone may still count as being "in" it
    Directory.CreateDirectory(App); Directory.CreateDirectory(old);
    try { MoveInside(App, old); MoveInside(fresh, App); }
    catch (Exception e) {
      try { MoveInside(App, fresh); } catch { }
      try { MoveInside(old, App); } catch { }
      if (update) Start();
      throw new Exception("Something is using Phone Deck's files. Close it and try again.\n" + e.Message);
    }
    Wipe(old); Wipe(fresh);
    progress(.85);
    Register(update);
    Start();
  }

  static void MoveInside(string from, string to) {
    foreach (var x in Directory.GetFileSystemEntries(from)) {
      string dest = IOPath.Combine(to, IOPath.GetFileName(x));
      for (int i = 0; ; i++) {
        try { if (Directory.Exists(x)) Directory.Move(x, dest); else File.Move(x, dest); break; }
        catch (Exception e) { if (i >= 20 || !(e is IOException || e is UnauthorizedAccessException)) throw; Thread.Sleep(250); }   // just stopped, or a virus scan
      }
    }
  }
  static void Wipe(string dir) { try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { } }

  static void StopRunning() {
    var ids = new List<int>();
    using (var q = new ManagementObjectSearcher("SELECT ProcessId, Name, CommandLine, ExecutablePath FROM Win32_Process WHERE Name='powershell.exe' OR Name='node.exe'"))
      foreach (ManagementObject p in q.Get()) {
        string cmd = ((p["CommandLine"] as string) ?? "").ToLowerInvariant(), exe = ((p["ExecutablePath"] as string) ?? "").ToLowerInvariant();
        string home = App.ToLowerInvariant() + "\\";
        int id = Convert.ToInt32(p["ProcessId"]);
        // the tray icon goes first, or it would start the server again
        if (cmd.Contains("tray.ps1") && (cmd.Contains("phone deck") || cmd.Contains("phone-deck"))) ids.Insert(0, id);
        else if (exe.StartsWith(home) || cmd.Contains(home)) ids.Add(id);
      }
    // a copy started from the source code uses the same address
    int other = PortOwner();
    if (other > 0 && !ids.Contains(other)) {
      string name = ""; try { name = Process.GetProcessById(other).ProcessName; } catch { }
      if (name.ToLowerInvariant() == "node") ids.Add(other);
      else if (name != "") throw new Exception("Another program (" + name + ") is using port 8777, which Phone Deck needs. Close it and try again.");
    }
    foreach (int id in ids) try { var p = Process.GetProcessById(id); p.Kill(); p.WaitForExit(5000); } catch { }
  }
  static int PortOwner() {
    var p = Process.Start(new ProcessStartInfo("netstat.exe", "-ano -p tcp") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
    string all = p.StandardOutput.ReadToEnd(); p.WaitForExit();
    foreach (var l in all.Split('\n')) {
      var f = l.Split(new[] { ' ', '\t', '\r' }, StringSplitOptions.RemoveEmptyEntries); int id;
      if (f.Length >= 5 && f[1].EndsWith(":8777") && f[2].EndsWith(":0") && int.TryParse(f[4], out id)) return id;   // listening, in any language
    }
    return 0;
  }

  static void Register(bool update) {
    string vbs = IOPath.Combine(App, "start-hidden.vbs"), icon = IOPath.Combine(App, "phone-deck.ico");
    string menu = IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Phone Deck.lnk");
    string startup = IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Phone Deck.lnk");
    dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
    foreach (var lnk in new[] { menu, startup }) {
      if (lnk == startup && update && !File.Exists(lnk)) continue;   // "Start with Windows" was turned off: leave it off
      dynamic s = sh.CreateShortcut(lnk);
      s.TargetPath = "wscript.exe"; s.Arguments = "\"" + vbs + "\""; s.WorkingDirectory = App; s.IconLocation = icon; s.Description = "Phone Deck"; s.Save();
    }
    using (var k = Registry.CurrentUser.CreateSubKey(Key)) {
      k.SetValue("DisplayName", "Phone Deck"); k.SetValue("DisplayVersion", Version); k.SetValue("Publisher", "Phone Deck"); k.SetValue("DisplayIcon", icon);
      k.SetValue("InstallLocation", App); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
      k.SetValue("UninstallString", "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + IOPath.Combine(App, "uninstall.ps1") + "\"");
    }
  }

  static void Start() {
    // started from PowerShell 7, this would pass on its modules, which don't work in Windows PowerShell
    string mods = Environment.GetEnvironmentVariable("PSModulePath", EnvironmentVariableTarget.Machine);
    if (!string.IsNullOrEmpty(mods)) Environment.SetEnvironmentVariable("PSModulePath", mods);
    Process.Start(new ProcessStartInfo("wscript.exe", "\"" + IOPath.Combine(App, "start-hidden.vbs") + "\"") { UseShellExecute = false, WorkingDirectory = App });
  }

  class Web : WebClient { protected override WebRequest GetWebRequest(Uri u) { var r = base.GetWebRequest(u); r.Timeout = 3000; r.Proxy = null; return r; } }
  // what the PC page knows: pin, qr, phones, version. null while it isn't answering
  public static Dictionary<string, object> Info() {
    try { using (var w = new Web()) return new JavaScriptSerializer { MaxJsonLength = 10000000 }.Deserialize<Dictionary<string, object>>(w.DownloadString(Url + "/api/pcinfo")); } catch { return null; }
  }
  public static Dictionary<string, object> WaitForIt(int seconds) {
    var t = Stopwatch.StartNew();
    while (t.Elapsed.TotalSeconds < seconds) { var i = Info(); if (i != null && (string)i["version"] == Version) return i; Thread.Sleep(400); }
    throw new Exception("Phone Deck is installed but didn't start. Start it from the Start menu.");
  }
}

class Setup : Window {
  static Brush Hex(string c) { var b = (Brush)new BrushConverter().ConvertFromString(c); b.Freeze(); return b; }
  static readonly Brush Text = Hex("#EEF0F3"), Dim = Hex("#9BA3AE"), Back = Hex("#14171D"), Orange = Hex("#F08A24");
  readonly Border[] tiles = new Border[4];
  readonly Grid art = new Grid { Width = 168, Height = 168 };
  readonly TextBlock title = new TextBlock { FontSize = 24, FontWeight = FontWeights.SemiBold, Foreground = Text, TextAlignment = TextAlignment.Center, TextWrapping = TextWrapping.Wrap };
  readonly TextBlock sub = new TextBlock { FontSize = 14, Foreground = Dim, TextAlignment = TextAlignment.Center, TextWrapping = TextWrapping.Wrap, LineHeight = 21, Margin = new Thickness(0, 8, 0, 0), MinHeight = 42 };
  readonly Button go, close;
  readonly bool update = Installer.Installed;
  bool busy, done;

  Setup() {
    Title = "Phone Deck Setup"; Width = 400; Height = 480; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent;
    ResizeMode = ResizeMode.CanMinimize; WindowStartupLocation = WindowStartupLocation.CenterScreen; UseLayoutRounding = true;
    FontFamily = new FontFamily("Segoe UI Variable Display, Segoe UI"); TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);
    go = Pill(Orange, Hex("#1B0F02")); go.Click += (s, e) => { if (done) Close(); else Install(); };
    close = new Button { Content = "\u2715", ToolTip = "Close", Width = 34, Height = 34, FontSize = 12, Foreground = Dim, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 10, 10, 0), Template = Flat(17), Background = Brushes.Transparent, Cursor = Cursors.Hand };
    System.Windows.Automation.AutomationProperties.SetName(close, "Close");
    close.Click += (s, e) => Close();
    Logo();

    var col = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(40, 24, 40, 0) };
    art.Margin = new Thickness(0, 0, 0, 24); go.Margin = new Thickness(0, 24, 0, 0);
    col.Children.Add(art); col.Children.Add(title); col.Children.Add(sub); col.Children.Add(go);
    var all = new Grid(); all.Children.Add(col); all.Children.Add(close);
    var card = new Border { Background = Back, CornerRadius = new CornerRadius(20), BorderBrush = Hex("#14FFFFFF"), BorderThickness = new Thickness(1), Margin = new Thickness(16), Child = all };
    var shadow = new Border { Background = Back, CornerRadius = new CornerRadius(20), Margin = new Thickness(16), Effect = new DropShadowEffect { BlurRadius = 16, ShadowDepth = 2, Opacity = .45 } };
    var root = new Grid(); root.Children.Add(shadow); root.Children.Add(card);   // the shadow on its own layer keeps the text sharp
    Content = root;
    MouseLeftButtonDown += (s, e) => { try { DragMove(); } catch { } };
    KeyDown += (s, e) => { if (e.Key == Key.Escape && !busy) Close(); };
    Closing += (s, e) => { if (busy) e.Cancel = true; };

    string was = Installer.OldVersion();
    title.Text = "Phone Deck";
    sub.Text = !update ? "Your phone, as buttons for this PC." : was != null && was != Installer.Version ? "Version " + was + " \u2192 " + Installer.Version : "Version " + Installer.Version + " is already here. Put it back as new?";
    go.Content = !update ? "Install" : was != Installer.Version ? "Update" : "Reinstall";
    // the tray opens this for an update, and Windows would leave it behind whatever is in front
    ContentRendered += (s, e) => { Topmost = true; Activate(); Topmost = false; go.Focus(); };
  }

  // a rounded button without the usual Windows chrome; brighter under the pointer, ringed when reached by keyboard
  static ControlTemplate Flat(double r) {
    var b = new FrameworkElementFactory(typeof(Border), "b"); b.SetValue(Border.CornerRadiusProperty, new CornerRadius(r));
    b.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Button.BackgroundProperty));
    b.SetValue(Border.BorderThicknessProperty, new Thickness(2)); b.SetValue(Border.BorderBrushProperty, Brushes.Transparent);
    var c = new FrameworkElementFactory(typeof(ContentPresenter)); c.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center); c.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
    b.AppendChild(c);
    var t = new ControlTemplate(typeof(Button)) { VisualTree = b };
    var over = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true }; over.Setters.Add(new Setter(UIElement.OpacityProperty, .88));
    var ring = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true }; ring.Setters.Add(new Setter(Border.BorderBrushProperty, Hex("#59FFFFFF"), "b"));
    t.Triggers.Add(over); t.Triggers.Add(ring);
    return t;
  }
  static Button Pill(Brush back, Brush fore) {
    return new Button { Height = 46, MinWidth = 180, HorizontalAlignment = HorizontalAlignment.Center, FontSize = 15, FontWeight = FontWeights.SemiBold, Background = back, Foreground = fore, Cursor = Cursors.Hand, Template = Flat(23), FocusVisualStyle = null, IsDefault = true };
  }

  void Logo() {
    var colors = new[] { "#3B82F6", "#8B5CF6", "#22A06B", "#F08A24" };
    art.Children.Clear();
    for (int i = 0; i < 4; i++) {
      var t = tiles[i] = new Border { Width = 56, Height = 56, CornerRadius = new CornerRadius(15), Background = Hex(colors[i]),
        HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center,
        RenderTransform = new TranslateTransform(i % 2 == 0 ? -33 : 33, i < 2 ? -33 : 33) };
      if (i == 3) t.Child = new Ellipse { Width = 26, Height = 26, Fill = Back };
      art.Children.Add(t);
    }
  }
  static void Fade(UIElement e, double to, int ms) { e.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(to, TimeSpan.FromMilliseconds(ms))); }
  // the four keys of the logo light up one after another as it goes
  void Show(double p) { for (int i = 0; i < 4; i++) Fade(tiles[i], .16 + .84 * Math.Max(0, Math.Min(1, p * 4 - i)), 220); }

  async void Install() {
    busy = true; go.Visibility = Visibility.Hidden; close.Visibility = Visibility.Hidden;
    title.Text = update ? "Updating" : "Installing"; sub.Text = "This takes a few seconds."; Show(0);
    Dictionary<string, object> info = null; string failed = null;
    try {
      info = await Task.Run(() => {
        Installer.Run(p => Dispatcher.BeginInvoke(new Action(() => Show(p))));
        Dispatcher.BeginInvoke(new Action(() => { Show(.92); sub.Text = "Starting\u2026"; }));
        return Installer.WaitForIt(45);
      });
    } catch (Exception e) { failed = e.Message; }
    busy = false; go.Visibility = Visibility.Visible; close.Visibility = Visibility.Visible;
    if (failed != null) { title.Text = "That didn't work"; sub.Text = failed; go.Content = "Try again"; Show(0); go.Focus(); return; }
    done = true; Show(1); go.Content = "Done"; go.Focus();
    int phones = Convert.ToInt32(info["phones"]);
    if (phones > 0) { title.Text = "You're up to date"; sub.Text = "Your buttons and phones are as you left them.\nReload Phone Deck on your phone."; return; }
    Pair(info);
    while (IsVisible) {
      await Task.Delay(2000);
      var now = await Task.Run(() => Installer.Info());
      if (now == null) continue;
      if (Convert.ToInt32(now["phones"]) > phones) { Logo(); Show(1); title.Text = "You're connected"; sub.Text = "Phone Deck lives by the clock.\nRight-click its icon for settings."; return; }
      if ((string)now["pin"] != (string)info["pin"]) { info = now; Pair(info); }
    }
  }
  void Pair(Dictionary<string, object> info) {
    string qr = (string)info["qr"], pin = (string)info["pin"];
    var bmp = new BitmapImage(); bmp.BeginInit(); bmp.CacheOption = BitmapCacheOption.OnLoad;
    bmp.StreamSource = new MemoryStream(Convert.FromBase64String(qr.Substring(qr.IndexOf(',') + 1))); bmp.EndInit(); bmp.Freeze();
    var im = new Image { Source = bmp, Width = 152, Height = 152 }; RenderOptions.SetBitmapScalingMode(im, BitmapScalingMode.HighQuality);
    System.Windows.Automation.AutomationProperties.SetName(im, "QR code for pairing");
    var card = new Border { Background = Brushes.White, CornerRadius = new CornerRadius(16), Child = im, Opacity = 0 };
    art.Children.Clear(); art.Children.Add(card); Fade(card, 1, 350);
    title.Text = "Scan with your phone";
    sub.Text = "";
    sub.Inlines.Add("Then type ");
    sub.Inlines.Add(new System.Windows.Documents.Run(pin.Substring(0, 3) + "\u2009" + pin.Substring(3)) { Foreground = Text, FontWeight = FontWeights.SemiBold });
    sub.Inlines.Add(". Use the same Wi\u2011Fi.\nIf Windows asks, allow private networks.");
  }

  [STAThread] static int Main(string[] args) {
    bool quiet = args.Any(a => a.TrimStart('/', '-').ToLowerInvariant() == "quiet"), mine;
    using (new Mutex(true, "PhoneDeckSetup", out mine)) {
      if (!mine) return 2;
      if (quiet) { try { Installer.Run(p => { }); Installer.WaitForIt(60); return 0; } catch (Exception e) { Console.Error.WriteLine(e); return 1; } }
      new Application().Run(new Setup());
      return 0;
    }
  }
}
