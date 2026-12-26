# Phone Deck helper: reads commands from stdin, sends keys to Windows, reports the app in front.
#   f            -> prints "fg <processName>"
#   k 17,16,84   -> presses the virtual keys together (down in order, up in reverse)
#   t <base64>   -> types UTF-8 text
#   st           -> prints "st <battery 0-100 or -1> <plugged in 0|1> <adapter>:<bytes in>:<bytes out> ..."
#   aw 1 / aw 0  -> keeps Windows awake, or lets it sleep again
#   ca <a,b,c>   -> which apps use the microphone right now, and the windows of the named apps
#   fw <handle>  -> brings that window forward, prints "fw 1" once it really is in front
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class PD {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public U u; }

  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

  static bool Ext(int v) {
    return (v >= 0x21 && v <= 0x28) || v == 0x2D || v == 0x2E || v == 0x5B || v == 0x5C || v == 0x6F || (v >= 0xAD && v <= 0xB3);
  }
  static INPUT Key(int vk, bool up) {
    var i = new INPUT(); i.type = 1;
    i.u.ki.vk = (ushort)vk;
    i.u.ki.flags = (uint)((up ? 2 : 0) | (Ext(vk) ? 1 : 0));
    return i;
  }
  static void Send(List<INPUT> l) { if (l.Count > 0) SendInput((uint)l.Count, l.ToArray(), Marshal.SizeOf(typeof(INPUT))); }

  public static void Combo(int[] vks) {
    var l = new List<INPUT>();
    foreach (var v in vks) l.Add(Key(v, false));
    for (int i = vks.Length - 1; i >= 0; i--) l.Add(Key(vks[i], true));
    Send(l);
  }
  public static void Text(string s) {
    var l = new List<INPUT>();
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') { l.Add(Key(13, false)); l.Add(Key(13, true)); continue; }
      foreach (bool up in new[] { false, true }) {
        var i = new INPUT(); i.type = 1; i.u.ki.scan = c; i.u.ki.flags = (uint)(4 | (up ? 2 : 0)); l.Add(i);
      }
      // one letter at a time: some apps (the new Notepad) mix letters up when a whole word arrives at once
      Send(l); l.Clear(); System.Threading.Thread.Sleep(6);
    }
    if (l.Count > 0) Send(l);
  }
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  static bool IsMod(int v) { return v == 0x10 || v == 0x11 || v == 0x12 || (v >= 0xA0 && v <= 0xA5) || v == 0x5B || v == 0x5C; }
  // Waits up to ms for a combo on the PC keyboard; returns "17,16,84" or "".
  public static string Record(int ms) {
    var sw = Stopwatch.StartNew();
    while (sw.ElapsedMilliseconds < ms) {
      for (int v = 0x08; v <= 0xFE; v++) {
        if (IsMod(v) || !Down(v)) continue;
        var l = new List<string>();
        if (Down(0x11)) l.Add("17");
        if (Down(0x10)) l.Add("16");
        if (Down(0x12)) l.Add("18");
        if (Down(0x5B) || Down(0x5C)) l.Add("91");
        l.Add(v.ToString());
        while (Down(v) && sw.ElapsedMilliseconds < ms + 3000) System.Threading.Thread.Sleep(10);
        return string.Join(",", l);
      }
      System.Threading.Thread.Sleep(15);
    }
    return "";
  }
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int dx, int dy, int data, UIntPtr extra);
  // trackpad: relative moves, buttons (l/r/m, d=down u=up c=click), wheel in 1/120 notches
  public static void Move(int dx, int dy) { mouse_event(0x0001, dx, dy, 0, UIntPtr.Zero); }
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  // exact: by screen pixels, without Windows' pointer acceleration (for pointing at a spot on the picture)
  public static void MoveExact(int dx, int dy) { PT p; GetCursorPos(out p); SetCursorPos(p.X + dx, p.Y + dy); }
  public static void MoveTo(int x, int y) { SetCursorPos(x, y); }   // the main screen starts at 0,0
  public static void Button(char b, char a) {
    uint down = b == 'r' ? 0x0008u : b == 'm' ? 0x0020u : 0x0002u, up = down << 1;
    if (a != 'u') mouse_event(down, 0, 0, 0, UIntPtr.Zero);
    if (a != 'd') mouse_event(up, 0, 0, 0, UIntPtr.Zero);
  }
  public static void Wheel(int dy, int dx) {
    if (dy != 0) mouse_event(0x0800, 0, 0, dy, UIntPtr.Zero);
    if (dx != 0) mouse_event(0x1000, 0, 0, dx, UIntPtr.Zero);
  }
  // "chrome" (process name) or "- Visual Studio Code" (part of a window title). "" when nothing matches.
  public static string Focus(string name) {
    Process hit = null;
    foreach (var p in Process.GetProcesses()) {
      try {
        if (p.MainWindowHandle == IntPtr.Zero) continue;
        if (string.Equals(p.ProcessName, name, StringComparison.OrdinalIgnoreCase)) { hit = p; break; }
        if (hit == null && p.MainWindowTitle.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0) hit = p;
      } catch { }
    }
    if (hit == null) return "";
    var h = hit.MainWindowHandle;
    if (IsIconic(h)) ShowWindow(h, 9);
    // Windows only lets the app that last got input bring a window forward; a tap of Alt counts as input.
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
    return hit.ProcessName;
  }
  public static string Fg() {
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }
}
'@

