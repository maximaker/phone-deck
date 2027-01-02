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
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern uint GetDpiForSystem();
  // Exact: no speed-up by Windows, which depends on how moves are bundled and so on how fast the network is. The phone has its own curve.
  // Steps are in 1/96 inch, so the pointer feels the same on a sharp screen; what doesn't fill a pixel waits for the next move.
  static double restX, restY;
  public static void MoveExact(int dx, int dy) {
    IntPtr was = IntPtr.Zero; double k = 1;
    try { was = SetThreadDpiAwarenessContext((IntPtr)(-4)); k = Math.Max(1, GetDpiForSystem() / 96.0); } catch { }   // Windows before 1703
    try {
      double x = dx * k + restX, y = dy * k + restY; int ix = (int)Math.Truncate(x), iy = (int)Math.Truncate(y); restX = x - ix; restY = y - iy;
      PT p; if (!GetCursorPos(out p)) return;
      SetCursorPos(p.X + ix, p.Y + iy);
      mouse_event(0x0001, 0, 0, 0, UIntPtr.Zero);   // counts as someone using the PC, so the screen doesn't dim mid-move
    } finally { if (was != IntPtr.Zero) SetThreadDpiAwarenessContext(was); }
  }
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
  // Newer Windows 11 (from late 2026) no longer keeps that record up to date, so the sound system itself is asked which
  // programs are recording. Some meeting apps record through a helper program: then the one that started it counts.
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE {
    public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int pri; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe;
  }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PE e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PE e);
  static readonly System.Text.RegularExpressions.Regex HelperExe = new System.Text.RegularExpressions.Regex("^(msedgewebview2|aomhost(64)?|cpthost|ms-teams_modulehost)$", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
  static void Recording(List<uint> pids, List<string> found) {
    if (pids.Count == 0) return;
    var name = new Dictionary<uint, string>(); var parent = new Dictionary<uint, uint>();
    var snap = CreateToolhelp32Snapshot(2, 0); if (snap == new IntPtr(-1)) return;
    try {
      var e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
      for (bool ok = Process32FirstW(snap, ref e); ok; ok = Process32NextW(snap, ref e)) { name[e.pid] = System.IO.Path.GetFileNameWithoutExtension(e.exe); parent[e.pid] = e.parent; }
    } finally { CloseHandle(snap); }
    foreach (var start in pids) {
      uint p = start; string n;
      for (int i = 0; i < 6 && name.TryGetValue(p, out n); i++) {
        if (!HelperExe.IsMatch(n)) { var k = "#" + n + ".exe"; if (!found.Contains(k)) found.Add(k); break; }
        p = parent[p];
      }
    }
  }
  // lines: "M <key>" app using the mic, "P <process>" a named app that runs, "W <handle> <process> <title>" its windows, front first
  // pids: programs recording now, or null where there is no microphone to ask about (then Windows' record decides)
  public static string Calls(string names, uint[] recording) {
    var mic = new List<string>();
    if (recording != null) Recording(new List<uint>(recording), mic);
    else MicKeys(Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"), mic);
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
    var e = (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")));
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
# Switches and small readings: quiet mode, sound outputs, sound levels, accessory batteries
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

[ComImport, Guid("6bff4732-81ec-4ffb-ae67-b6c1bc29631f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IQuiet { [PreserveSig] int Get([MarshalAs(UnmanagedType.LPWStr)] out string p); [PreserveSig] int Set([MarshalAs(UnmanagedType.LPWStr)] string p); }
[StructLayout(LayoutKind.Sequential)] struct PKey { public Guid g; public uint p; public PKey(string s, uint n) { g = new Guid(s); p = n; } }
[StructLayout(LayoutKind.Sequential)] struct PVar { public ushort vt; ushort a, b, c; public IntPtr p; IntPtr q; }
[ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IStore2 { int _Count(); int _At(); [PreserveSig] int GetValue(ref PKey k, out PVar v); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDev2 {
  [PreserveSig] int Activate(ref Guid iid, int cls, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  [PreserveSig] int OpenPropertyStore(int mode, out IStore2 s);
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevs2 { [PreserveSig] int GetCount(out uint n); [PreserveSig] int Item(uint i, out IDev2 d); }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IEnum2 { [PreserveSig] int EnumAudioEndpoints(int flow, int state, out IDevs2 l); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDev2 d); }
[ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicy { int _1(); int _2(); int _3(); int _4(); int _5(); int _6(); int _7(); int _8(); int _9(); int _10(); [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role); }
[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMeter { [PreserveSig] int GetPeakValue(out float v); }

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMgr2 { int _1(); int _2(); [PreserveSig] int GetSessionEnumerator(out ISess2 e); }
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISess2 { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out ICtl2 s); }
[ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ICtl2 {
  [PreserveSig] int GetState(out int s); int _1(); int _2(); int _3(); int _4(); int _5(); int _6(); int _7(); int _8(); int _9(); int _10();
  [PreserveSig] int GetProcessId(out uint pid);
}

public static class Sw {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PVar v);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_ID_List_SizeW(out uint n, string f, uint fl);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_ID_ListW(string f, char[] b, uint n, uint fl);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Locate_DevNodeW(out uint d, string id, uint fl);
  [DllImport("cfgmgr32.dll")] static extern int CM_Get_DevNode_PropertyW(uint d, ref PKey k, out uint t, byte[] b, ref uint n, uint fl);

  static object New(string clsid) { return Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid(clsid))); }
  static T Mta<T>(Func<T> f) {   // sound objects want their own kind of thread
    T r = default(T); Exception err = null;
    var t = new System.Threading.Thread(() => { try { r = f(); } catch (Exception e) { err = e; } });
    t.SetApartmentState(System.Threading.ApartmentState.MTA); t.Start(); t.Join();
    if (err != null) throw err; return r;
  }
  public static void ThemeChanged() { IntPtr r; SendMessageTimeout((IntPtr)0xffff, 0x1A, IntPtr.Zero, "ImmersiveColorSet", 2, 300, out r); }

  // Do Not Disturb: Windows has no official switch, this is the one its own settings page uses. -1 = not on this PC
  public static int Quiet(int want) {
    try {
      var q = (IQuiet)New("f53321fa-34f8-4b7f-b9a3-361877cb94cf"); string s;
      if (want >= 0) q.Set("Microsoft.QuietHoursProfile." + (want == 1 ? "PriorityOnly" : "Unrestricted"));
      return q.Get(out s) != 0 || s == null ? -1 : s.EndsWith("Unrestricted") ? 0 : 1;
    } catch { return -1; }
  }

  static IEnum2 Enum() { return (IEnum2)New("BCDE0395-E52F-467C-8E3D-C4579291692E"); }
  static string Name(IDev2 d) {
    IStore2 s; if (d.OpenPropertyStore(0, out s) != 0) return "";
    var k = new PKey("a45c254e-df1c-4efd-8020-67d146a850e0", 14); PVar v; if (s.GetValue(ref k, out v) != 0) return "";
    var n = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; PropVariantClear(ref v); return n;
  }
  // one line per sound output: "1 or 0 (in use)", id, name
  public static string Outputs() { return Mta(() => {
    var e = Enum(); IDev2 d; string cur = ""; if (e.GetDefaultAudioEndpoint(0, 1, out d) == 0) d.GetId(out cur);
    IDevs2 l; e.EnumAudioEndpoints(0, 1, out l); uint n; l.GetCount(out n); var o = new StringBuilder();
    for (uint i = 0; i < n; i++) { l.Item(i, out d); string id; d.GetId(out id); o.Append(id == cur ? "1\t" : "0\t").Append(id).Append('\t').Append(Name(d)).Append('\n'); }
    return o.ToString();
  }); }
  public static bool UseOutput(string id) { return Mta(() => { var p = (IPolicy)New("870af99c-171d-4f9e-af0d-e63df40c2bc9"); bool ok = true; for (int r = 0; r < 3; r++) ok &= p.SetDefaultEndpoint(id, r) == 0; return ok; }); }

  static int Peak(IEnum2 e, int flow) {
    IDev2 d; if (e.GetDefaultAudioEndpoint(flow, 1, out d) != 0) return -1;
    var g = new Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"); object o; if (d.Activate(ref g, 23, IntPtr.Zero, out o) != 0) return -1;
    float v; ((IMeter)o).GetPeakValue(out v); return (int)Math.Round(v * 100);
  }
  // what is coming out of the speakers and into the mic now. It never opens the mic: that side moves only while an app listens
  public static string Levels() { return Mta(() => { var e = Enum(); return Peak(e, 0) + " " + Peak(e, 1); }); }

  // the programs recording from any microphone right now; null when there is none, or it can't be read. It never opens the mic
  public static uint[] Recording() { try { return Mta(() => {
    IDevs2 l; uint n; if (Enum().EnumAudioEndpoints(1, 1, out l) != 0 || l.GetCount(out n) != 0) return null;
    var pids = new List<uint>(); bool read = false;
    for (uint i = 0; i < n; i++) {
      IDev2 d; if (l.Item(i, out d) != 0) continue;
      var g = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"); object o; if (d.Activate(ref g, 23, IntPtr.Zero, out o) != 0) continue;
      ISess2 en; int c; if (((IMgr2)o).GetSessionEnumerator(out en) != 0 || en.GetCount(out c) != 0) continue;
      read = true;
      for (int j = 0; j < c; j++) {
        ICtl2 s; int st; uint pid; if (en.GetSession(j, out s) != 0 || s.GetState(out st) != 0 || st != 1) continue;   // 1 = running, not just open
        s.GetProcessId(out pid); if (pid != 0 && !pids.Contains(pid)) pids.Add(pid);
      }
    }
    return read ? pids.ToArray() : null;
  }); } catch { return null; } }

  static byte[] Prop(uint d, string g, uint p) { var k = new PKey(g, p); uint t, n = 1024; var b = new byte[1024]; if (CM_Get_DevNode_PropertyW(d, ref k, out t, b, ref n, 0) != 0) return null; Array.Resize(ref b, (int)n); return b; }
  // Bluetooth accessories that tell Windows their battery: "connected", percent, name
  public static string Batteries() {
    var o = new StringBuilder(); var on = new Dictionary<string, bool>(); var found = new List<string[]>();
    foreach (var bus in new[] { "BTHENUM", "BTHLE" }) {
      uint n; if (CM_Get_Device_ID_List_SizeW(out n, bus, 0x101) != 0) continue;
      var c = new char[n]; if (CM_Get_Device_ID_ListW(bus, c, n, 0x101) != 0) continue;
      foreach (var id in new string(c).Split(new[] { '\0' }, StringSplitOptions.RemoveEmptyEntries)) {
        uint d; if (CM_Locate_DevNodeW(out d, id, 0) != 0) continue;
        var m = System.Text.RegularExpressions.Regex.Match(id, "(?:Dev_|&)([0-9A-Fa-f]{12})(?:_|\\\\|$)"); var who = m.Success ? m.Groups[1].Value.ToUpper() : id;
        var con = Prop(d, "83DA6326-97A6-4088-9453-A1923F573B29", 15); if (con != null && con.Length > 0 && con[0] != 0) on[who] = true;
        var b = Prop(d, "104EA319-6EE2-4701-BD47-8DDBF425BBE5", 2); if (b == null || b.Length == 0 || b[0] > 100) continue;
        var nm = Prop(d, "A45C254E-DF1C-4EFD-8020-67D146A850E0", 14); if (nm == null) nm = Prop(d, "A45C254E-DF1C-4EFD-8020-67D146A850E0", 2);
        found.Add(new[] { who, b[0].ToString(), nm == null ? "Bluetooth" : Encoding.Unicode.GetString(nm).TrimEnd('\0') });
      }
    }
    foreach (var f in found) o.Append(on.ContainsKey(f[0]) ? "1\t" : "0\t").Append(f[1]).Append('\t').Append(System.Text.RegularExpressions.Regex.Replace(f[2], " Hands-Free( AG| HF)?$", "")).Append('\n');
    return o.ToString();
  }
}
'@
$themeKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
function Get-Dark { try { if ((Get-ItemProperty $themeKey -ErrorAction Stop).AppsUseLightTheme -eq 0) { 1 } else { 0 } } catch { 0 } }
function Set-Dark([int]$on) {
  foreach ($n in 'AppsUseLightTheme', 'SystemUsesLightTheme') { Set-ItemProperty $themeKey $n ([int](1 - $on)) -Type DWord }
  [Sw]::ThemeChanged()
}
function Set-Song([double]$sec) {
  $s = if ($script:gsmtc) { $script:gsmtc.GetCurrentSession() }
  if (-not $s) { return 0 }
  $op = $s.TryChangePlaybackPositionAsync([long]($sec * 1e7))
  $t = $script:asTask.MakeGenericMethod([bool]).Invoke($null, @($op)); [void]$t.Wait(2000)
  [int]($t.IsCompleted -and $t.Result)
}
# "xx <answer>" back to the server, whatever happens: each question waits for its own answer
function Answer($key, [scriptblock]$do, $fallback = '', [switch]$Text) {
  $o = $fallback
  try { $o = & $do } catch { [Console]::Error.WriteLine("helper ${key}: $_"); $o = $fallback }
  finally { if ($Text) { $o = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$o")) }; [Console]::Out.WriteLine("$key $o"); [Console]::Out.Flush() }
}
function Un64($b) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) }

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
      try { $info.seek = [bool]$s.GetPlaybackInfo().Controls.IsPlaybackPositionEnabled } catch {}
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
    elseif ($line -match '^dk( [01])?$') { $w = $Matches[1]; Answer 'dk' { if ($w) { Set-Dark ([int]$w.Trim()) }; Get-Dark } 0 }
    elseif ($line -match '^qt( [01])?$') { $w = $Matches[1]; Answer 'qt' { [Sw]::Quiet($(if ($w) { [int]$w.Trim() } else { -1 })) } -1 }
    elseif ($line -eq 'ao') { Answer 'ao' { [Sw]::Outputs() } -Text }
    elseif ($line -match '^au (\S+)$') { $w = $Matches[1]; Answer 'au' { [int][Sw]::UseOutput((Un64 $w)) } 0 }
    elseif ($line -eq 'mt') { Answer 'mt' { [Sw]::Levels() } '-1 -1' }
    elseif ($line -eq 'bt') { Answer 'bt' { [Sw]::Batteries() } -Text }
    elseif ($line -match '^sk ([\d.]+)$') { $w = $Matches[1]; Answer 'sk' { Set-Song ([double]::Parse($w, [Globalization.CultureInfo]::InvariantCulture)) } 0 }
    elseif ($line -match '^aw ([01])$') { [PC]::Awake($Matches[1] -eq '1') }
    elseif ($line -match '^ca ([\w., -]+)$') { $o = ''; try { $o = [PC]::Calls($Matches[1], [Sw]::Recording()) } finally { [Console]::Out.WriteLine('ca ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($o))); [Console]::Out.Flush() } }
    elseif ($line -eq 'ul') { $o = $false; try { $o = [PC]::Unlock(); if (-not $o) { (New-Object -ComObject Shell.Application).MinimizeAll(); $o = $true } } finally { [Console]::Out.WriteLine('ul ' + [int]$o); [Console]::Out.Flush() } }
    elseif ($line -match '^fw (\d+)$') { $o = $false; try { $o = [PC]::Front([long]$Matches[1]) } finally { [Console]::Out.WriteLine('fw ' + [int]$o); [Console]::Out.Flush() } }
    elseif ($line.StartsWith('t ')) { [PD]::Text([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))) }
  } catch { [Console]::Error.WriteLine("helper: $_") }
}
