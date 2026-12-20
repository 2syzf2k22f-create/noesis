<#
  Removes the NOESIS clipboard helper task and stops the helper. Keeps the config unless you pass -RemoveConfig.
  Run:  powershell -NoProfile -ExecutionPolicy Bypass -File uninstall.ps1
#>
param([switch]$RemoveConfig)
$TaskName = 'NOESIS clipboard helper'
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed the '$TaskName' task."
}
# stop only the helper's own PowerShell process
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -like '*noesis-clip.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host "Stopped the helper (process $($_.ProcessId))." }
if ($RemoveConfig) {
  Remove-Item (Join-Path $env:APPDATA 'NOESIS\clipboard.json') -ErrorAction SilentlyContinue
  Remove-Item (Join-Path $env:LOCALAPPDATA 'NOESIS\clip-queue') -Recurse -ErrorAction SilentlyContinue
  Write-Host 'Removed the config and the offline queue.'
}
