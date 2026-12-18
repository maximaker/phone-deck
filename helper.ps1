# Phone Deck helper: reads commands from stdin, sends keys to Windows, reports the app in front.
#   f            -> prints "fg <processName>"
#   k 17,16,84   -> presses the virtual keys together (down in order, up in reverse)
#   t <base64>   -> types UTF-8 text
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
    }
    Send(l);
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
  public static string Fg() {
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }
}
'@

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    if ($line -eq 'r') { [Console]::Out.WriteLine('rec ' + [PD]::Record(8000)); [Console]::Out.Flush() }
    elseif ($line -eq 'f') { [Console]::Out.WriteLine('fg ' + [PD]::Fg()); [Console]::Out.Flush() }
    elseif ($line.StartsWith('k ')) { [PD]::Combo([int[]]($line.Substring(2).Split(',') | ForEach-Object { [int]$_ })) }
    elseif ($line.StartsWith('t ')) { [PD]::Text([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(2)))) }
  } catch { [Console]::Error.WriteLine("helper: $_") }
}
