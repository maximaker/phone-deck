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
foreach ($i in 1..90) { try { $info = Invoke-RestMethod "$u/api/pcinfo" -TimeoutSec 3; break } catch { Start-Sleep 2 } }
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