# PC stats, staying awake, and calls
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

public static class PC {
  [StructLayout(LayoutKind.Sequential)] struct PWR { public byte ac, flag, pct, saver; public int left, full; }
  [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out PWR p);
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);
  delegate bool EnumCb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumCb cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  public static string Stats() {
    PWR p; int pct = -1, ac = 1;
    if (GetSystemPowerStatus(out p) && (p.flag & 128) == 0 && p.pct <= 100) { pct = p.pct; ac = p.ac == 0 ? 0 : 1; }
    var s = new StringBuilder(pct + " " + ac);
    foreach (var n in NetworkInterface.GetAllNetworkInterfaces()) {
      try {
        if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
        var t = n.GetIPStatistics();
        s.Append(" " + n.Id + ":" + t.BytesReceived + ":" + t.BytesSent);
      } catch { }
    }
    return s.ToString();
  }
  // holds for the thread that asked, so for as long as this helper runs: system on, screen on
  public static void Awake(bool on) { SetThreadExecutionState(on ? 0x80000003u : 0x80000000u); }

  // Windows notes for each app when it last let go of the microphone; 0 = it's using it now
  static void MicKeys(RegistryKey k, List<string> found) {
    if (k == null) return;
    using (k) foreach (var name in k.GetSubKeyNames()) {
      if (name == "NonPackaged") { MicKeys(k.OpenSubKey(name), found); continue; }
      using (var a = k.OpenSubKey(name)) {
        if (a == null) continue;
        object start = a.GetValue("LastUsedTimeStart"), stop = a.GetValue("LastUsedTimeStop");
        if (start is long && stop is long && (long)start != 0 && (long)stop == 0) found.Add(name);
      }
    }
  }
  // lines: "M <key>" app using the mic, "P <process>" a named app that runs, "W <handle> <process> <title>" its windows, front first
  public static string Calls(string names) {
    var mic = new List<string>();
    MicKeys(Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"), mic);
    if (mic.Count == 0) return "";
    var s = new StringBuilder();
    foreach (var m in mic) s.Append("M " + m + "\n");
    var pids = new Dictionary<uint, string>(); var said = new HashSet<string>();
    foreach (var n in names.Split(',')) foreach (var p in Process.GetProcessesByName(n)) {
      pids[(uint)p.Id] = n; if (said.Add(n)) s.Append("P " + n + "\n"); p.Dispose();
    }
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid); string n;
      if (!pids.TryGetValue(pid, out n)) return true;
      var t = new StringBuilder(300); GetWindowText(h, t, 300);
      if (t.Length > 0) s.Append("W " + h.ToInt64() + " " + n + " " + t.ToString().Replace("\r", " ").Replace("\n", " ") + "\n");
      return true;
    }, IntPtr.Zero);
    return s.ToString();
  }
  // Windows ignores keys, clicks and pointer moves from a normal program while a window with administrator
  // rights (Task Manager, for one) is in front. 1 = that is the case now.
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int what, out int val, int len, out int got);
  static uint lockPid; static bool lockWas; static int mine = -1;
  static int Elevated(IntPtr process) {
    IntPtr t; int v, n;
    if (process == IntPtr.Zero || !OpenProcessToken(process, 8, out t)) return -1;
    try { return GetTokenInformation(t, 20, out v, 4, out n) ? v : -1; } finally { CloseHandle(t); }
  }
  static bool Above(uint pid) {
    if (mine < 0) mine = Elevated(GetCurrentProcess()) == 1 ? 1 : 0;
    if (mine == 1) return false;
    var p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return false;
    try { return Elevated(p) == 1; } finally { CloseHandle(p); }
  }
  public static int Locked() {
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    if (pid == 0) return 0;
    if (pid != lockPid) { lockWas = Above(pid); lockPid = pid; }
    return lockWas ? 1 : 0;
  }
  // the nearest window behind it that can be controlled
  public static bool Unlock() {
    long to = 0;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      var t = new StringBuilder(300); GetWindowText(h, t, 300);
      if (t.Length == 0 || t.ToString() == "Program Manager" || t.ToString() == "Windows Input Experience") return true;
      string name; try { using (var p = Process.GetProcessById((int)pid)) name = p.ProcessName.ToLowerInvariant(); } catch { return true; }
      if (name == "textinputhost" || name == "shellexperiencehost" || name == "startmenuexperiencehost" || name == "searchhost" || Above(pid)) return true;
      to = h.ToInt64(); return false;
    }, IntPtr.Zero);
    return to != 0 && Front(to);
  }
  public static bool Front(long handle) {
    var h = new IntPtr(handle);
    if (GetForegroundWindow() == h) return true;
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);   // see PD.Focus
    SetForegroundWindow(h);
    for (int i = 0; i < 20; i++) { if (GetForegroundWindow() == h) { System.Threading.Thread.Sleep(80); return true; } System.Threading.Thread.Sleep(25); }
    return false;
  }
}
'@

