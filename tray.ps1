# Phone Deck tray icon: runs the server and lets you open, stop, start and quit it.
# Started hidden by start-hidden.vbs (at login, or by hand). Windows PowerShell 5.1.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# one tray icon only
$mutex = New-Object System.Threading.Mutex($false, 'PhoneDeckTray')
if (-not $mutex.WaitOne(0)) { exit }

$dir  = $PSScriptRoot
$port = 8777
$url  = "http://localhost:$port/pc"
$lnk  = Join-Path ([Environment]::GetFolderPath('Startup')) 'Phone Deck.lnk'
# Installed copy: Node is bundled in .\node and your data lives in %APPDATA%\Phone Deck.
# Repo copy: system Node, data next to the code.
$installed = Test-Path (Join-Path $dir 'node\node.exe')
$node = if ($installed) { Join-Path $dir 'node\node.exe' } else { 'node' }
$data = if ($installed) { Join-Path $env:APPDATA 'Phone Deck' } else { $dir }
New-Item -ItemType Directory -Force $data | Out-Null
$env:PHONE_DECK_DATA = $data
$logFile = Join-Path $data 'phone-deck.log'

function Test-Running {
  $c = New-Object Net.Sockets.TcpClient
  try { $c.Connect('127.0.0.1', $port); $true } catch { $false } finally { $c.Close() }
}
function Start-Deck {
  if (Test-Running) { return }
  Start-Process $node -ArgumentList 'server.js' -WorkingDirectory $dir -WindowStyle Hidden -RedirectStandardOutput $logFile -RedirectStandardError (Join-Path $data 'phone-deck-errors.log')
}
function Stop-Deck {
  foreach ($x in Get-NetTCPConnection -LocalPort $port -State Listen) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$($x.OwningProcess)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Stop-Process -Id $x.OwningProcess -Force
  }
}

# If the server stops by itself (a crash), start it again. Stop and Quit are respected.
# The wait doubles while it keeps failing, up to 5 minutes, and resets once it has run for 10 minutes.
$script:want = $true; $script:down = 0; $script:tries = 0; $script:next = Get-Date; $script:began = Get-Date
function Watch-Deck {
  if (-not $script:want) { return }
  $now = Get-Date
  if (Test-Running) {
    $script:down = 0
    if ($script:tries -and ($now - $script:began).TotalMinutes -ge 10) { $script:tries = 0 }
    return
  }
  $script:down++
  if ($script:down -lt 2 -or $now -lt $script:next) { return }   # down on two checks in a row, not just busy starting
  # starting clears the log files, so keep why it stopped
  $why = (Get-Content (Join-Path $data 'phone-deck-errors.log') -Tail 20) -join "`r`n"
  Add-Content (Join-Path $data 'phone-deck-restarts.log') ("{0:yyyy-MM-dd HH:mm:ss}  stopped by itself, started again`r`n{1}" -f $now, $why)
  Start-Deck
  $script:tries++; $script:down = 0; $script:began = $now
  $script:next = $now.AddSeconds([Math]::Min(300, 5 * [Math]::Pow(2, $script:tries)))
}

# icon: the Phone Deck logo, in colour when running, grey when stopped
$small = [Windows.Forms.SystemInformation]::SmallIconSize
$iconOn  = New-Object Drawing.Icon ((Join-Path $dir 'brand\tray-on.ico'), $small)
$iconOff = New-Object Drawing.Icon ((Join-Path $dir 'brand\tray-off.ico'), $small)

