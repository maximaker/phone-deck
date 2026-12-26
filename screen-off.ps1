# A black cover over every screen, with the laptop's backlight at its lowest. The PC keeps running underneath.
# (Really switching the display off would put a laptop with modern standby to sleep, and the phone would lose it.)
# Any key, click or mouse move takes it away, and so does ending this process from the phone.
param([int]$Bright = -1)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Cover : Form {
  [StructLayout(LayoutKind.Sequential)] struct LI { public uint size, time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LI l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static uint Last() { var l = new LI(); l.size = 8; GetLastInputInfo(ref l); return l.time; }
  public Cover(Rectangle r) { FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; Bounds = r; BackColor = Color.Black; TopMost = true; ShowInTaskbar = false; Cursor = new Cursor(new Bitmap(1, 1).GetHicon()); }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000088; return p; } }  // no activate, tool window, topmost
}
'@
[void][Cover]::SetProcessDPIAware()
function Set-Light([int]$v) { try { Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 0; Brightness = [byte]$v } | Out-Null } catch {} }
$covers = foreach ($s in [Windows.Forms.Screen]::AllScreens) { $c = New-Object Cover $s.Bounds; $c.Show(); $c.Bounds = $s.Bounds; $c }
if ($Bright -ge 0) { Set-Light 0 }
$bye = [Console]::OpenStandardInput().ReadAsync((New-Object byte[] 1), 0, 1)   # ends when the phone (or Phone Deck itself) lets go
try {
  # the tap that started this may still move the mouse a little: look for input only after a moment
  $from = [Environment]::TickCount + 1200; $was = $null
  while ($true) {
    [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 60
    if ($bye.IsCompleted) { break }
    if ([Environment]::TickCount -lt $from) { continue }
    $now = [Cover]::Last(); if ($null -eq $was) { $was = $now } elseif ($now -ne $was) { break }
  }
} finally { if ($Bright -ge 0) { Set-Light $Bright }; $covers | ForEach-Object { $_.Close() } }
