# Runs from PhoneDeckSetup.exe: installs Phone Deck for the current user (no admin needed).
$ErrorActionPreference = 'Stop'
# started from PowerShell 7, this would inherit its modules, which don't work in Windows PowerShell (unzipping fails)
$env:PSModulePath = "$PSHOME\Modules;" + [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
Add-Type -AssemblyName System.Windows.Forms
$app = Join-Path $env:LOCALAPPDATA 'Programs\Phone Deck'
try {
  # stop a running copy first
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object CommandLine -like '*Phone Deck*tray.ps1*' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  foreach ($x in Get-NetTCPConnection -LocalPort 8777 -State Listen -ErrorAction SilentlyContinue) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$($x.OwningProcess)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Stop-Process -Id $x.OwningProcess -Force
  }
  Start-Sleep -Milliseconds 800
  if (Test-Path $app) { Remove-Item $app -Recurse -Force }
  New-Item -ItemType Directory -Force $app | Out-Null
  Expand-Archive -Path (Join-Path $PSScriptRoot 'app.zip') -DestinationPath $app -Force

  # shortcuts: Start menu and Start with Windows
  $sh = New-Object -ComObject WScript.Shell
  $vbs = Join-Path $app 'start-hidden.vbs'
  foreach ($lnk in @((Join-Path ([Environment]::GetFolderPath('Programs')) 'Phone Deck.lnk'), (Join-Path ([Environment]::GetFolderPath('Startup')) 'Phone Deck.lnk'))) {
    $s = $sh.CreateShortcut($lnk); $s.TargetPath = 'wscript.exe'; $s.Arguments = '"' + $vbs + '"'
    $s.WorkingDirectory = $app; $s.IconLocation = (Join-Path $app 'phone-deck.ico'); $s.Description = 'Phone Deck'; $s.Save()
  }

  # Apps & features entry
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\PhoneDeck'
  New-Item -Force $key | Out-Null
  $un = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $app 'uninstall.ps1') + '"'
  $ver = (Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
  @{ DisplayName = 'Phone Deck'; DisplayVersion = $ver; Publisher = 'Phone Deck'; DisplayIcon = (Join-Path $app 'phone-deck.ico')
     InstallLocation = $app; UninstallString = $un; NoModify = 1; NoRepair = 1 }.GetEnumerator() | ForEach-Object {
    $t = if ($_.Value -is [int]) { 'DWord' } else { 'String' }; New-ItemProperty -Path $key -Name $_.Key -Value $_.Value -PropertyType $t -Force | Out-Null }

  Start-Process wscript.exe -ArgumentList ('"' + $vbs + '"')
  Start-Sleep 4
  Start-Process 'http://localhost:8777/pc'
  [Windows.Forms.MessageBox]::Show("Phone Deck is installed and running (look for the keypad icon by the clock).`n`nScan the QR code in the page that just opened with your phone. Windows may ask once to allow it on your network: choose Allow (private networks).", 'Phone Deck', 'OK', 'Information') | Out-Null
} catch {
  [Windows.Forms.MessageBox]::Show("Phone Deck could not be installed:`n`n$($_.Exception.Message)", 'Phone Deck', 'OK', 'Error') | Out-Null
  exit 1
}