# Windows Core Audio: master volume and per-app volume
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int _EnumAudioEndpoints();
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int _Register(); int _Unregister(); int _GetChannelCount();
  int _SetMasterVolumeLevel();
  [PreserveSig] int SetMasterVolumeLevelScalar(float level, IntPtr ctx);
  int _GetMasterVolumeLevel();
  [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
  int _SetChannelVolumeLevel(); int _SetChannelVolumeLevelScalar(); int _GetChannelVolumeLevel(); int _GetChannelVolumeLevelScalar();
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, IntPtr ctx);
  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  int _GetAudioSessionControl(); int _GetSimpleAudioVolume();
  [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
}
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
  [PreserveSig] int GetCount(out int n);
  [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s);
}
[ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  int _GetState(); int _GetDisplayName(); int _SetDisplayName(); int _GetIconPath(); int _SetIconPath();
  int _GetGroupingParam(); int _SetGroupingParam(); int _Register(); int _Unregister();
  int _GetSessionIdentifier(); int _GetSessionInstanceIdentifier();
  [PreserveSig] int GetProcessId(out uint pid);
}
[ComImport, Guid("87CE5498-68D6-44E5-9215-6F4F4A9BEEDC"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
  [PreserveSig] int SetMasterVolume(float level, IntPtr ctx);
  [PreserveSig] int GetMasterVolume(out float level);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, IntPtr ctx);
  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

public static class Snd {
  // PowerShell's thread is STA; per-app volume objects only work from an MTA thread.
  static string Mta(Func<string> f) {
    string r = "-1 0"; Exception err = null;
    var t = new System.Threading.Thread(() => { try { r = f(); } catch (Exception e) { err = e; } });
    t.SetApartmentState(System.Threading.ApartmentState.MTA);
    t.Start(); t.Join();
    if (err != null) throw err;
    return r;
  }
  public static string Get() { return Mta(GetI); }
  public static string Set(int pct) { return Mta(() => SetI(pct)); }
  public static string Mute() { return Mta(MuteI); }
  public static string AppGet(string name) { return Mta(() => AppGetI(name)); }
  public static string MicGet() { return Mta(() => { var v = Ep(1); float f; bool m; v.GetMasterVolumeLevelScalar(out f); v.GetMute(out m); return Math.Round(f * 100) + " " + (m ? 1 : 0); }); }
  public static string MicSet(int pct) { return Mta(() => { var v = Ep(1); v.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, IntPtr.Zero); return "ok"; }) == "ok" ? MicGet() : "-1 0"; }
  public static string MicMute() { return Mta(() => { var v = Ep(1); bool m; v.GetMute(out m); v.SetMute(!m, IntPtr.Zero); return "ok"; }) == "ok" ? MicGet() : "-1 0"; }
  public static string AppSet(string name, int pct) { return Mta(() => AppSetI(name, pct)); }
  public static string AppMute(string name) { return Mta(() => AppMuteI(name)); }

  static IMMDevice Dev(int flow = 0) {
    var e = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
    IMMDevice d; Marshal.ThrowExceptionForHR(e.GetDefaultAudioEndpoint(flow, 1, out d)); return d;
  }
  static T Act<T>(string iid, int flow = 0) {
    var g = new Guid(iid); object o;
    Marshal.ThrowExceptionForHR(Dev(flow).Activate(ref g, 23, IntPtr.Zero, out o)); return (T)o;
  }
  // flow 0 = speakers (render), 1 = microphone (capture)
  static IAudioEndpointVolume Ep(int flow = 0) { return Act<IAudioEndpointVolume>("5CDF2C82-841E-4546-9722-0CF74078229A", flow); }

  // "volume muted": e.g. "42 0"
  static string GetI() { var v = Ep(); float f; bool m; v.GetMasterVolumeLevelScalar(out f); v.GetMute(out m); return Math.Round(f * 100) + " " + (m ? 1 : 0); }
  static string SetI(int pct) { var v = Ep(); v.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, IntPtr.Zero); if (pct > 0) v.SetMute(false, IntPtr.Zero); return GetI(); }
  static string MuteI() { var v = Ep(); bool m; v.GetMute(out m); v.SetMute(!m, IntPtr.Zero); return GetI(); }

  static System.Collections.Generic.List<ISimpleAudioVolume> AppVols(string name) {
    var list = new System.Collections.Generic.List<ISimpleAudioVolume>();
    var mgr = Act<IAudioSessionManager2>("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
    IAudioSessionEnumerator en; mgr.GetSessionEnumerator(out en);
    int n; en.GetCount(out n);
    for (int i = 0; i < n; i++) {
      IAudioSessionControl2 s; en.GetSession(i, out s);
      uint pid; s.GetProcessId(out pid);
      if (pid == 0) continue;
      try { if (string.Equals(Process.GetProcessById((int)pid).ProcessName, name, StringComparison.OrdinalIgnoreCase)) list.Add((ISimpleAudioVolume)s); } catch { }
    }
    return list;
  }
  // "-1 0" when the app has no sound session (not running / never played)
  static string AppGetI(string name) {
    var l = AppVols(name); if (l.Count == 0) return "-1 0";
    float f; bool m; l[0].GetMasterVolume(out f); l[0].GetMute(out m); return Math.Round(f * 100) + " " + (m ? 1 : 0);
  }
  static string AppSetI(string name, int pct) {
    foreach (var v in AppVols(name)) { v.SetMasterVolume(Math.Max(0, Math.Min(100, pct)) / 100f, IntPtr.Zero); if (pct > 0) v.SetMute(false, IntPtr.Zero); }
    return AppGetI(name);
  }
  static string AppMuteI(string name) {
    var l = AppVols(name); if (l.Count == 0) return "-1 0";
    bool m; l[0].GetMute(out m); foreach (var v in l) v.SetMute(!m, IntPtr.Zero); return AppGetI(name);
  }
}
'@

