# Runs dist\PhoneDeckSetup.exe for real and checks the installed copy. Made for GitHub Actions: it replaces
# any Phone Deck installed for this user, so don't run it on a PC where you use one.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Only for GitHub Actions: it installs over your own Phone Deck' }
$root = Split-Path $PSScriptRoot
$app = Join-Path $env:LOCALAPPDATA 'Programs\Phone Deck'
$u = 'http://127.0.0.1:8777'
function Check($what, $ok) { if (-not $ok) { throw "FAIL  $what" }; "ok    $what" }

Start-Process (Join-Path $root 'dist\PhoneDeckSetup.exe')   # ends with a message box, so don't wait for it
$info = $null
$began = Get-Date
while (((Get-Date) - $began).TotalSeconds -lt 420) {
  try { $info = Invoke-RestMethod "$u/api/pcinfo" -TimeoutSec 3; break } catch { Start-Sleep 5 }
  "{0,4:N0} s  {1} files installed" -f ((Get-Date) - $began).TotalSeconds, @(Get-ChildItem $app -Recurse -File -ErrorAction SilentlyContinue).Count
}
if (-not $info) {
  # say what it is stuck on: what runs, what was logged, and a picture of the screen
  Get-CimInstance Win32_Process | Where-Object Name -in 'powershell.exe', 'node.exe', 'wscript.exe', 'PhoneDeckSetup.exe' | ForEach-Object { "$($_.ProcessId) $($_.Name) $($_.CommandLine)" }
  Get-ChildItem (Join-Path $env:APPDATA 'Phone Deck\*.log') -ErrorAction SilentlyContinue | Get-Content
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $pic = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($pic).CopyFromScreen(0, 0, 0, 0, $pic.Size); $pic.Save((Join-Path $root 'dist\screen.png'))
}
Check 'installs and starts' $info
$ver = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
Check "is version $ver" ($info.version -eq $ver)
$on8777 = (Get-NetTCPConnection -LocalPort 8777 -State Listen | Select-Object -First 1).OwningProcess
Check 'runs from the installed folder' ((Get-Process -Id $on8777).Path -like "$app\*")
foreach ($f in 'server.js', 'remote.js', 'public\app.js', 'public\index.html', 'public\console.js') {
  Check "$f is this version's" ((Get-FileHash (Join-Path $app $f)).Hash -eq (Get-FileHash (Join-Path $root $f)).Hash)
}
$t = (Invoke-RestMethod "$u/api/pair" -Method Post -ContentType 'application/json' -Body (@{ pin = $info.pin; name = 'test' } | ConvertTo-Json)).token
Check 'pairs' $t
Check 'pages after pairing' ((Invoke-RestMethod "$u/api/config" -Headers @{ 'x-token' = $t }).pages.Count -gt 0)
Check 'icons' ((Invoke-WebRequest "$u/icons/house.svg" -UseBasicParsing).StatusCode -eq 200)
$ps = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'"
Check 'key helper runs' ($ps | Where-Object CommandLine -like '*helper.ps1*')
Check 'tray icon runs' ($ps | Where-Object CommandLine -like '*tray.ps1*')

# PC stats, twice: the second has real rates
$h = @{ 'x-token' = $t }
function Post($path, $body) { Invoke-RestMethod "$u$path" -Method Post -Headers $h -ContentType 'application/json' -Body ($body | ConvertTo-Json) }
$null = Invoke-RestMethod "$u/api/stats" -Headers $h; Start-Sleep 2
$s = Invoke-RestMethod "$u/api/stats" -Headers $h; "      $($s | ConvertTo-Json -Compress)"
Check 'PC stats' ($s.cpu -ge 0 -and $s.mem -gt 0 -and $s.down -ge 0)
$null = Post '/api/awake' @{ on = $true; minutes = 1 }; Start-Sleep 1
$req = (powercfg /requests) -join "`n"
Check 'keeps the PC and its screen awake' ($req -match '(?s)DISPLAY:.*?powershell\.exe.*?SYSTEM:.*?powershell\.exe')
$null = Post '/api/awake' @{ on = $false }; Start-Sleep 1
Check 'lets it sleep again' (((powercfg /requests) -join "`n") -notmatch 'powershell\.exe')

# a call: a stand-in Zoom that is in Windows' list of apps using the microphone, and writes down the keys it gets
$fake = Join-Path $env:TEMP 'fakecall'; New-Item -ItemType Directory -Force $fake | Out-Null; $got = Join-Path $fake 'keys.txt'
Set-Content (Join-Path $fake 'z.cs') @"
using System; using System.IO; using System.Windows.Forms;
class Z : Form { Z() { Text = "Zoom Meeting"; KeyPreview = true; }
  protected override bool ProcessCmdKey(ref Message m, Keys k) { File.AppendAllText(@"$got", k + "\n"); return true; }
  [STAThread] static void Main() { Application.Run(new Z()); } }
"@
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /r:System.Windows.Forms.dll "/out:$fake\Zoom.exe" "$fake\z.cs"
$z = Start-Process "$fake\Zoom.exe" -PassThru; Start-Sleep 2
$other = Start-Process notepad -PassThru; Start-Sleep 2   # in front of it, as in real life
$mic = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone\NonPackaged\' + ("$fake\Zoom.exe" -replace '\\', '#')
New-Item -Force $mic | Out-Null
New-ItemProperty $mic LastUsedTimeStart -Value 1 -PropertyType QWord | Out-Null; New-ItemProperty $mic LastUsedTimeStop -Value 0 -PropertyType QWord | Out-Null
$null = Post '/api/press' @{ do = 'alt+v'; call = $true }; Start-Sleep 1
Check 'a key in a call reaches the call window' ((Get-Content $got -Raw -ErrorAction SilentlyContinue) -match 'V, Alt')
Set-ItemProperty $mic LastUsedTimeStop -Value 2
$why = ''; foreach ($i in 1..3) { try { $null = Post '/api/press' @{ do = 'wait:1'; call = $true } } catch { $why = "$($_.ErrorDetails.Message)" } }
Check 'notices the call ended' ($why -match 'call has ended')
Stop-Process $z.Id; Stop-Process $other.Id -ErrorAction SilentlyContinue
