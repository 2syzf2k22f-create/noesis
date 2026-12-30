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

function Card($rx) { (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::ListItem -and $_.Current.Name -match $rx } | Select-Object -First 1 }
function Plays { foreach ($x in ((Root).FindAll('Descendants',$T) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $_.Current.Name -match 'Play|Shuffle|Pause|Stop|Preview' })) { "  button: [$($x.Current.Name)] id=$($x.Current.AutomationId) $($x.Current.BoundingRectangle)" } }
function State { $x = Id 'TransportControl_PlayPauseStop'; "  transport: [$($x.Current.Name)] enabled $($x.Current.IsEnabled)"; $k = Id 'TransportBar'; foreach ($y in $k.FindAll('Descendants',$T)) { if ($y.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button -and $y.Current.Name) { "    $($y.Current.ControlType.ProgrammaticName) [$($y.Current.Name)] $($y.Current.AutomationId)" } }; Now2 }
function Step($n) { "== $n"; Dump $n; Plays; State }
Search 'Katy Perry' 'c'
Inv (Card '^Katy Perry Artist'); Start-Sleep 6; Step 'artist'
$b = (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $_.Current.Name -match '^Play' -and $_.Current.AutomationId -notmatch 'Transport|Queue' } | Select-Object -First 1
if ($b) { Inv $b; Start-Sleep 8; Step 'artist-played'; [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 2 }
Search 'Firework Katy Perry' 'd'
$c = Card '^Firework Song'; Inv $c; Start-Sleep 6; Step 'song'
Search 'Firework Katy Perry' 'e'
$c = Card '^Firework Song'; $c.SetFocus(); Start-Sleep 1; Step 'focus'; [System.Windows.Forms.SendKeys]::SendWait('+{F10}'); Start-Sleep 2; Step 'menu'
Stop-Transcript | Out-Null