$tray = New-Object Windows.Forms.NotifyIcon
$menu = New-Object Windows.Forms.ContextMenuStrip
$status = $menu.Items.Add('Phone Deck'); $status.Enabled = $false
[void]$menu.Items.Add('-')
$update = $menu.Items.Add('Update available'); $update.Visible = $false
$open = $menu.Items.Add('Pair a phone, settings, backup')
$open.Font = New-Object Drawing.Font($open.Font, [Drawing.FontStyle]::Bold)
$toggle = $menu.Items.Add('Stop')
$restart = $menu.Items.Add('Restart')
[void]$menu.Items.Add('-')
$auto = $menu.Items.Add('Start with Windows'); $auto.Checked = Test-Path $lnk
$log = $menu.Items.Add('Open log')
$folder = $menu.Items.Add('Open data folder')
[void]$menu.Items.Add('-')
$quit = $menu.Items.Add('Quit Phone Deck')
$tray.ContextMenuStrip = $menu

function Update-State {
  $on = Test-Running
  $tray.Icon = if ($on) { $iconOn } else { $iconOff }
  $tray.Text = if ($on) { 'Phone Deck: running' } else { 'Phone Deck: stopped' }
  $status.Text = $tray.Text
  $toggle.Text = if ($on) { 'Stop' } else { 'Start' }
  $restart.Enabled = $on; $open.Enabled = $on
}

$open.add_Click({ Start-Process $url })
$tray.add_MouseDoubleClick({ if (Test-Running) { Start-Process $url } })
$toggle.add_Click({ if (Test-Running) { $script:want = $false; Stop-Deck } else { $script:want = $true; $script:tries = 0; $script:next = Get-Date; Start-Deck }; Start-Sleep -Milliseconds 1200; Update-State })
$restart.add_Click({ $script:want = $true; Stop-Deck; Start-Sleep -Milliseconds 600; Start-Deck; Start-Sleep -Milliseconds 1500; Update-State
  $tray.ShowBalloonTip(2000, 'Phone Deck', 'Restarted. Reload the page on your phone.', 'Info') })
$auto.add_Click({
  if (Test-Path $lnk) { Remove-Item $lnk } else { & (Join-Path $dir 'install-startup.ps1') -NoStart | Out-Null }
  $auto.Checked = Test-Path $lnk
})
$log.add_Click({ Start-Process notepad.exe $logFile })
$folder.add_Click({ Start-Process explorer.exe $data })
$quit.add_Click({ $script:want = $false; Stop-Deck; $tray.Visible = $false; [Windows.Forms.Application]::Exit() })

# new version check: the server asks GitHub; the tray offers it once per version
$script:ticks = 0; $script:told = ''; $script:upd = $null
function Check-Update {
  try {
    $r = Invoke-RestMethod "http://127.0.0.1:$port/api/update" -TimeoutSec 5
    $script:upd = $r.update
    if ($r.update) {
      $update.Text = "Update to version $($r.update.version)"; $update.Visible = $true
      if ($script:told -ne $r.update.version) {
        $script:told = $r.update.version
        $tray.ShowBalloonTip(5000, 'Phone Deck', "Version $($r.update.version) is out. Right-click the tray icon, then Update.", 'Info')
      }
    } else { $update.Visible = $false }
  } catch { }
}
$update.add_Click({
  $u = $script:upd; if (-not $u) { return }
  if (-not $u.exe) { Start-Process $u.url; return }
  $tray.ShowBalloonTip(3000, 'Phone Deck', 'Downloading the update. The installer opens when it is ready.', 'Info')
  $tmp = Join-Path $env:TEMP "PhoneDeckSetup-$($u.version).exe"
  $cmd = "try { Invoke-WebRequest -UseBasicParsing '$($u.exe)' -OutFile '$tmp'; Start-Process '$tmp' } catch { Start-Process '$($u.url)' }"
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', $cmd
})

$timer = New-Object Windows.Forms.Timer
$timer.Interval = 4000
$timer.add_Tick({
  Watch-Deck
  Update-State
  $script:ticks++
  if ($script:ticks -eq 10 -or $script:ticks % 2700 -eq 0) { Check-Update }   # 40 s after start, then every 3 hours
})

Start-Deck
Start-Sleep -Milliseconds 1500
Update-State
$tray.Visible = $true
$timer.Start()
[Windows.Forms.Application]::Run()
$tray.Dispose()
