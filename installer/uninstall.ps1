# Removes Phone Deck. Your layout and pairings stay in %APPDATA%\Phone Deck unless you tick the box.
Add-Type -AssemblyName System.Windows.Forms
$app = $PSScriptRoot
$data = Join-Path $env:APPDATA 'Phone Deck'
$r = [Windows.Forms.MessageBox]::Show("Remove Phone Deck?`n`nYes: remove the app and also your buttons and paired phones.`nNo: remove the app, keep your buttons for later.", 'Uninstall Phone Deck', 'YesNoCancel', 'Question')
if ($r -eq 'Cancel') { exit }
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object CommandLine -like '*Phone Deck*tray.ps1*' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
foreach ($x in Get-NetTCPConnection -LocalPort 8777 -State Listen -ErrorAction SilentlyContinue) {
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($x.OwningProcess)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Stop-Process -Id $x.OwningProcess -Force
}
Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) 'Phone Deck.lnk'), (Join-Path ([Environment]::GetFolderPath('Startup')) 'Phone Deck.lnk') -ErrorAction SilentlyContinue
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\PhoneDeck' -Recurse -ErrorAction SilentlyContinue
if ($r -eq 'Yes') { Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue }
# the folder holds this script, so delete it from outside once we have exited
Start-Process cmd.exe -ArgumentList '/c', "timeout /t 2 >nul & rmdir /s /q `"$app`"" -WindowStyle Hidden
[Windows.Forms.MessageBox]::Show('Phone Deck was removed.', 'Phone Deck', 'OK', 'Information') | Out-Null
