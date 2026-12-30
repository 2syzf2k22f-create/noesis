New-Item -ItemType Directory -Force out | Out-Null
Start-Transcript out/log.txt | Out-Null
$ErrorActionPreference='Continue'
"PS $($PSVersionTable.PSVersion) $([Environment]::OSVersion.Version) session $([Diagnostics.Process]::GetCurrentProcess().SessionId)"
winget --version
winget install --id 9PFHDD62MXS1 --source msstore --accept-package-agreements --accept-source-agreements --disable-interactivity
"exit $LASTEXITCODE"
Get-AppxPackage *AppleMusic* | Format-List Name, Version, PackageFamilyName
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing, System.Runtime.WindowsRuntime
function Shot($n) { $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$i.Size); $i.Save("$pwd\out\$n.png") }
# now playing
try {
  $m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Await($op, $t) { $k = $m.MakeGenericMethod($t).Invoke($null, @($op)); [void]$k.Wait(5000); $k.Result }
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  "SMTC ok: $($mgr.GetSessions().Count) sessions"
} catch { "SMTC FAIL $_" }
$app = Get-StartApps | Where-Object { $_.Name -like 'Apple Music*' } | Select-Object -First 1; "app: $($app.Name) $($app.AppID)"
if ($app) {
  Start-Process ('shell:AppsFolder\' + $app.AppID); Start-Sleep 25; Shot 'a'
  Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Format-Table ProcessName, MainWindowTitle
  $AE=[System.Windows.Automation.AutomationElement]
  $p = Get-Process AppleMusic -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($p) { $r=$AE::FromHandle($p.MainWindowHandle); foreach ($e in $r.FindAll('Descendants',[System.Windows.Automation.Condition]::TrueCondition)) { "$($e.Current.ControlType.ProgrammaticName -replace 'ControlType.','') | $($e.Current.Name) | $($e.Current.AutomationId) | $($e.Current.ClassName)" } }
}
Stop-Transcript | Out-Null
