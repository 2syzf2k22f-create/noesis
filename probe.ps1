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
function Card($rx) { (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::ListItem -and $_.Current.Name -match $rx } | Select-Object -First 1 }
function Id($n) { (Root).FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty,$n))) }
function Inv($e) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
function Edit { (Root).FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty,[System.Windows.Automation.ControlType]::Edit))) }
function Now2 { try { foreach ($s in $mgr.GetSessions()) { $q = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]); "NOW $($s.SourceAppUserModelId) | $($q.Title) | $($q.Artist) | $($q.AlbumTitle) | $($s.GetPlaybackInfo().PlaybackStatus)" } } catch { "now fail $_" } }
function Search($t,$n) { $e = Edit; if (-not $e) { $b = Id 'Search_Button'; if ($b) { Inv $b; Start-Sleep 2; $e = Edit } }; if (-not $e) { Dump "$n-noedit"; return }; "edit [$($e.Current.Name)] [$($e.Current.AutomationId)]"; $e.SetFocus(); try { $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($t) } catch { "setvalue $_" }; Start-Sleep 2; Dump "$n-typed"; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 7; Dump "$n-found" }



$AP='AppleMusic'
function Pop { foreach ($p in Get-Process AppleMusic) { foreach ($w in $AE::RootElement.FindAll('Children',(New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty,$p.Id)))) { foreach ($s in @($w)+@($w.FindAll('Children',$T))) { if ($s.FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty,'WebView2'))) -and -not $s.FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty,'NavView')))) { return $s } } } }; $null }
function Root { foreach ($p in Get-Process AppleMusic) { foreach ($w in $AE::RootElement.FindAll('Children',(New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty,$p.Id)))) { if ($w.FindFirst('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty,'NavView')))) { return $w } } } }
function Try($n,$do) { try { & $do } catch { "  err $_" }; $x=$null; for ($i=0;$i -lt 12 -and -not $x;$i++) { Start-Sleep -Milliseconds 500; $x = Pop }; Shot "t-$n"; "WAY $n : $(if ($x) { 'PLAYED (pop-up)' } else { 'nothing' })"; if ($x) { try { $x.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close() } catch { "close $_" }; Start-Sleep 2 } }
function Srch($q) { $e = Edit; if (-not $e) { Inv (Id 'Search_Button'); Start-Sleep 2; $e = Edit }; $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($q); Inv ([System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($e)); Start-Sleep 5 }
function Cards($sec) { $s = (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.ClassName -eq 'ListViewItem' -and $_.Current.Name -eq $sec } | Select-Object -First 1; if ($s) { $s.FindAll('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::ClassNameProperty,'GridViewItem'))) } }
function Tr($rx) { (Root).FindAll('Descendants',$T) | Where-Object { $_.Current.Name -match $rx -and $_.Current.ClassName -eq 'ListViewItem' } | Select-Object -First 1 }
$SI=[System.Windows.Automation.SelectionItemPattern]::Pattern
Srch 'Firework Katy Perry'
"songs shelf: $(@(Cards 'Songs').Count)"
Try 'shelf-invoke' { Inv (@(Cards 'Songs')[0]) }
Srch 'Firework Katy Perry'
Try 'shelf-more' { $c=@(Cards 'Songs')[0]; $c.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep 1; $b=$c.FindAll('Descendants',$T) | Where-Object { $_.Current.Name -eq 'More' } | Select-Object -First 1; Inv $b; Start-Sleep 2; foreach ($x in ($AE::RootElement.FindAll('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty,[System.Windows.Automation.ControlType]::MenuItem))))) { "  menu [$($x.Current.Name)] $($x.Current.AutomationId)" } }
[System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
Srch 'Firework Katy Perry'; Inv (Card '^Firework Song'); Start-Sleep 5
$t4 = Tr '^Track 4 Firework'
Try 'track-invoke2' { Inv $t4; Start-Sleep -Milliseconds 80; Inv $t4 }
Try 'track-select-play' { $t4.GetCurrentPattern($SI).Select(); Start-Sleep -Milliseconds 300; $b = Id 'TransportControl_PlayPauseStop'; "  play enabled $($b.Current.IsEnabled)"; Inv $b }
Try 'track-ctrlspace' { $t4.SetFocus(); Start-Sleep -Milliseconds 300; [System.Windows.Forms.SendKeys]::SendWait('^ ') }
Try 'track-enter' { $t4.SetFocus(); Start-Sleep -Milliseconds 300; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
Try 'track-more' { $b=$t4.FindAll('Descendants',$T) | Where-Object { $_.Current.Name -eq 'More' } | Select-Object -First 1; Inv $b; Start-Sleep 2; foreach ($x in ($AE::RootElement.FindAll('Descendants',(New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty,[System.Windows.Automation.ControlType]::MenuItem))))) { "  menu [$($x.Current.Name)] $($x.Current.AutomationId)" } }
[System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
Dump 'track'
Stop-Transcript | Out-Null