function Get-Bright { try { "$((Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness) 0" } catch { '-1 0' } }
function Set-Bright([int]$v) {
  try { Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1 |
        Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte][Math]::Max(0, [Math]::Min(100, $v)) } | Out-Null } catch { }
  Get-Bright
}
# What is playing right now, from Windows' media controls. One line: "np <base64 JSON>".
$script:gsmtc = $null
$script:shotReady = $false
function Reply-Screen([int]$w, [int]$cw = 0, [int]$ch = 0) {
  # a JPEG of the main screen at most $w pixels wide, plus where the pointer is, for the trackpad's screen view
  if (-not $script:shotReady) {
    Add-Type -AssemblyName System.Drawing, System.Windows.Forms
    Add-Type -Name Dpi -Namespace PDS -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
    [void][PDS.Dpi]::SetProcessDPIAware()  # real pixels, so the picture covers the whole screen
    $script:jpg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
    $script:shotReady = $true
  }
  $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $c = [System.Windows.Forms.Cursor]::Position
  # $cw x $ch given: only the area around the pointer, kept inside the screen
  $b = $s
  if ($cw -gt 0 -and $ch -gt 0) {
    $cw = [Math]::Min($cw, $s.Width); $ch = [Math]::Min($ch, $s.Height)
    $x = [Math]::Max($s.Left, [Math]::Min($c.X - [int]($cw / 2), $s.Right - $cw))
    $y = [Math]::Max($s.Top, [Math]::Min($c.Y - [int]($ch / 2), $s.Bottom - $ch))
    $b = New-Object System.Drawing.Rectangle $x, $y, $cw, $ch
  }
  $full = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($full); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $full.Size); $g.Dispose()
  $w = [Math]::Max(200, [Math]::Min($w, $b.Width)); $h = [int]($b.Height * $w / $b.Width)
  $small = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($small)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
  $g.DrawImage($full, 0, 0, $w, $h); $g.Dispose(); $full.Dispose()
  $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 55L
  $ms = New-Object IO.MemoryStream; $small.Save($ms, $script:jpg, $ep); $small.Dispose()
  # also where the pointer is on the whole screen, and its size, so the phone knows where the edges are
  [Console]::Out.WriteLine("sc $($c.X - $b.Left) $($c.Y - $b.Top) $($b.Width) $($b.Height) $($c.X - $s.Left) $($c.Y - $s.Top) $($s.Width) $($s.Height) " + [Convert]::ToBase64String($ms.ToArray()))
  [Console]::Out.Flush()
}

