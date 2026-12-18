# Makes Phone Deck start (hidden) when you sign in to Windows. Run again with -Remove to undo.
param([switch]$Remove, [switch]$NoStart)
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Phone Deck.lnk'
if ($Remove) { Remove-Item $lnk -ErrorAction SilentlyContinue; 'Phone Deck will no longer start with Windows.'; return }
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = 'wscript.exe'
$s.Arguments = '"' + (Join-Path $PSScriptRoot 'start-hidden.vbs') + '"'
$s.WorkingDirectory = $PSScriptRoot
$s.Save()
if ($NoStart) { return }
'Phone Deck will start with Windows. Starting it now...'
Start-Process wscript.exe -ArgumentList ('"' + (Join-Path $PSScriptRoot 'start-hidden.vbs') + '"')
