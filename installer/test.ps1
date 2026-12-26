# Runs dist\PhoneDeckSetup.exe for real and checks the installed copy. Made for GitHub Actions: it replaces
# any Phone Deck installed for this user, so don't run it on a PC where you use one.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Only for GitHub Actions: it installs over your own Phone Deck' }
$root = Split-Path $PSScriptRoot
$app = Join-Path $env:LOCALAPPDATA 'Programs\Phone Deck'
$u = 'http://127.0.0.1:8777'
function Check($what, $ok) { if (-not $ok) { throw "FAIL  $what" }; "ok    $what" }

$setup = Join-Path $root 'dist\PhoneDeckSetup.exe'; $shots = Join-Path $root 'dist\shots'; New-Item -ItemType Directory -Force $shots | Out-Null
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
function Shot($name) {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $pic = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($pic).CopyFromScreen(0, 0, 0, 0, $pic.Size); $pic.Save((Join-Path $shots "$name.png"))
}
# the installer window, used the way a person does: its button, by the words on it
function Win { [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), 'Phone Deck Setup')) }
function Find($name) { $w = Win; if ($w) { $w.FindFirst('Descendants', (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $name)) } }
function WaitFor($name, $secs = 90) { $end = (Get-Date).AddSeconds($secs); while ((Get-Date) -lt $end) { $e = Find $name; if ($e) { return $e }; if (Find 'Try again') { Shot 'failed'; throw 'FAIL  the installer says it did not work' }; Start-Sleep -Milliseconds 200 }; Shot 'failed'; throw "FAIL  no '$name' in the installer" }
function Click($name) { (WaitFor $name).GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }

Start-Process $setup
$null = WaitFor 'Install' 30; Start-Sleep 1; Shot '1-start'
$began = Get-Date; Click 'Install'; Start-Sleep -Milliseconds 1500; Shot '2-installing'
$null = WaitFor 'Scan with your phone'; "      installed in {0:N0} s" -f ((Get-Date) - $began).TotalSeconds
Start-Sleep 1; Shot '3-pair'
$info = Invoke-RestMethod "$u/api/pcinfo"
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
$null = WaitFor "You're connected" 15; Start-Sleep 1; Shot '4-connected'; Click 'Done'; Start-Sleep 1
Check 'the installer notices the phone, and closes' (-not (Win))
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

# updating: from the released 1.8.0, with a phone paired, "Start with Windows" off, and a program still "in" the folder
$null = Start-Process powershell -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-Command', "Get-CimInstance Win32_Process | Where-Object { `$_.CommandLine -like '*tray.ps1*' -and `$_.ProcessId -ne `$PID } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force }" -Wait
Get-Process node -ErrorAction SilentlyContinue | Where-Object Path -like "$app\*" | Stop-Process -Force; Start-Sleep 2
Remove-Item $app -Recurse -Force
$oldExe = Join-Path $env:TEMP 'PhoneDeck-1.8.0.exe'
Invoke-WebRequest 'https://github.com/maximaker/phone-deck/releases/download/v1.8.0/PhoneDeckSetup.exe' -OutFile $oldExe -UseBasicParsing
Start-Process $oldExe; $i = $null
foreach ($n in 1..60) { try { $i = Invoke-RestMethod "$u/api/pcinfo" -TimeoutSec 3; break } catch { Start-Sleep 2 } }
Check 'the old version is in place' ($i.version -eq '1.8.0' -and $i.phones -eq 1)
Start-Sleep 5; Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object CommandLine -like '*install.ps1*' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Phone Deck.lnk'; Remove-Item $startup
$in = Start-Process cmd -ArgumentList '/c', 'pause' -WorkingDirectory $app -PassThru
Start-Process $setup; $null = WaitFor 'Update' 30; Start-Sleep 1; Shot '5-update'; Click 'Update'
$null = WaitFor "You're up to date"; Start-Sleep 1; Shot '6-updated'; Click 'Done'
$i = Invoke-RestMethod "$u/api/pcinfo"
Check "updates from 1.8.0 to $ver, phone still paired" ($i.version -eq $ver -and $i.phones -eq 1 -and (Invoke-RestMethod "$u/api/config" -Headers $h).pages.Count -gt 0)
Check 'leaves "Start with Windows" off' (-not (Test-Path $startup))
Check 'leaves nothing behind' (-not (Test-Path "$app.new") -and -not (Test-Path "$app.old") -and -not (Test-Path "$app\install.ps1"))
Stop-Process $in.Id -ErrorAction SilentlyContinue
# (not -Wait: that also waits for the app it starts, which stays)
$q = Start-Process $setup '/quiet' -PassThru; $null = $q.Handle; $null = $q.WaitForExit(90000); Check 'installs quietly' ($q.ExitCode -eq 0 -and (Invoke-RestMethod "$u/api/pcinfo").version -eq $ver)