function Reply-AppInfo($name) {
  # what the home screen needs to show and reopen an app: its file, its proper name and its icon
  $o = @{}
  try {
    $p = Get-Process -Name $name -ErrorAction Stop | Where-Object { $_.Path } | Select-Object -First 1
    if ($p) {
      $o.path = $p.Path
      try { $o.desc = (Get-Item -LiteralPath $p.Path).VersionInfo.FileDescription } catch { }
      try {
        Add-Type -AssemblyName System.Drawing
        $bmp = ([System.Drawing.Icon]::ExtractAssociatedIcon($p.Path)).ToBitmap()
        $ms = New-Object IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $o.icon = [Convert]::ToBase64String($ms.ToArray())
      } catch { }
    }
  } catch { }
  [Console]::Out.WriteLine('xi ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $o -Compress))))
  [Console]::Out.Flush()
}

function Reply-NowPlaying {
  $info = @{}
  try {
    if (-not $script:gsmtc) {
      Add-Type -AssemblyName System.Runtime.WindowsRuntime
      $script:asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
      $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
      $op = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()
      $t = $script:asTask.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]).Invoke($null, @($op)); $t.Wait(3000) | Out-Null
      $script:gsmtc = $t.Result
    }
    $s = $script:gsmtc.GetCurrentSession()
    if ($s) {
      $op = $s.TryGetMediaPropertiesAsync()
      $t = $script:asTask.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]).Invoke($null, @($op)); $t.Wait(2000) | Out-Null
      $p = $t.Result
      $info = @{ title = $p.Title; artist = $p.Artist; app = $s.SourceAppUserModelId; playing = ($s.GetPlaybackInfo().PlaybackStatus -eq 'Playing') }
      try {
        $tl = $s.GetTimelineProperties()
        $info.pos = [math]::Round($tl.Position.TotalSeconds, 1); $info.len = [math]::Round($tl.EndTime.TotalSeconds, 1)
        $info.at = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      } catch {}
      # the cover, saved once per track for the server to hand out
      $key = "$($p.Title)|$($p.Artist)"
      if ($key -ne $script:npKey) {
        $script:npKey = $key; $script:npArt = 0
        if ($p.Thumbnail) {
          try {
            $null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
            $op = $p.Thumbnail.OpenReadAsync()
            $t = $script:asTask.MakeGenericMethod([Windows.Storage.Streams.IRandomAccessStreamWithContentType]).Invoke($null, @($op)); $t.Wait(2000) | Out-Null
            $in = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($t.Result)
            $out = [IO.File]::Create((Join-Path $env:TEMP 'phone-deck-cover.img')); $in.CopyTo($out); $out.Close(); $in.Close()
            $script:npArt = [Environment]::TickCount
          } catch { [Console]::Error.WriteLine("helper cover: $_") }
        }
      }
      $info.art = $script:npArt
    }
  } catch { [Console]::Error.WriteLine("helper np: $_") }
  [Console]::Out.WriteLine('np ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($info | ConvertTo-Json -Compress))))
  [Console]::Out.Flush()
}
function Reply($s) { [Console]::Out.WriteLine("res $s"); [Console]::Out.Flush() }

