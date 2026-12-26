# What Home needs to show and reopen apps: each one's file, proper name and a sharp icon.
# In: a JSON list on stdin, [{ "name": "chrome", "path": "C:\\...exe" }] (path is optional: then the running program is asked).
# Out: one line of JSON, { "chrome": { "path", "desc", "icon", "aumid" } }. Runs apart from helper.ps1, so keys never wait for it.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class Ico {
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int type, w, h, stride; public short planes, bpp; public IntPtr bits; }
  [StructLayout(LayoutKind.Sequential)] struct HEAD { public int size, w, h; public short planes, bpp; public int comp, img, xp, yp, used, imp; }
  [StructLayout(LayoutKind.Sequential)] struct DIB { public BITMAP bm; public HEAD bh; public int r, g, b; public IntPtr sect; public int off; }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFactory { [PreserveSig] int GetImage(SIZE s, int flags, out IntPtr hbm); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr ctx, [In] ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IFactory f);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int n, out DIB d);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

  // a file, or shell:AppsFolder\<app id> for a store app; drawn large by Windows, then brought down to 72 px
  public static string Png(string item) {
    var iid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"); IFactory f; IntPtr h;
    SHCreateItemFromParsingName(item, IntPtr.Zero, ref iid, out f);
    var s = new SIZE(); s.cx = s.cy = 256;
    if (f.GetImage(s, 4, out h) != 0 || h == IntPtr.Zero) return null;   // 4 = the icon, never a preview
    try {
      DIB d; if (GetObject(h, Marshal.SizeOf(typeof(DIB)), out d) == 0 || d.bm.bpp != 32) return null;
      int w = d.bm.w, ht = d.bm.h;
      using (var src = new Bitmap(w, ht, d.bm.stride, PixelFormat.Format32bppPArgb, d.bm.bits))
      using (var full = new Bitmap(src)) {
        if (d.bh.h > 0) full.RotateFlip(RotateFlipType.RotateNoneFlipY);
        // some icons are small and sit in the middle of an empty square: keep only the drawing
        int l = w, t = ht, r = -1, b = -1;
        for (int y = 0; y < ht; y++) for (int x = 0; x < w; x++) if (full.GetPixel(x, y).A > 12) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
        if (r < 0) return null;
        int side = Math.Max(r - l, b - t) + 1; float cx = (l + r + 1) / 2f, cy = (t + b + 1) / 2f;
        using (var o = new Bitmap(72, 72, PixelFormat.Format32bppArgb)) using (var g = Graphics.FromImage(o)) using (var ms = new MemoryStream()) {
          g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
          g.DrawImage(full, new RectangleF(0, 0, 72, 72), new RectangleF(cx - side / 2f, cy - side / 2f, side, side), GraphicsUnit.Pixel);
          o.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray());
        }
      }
    } finally { DeleteObject(h); }
  }
}
'@
$out = [ordered]@{}
foreach ($a in ([Console]::In.ReadToEnd() | ConvertFrom-Json)) {
  $o = [ordered]@{}
  try {
    # the file already known wins (another program can share its name, like Claude and its command line);
    # a new one is the program that has a window
    $path = $a.path
    if (-not $path -or ($path -notmatch '\\WindowsApps\\' -and -not (Test-Path -LiteralPath $path))) {
      $path = (Get-Process -Name $a.name -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Sort-Object { $_.MainWindowHandle -eq 0 } | Select-Object -First 1).Path
    }
    # a store app: Windows knows its real name and icon, and where it is now (each update moves it)
    if ($path -match '\\WindowsApps\\([^_\\]+)_') {
      $pkg = Get-AppxPackage -Name $Matches[1] -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($pkg) {
        [xml]$m = Get-Content -LiteralPath (Join-Path $pkg.InstallLocation 'AppxManifest.xml') -Encoding UTF8
        $rest = $path -replace '^.*\\WindowsApps\\[^\\]+\\', ''   # the file inside the app's folder
        $path = Join-Path $pkg.InstallLocation $rest
        $all = @($m.Package.Applications.Application)
        $app = $all | Where-Object { $_.Executable -and (Split-Path $_.Executable -Leaf) -eq (Split-Path $path -Leaf) } | Select-Object -First 1
        if (-not $app) { $app = $all[0] }   # the first one is the entry in the Start menu
        $o.aumid = "$($pkg.PackageFamilyName)!$($app.Id)"
        $n = [string]$app.VisualElements.DisplayName
        if ($n -and $n -notlike 'ms-resource:*') { $o.desc = $n }
        try { $o.icon = [Ico]::Png("shell:AppsFolder\$($o.aumid)") } catch { }
      }
    }
    if ($path -and (Test-Path -LiteralPath $path)) {
      $o.path = $path
      if (-not $o.desc) { try { $o.desc = (Get-Item -LiteralPath $path).VersionInfo.FileDescription } catch { } }
      if (-not $o.icon) { try { $o.icon = [Ico]::Png($path) } catch { } }
    }
  } catch { }
  $out[$a.name] = $o
}
ConvertTo-Json $out -Compress -Depth 4
