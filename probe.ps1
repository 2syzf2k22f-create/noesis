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

$AE=[System.Windows.Automation.AutomationElement]; $T=[System.Windows.Automation.Condition]::TrueCondition
function Root { $p = Get-Process AppleMusic -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; $AE::FromHandle($p.MainWindowHandle) }
$w=[System.Windows.Automation.TreeWalker]::ControlViewWalker
function Tree($e,$d,$out) { $c=$e.Current; $pats=($e.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName -replace 'PatternIdentifiers.Pattern','' }) -join ','; $q=$c.BoundingRectangle; $out.Add((' ' * $d)+"$($c.ControlType.ProgrammaticName -replace 'ControlType.','') | $($c.Name) | $($c.AutomationId) | $($c.ClassName) | $pats | $([int]$q.X),$([int]$q.Y),$([int]$q.Width)x$([int]$q.Height)"); if ($d -lt 30) { $k=$w.GetFirstChild($e); while ($k) { Tree $k ($d+1) $out; $k=$w.GetNextSibling($k) } } }
function Dump($n) { Shot $n; $o=New-Object 'Collections.Generic.List[string]'; Tree (Root) 0 $o; $o | Set-Content "out/$n.txt" -Encoding UTF8; "$n : $($o.Count) things" }
function Named($n,$ty) { (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.Name -eq $n -and (-not $ty -or $_.Current.ControlType.ProgrammaticName -match $ty) } | Select-Object -First 1 }
function Hit($n) { $e = Named $n 'Button'; if ($e) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); "pressed $n" } else { "no $n" } }
$app = Get-StartApps | Where-Object { $_.Name -like 'Apple Music*' } | Select-Object -First 1
Start-Process ('shell:AppsFolder\' + $app.AppID); Start-Sleep 15
Hit 'Agree'; Start-Sleep 15; Dump 'b1'
foreach ($n in 'Continue','Start Listening','Not Now','Get Started','OK','Close') { Hit $n; Start-Sleep 2 }
Start-Sleep 6; Dump 'b2'
$ed = (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit } | Select-Object -First 1
if ($ed) { "edit: $($ed.Current.Name) $($ed.Current.AutomationId)"; $ed.SetFocus(); try { $ed.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue('Katy Perry') } catch { "setvalue $_" }; Start-Sleep 3; Dump 'c0'; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 10; Dump 'c1' } else { 'no edit' }
Stop-Transcript | Out-Null