# Level commands (each answers with one "res <value> <muted>" line; value -1 = not available):
#   lg <target>          read      ls <target> <0-100>   set      lm <target>   toggle mute
#   target: volume | brightness | app:<processName>
function Do-Level($cmd, $rest) {
  $target, $val = $rest -split ' ', 2
  if ($target -eq 'volume') {
    switch ($cmd) { 'lg' { [Snd]::Get() } 'ls' { [Snd]::Set([int]$val) } 'lm' { [Snd]::Mute() } }
  } elseif ($target -eq 'mic') {
    switch ($cmd) { 'lg' { [Snd]::MicGet() } 'ls' { [Snd]::MicSet([int]$val) } 'lm' { [Snd]::MicMute() } }
  } elseif ($target -eq 'brightness') {
    switch ($cmd) { 'lg' { Get-Bright } 'ls' { Set-Bright ([int]$val) } 'lm' { Get-Bright } }
  } elseif ($target.StartsWith('app:')) {
    $app = $target.Substring(4)
    switch ($cmd) { 'lg' { [Snd]::AppGet($app) } 'ls' { [Snd]::AppSet($app, [int]$val) } 'lm' { [Snd]::AppMute($app) } }
  } else { '-1 0' }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    if ($line -match '^(lg|ls|lm) (.+)$') {
      $out = '-1 0'
      try { $out = Do-Level $Matches[1] $Matches[2] } catch { [Console]::Error.WriteLine("helper: $_") }
      Reply $out
    }
    elseif ($line -eq 'r') { [Console]::Out.WriteLine('rec ' + [PD]::Record(8000)); [Console]::Out.Flush() }
    elseif ($line -eq 'f') { [Console]::Out.WriteLine('fg ' + [PD]::Fg()); [Console]::Out.WriteLine('lk ' + [PC]::Locked()); [Console]::Out.Flush() }
    elseif ($line.StartsWith('k ')) { [PD]::Combo([int[]]($line.Substring(2).Split(',') | ForEach-Object { [int]$_ })) }
    elseif ($line.StartsWith('w ')) { [void][PD]::Focus([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))) }
    elseif ($line -match '^m (-?\d+) (-?\d+)$') { [PD]::Move([int]$Matches[1], [int]$Matches[2]) }
    elseif ($line -match '^mx (-?\d+) (-?\d+)$') { [PD]::MoveExact([int]$Matches[1], [int]$Matches[2]) }
    elseif ($line -match '^ma (\d+) (\d+)$') { [PD]::MoveTo([int]$Matches[1], [int]$Matches[2]) }
    elseif ($line -match '^b ([lrm]) ([duc])$') { [PD]::Button($Matches[1][0], $Matches[2][0]) }
    elseif ($line -match '^wh (-?\d+) (-?\d+)$') { [PD]::Wheel([int]$Matches[1], [int]$Matches[2]) }
    elseif ($line -eq 'fx') {
      # is the keyboard focus in something you can type into? (UI Automation; answers 0 when unsure)
      $ok = 0
      try {
        if (-not $script:uia) { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $script:uia = $true }
        $f = [System.Windows.Automation.AutomationElement]::FocusedElement
        if ($f) {
          $ct = $f.Current.ControlType
          $vp = $null
          if ($f.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp) -and -not $vp.Current.IsReadOnly) { $ok = 1 }
          elseif ($ct -eq [System.Windows.Automation.ControlType]::Edit -or $ct -eq [System.Windows.Automation.ControlType]::Document) { $ok = 1 }
          if ($ct -eq [System.Windows.Automation.ControlType]::Document -and $vp -eq $null -and -not $f.Current.IsKeyboardFocusable) { $ok = 0 }
        }
      } catch { $ok = 0 }
      [Console]::Out.WriteLine("fx $ok"); [Console]::Out.Flush()
    }
    elseif ($line -match '^sc (\d+)(?: (\d+) (\d+))?$') { try { Reply-Screen ([int]$Matches[1]) ([int]$Matches[2]) ([int]$Matches[3]) } catch { [Console]::Out.WriteLine('sc 0 0 0 0 '); [Console]::Out.Flush(); throw } }
    elseif ($line -eq 'np') { Reply-NowPlaying }
    elseif ($line -eq 'st') { $o = '-1 1'; try { $o = [PC]::Stats() } finally { [Console]::Out.WriteLine("st $o"); [Console]::Out.Flush() } }
    elseif ($line -match '^aw ([01])$') { [PC]::Awake($Matches[1] -eq '1') }
    elseif ($line -match '^ca ([\w., -]+)$') { $o = ''; try { $o = [PC]::Calls($Matches[1]) } finally { [Console]::Out.WriteLine('ca ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($o))); [Console]::Out.Flush() } }
    elseif ($line -eq 'ul') { $o = $false; try { $o = [PC]::Unlock(); if (-not $o) { (New-Object -ComObject Shell.Application).MinimizeAll(); $o = $true } } finally { [Console]::Out.WriteLine('ul ' + [int]$o); [Console]::Out.Flush() } }
    elseif ($line -match '^fw (\d+)$') { $o = $false; try { $o = [PC]::Front([long]$Matches[1]) } finally { [Console]::Out.WriteLine('fw ' + [int]$o); [Console]::Out.Flush() } }
    elseif ($line.StartsWith('x ')) { Reply-AppInfo ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))) }
    elseif ($line.StartsWith('t ')) { [PD]::Text([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))) }
  } catch { [Console]::Error.WriteLine("helper: $_") }
}
