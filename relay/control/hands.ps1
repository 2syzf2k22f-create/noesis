# Apollo's hands in Windows apps. One hidden PowerShell that stays open and takes one JSON line at a time, answering with one.
# Starting PowerShell and loading Windows' accessibility tools takes over a second, so it's done once instead of for every click.
# Built-in .NET only. No compiled code (antivirus dislikes it): the few Windows calls it needs are made in memory.
$ErrorActionPreference = 'Stop'
$utf = New-Object System.Text.UTF8Encoding $false
$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf)
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf); $out.AutoFlush = $true

$ab = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object Reflection.AssemblyName('ApolloHands')), [Reflection.Emit.AssemblyBuilderAccess]::Run)
$tb = $ab.DefineDynamicModule('ApolloHands').DefineType('W', 'Public, Class')
function Def2($name, $entry, $ret, [Type[]]$ptypes) { $m = $tb.DefinePInvokeMethod($name, 'user32.dll', $entry, [Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [Reflection.CallingConventions]::Standard, $ret, $ptypes, [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode); $m.SetImplementationFlags([Reflection.MethodImplAttributes]::PreserveSig) }
function Def($name, $ret, [Type[]]$ptypes, $dll = 'user32.dll') { $m = $tb.DefinePInvokeMethod($name, $dll, [Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [Reflection.CallingConventions]::Standard, $ret, $ptypes, [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode); $m.SetImplementationFlags([Reflection.MethodImplAttributes]::PreserveSig) }
Def 'SetProcessDpiAwarenessContext' ([bool]) @([IntPtr])
Def 'SetThreadDpiAwarenessContext' ([IntPtr]) @([IntPtr])
Def 'SetCursorPos' ([bool]) @([int], [int])
Def 'mouse_event' ([void]) @([uint32], [int], [int], [int], [UIntPtr])
Def 'keybd_event' ([void]) @([byte], [byte], [uint32], [UIntPtr])
Def 'SetForegroundWindow' ([bool]) @([IntPtr])
Def 'GetForegroundWindow' ([IntPtr]) @()
Def 'ShowWindowAsync' ([bool]) @([IntPtr], [int])
Def 'IsIconic' ([bool]) @([IntPtr])
Def 'IsZoomed' ([bool]) @([IntPtr])
Def 'IsWindow' ([bool]) @([IntPtr])
Def 'GetWindowThreadProcessId' ([uint32]) @([IntPtr], [uint32].MakeByRefType())
Def 'SetWindowPos' ([bool]) @([IntPtr], [IntPtr], [int], [int], [int], [int], [uint32])
Def 'GetAncestor' ([IntPtr]) @([IntPtr], [uint32])
Def 'LockWorkStation' ([bool]) @()
Def 'SendInput' ([uint32]) @([uint32], [byte[]], [int])
Def 'GetTopWindow' ([IntPtr]) @([IntPtr])
Def 'GetWindow' ([IntPtr]) @([IntPtr], [uint32])
Def 'IsWindowVisible' ([bool]) @([IntPtr])
Def 'GetWindowTextW' ([int]) @([IntPtr], [Text.StringBuilder], [int])
Def 'GetClassNameW' ([int]) @([IntPtr], [Text.StringBuilder], [int])
Def 'GetWindowRect' ([bool]) @([IntPtr], [int[]])
Def 'SendMessageTimeoutW' ([IntPtr]) @([IntPtr], [uint32], [UIntPtr], [IntPtr], [uint32], [uint32], [UIntPtr].MakeByRefType())
Def2 'GetTextOf' 'SendMessageTimeoutW' ([IntPtr]) @([IntPtr], [uint32], [UIntPtr], [Text.StringBuilder], [uint32], [uint32], [UIntPtr].MakeByRefType())
Def 'DwmGetWindowAttribute' ([int]) @([IntPtr], [uint32], [int[]], [int]) 'dwmapi.dll'
$API = $tb.CreateType()
# real pixels everywhere, whatever the screen's zoom
$dpi = $false; try { $dpi = $API::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch {}
if (-not $dpi) { try { [void]$API::SetThreadDpiAwarenessContext([IntPtr](-4)) } catch {} }

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, WindowsBase, System.Drawing
# Plain old Windows buttons and boxes (save windows, installers) only make sense to it with these loaded. It works out which to load from
# who's calling, and trips over PowerShell, so the first call goes through .NET's own reflection.
try { $old = [Reflection.Assembly]::Load('UIAutomationClientsideProviders, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35'); [void][System.Windows.Automation.ClientSettings].GetMethod('RegisterClientSideProviderAssembly').Invoke($null, [object[]]@($old.GetName())) } catch { $script:noOld = [string]$_.Exception.InnerException }
$AE = [System.Windows.Automation.AutomationElement]; $CT = [System.Windows.Automation.ControlType]; $TS = [System.Windows.Automation.TreeScope]
$P = @{
  invoke = [System.Windows.Automation.InvokePattern]::Pattern; toggle = [System.Windows.Automation.TogglePattern]::Pattern; select = [System.Windows.Automation.SelectionItemPattern]::Pattern
  expand = [System.Windows.Automation.ExpandCollapsePattern]::Pattern; value = [System.Windows.Automation.ValuePattern]::Pattern; scroll = [System.Windows.Automation.ScrollPattern]::Pattern
  item = [System.Windows.Automation.ScrollItemPattern]::Pattern; range = [System.Windows.Automation.RangeValuePattern]::Pattern; window = [System.Windows.Automation.WindowPattern]::Pattern
}
$map = @{}; $byKey = @{}; $script:nextId = 1; $script:target = [IntPtr]::Zero; $script:apps = $null; $script:names = @{}

function ProcName([int]$id) { if (-not $script:names.ContainsKey($id)) { try { $script:names[$id] = [Diagnostics.Process]::GetProcessById($id).ProcessName } catch { return '' } }; $script:names[$id] }
function PidOf([IntPtr]$h) { $x = [uint32]0; [void]$API::GetWindowThreadProcessId($h, [ref]$x); [int]$x }

# ---- windows
# asked of Windows itself, not of the apps: a program that's still starting (or stuck) can't hold this up
$b1 = New-Object System.Text.StringBuilder 512; $b2 = New-Object System.Text.StringBuilder 256; $rc = New-Object 'int[]' 4; $ck = New-Object 'int[]' 1
function Tops {
  $fg = $API::GetForegroundWindow(); $h = $API::GetTopWindow([IntPtr]::Zero); $n = 0
  while ($h -ne [IntPtr]::Zero -and $n -lt 3000) {
    $n++; $now = $h; $h = $API::GetWindow($h, 2)
    if (-not $API::IsWindowVisible($now)) { continue }
    [void]$b1.Clear(); if ($API::GetWindowTextW($now, $b1, 500) -lt 1) { continue }
    [void]$b2.Clear(); [void]$API::GetClassNameW($now, $b2, 250); $title = $b1.ToString(); $class = $b2.ToString()
    if ($class -match '^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd|Windows\.UI\.Core\.CoreWindow|XamlExplorerHostIslandWindow|TopLevelWindowForOverflowXamlIsland)$' -or $title -like 'Apollo is in control*') { continue }
    $ck[0] = 0; try { [void]$API::DwmGetWindowAttribute($now, 14, $ck, 4) } catch {}; if ($ck[0] -ne 0) { continue }       # Store apps kept in the background
    $min = $API::IsIconic($now); [void]$API::GetWindowRect($now, $rc); $w = $rc[2] - $rc[0]; $hh = $rc[3] - $rc[1]
    if (-not $min -and ($w -lt 60 -or $hh -lt 40)) { continue }
    $id = PidOf $now
    [pscustomobject]@{ h = $now.ToInt64(); title = $title; app = (ProcName $id); pid = $id; min = $min; front = ($now -eq $fg); class = $class; w = $(if ($min) { 0 } else { $w }); hh = $(if ($min) { 0 } else { $hh }) }
  }
}
function Trace($s) { if ($env:APOLLO_TRACE) { [Console]::Error.WriteLine("$((Get-Date).ToString('ss.fff')) $s") } }
function Alive([IntPtr]$h) { $x = [UIntPtr]::Zero; $API::SendMessageTimeoutW($h, 0, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 250, [ref]$x) -ne [IntPtr]::Zero }
function Front([IntPtr]$h) {
  if ($API::IsIconic($h)) { [void]$API::ShowWindowAsync($h, 9); Start-Sleep -Milliseconds 120 }
  if ($API::GetForegroundWindow() -eq $h) { return $true }
  $API::mouse_event(1, 0, 0, 0, [UIntPtr]::Zero)                       # Windows only lets the program with the last input change the window in front
  [void]$API::SetForegroundWindow($h)
  for ($i = 0; $i -lt 10; $i++) { if ($API::GetForegroundWindow() -eq $h) { return $true }; Start-Sleep -Milliseconds 12 }
  $API::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void]$API::SetForegroundWindow($h); $API::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  for ($i = 0; $i -lt 12; $i++) { if ($API::GetForegroundWindow() -eq $h) { return $true }; Start-Sleep -Milliseconds 15 }
  try { $AE::FromHandle($h).SetFocus() } catch {}
  Start-Sleep -Milliseconds 40; return ($API::GetForegroundWindow() -eq $h)
}

# ---- what's in a window
$cache = New-Object System.Windows.Automation.CacheRequest
foreach ($q in $AE::NameProperty, $AE::ControlTypeProperty, $AE::BoundingRectangleProperty, $AE::IsEnabledProperty, $AE::HasKeyboardFocusProperty, $AE::IsPasswordProperty, $AE::RuntimeIdProperty, $AE::AutomationIdProperty, $AE::HelpTextProperty, $AE::ClassNameProperty,
  $AE::IsInvokePatternAvailableProperty, $AE::IsValuePatternAvailableProperty, $AE::IsTogglePatternAvailableProperty, $AE::IsSelectionItemPatternAvailableProperty, $AE::IsExpandCollapsePatternAvailableProperty,
  [System.Windows.Automation.ValuePattern]::ValueProperty, [System.Windows.Automation.ValuePattern]::IsReadOnlyProperty, [System.Windows.Automation.TogglePattern]::ToggleStateProperty, [System.Windows.Automation.SelectionItemPattern]::IsSelectedProperty, [System.Windows.Automation.ExpandCollapsePattern]::ExpandCollapseStateProperty) { $cache.Add($q) }
$cache.AutomationElementMode = [System.Windows.Automation.AutomationElementMode]::Full
$seen = [System.Windows.Automation.AndCondition]::new([System.Windows.Automation.Condition[]]@([System.Windows.Automation.PropertyCondition]::new($AE::IsOffscreenProperty, $false), [System.Windows.Automation.PropertyCondition]::new($AE::IsControlElementProperty, $true)))
$kinds = @{}; foreach ($k in 'Button', 'SplitButton', 'Hyperlink', 'MenuItem', 'ListItem', 'TreeItem', 'DataItem', 'TabItem', 'CheckBox', 'RadioButton', 'ComboBox', 'Edit', 'Document', 'Slider', 'Spinner', 'Text', 'Image', 'HeaderItem') { $kinds[($CT::$k).Id] = $k }
function Clean($s, $n) { $t = [string]$s -replace '[\s\u200b\u00ad]+', ' '; $t = $t.Trim(); if ($t.Length -gt $n) { $t.Substring(0, $n) } else { $t } }
# what a drop-down is set to, when it doesn't say so itself
function Shown($e) {
  try { $h = [IntPtr]$e.Current.NativeWindowHandle; if ($h -ne [IntPtr]::Zero) { [void]$b1.Clear(); $x = [UIntPtr]::Zero; if ($API::GetTextOf($h, 13, [UIntPtr]([uint32]400), $b1, 2, 120, [ref]$x) -ne [IntPtr]::Zero) { return $b1.ToString() }; return '' } } catch {}
  try { $q = $e.GetCurrentPattern([System.Windows.Automation.SelectionPattern]::Pattern).Current.GetSelection(); if ($q.Count) { return $q[0].Current.Name } } catch {}
  return ''
}
function IdOf($e, $c) {
  $r = $e.GetCachedPropertyValue($AE::RuntimeIdProperty); $k = if ($r) { $r -join '.' } else { "$($c.AutomationId)|$($c.Name)|$($c.ControlType.Id)" }
  if (-not $byKey.ContainsKey($k)) { $byKey[$k] = $script:nextId; $script:nextId++ }
  $i = $byKey[$k]; $map[$i] = $e; $i
}
function Read-Window([IntPtr]$h, [int]$max = 420) {
  $root = $AE::FromHandle($h); $wr = $root.Current.BoundingRectangle
  $s = $cache.Activate(); try { $all = $root.FindAll($TS::Descendants, $seen) } finally { $s.Dispose() }
  $rows = New-Object System.Collections.Generic.List[string]; $n = 0; $doc = $false
  foreach ($e in $all) {
    if ($rows.Count -ge $max) { break }
    $c = $e.Cached; $r = $c.BoundingRectangle; if ($r.IsEmpty -or $r.Width -lt 2 -or $r.Height -lt 2) { continue }
    if ($r.Right -lt $wr.Left -or $r.Left -gt $wr.Right -or $r.Bottom -lt $wr.Top -or $r.Top -gt $wr.Bottom) { continue }
    if (-not $c.ControlType) { continue }; $n++; $k = $kinds[$c.ControlType.Id]; if ($k -eq 'Document') { $doc = $true }; $inv = [bool]$e.GetCachedPropertyValue($AE::IsInvokePatternAvailableProperty)
    if (-not $k) { if ($inv -and $c.Name) { $k = 'Button' } else { continue } }
    $name = Clean $c.Name 160; if (-not $name) { $name = Clean $c.HelpText 80 }
    if ($name -match '^(Back|Forward) by (small|large) amount$|^(Vertical|Horizontal) (Small|Large) (Decrease|Increase)$|^(Line|Page|Column) (up|down|left|right)$' -or ($k -eq 'MenuItem' -and $name -eq 'System')) { continue }      # scroll bar ends, the window's own menu
    if ($k -eq 'Text' -or $k -eq 'Image' -or $k -eq 'HeaderItem') { if ($name) { $rows.Add((@('', $k, $name, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height, '', '') -join "`t")) }; continue }
    $f = ''; $v = ''
    if (-not $c.IsEnabled) { $f += 'd' }; if ($c.HasKeyboardFocus) { $f += 'f' }; if ($c.IsPassword) { $f += 'p' }
    if ($k -eq 'Edit' -or $k -eq 'Document' -or $k -eq 'ComboBox' -or $k -eq 'Spinner') {
      $hasv = [bool]$e.GetCachedPropertyValue($AE::IsValuePatternAvailableProperty)
      if ($k -eq 'Document' -and $hasv -and $e.GetCachedPropertyValue([System.Windows.Automation.ValuePattern]::IsReadOnlyProperty)) { continue }       # a web page or a reader, not a box
      if ($k -eq 'Document' -and -not $hasv -and $c.ClassName -notmatch 'Edit|RichEdit|Scintilla|_WwG|Text') { continue }
      if (-not $c.IsPassword -and $hasv) { $v = Clean $e.GetCachedPropertyValue([System.Windows.Automation.ValuePattern]::ValueProperty) $(if ($k -eq 'Document') { 1500 } else { 80 }) }
      if (-not $v -and -not $c.IsPassword) { if ($k -eq 'ComboBox') { $v = Clean (Shown $e) 80 } elseif (-not $hasv) { try { $v = Clean $e.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(1500) 1500 } catch {} } }
      if ($k -eq 'Edit' -and $hasv -and -not $c.IsPassword -and $e.GetCachedPropertyValue([System.Windows.Automation.ValuePattern]::IsReadOnlyProperty)) { if ($v -or $name) { $rows.Add((@('', 'Text', $(if ($v -and $name -and $v -ne $name) { "${name}: $v" } elseif ($v) { $v } else { $name }), [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height, '', '') -join "`t")) }; continue }
    }
    if ($e.GetCachedPropertyValue($AE::IsTogglePatternAvailableProperty)) { $f += $(if ($e.GetCachedPropertyValue([System.Windows.Automation.TogglePattern]::ToggleStateProperty) -eq 'On') { 't' } else { 'u' }) }
    if ($e.GetCachedPropertyValue($AE::IsSelectionItemPatternAvailableProperty) -and $e.GetCachedPropertyValue([System.Windows.Automation.SelectionItemPattern]::IsSelectedProperty)) { $f += 's' }
    if ($e.GetCachedPropertyValue($AE::IsExpandCollapsePatternAvailableProperty) -and $e.GetCachedPropertyValue([System.Windows.Automation.ExpandCollapsePattern]::ExpandCollapseStateProperty) -eq 'Expanded') { $f += 'e' }
    if (-not $name -and $k -notmatch 'Edit|ComboBox|CheckBox|Slider|Document') { $name = Clean $c.AutomationId 40; if ($name -match '^\d*$') { $name = '' }; if (-not $name -and -not $inv) { continue } }
    $rows.Add((@((IdOf $e $c), $k, $name, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height, $f, $v) -join "`t"))
  }
  @{ rows = $rows.ToArray(); count = $n; page = $doc; x = [int]$wr.X; y = [int]$wr.Y; w = [int]$wr.Width; hh = [int]$wr.Height }
}
# out of sight: scrolled away, or cut off by the edge of the list it's in. (Bringing everything "into view" would make some lists jump.)
function Hidden($e) { try { if ($e.Current.IsOffscreen) { return $true }; $r = $e.Current.BoundingRectangle; if ($kinds[$e.Current.ControlType.Id] -notmatch 'ListItem|TreeItem|DataItem') { return $r.IsEmpty }; $up = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($e).Current.BoundingRectangle; $my = $r.Y + $r.Height / 2; return ($my -lt $up.Top -or $my -gt $up.Bottom) } catch { return $false } }
function Get-El([int]$id) { $e = $map[$id]; if (-not $e) { throw 'GONE' }; try { [void]$e.Current.ProcessId } catch { throw 'GONE' }; $e }
function Middle($e) { try { $q = $e.GetClickablePoint(); if ($q) { return @{ x = [int]$q.X; y = [int]$q.Y } } } catch {}; $r = $e.Current.BoundingRectangle; if ($r.IsEmpty) { throw 'OFFSCREEN' }; @{ x = [int]($r.X + $r.Width / 2); y = [int]($r.Y + $r.Height / 2) } }
# borrows the mouse for a moment, then puts it back where it was
function Mouse-Click($x, $y, [int]$count = 1, [string]$button = 'left', [bool]$back = $true) {
  $was = [System.Windows.Forms.Cursor]::Position; $d = 2; $u = 4; if ($button -eq 'right') { $d = 8; $u = 16 } elseif ($button -eq 'middle') { $d = 32; $u = 64 }
  [void]$API::SetCursorPos($x, $y); Start-Sleep -Milliseconds 18
  for ($i = 0; $i -lt $count; $i++) { $API::mouse_event($d, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 14; $API::mouse_event($u, 0, 0, 0, [UIntPtr]::Zero); if ($i + 1 -lt $count) { Start-Sleep -Milliseconds 45 } }
  if ($back) { Start-Sleep -Milliseconds 25; [void]$API::SetCursorPos($was.X, $was.Y) }
}
# Letters go in as themselves, whatever the keyboard layout, and without touching his clipboard. A new line is Shift+Enter, so it never sends a message.
$io = $(if ([IntPtr]::Size -eq 8) { 8, 40 } else { 4, 28 })
function Type-Text([string]$s) {
  $s = $s -replace "`r`n", "`n"
  for ($at = 0; $at -lt $s.Length; $at += 100) {
    $m = New-Object System.IO.MemoryStream; $n = 0
    foreach ($ch in $s.Substring($at, [Math]::Min(100, $s.Length - $at)).ToCharArray()) {
      $c = [int]$ch; $keys = $(if ($c -eq 10) { (0x10, 0, 0), (13, 0, 0), (13, 0, 2), (0x10, 0, 2) } elseif ($c -eq 9) { (9, 0, 0), (9, 0, 2) } else { (0, $c, 4), (0, $c, 6) })
      foreach ($k in $keys) { $b = New-Object 'byte[]' $io[1]; $b[0] = 1; $b[$io[0]] = $k[0]; $b[$io[0] + 2] = $k[1] -band 255; $b[$io[0] + 3] = $k[1] -shr 8; $b[$io[0] + 4] = $k[2]; $m.Write($b, 0, $io[1]); $n++ }
    }
    if ($API::SendInput($n, $m.ToArray(), $io[1]) -eq 0) { throw 'BLOCKED' }
    if ($s.Length -gt 100) { Start-Sleep -Milliseconds 20 }
  }
}
# Typing is queued by Windows and an app can take a while to work through it. Until it has, pressing Save would save half a name.
function Said($e) { try { return [string]$e.GetCurrentPattern($P.value).Current.Value } catch {}; try { return [string]$e.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(8000) } catch {}; $null }
function Went-In($e, [string]$s) {
  $flat = { param($t) ([string]$t -replace '[\s\u200b]+', '') }; $want = & $flat $s; if ($want.Length -gt 60) { $want = $want.Substring($want.Length - 60) }; if (-not $want) { return $true }
  $clock = [Diagnostics.Stopwatch]::StartNew(); $last = $null; $since = 0
  while ($clock.ElapsedMilliseconds -lt 4000) {
    $v = $(if ($e) { Said $e }); if ($null -eq $v -or $v.Length -ge 8000) { Start-Sleep -Milliseconds ([Math]::Min(400, 30 + 2 * $s.Length)); return $null }      # it doesn't say what's in it, or there's too much of it
    if ((& $flat $v).Contains($want)) { return $true }
    if ($v -ne $last) { $last = $v; $since = $clock.ElapsedMilliseconds } elseif ($clock.ElapsedMilliseconds - $since -gt 450) { return $false }      # it has stopped changing
    Start-Sleep -Milliseconds 10
  }; $false
}
# keys go to whatever's in front, so be sure it's the right window first
function To-Front { $f = $API::GetForegroundWindow(); if ($f -eq $script:target -or (PidOf $f) -eq (PidOf $script:target)) { return }; if (-not (Front $script:target)) { throw 'BEHIND' } }
function Info($e) { $c = $e.Current; $k = $kinds[$c.ControlType.Id]; @{ kind = [string]$k; label = (Clean $c.Name 300); help = (Clean $c.HelpText 120); aid = [string]$c.AutomationId; password = $c.IsPassword; enabled = $c.IsEnabled; app = (ProcName $c.ProcessId); class = [string]$c.ClassName } }

# ---- Apple Music, by the names Apple gives its own buttons. Nothing here needs the window in front or the mouse.
function Any-Id($root, $id) { $root.FindFirst($TS::Descendants, [System.Windows.Automation.PropertyCondition]::new($AE::AutomationIdProperty, $id)) }
function Of-Type($root, $type) { $root.FindAll($TS::Descendants, [System.Windows.Automation.PropertyCondition]::new($AE::ControlTypeProperty, $CT::$type)) }
function Letters($s) { ([string]$s).ToLower() -replace '[^\p{L}\p{N}]+', '' }
function Do-It($e) { try { $e.GetCurrentPattern($P.invoke).Invoke() } catch [System.Windows.Automation.ElementNotAvailableException] {} }
function Am-Window { foreach ($w in @(Tops | Where-Object { $_.app -eq 'AppleMusic' })) { $h = [IntPtr][long]$w.h; try { $e = $AE::FromHandle($h); if ((Any-Id $e 'TransportBar') -or (Any-Id $e 'NavView')) { $script:amh = $h; return $e } } catch {} }; $null }
function Am-Root { if ($script:amh -and $API::IsWindow($script:amh)) { try { return $AE::FromHandle($script:amh) } catch {} }; $e = Am-Window; if (-not $e) { throw 'AM_CLOSED' }; $e }
# Apple's own message over the top: sign in, or subscribe
function Am-Notice { foreach ($w in @(Tops | Where-Object { $_.app -eq 'AppleMusic' })) { try { if (Any-Id ($AE::FromHandle([IntPtr][long]$w.h)) 'WebView2') { return $true } } catch {} }; $false }
function Until($ms, $what) { $end = [DateTime]::UtcNow.AddMilliseconds($ms); do { $v = & $what; if ($v) { return $v }; Start-Sleep -Milliseconds 70 } while ([DateTime]::UtcNow -lt $end); $null }
function Am-PagePlay($root) { $b = Any-Id $root 'PlayButtonElement'; if ($b) { return $b }; foreach ($x in (Of-Type $root 'Button')) { try { if ($x.Current.Name -eq 'Play' -and -not $x.Current.AutomationId) { return $x } } catch {} }; $null }
# ---- what Windows says is playing, in any app
function Await($op, $type) { if (-not $script:asTask) { Add-Type -AssemblyName System.Runtime.WindowsRuntime; $script:asTask = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0] }; $k = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $k.Wait(4000)) { throw 'SLOW' }; $k.Result }
function Players {
  if (-not $script:mgr) { $t = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]; $script:mgr = Await ($t::RequestAsync()) $t }
  $cur = $script:mgr.GetCurrentSession(); $ct = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
  foreach ($s in @($script:mgr.GetSessions() | Where-Object { $_ })) { $q = $null; try { $q = Await ($s.TryGetMediaPropertiesAsync()) $ct } catch {}; [pscustomobject]@{ s = $s; app = [string]$s.SourceAppUserModelId; title = [string]$q.Title; artist = [string]$q.Artist; album = [string]$q.AlbumTitle; state = [string]$s.GetPlaybackInfo().PlaybackStatus; current = ($cur -and $cur.SourceAppUserModelId -eq $s.SourceAppUserModelId) } }
}
function The-Player($all) { $m = @($all | Where-Object { $_.state -eq 'Playing' } | Sort-Object { $_.app -notmatch 'AppleMusic' }) + @($all | Where-Object { $_.app -match 'AppleMusic' }) + @($all | Where-Object { $_.current }) + @($all); if ($m.Count) { $m[0] } }

$cmds = @{
  ping = { @{ up = $true; dpi = $dpi; old = [string]$script:noOld; session = [Diagnostics.Process]::GetCurrentProcess().SessionId; desktop = [Environment]::UserInteractive } }       # (session 0 has no desktop: started by a task that runs signed out)
  tops = { @{ windows = @(Tops) } }
  front = { $h = $API::GetForegroundWindow(); $t = @(Tops | Where-Object { $_.front })[0]; @{ h = $h.ToInt64(); app = (ProcName (PidOf $h)); title = $(if ($t) { $t.title } else { '' }) } }
  focus = { param($r) $h = [IntPtr][long]$r.h; if (-not $API::IsWindow($h)) { throw 'GONE' }; $ok = Front $h; $script:target = $h; @{ front = $ok; locked = $(if ($ok) { $false } else { [bool](Get-Process LogonUI -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq [Diagnostics.Process]::GetCurrentProcess().SessionId }) }) } }
  target = { param($r) $script:target = [IntPtr][long]$r.h; @{ ok = $true } }
  apps = { if (-not $script:apps) { $script:apps = @(Get-StartApps | ForEach-Object { [pscustomobject]@{ name = $_.Name; id = $_.AppID } }) }; @{ apps = $script:apps } }
  # off to one side: Windows can take seconds over a launch, and nothing else should wait for it
  launch = { param($r) $what = $(if ($r.id) { 'shell:AppsFolder\' + $r.id } else { [string]$r.path })
    $side = [runspacefactory]::CreateRunspace(); $side.ApartmentState = 'STA'; $side.Open(); $p2 = [powershell]::Create(); $p2.Runspace = $side
    [void]$p2.AddScript({ param($w) $ErrorActionPreference = 'Stop'; Start-Process $w }).AddArgument($what); $go = $p2.BeginInvoke()
    if ($go.AsyncWaitHandle.WaitOne(1200)) { try { [void]$p2.EndInvoke($go) } finally { $p2.Dispose(); $side.Dispose() } }
    @{ started = $true } }
  read = { param($r) $h = [IntPtr][long]$r.h; if (-not $API::IsWindow($h)) { throw 'GONE' }; if (-not (Alive $h)) { throw 'BUSY' }; $script:target = $h; Read-Window $h $(if ($r.max) { [int]$r.max } else { 420 }) }
  # something by its exact name that isn't on the part of the window that shows (further down a list)
  seek = { param($r) $e = $AE::FromHandle($script:target).FindFirst($TS::Descendants, [System.Windows.Automation.PropertyCondition]::new($AE::NameProperty, [string]$r.name, [System.Windows.Automation.PropertyConditionFlags]::IgnoreCase)); if (-not $e) { return @{ none = $true } }
    $c = $e.Current; $k = $kinds[$c.ControlType.Id]; if (-not $k -or $k -match 'Text|Image|HeaderItem') { return @{ none = $true } }
    try { $e.GetCurrentPattern($P.item).ScrollIntoView(); Start-Sleep -Milliseconds 60 } catch {}
    $q = $e.GetRuntimeId() -join '.'; if (-not $byKey.ContainsKey($q)) { $byKey[$q] = $script:nextId; $script:nextId++ }; $i = $byKey[$q]; $map[$i] = $e; $b = $e.Current.BoundingRectangle
    @{ id = $i; type = $k; name = (Clean $c.Name 160); x = $(if ($b.IsEmpty) { 0 } else { [int]$b.X }); y = $(if ($b.IsEmpty) { 0 } else { [int]$b.Y }); w = $(if ($b.IsEmpty) { 0 } else { [int]$b.Width }); h = $(if ($b.IsEmpty) { 0 } else { [int]$b.Height }) } }
  rect = { param($r) $q = New-Object 'int[]' 4; $h = [IntPtr][long]$r.h; if ($API::DwmGetWindowAttribute($h, 9, $q, 16) -ne 0) { [void]$API::GetWindowRect($h, $q) }; @{ x = $q[0]; y = $q[1]; w = $q[2] - $q[0]; hh = $q[3] - $q[1] } }
  info = { param($r) Info (Get-El $r.id) }
  focused = { $e = $AE::FocusedElement; if (-not $e) { return @{ none = $true } }; Info $e }
  click = { param($r)
    $e = Get-El $r.id; if (-not $e.Current.IsEnabled) { throw 'DISABLED' }
    $count = $(if ($r.double) { 2 } else { 1 }); $how = ''
    Trace 'click: scroll'; if (Hidden $e) { try { $e.GetCurrentPattern($P.item).ScrollIntoView(); Start-Sleep -Milliseconds 40 } catch {} }; Trace 'click: press'
    $k = $kinds[$e.Current.ControlType.Id]      # (choosing a row in a list is done with the mouse: some apps don't notice it any other way)
    if (-not $r.double -and -not $r.right -and -not $r.mouse) {
      # through Windows' accessibility: no mouse needed
      foreach ($way in $(if ($k -eq 'CheckBox') { 'toggle', 'invoke' } elseif ($k -match 'TabItem|RadioButton') { 'select', 'invoke' } elseif ($k -eq 'ComboBox') { 'expand', 'invoke' } elseif ($k -match 'ListItem|TreeItem|DataItem') { @('invoke') } elseif ($k -match 'Edit|Document') { @() } else { 'invoke', 'toggle', 'expand', 'select' })) {
        $q = $null; try { $q = $e.GetCurrentPattern($P[$way]) } catch { continue }
        try { if ($way -eq 'invoke') { $q.Invoke() } elseif ($way -eq 'toggle') { $q.Toggle() } elseif ($way -eq 'select') { $q.Select() } elseif ($q.Current.ExpandCollapseState -eq 'Expanded') { $q.Collapse() } else { $q.Expand() }; $how = $way }
        catch [System.Windows.Automation.ElementNotAvailableException] { $how = $way }       # it worked, and took the button away with it
        catch { continue }
        break
      }
    }
    Trace "click: pressed by $how"; $m = $null; try { $m = Middle $e } catch {}; Trace 'click: middle'
    if (-not $how) { if (-not $m) { throw 'OFFSCREEN' }; [void](Front $script:target); $m = Middle $e; Mouse-Click $m.x $m.y $count $(if ($r.right) { 'right' } else { 'left' }); $how = 'mouse' }
    @{ how = $how; x = $(if ($m) { $m.x }); y = $(if ($m) { $m.y }) } }
  at = { param($r) [void](Front $script:target); Mouse-Click ([int]$r.x) ([int]$r.y) $(if ($r.double) { 2 } else { 1 }) $(if ($r.right) { 'right' } else { 'left' }); @{ how = 'mouse' } }
  under = { param($r) try { $e = $AE::FromPoint((New-Object System.Windows.Point ([double]$r.x), ([double]$r.y))); Info $e } catch { @{ none = $true } } }
  move = { param($r) [void]$API::SetCursorPos([int]$r.x, [int]$r.y); @{ ok = $true } }
  drag = { param($r) [void](Front $script:target); $was = [System.Windows.Forms.Cursor]::Position; [void]$API::SetCursorPos([int]$r.x, [int]$r.y); Start-Sleep -Milliseconds 40; $API::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 90
    for ($i = 1; $i -le 14; $i++) { [void]$API::SetCursorPos([int]($r.x + ($r.x2 - $r.x) * $i / 14), [int]($r.y + ($r.y2 - $r.y) * $i / 14)); Start-Sleep -Milliseconds 14 }
    Start-Sleep -Milliseconds 90; $API::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30; [void]$API::SetCursorPos($was.X, $was.Y); @{ ok = $true } }
  point = { param($r) $m = Middle (Get-El $r.id); $m }
  # goes to a box and gets it ready: whatever's typed next replaces what's in it, unless it's to be added
  ready = { param($r) $e = Get-El $r.id; $c = $e.Current; if ($c.IsPassword) { throw 'PRIVATE' }; if (-not $c.IsEnabled) { throw 'DISABLED' }
    Trace 'ready: front'; [void](Front $script:target); Trace 'ready: middle'; $m = $null; try { $m = Middle $e } catch {}; Trace 'ready: focus'
    try { $e.SetFocus() } catch { if ($m) { Mouse-Click $m.x $m.y } }
    if (-not $e.Current.HasKeyboardFocus -and $m) { Start-Sleep -Milliseconds 30; if (-not $e.Current.HasKeyboardFocus) { Mouse-Click $m.x $m.y } }
    # what's in it: all of it chosen if it's to be replaced, or the end of it if it's to be added to
    $v = Said $e; $sel = $false; $k = $kinds[$e.Current.ControlType.Id]
    # his own writing is never typed over by accident
    if ($r.all -and -not $r.mine -and $v -and ($k -eq 'Document' -or $v.Length -gt 160 -or $v.Trim().Contains("`n"))) { throw "FULL $($v.Length)" }
    if ($v -ne '') { try { $t = $e.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange; if (-not $r.all) { $t.MoveEndpointByRange([System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start, $t, [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End) }; $t.Select(); $sel = $true } catch {} }
    @{ x = $(if ($m) { $m.x }); y = $(if ($m) { $m.y }); empty = ($null -ne $v -and $v -eq ''); done = $sel } }
  setvalue = { param($r) $e = Get-El $r.id; if ($e.Current.IsPassword) { throw 'PRIVATE' }; $q = $e.GetCurrentPattern($P.value); if ($q.Current.IsReadOnly) { throw 'LOCKED' }; $q.SetValue([string]$r.text); @{ now = (Clean $q.Current.Value 120) } }
  text = { param($r) if ($r.front) { To-Front }; $e = $null; try { $e = $AE::FocusedElement } catch {}; if ($e -and $e.Current.IsPassword) { throw 'PRIVATE' }
    Type-Text ([string]$r.text); @{ ok = $true; whole = (Went-In $e ([string]$r.text)) } }
  chord = { param($r) if ($r.front) { To-Front }
    $codes = @($r.codes | ForEach-Object { [byte]$_ }); $ext = 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0x5b, 0x5c, 0x5d
    for ($n = 0; $n -lt [Math]::Max(1, [int]$r.times); $n++) {
      foreach ($c in $codes) { $API::keybd_event($c, 0, $(if ($ext -contains $c) { 1 } else { 0 }), [UIntPtr]::Zero) }
      Start-Sleep -Milliseconds $(if ($r.hold) { [int]$r.hold } else { 12 })
      for ($i = $codes.Count - 1; $i -ge 0; $i--) { $API::keybd_event($codes[$i], 0, $(if ($ext -contains $codes[$i]) { 3 } else { 2 }), [UIntPtr]::Zero) }
      if ($r.times -gt 1) { Start-Sleep -Milliseconds 12 }
    }; Start-Sleep -Milliseconds 15; @{ ok = $true } }
  scroll = { param($r) $dir = [string]$r.dir; $e = $null; if ($r.id) { $e = Get-El $r.id }
    if (-not $e) { $c2 = New-Object System.Windows.Automation.PropertyCondition($AE::IsScrollPatternAvailableProperty, $true); $best = 0; foreach ($q in $AE::FromHandle($script:target).FindAll($TS::Descendants, $c2)) { try { $sp = $q.GetCurrentPattern($P.scroll); $b = $q.Current.BoundingRectangle; if ($sp.Current.VerticallyScrollable -and $b.Width * $b.Height -gt $best) { $best = $b.Width * $b.Height; $e = $q } } catch {} } }
    if ($e) { try { $sp = $e.GetCurrentPattern($P.scroll); $was = $sp.Current.VerticalScrollPercent; switch ($dir) { 'top' { $sp.SetScrollPercent(-1, 0) } 'bottom' { $sp.SetScrollPercent(-1, 100) } 'up' { $sp.Scroll('NoAmount', 'LargeDecrement') } default { $sp.Scroll('NoAmount', 'LargeIncrement') } }; Start-Sleep -Milliseconds 30; return @{ how = 'pattern'; moved = ([Math]::Abs($sp.Current.VerticalScrollPercent - $was) -gt 0.01) } } catch {} }
    [void](Front $script:target); $b = $AE::FromHandle($script:target).Current.BoundingRectangle; $was = [System.Windows.Forms.Cursor]::Position
    [void]$API::SetCursorPos([int]($b.X + $b.Width / 2), [int]($b.Y + $b.Height * 0.6)); Start-Sleep -Milliseconds 15; $n = $(if ($dir -match 'top|bottom') { 30 } else { 5 }); $by = $(if ($dir -match 'up|top') { 120 } else { -120 }); for ($i = 0; $i -lt $n; $i++) { $API::mouse_event(0x800, 0, 0, $by, [UIntPtr]::Zero); Start-Sleep -Milliseconds 6 }
    Start-Sleep -Milliseconds 20; [void]$API::SetCursorPos($was.X, $was.Y); @{ how = 'wheel'; moved = $true } }
  arrange = { param($r) $h = $(if ($r.h) { [IntPtr][long]$r.h } else { $script:target }); $how = [string]$r.how
    if ($how -eq 'close') { $AE::FromHandle($h).GetCurrentPattern($P.window).Close(); return @{ ok = $true } }
    if ($how -eq 'min') { [void]$API::ShowWindowAsync($h, 6); return @{ ok = $true } }
    if ($how -eq 'max') { [void]$API::ShowWindowAsync($h, 3); [void](Front $h); return @{ ok = $true } }
    if ($how -eq 'normal') { [void]$API::ShowWindowAsync($h, 9); [void](Front $h); return @{ ok = $true } }
    $max = $API::IsZoomed($h); if ($max -or $API::IsIconic($h)) { [void]$API::ShowWindowAsync($h, 9); Start-Sleep -Milliseconds 150 }
    $all = [System.Windows.Forms.Screen]::AllScreens; $sc = [System.Windows.Forms.Screen]::FromHandle($h)
    if ($how -eq 'other') { if ($all.Count -lt 2) { throw 'ONE_SCREEN' }; $i = [Array]::IndexOf($all, $sc); $to = $all[($i + 1) % $all.Count].WorkingArea; $b = $AE::FromHandle($h).Current.BoundingRectangle; $w2 = [Math]::Min($b.Width, $to.Width); $h2 = [Math]::Min($b.Height, $to.Height); [void]$API::SetWindowPos($h, [IntPtr]::Zero, [int]($to.X + ($to.Width - $w2) / 2), [int]($to.Y + ($to.Height - $h2) / 2), [int]$w2, [int]$h2, 0x14); if ($max) { [void]$API::ShowWindowAsync($h, 3) }; return @{ ok = $true } }
    $a = $sc.WorkingArea; $q = @{ left = 0, 0, 0.5, 1; right = 0.5, 0, 0.5, 1; top = 0, 0, 1, 0.5; bottom = 0, 0.5, 1, 0.5 }[$how]; if (-not $q) { throw 'WHERE' }
    [void]$API::SetWindowPos($h, [IntPtr]::Zero, [int]($a.X + $a.Width * $q[0] - 7), [int]($a.Y + $a.Height * $q[1]), [int]($a.Width * $q[2] + 14), [int]($a.Height * $q[3] + 7), 0x14); [void](Front $h); @{ ok = $true } }
  media = { param($r) $s = New-Object -ComObject WScript.Shell; for ($i = 0; $i -lt [Math]::Max(1, [int]$r.times); $i++) { $s.SendKeys([string][char][int]$r.char) }; @{ ok = $true } }
  desktop = { $API::keybd_event(0x5b, 0, 1, [UIntPtr]::Zero); $API::keybd_event(0x44, 0, 0, [UIntPtr]::Zero); $API::keybd_event(0x44, 0, 2, [UIntPtr]::Zero); $API::keybd_event(0x5b, 0, 3, [UIntPtr]::Zero); @{ ok = $true } }
  lock = { [void]$API::LockWorkStation(); @{ ok = $true } }
  sleep = { $out.WriteLine('{"id":' + $script:rid + ',"ok":true,"r":{}}'); Start-Sleep -Milliseconds 300; [void][System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false); $null }
  exe = { param($r) try { @{ path = [Diagnostics.Process]::GetProcessById([int]$r.pid).MainModule.FileName } } catch { @{ path = '' } } }
  network = { @{ adapters = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { $a = $_; $m = ''; try { $m = [string](Get-NetAdapterPowerManagement -Name $a.Name -ErrorAction Stop).WakeOnMagicPacket } catch {}; @{ name = $a.Name; what = $a.InterfaceDescription; mac = $a.MacAddress; wifi = ($a.PhysicalMediaType -match '802.11|Wireless'); wake = $m } }) } }
  # ---- music
  am_open = { param($r) $w0 = Am-Window; $fg = $API::GetForegroundWindow(); $fresh = $false
    if (-not $w0) { $fresh = $true; if (-not $script:apps) { $script:apps = @(Get-StartApps | ForEach-Object { [pscustomobject]@{ name = $_.Name; id = $_.AppID } }) }; $a = @($script:apps | Where-Object { $_.name -like 'Apple Music*' })[0]; if (-not $a) { throw 'AM_MISSING' }
      Start-Process ('shell:AppsFolder\' + $a.id); $w0 = Until 25000 { Am-Window }; if (-not $w0) { throw $(if (@(Tops | Where-Object { $_.app -eq 'AppleMusic' }).Count) { 'AM_SETUP' } else { 'AM_CLOSED' }) }
      [void](Until 6000 { (Any-Id $w0 'Search_Button') -or @(Of-Type $w0 'Edit').Count })
      if (-not $r.show -and $fg -ne [IntPtr]::Zero -and $API::IsWindow($fg)) { [void](Front $fg) } }
    # hidden away: brought back without taking over from whatever he's doing
    $min = $API::IsIconic($script:amh); if ($min) { [void]$API::ShowWindowAsync($script:amh, 4); Start-Sleep -Milliseconds 350 }
    @{ fresh = $fresh; min = $min } }
  am_hide = { if ($script:amh) { [void]$API::ShowWindowAsync($script:amh, 7) }; @{ ok = $true } }
  am_search = { param($r) $root = Am-Root; $q = [string]$r.q
    $box = @(Of-Type $root 'Edit')[0]
    if (-not $box) { $b = Any-Id $root 'Search_Button'; if (-not $b) { throw 'AM_NOBOX' }; Do-It $b; $box = Until 3000 { @(Of-Type (Am-Root) 'Edit')[0] }; if (-not $box) { throw 'AM_NOBOX' } }
    $box.GetCurrentPattern($P.value).SetValue($q); $up = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($box); $how = 'search'; Start-Sleep -Milliseconds 120
    try { $up.GetCurrentPattern($P.invoke).Invoke() } catch { $how = 'enter'; if (-not (Front $script:amh)) { throw 'BEHIND' }; $box.SetFocus(); [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
    # the first press sometimes goes unnoticed: pressed again until the page says it's looking
    $st = $null; for ($n = 0; $n -lt $(if ($r.last) { 9 } else { 5 }) -and -not $st; $n++) { if ($n -and $how -eq 'search') { try { $up.GetCurrentPattern($P.invoke).Invoke() } catch {}; $presses = $n + 1 }; $st = Until 900 { $x = Any-Id $root 'SearchPageStatus'; if ($x -and $x.Current.Name -and (Letters $x.Current.Name).Contains((Letters $q))) { $x } } }
    if (-not $st) { throw 'AM_NOPAGE' }; if ($presses) { $how += " x$presses"; $presses = 0 }
    $lib = Any-Id $root 'SearchAppleMusic'; if ($lib) { try { $tg = $lib.GetCurrentPattern($P.toggle); if ($tg.Current.ToggleState -eq 'Off') { $tg.Toggle(); Start-Sleep -Milliseconds 400; $how += '+catalogue' } } catch {} }
    $sec = [System.Windows.Automation.PropertyCondition]::new($AE::ClassNameProperty, 'ListViewItem'); $card = [System.Windows.Automation.PropertyCondition]::new($AE::ClassNameProperty, 'GridViewItem')
    $found = Until $(if ($r.last) { 8000 } else { 4500 }) { $o = New-Object System.Collections.ArrayList; foreach ($s in $root.FindAll($TS::Descendants, $sec)) { $sn = $s.Current.Name; if ($sn -match '^(Top Results|Songs|Artists|Albums|Playlists)$') { foreach ($c in $s.FindAll($TS::Descendants, $card)) { [void]$o.Add(@{ sec = $sn; e = $c; name = (Clean $c.Current.Name 200) }) } } }; if ($o.Count) { , $o } }
    $script:am = @($found | Where-Object { $_ }); @{ how = $how; items = @($script:am | ForEach-Object { @{ sec = $_.sec; name = $_.name } }); status = (Clean $st.Current.Name 200) } }
  # opens one of the results, and says what's on its page
  am_go = { param($r) $x = $script:am[[int]$r.i]; if (-not $x) { throw 'GONE' }; $root = Am-Root; try { $x.e.GetCurrentPattern($P.item).ScrollIntoView() } catch {}; Do-It $x.e
    $btn = Until 9000 { if (Am-Notice) { return 'notice' }; if (-not (Any-Id $root 'SearchPageStatus')) { Am-PagePlay $root } }
    if ($btn -is [string]) { return @{ notice = $true } }; if (-not $btn) { return @{ none = $true } }; $script:amPlay = $btn
    $script:amTracks = @(); if ($r.tracks) { $script:amTracks = @(Until 2500 { $l = @(Of-Type $root 'ListItem' | Where-Object { $_.Current.Name -match '^Track \d+' }); if ($l.Count) { , $l } }) | ForEach-Object { $_ } }
    @{ play = $true; tracks = @($script:amTracks | ForEach-Object { (Clean $_.Current.Name 200) }) } }
  # a song's own menu has Play "its name" in it: pressing the row itself only chooses it
  am_song = { param($r) $row = $null; $rx = $(if ($r.when -eq 'next') { '^Play Next$' } elseif ($r.when -eq 'later') { '^(Play Last|Play Later|Add to Queue)$' } else { '^Play\s*["\u201c\u2018'']' }); if ($null -ne $r.track) { $row = @($script:amTracks)[[int]$r.track] } else { $row = $script:am[[int]$r.i].e }; if (-not $row) { throw 'GONE' }
    try { $row.GetCurrentPattern($P.item).ScrollIntoView(); Start-Sleep -Milliseconds 90 } catch {}
    $more = Until 1500 { @(Of-Type $row 'Button' | Where-Object { $_.Current.Name -eq 'More' })[0] }; if (-not $more) { return @{ none = 'more' } }; Do-It $more
    $it = Until 2500 { foreach ($w in $AE::RootElement.FindAll($TS::Children, [System.Windows.Automation.PropertyCondition]::new($AE::ProcessIdProperty, $row.Current.ProcessId))) { foreach ($m in (Of-Type $w 'MenuItem')) { if ($m.Current.Name -match $rx) { return $m } } } }
    if (-not $it) { [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); return @{ none = 'menu' } }; $n = Clean $it.Current.Name 200; Do-It $it; @{ pressed = $n } }
  am_front = { @{ h = $API::GetForegroundWindow().ToInt64() } }
  am_back = { param($r) $h = [IntPtr][long]$r.h; if ($h -ne [IntPtr]::Zero -and $API::IsWindow($h) -and $h -ne $script:amh -and $API::GetForegroundWindow() -ne $h) { @{ back = (Front $h) } } else { @{ back = $false } } }
  am_press = { param($r) $root = Am-Root; $e = $null
    if ($null -ne $r.track) { $e = @($script:amTracks)[[int]$r.track]; try { $e.GetCurrentPattern($P.item).ScrollIntoView(); Start-Sleep -Milliseconds 60 } catch {} } elseif ($r.shuffle) { $e = Any-Id $root 'ShuffleButtonElement' }
    if (-not $e) { $e = $script:amPlay }; if (-not $e) { throw 'GONE' }; Do-It $e; @{ ok = $true } }
  # his own playlists, listed down the side
  am_lists = { param($r) $root = Am-Root; $hd = Any-Id $root 'Sidebar_Header_Playlists'; if (-not $hd) { return @{ lists = @() } }; $shut = $false
    if (-not @(Of-Type $root 'Edit').Count) { $b = Any-Id $root 'Hamburger_Button'; if ($b) { Do-It $b; $shut = $true; Start-Sleep -Milliseconds 400; $hd = Any-Id $root 'Sidebar_Header_Playlists' } }
    try { $x = $hd.GetCurrentPattern($P.expand); if ($x.Current.ExpandCollapseState -ne 'Expanded') { $x.Expand(); Start-Sleep -Milliseconds 400 } } catch {}
    $script:am = @(Of-Type $hd 'ListItem' | Where-Object { $_.Current.AutomationId -ne 'Sidebar_AllPlaylists' -and $_.Current.Name } | ForEach-Object { @{ sec = 'Mine'; e = $_; name = (Clean $_.Current.Name 200) } }); if ($shut -and -not $script:am.Count) { Do-It (Any-Id $root 'Hamburger_Button'); Start-Sleep -Milliseconds 350 }; @{ lists = @($script:am | ForEach-Object { $_.name }); opened = $shut } }
  am_list = { param($r) $x = $script:am[[int]$r.i]; if (-not $x) { throw 'GONE' }; $root = Am-Root; $x.e.GetCurrentPattern($P.select).Select(); Start-Sleep -Milliseconds 300
    $script:amPlay = Until 7000 { if (-not (Any-Id $root 'SearchPageStatus')) { Am-PagePlay $root } }; @{ play = [bool]$script:amPlay } }
  # where the sound comes out: this PC, or a speaker on the network. Pressing its name uses that one alone.
  am_speaker = { param($r) $root = Am-Root; $name = [string]$r.name; $b = Until $(if ($r.wait) { [int]$r.wait } else { 300 }) { Any-Id $root 'AirPlayButton' }; if (-not $b) { return @{ none = 'button' } }
    $all = [System.Windows.Automation.PropertyCondition]::new($AE::ProcessIdProperty, $root.Current.ProcessId)
    $fly = { foreach ($w in $AE::RootElement.FindAll($TS::Children, $all)) { $x = Any-Id $w 'AirPlayFlyout'; if ($x) { return $x } } }
    $look = { $f = & $fly; if ($f) { $cur = $null; $o = @{}; foreach ($e in $f.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) { $k = $kinds[$e.Current.ControlType.Id]; if ($k -eq 'Button' -and $e.Current.Name) { $cur = $e.Current.Name; $o[$cur] = @{ e = $e; on = $false } } elseif ($k -eq 'CheckBox' -and $cur) { try { $o[$cur].on = ($e.GetCurrentPattern($P.toggle).Current.ToggleState -eq 'On') } catch {} } }; if ($o.Count) { $o } } }
    Do-It $b; $o = Until 2500 $look; if (-not $o) { return @{ none = 'list' } }
    if (-not $o[$name]) { $o2 = Until $(if ($r.wait) { 2500 } else { 200 }) { $q = & $look; if ($q -and $q[$name]) { $q } }; if ($o2) { $o = $o2 } }
    $was = @($o.Keys | Where-Object { $o[$_].on }); $res = @{ all = @($o.Keys); was = $was }
    if (-not $o[$name]) { $res.none = 'name' }
    elseif ($was.Count -eq 1 -and $was[0] -eq $name) { $res.ok = $true; $res.already = $true }
    else { Do-It $o[$name].e; $res.ok = [bool](Until 4500 { $q = & $look; $q -and $q[$name] -and $q[$name].on }); $res.pressed = $true }
    $f = & $fly; if ($f) { try { $f.GetCurrentPattern($P.invoke).Invoke() } catch { Do-It $b }; if (Until 500 { if (-not (& $fly)) { $true } }) {} else { Do-It $b } }
    $res }
  am_state = { $root = Am-Root; $b = Any-Id $root 'TransportControl_PlayPauseStop'; @{ notice = [bool](Am-Notice); button = $(if ($b) { [string]$b.Current.Name } else { '' }); enabled = $(if ($b) { $b.Current.IsEnabled } else { $false }) } }
  am_button = { param($r) $e = Am-Window; if (-not $e) { return @{ ok = $false } }; $b = Any-Id $e $(switch ([string]$r.how) { 'next' { 'TransportControl_SkipForward' } 'previous' { 'TransportControl_SkipBack' } default { 'TransportControl_PlayPauseStop' } })
    if (-not $b -or -not $b.Current.IsEnabled) { return @{ ok = $false } }; $on = $b.Current.Name -match '^(Pause|Stop)$'; if (($r.how -eq 'pause' -and -not $on) -or ($r.how -eq 'resume' -and $on)) { return @{ ok = ($r.how -eq 'resume') } }; Do-It $b; @{ ok = $true } }
  playing = { $all = @(); try { $all = @(Players) } catch { $script:mgr = $null; $all = @(Players) }; $x = The-Player $all; @{ now = $(if ($x) { @{ app = $x.app; title = $x.title; artist = $x.artist; album = $x.album; state = $x.state } } else { $null }); all = @($all | ForEach-Object { @{ app = $_.app; title = $_.title; artist = $_.artist; state = $_.state } }) } }
  player = { param($r) $x = The-Player @(Players); if (-not $x) { return @{ none = $true } }; $b = [bool]
    try { $ok = switch ([string]$r.how) { 'pause' { Await ($x.s.TryPauseAsync()) $b } 'resume' { Await ($x.s.TryPlayAsync()) $b } 'next' { Await ($x.s.TrySkipNextAsync()) $b } 'previous' { Await ($x.s.TrySkipPreviousAsync()) $b } default { throw 'WHAT' } } } catch { $script:mgr = $null; return @{ none = $true } }      # (a player that has just been closed)
    @{ ok = [bool]$ok; app = $x.app; state = $x.state } }
  screens = { @{ screens = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { @{ x = $_.Bounds.X; y = $_.Bounds.Y; w = $_.Bounds.Width; h = $_.Bounds.Height; primary = $_.Primary } }) } }
}

$out.WriteLine('{"id":0,"ok":true,"r":{"up":true}}')
while ($null -ne ($line = $in.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = 0
  try {
    $req = $line | ConvertFrom-Json; $id = [int]$req.n; $script:rid = $id
    $fn = $cmds[[string]$req.do]; if (-not $fn) { throw "no such thing as $($req.do)" }
    Trace "$($req.do) ..."; $res = & $fn $req; Trace "$($req.do) ran"
    if ($null -eq $res -and $req.do -eq 'sleep') { continue }
    $ans = @{ id = $id; ok = $true; r = $res }
  } catch { $ans = @{ id = $id; ok = $false; error = [string]$_.Exception.Message } }
  $out.WriteLine((ConvertTo-Json $ans -Compress -Depth 6)); Trace 'answered'
}
