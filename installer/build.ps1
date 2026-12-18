# Builds dist\PhoneDeckSetup.exe: the app, Node and the installer in one self-extracting file.
# Uses IExpress (built into Windows), so nothing extra to install. Run from Windows PowerShell or pwsh.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'; $stage = Join-Path $dist 'stage'; $pack = Join-Path $dist 'pack'
Remove-Item $dist -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $stage, $pack, (Join-Path $stage 'node') | Out-Null

# app files (no personal data: tokens, state, log, your config are left out)
foreach ($f in 'server.js', 'helper.ps1', 'tray.ps1', 'start-hidden.vbs', 'install-startup.ps1', 'package.json', 'config.default.json', 'README.md') { Copy-Item (Join-Path $root $f) $stage }
Copy-Item (Join-Path $PSScriptRoot 'uninstall.ps1') $stage
Copy-Item (Join-Path $root 'public') $stage -Recurse
Push-Location $stage; npm install --omit=dev --no-audit --no-fund --silent | Out-Null; Pop-Location
Copy-Item (Get-Command node).Source (Join-Path $stage 'node\node.exe')

# icon (same 2x2 keypad as the tray)
Add-Type -AssemblyName System.Drawing
$bmp = New-Object Drawing.Bitmap 64, 64; $g = [Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'
$i = 0; foreach ($p in @(@(4,4), @(34,4), @(4,34), @(34,34))) {
  $c = @('#3B82F6', '#8B5CF6', '#22A06B', '#F08A24')[$i++]
  $path = New-Object Drawing.Drawing2D.GraphicsPath; $x = $p[0]; $y = $p[1]; $s = 26; $r = 7
  $path.AddArc($x, $y, $r*2, $r*2, 180, 90); $path.AddArc($x+$s-$r*2, $y, $r*2, $r*2, 270, 90)
  $path.AddArc($x+$s-$r*2, $y+$s-$r*2, $r*2, $r*2, 0, 90); $path.AddArc($x, $y+$s-$r*2, $r*2, $r*2, 90, 90); $path.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($c))), $path) }
$ico = [Drawing.Icon]::FromHandle($bmp.GetHicon()); $fs = [IO.File]::Create((Join-Path $stage 'phone-deck.ico')); $ico.Save($fs); $fs.Close()

Compress-Archive -Path (Join-Path $stage '*') -DestinationPath (Join-Path $pack 'app.zip') -CompressionLevel Optimal
Copy-Item (Join-Path $PSScriptRoot 'install.ps1') $pack

$out = Join-Path $dist 'PhoneDeckSetup.exe'
$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=1
HideExtractAnimation=0
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=
DisplayLicense=
FinishMessage=
TargetName=$out
FriendlyName=Phone Deck
AppLaunched=powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File install.ps1
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
SourceFiles=SourceFiles
[Strings]
FILE0="app.zip"
FILE1="install.ps1"
[SourceFiles]
SourceFiles0=$pack\
[SourceFiles0]
%FILE0%=
%FILE1%=
"@
$sedFile = Join-Path $dist 'setup.sed'; Set-Content $sedFile $sed -Encoding ASCII
Start-Process "$env:WINDIR\System32\iexpress.exe" -ArgumentList '/N', '/Q', $sedFile -Wait -NoNewWindow
if (-not (Test-Path $out)) { throw 'IExpress did not produce the installer' }
"Built $out ({0:N0} MB)" -f ((Get-Item $out).Length / 1MB)
