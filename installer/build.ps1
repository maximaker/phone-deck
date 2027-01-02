# Builds dist\PhoneDeckSetup.exe: the app, Node and the installer in one file.
# Uses the C# compiler that comes with Windows, so nothing extra to install. Run from Windows PowerShell or pwsh.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'; $stage = Join-Path $dist 'stage'; $pack = Join-Path $dist 'pack'
Remove-Item $dist -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $stage, $pack, (Join-Path $stage 'node') | Out-Null

# app files (no personal data: tokens, state, log, your config are left out)
foreach ($f in 'server.js', 'remote.js', 'calls.js', 'claude.js', 'devices.js', 'helper.ps1', 'app-info.ps1', 'screen-off.ps1', 'tray.ps1', 'start-hidden.vbs', 'install-startup.ps1', 'package.json', 'config.default.json', 'library.json', 'README.md') { Copy-Item (Join-Path $root $f) $stage }
Copy-Item (Join-Path $PSScriptRoot 'uninstall.ps1') $stage
Copy-Item (Join-Path $root 'public') $stage -Recurse
Push-Location $stage; npm install --omit=dev --no-audit --no-fund --silent | Out-Null; Pop-Location
# only the icons are used: the rest is thousands of files to unpack for nothing
Get-ChildItem (Join-Path $stage 'node_modules\lucide-static') | Where-Object Name -notin 'icons', 'LICENSE', 'package.json' | Remove-Item -Recurse -Force
Copy-Item (Get-Command node).Source (Join-Path $stage 'node\node.exe')

# icons: the logo (app icon for shortcuts and Apps & features, tray icons for running/stopped)
Copy-Item (Join-Path $root 'brand\phone-deck.ico') $stage
New-Item -ItemType Directory -Force (Join-Path $stage 'brand') | Out-Null
Copy-Item (Join-Path $root 'brand\tray-on.ico'), (Join-Path $root 'brand\tray-off.ico') (Join-Path $stage 'brand')

Compress-Archive -Path (Join-Path $stage '*') -DestinationPath (Join-Path $pack 'app.zip') -CompressionLevel Optimal

# the installer window (Setup.cs), with the app inside it
$out = Join-Path $dist 'PhoneDeckSetup.exe'
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$info = Join-Path $pack 'info.cs'
Set-Content $info -Encoding UTF8 @"
[assembly: System.Reflection.AssemblyVersion("$version.0")]
[assembly: System.Reflection.AssemblyTitle("Phone Deck Setup")]
[assembly: System.Reflection.AssemblyProduct("Phone Deck")]
"@
$net = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$refs = 'System.dll', 'System.Core.dll', 'Microsoft.CSharp.dll', 'System.Management.dll', 'System.Web.Extensions.dll', 'System.IO.Compression.dll', 'System.IO.Compression.FileSystem.dll',
  'System.Xaml.dll', 'WPF\WindowsBase.dll', 'WPF\PresentationCore.dll', 'WPF\PresentationFramework.dll', 'WPF\UIAutomationTypes.dll' | ForEach-Object { '/r:' + (Join-Path $net $_) }
& (Join-Path $net 'csc.exe') /nologo /target:winexe /platform:x64 /optimize "/out:$out" "/win32icon:$(Join-Path $root 'brand\phone-deck.ico')" "/win32manifest:$(Join-Path $PSScriptRoot 'setup.manifest')" "/resource:$(Join-Path $pack 'app.zip'),app.zip" @refs (Join-Path $PSScriptRoot 'Setup.cs') $info
if ($LASTEXITCODE -or -not (Test-Path $out)) { throw 'The installer did not compile' }
"Built $out ({0:N0} MB)" -f ((Get-Item $out).Length / 1MB)
