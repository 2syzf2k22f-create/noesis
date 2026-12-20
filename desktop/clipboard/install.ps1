<#
  Installs the NOESIS clipboard helper for the signed-in user:
  - writes %APPDATA%\NOESIS\clipboard.json (site address + a new random token, only readable by you),
  - registers a Task Scheduler task that starts the helper hidden at logon and restarts it if it stops,
  - starts it now.

  Run from this folder:  powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
  Re-running keeps the existing token unless you pass -NewToken.
#>
param([string]$Url, [switch]$NewToken)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Script = Join-Path $Here 'noesis-clip.ps1'
$ConfigDir = Join-Path $env:APPDATA 'NOESIS'
$ConfigPath = Join-Path $ConfigDir 'clipboard.json'
$TaskName = 'NOESIS clipboard helper'

if (-not (Test-Path $Script)) { throw "noesis-clip.ps1 not found next to install.ps1" }
if (-not (Test-Path $ConfigDir)) { New-Item -ItemType Directory -Path $ConfigDir -Force | Out-Null }

$cfg = $null
if (Test-Path $ConfigPath) { try { $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json } catch { $cfg = $null } }
if (-not $Url) { $Url = if ($cfg -and $cfg.url) { $cfg.url } else { Read-Host 'Your NOESIS address (e.g. https://noesis-lyart.vercel.app)' } }
$Url = $Url.Trim().TrimEnd('/')
if ($Url -notmatch '^https://') { throw 'The address must start with https://' }

$fresh = $NewToken -or -not ($cfg -and $cfg.token)
if ($fresh) {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $token = 'nclip_' + ([Convert]::ToBase64String($bytes) -replace '[+/=]', '')
} else { $token = $cfg.token }

@{ url = $Url; token = $token } | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding UTF8
# only you (and SYSTEM / admins) can read the token
& icacls.exe $ConfigPath /inheritance:r /grant:r "$($env:USERNAME):(R,W)" "SYSTEM:(F)" "Administrators:(F)" | Out-Null

# start hidden at logon, in your session (the clipboard can't be read from a task that runs while signed out)
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$psArgs = "-NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File `"$Script`""
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$build = [Environment]::OSVersion.Version.Build
$action = if ($build -ge 19041 -and (Test-Path $conhost)) { New-ScheduledTaskAction -Execute $conhost -Argument "--headless `"$ps`" $psArgs" -WorkingDirectory $Here }
          else { New-ScheduledTaskAction -Execute $ps -Argument $psArgs -WorkingDirectory $Here }
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Sends what you copy to the Clipboard page in NOESIS. Pause it on that page.' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host ''
Write-Host "Installed: '$TaskName' starts hidden at logon and is running now."
Write-Host "Config: $ConfigPath     Log: $(Join-Path $env:LOCALAPPDATA 'NOESIS\clip.log')"
if ($fresh) {
  Set-Clipboard -Value $token   # the helper ignores what's on the clipboard when it starts, and skips tokens anyway
  Write-Host ''
  Write-Host 'ONE MORE STEP: your new token is on the clipboard (it is not shown here).'
  Write-Host '  1. Vercel > your NOESIS project > Settings > Environment Variables'
  Write-Host '  2. Add  CLIPBOARD_TOKEN  = paste  (Production), save, then Deployments > Redeploy'
  Write-Host '  3. Then check it:  powershell -NoProfile -ExecutionPolicy Bypass -STA -File noesis-clip.ps1 -Test'
  Write-Host 'Never paste the token into a chat.'
}
