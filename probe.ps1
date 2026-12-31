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
function Tree($e,$d,$out) { $c=$e.Current; $pats=($e.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName -replace 'PatternIdentifiers.Pattern','' }) -join ','; $q=$c.BoundingRectangle; $out.Add((' ' * $d)+"$($c.ControlType.ProgrammaticName -replace 'ControlType.','') | $($c.Name) | $($c.AutomationId) | $($c.ClassName) | $pats | $($q.X),$($q.Y),$($q.Width)x$($q.Height)"); if ($d -lt 30) { $k=$w.GetFirstChild($e); while ($k) { Tree $k ($d+1) $out; $k=$w.GetNextSibling($k) } } }
function Dump($n) { Shot $n; $o=New-Object 'Collections.Generic.List[string]'; Tree (Root) 0 $o; $o | Set-Content "out/$n.txt" -Encoding UTF8; "$n : $($o.Count) things" }
function Named($n,$ty) { (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.Name -eq $n -and (-not $ty -or $_.Current.ControlType.ProgrammaticName -match $ty) } | Select-Object -First 1 }
function Hit($n) { $e = Named $n 'Button'; if ($e) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); "pressed $n" } else { "no $n" } }
$app = Get-StartApps | Where-Object { $_.Name -like 'Apple Music*' } | Select-Object -First 1
Start-Process ('shell:AppsFolder\' + $app.AppID); Start-Sleep 15
Hit 'Agree'; Start-Sleep 12; Hit 'Start Listening'; Start-Sleep 4; Dump 'b2'
function Id($n) { (Root).FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty,$n))) }
function Inv($e) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
function Edit { (Root).FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty,[System.Windows.Automation.ControlType]::Edit))) }
function Now2 { try { foreach ($s in $mgr.GetSessions()) { $q = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]); "NOW $($s.SourceAppUserModelId) | $($q.Title) | $($q.Artist) | $($q.AlbumTitle) | $($s.GetPlaybackInfo().PlaybackStatus)" } } catch { "now fail $_" } }
function Search($t,$n) { $e = Edit; if (-not $e) { $b = Id 'Search_Button'; if ($b) { Inv $b; Start-Sleep 2; $e = Edit } }; if (-not $e) { Dump "$n-noedit"; return }; "edit [$($e.Current.Name)] [$($e.Current.AutomationId)]"; $e.SetFocus(); try { $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($t) } catch { "setvalue $_" }; Start-Sleep 2; Dump "$n-typed"; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 7; Dump "$n-found" }



Get-Service | Where-Object { $_.Name -match 'bonjour|mdns' -or $_.DisplayName -match 'bonjour|mdns' } | Format-Table Name, DisplayName, Status, StartType | Out-String
Get-Process | Where-Object { $_.Name -match 'mdns|bonjour|apple|AMP' } | Format-Table Name, Id | Out-String
pip install -q zeroconf 2>&1 | Out-Null
$ad = Start-Process python 'advert.py' -PassThru -RedirectStandardOutput out/ad.txt -RedirectStandardError out/ad.err; Start-Sleep 25
Dump 'bar'
foreach ($b in (Id 'TransportBar').FindAll('Descendants',$T)) { if ($b.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button) { "BTN [$($b.Current.Name)] id=[$($b.Current.AutomationId)]" } }

function Fly($n) { Shot $n; $o=New-Object 'Collections.Generic.List[string]'; foreach ($p in Get-Process AppleMusic) { foreach ($ww in $AE::RootElement.FindAll('Children',(New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty,$p.Id)))) { Tree $ww 0 $o } }; $o | Set-Content "out/$n.txt" -Encoding UTF8 }
$a = Id 'AirPlayButton'; "patterns: $(($a.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName }) -join ',')"
try { Inv $a } catch { try { $a.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle() } catch { try { $a.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern).Expand() } catch { "x $_" } } }
Start-Sleep 3; Fly 'fly'
foreach ($p in Get-Process AppleMusic) { foreach ($ww in $AE::RootElement.FindAll('Children',(New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty,$p.Id)))) { foreach ($e in $ww.FindAll('Descendants',$T)) { if ($e.Current.Name -match 'Apollo' -and ($e.GetSupportedPatterns() | Where-Object { $_.ProgrammaticName -match 'Toggle|Invoke|SelectionItem' })) { "PICK [$($e.Current.Name)] $($e.Current.ControlType.ProgrammaticName) id=[$($e.Current.AutomationId)] $(($e.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName -replace 'PatternIdentifiers.Pattern','' }) -join ',')"; if (-not $done) { $done=1; try { $e.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle(); 'toggled' } catch { try { $e.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select(); 'selected' } catch { Inv $e; 'invoked' } }; Start-Sleep 5; Fly 'fly2' } } } } }
Get-Content out/ad.txt, out/ad.err
Stop-Transcript | Out-Null
