# Builds dist\PhoneDeckSetup.exe: the app, Node and the installer in one self-extracting file.
# Uses IExpress (built into Windows), so nothing extra to install. Run from Windows PowerShell or pwsh.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'; $stage = Join-Path $dist 'stage'; $pack = Join-Path $dist 'pack'
Remove-Item $dist -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $stage, $pack, (Join-Path $stage 'node') | Out-Null

# app files (no personal data: tokens, state, log, your config are left out)
foreach ($f in 'server.js', 'remote.js', 'calls.js', 'helper.ps1', 'tray.ps1', 'start-hidden.vbs', 'install-startup.ps1', 'package.json', 'config.default.json', 'library.json', 'README.md') { Copy-Item (Join-Path $root $f) $stage }
Copy-Item (Join-Path $PSScriptRoot 'uninstall.ps1') $stage
Copy-Item (Join-Path $root 'public') $stage -Recurse
Push-Location $stage; npm install --omit=dev --no-audit --no-fund --silent | Out-Null; Pop-Location
Copy-Item (Get-Command node).Source (Join-Path $stage 'node\node.exe')

# icons: the logo (app icon for shortcuts and Apps & features, tray icons for running/stopped)
Copy-Item (Join-Path $root 'brand\phone-deck.ico') $stage
New-Item -ItemType Directory -Force (Join-Path $stage 'brand') | Out-Null
Copy-Item (Join-Path $root 'brand\tray-on.ico'), (Join-Path $root 'brand\tray-off.ico') (Join-Path $stage 'brand')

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
