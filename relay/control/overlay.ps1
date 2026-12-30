# What Reg sees while Apollo works in Windows: a soft glow round the screens, a small "Apollo is in control" label with a Stop
# button, and Apollo's own pointer. It also notices when he takes his mouse back or presses Esc.
# Takes one JSON line at a time: {"do":"show","text":"...","mouse":true} {"do":"point","x":1,"y":2,"hit":true} {"do":"mine","ms":400} {"do":"hide"}
$ErrorActionPreference = 'Stop'
$utf = New-Object System.Text.UTF8Encoding $false
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf); $out.AutoFlush = $true
$ab = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object Reflection.AssemblyName('ApolloOverlay')), [Reflection.Emit.AssemblyBuilderAccess]::Run)
$tb = $ab.DefineDynamicModule('ApolloOverlay').DefineType('O', 'Public, Class')
function Def($name, $ret, [Type[]]$ptypes) { $m = $tb.DefinePInvokeMethod($name, 'user32.dll', [Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [Reflection.CallingConventions]::Standard, $ret, $ptypes, [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode); $m.SetImplementationFlags([Reflection.MethodImplAttributes]::PreserveSig) }
Def 'SetProcessDpiAwarenessContext' ([bool]) @([IntPtr])
Def 'GetWindowLongW' ([int]) @([IntPtr], [int])
Def 'SetWindowLongW' ([int]) @([IntPtr], [int], [int])
Def 'SetWindowPos' ([bool]) @([IntPtr], [IntPtr], [int], [int], [int], [int], [uint32])
Def 'SetWindowDisplayAffinity' ([bool]) @([IntPtr], [uint32])
Def 'RegisterHotKey' ([bool]) @([IntPtr], [int], [uint32], [uint32])
Def 'UnregisterHotKey' ([bool]) @([IntPtr], [int])
$API = $tb.CreateType()
try { [void]$API::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch {}
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, System.Drawing

function New-Win($xaml, [bool]$through) {
  $w = [Windows.Markup.XamlReader]::Parse('<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowInTaskbar="False" ShowActivated="False" ResizeMode="NoResize" Focusable="False" Title="Apollo is in control" Left="-9000" Top="-9000" Width="10" Height="10">' + $xaml + '</Window>')
  $w.Show(); $h = (New-Object System.Windows.Interop.WindowInteropHelper $w).Handle
  $ex = $API::GetWindowLongW($h, -20) -bor 0x08000000 -bor 0x80; if ($through) { $ex = $ex -bor 0x20 }        # never takes the keyboard, not in Alt+Tab, clicks go through
  [void]$API::SetWindowLongW($h, -20, $ex); if ($env:APOLLO_SEEN -ne '1') { try { [void]$API::SetWindowDisplayAffinity($h, 0x11) } catch {} }       # not in screenshots, so Apollo never sees itself (1 = seen, for tests)
  $w.Hide(); [pscustomobject]@{ w = $w; h = $h }
}
function Put($win, $x, $y, $w, $h) { [void]$API::SetWindowPos($win.h, [IntPtr](-1), [int]$x, [int]$y, [int]$w, [int]$h, 0x10) }
$glow = 26
$edge = { param($from, $to) '<Border Opacity="0.9"><Border.Background><LinearGradientBrush StartPoint="' + $from + '" EndPoint="' + $to + '"><GradientStop Color="#E05CE1E6" Offset="0"/><GradientStop Color="#905CE1E6" Offset="0.10"/><GradientStop Color="#45FF5FA2" Offset="0.45"/><GradientStop Color="#00FF5FA2" Offset="1"/></LinearGradientBrush></Border.Background></Border>' }
$edges = New-Object System.Collections.ArrayList
$label = New-Win '<Border x:Name="pill" CornerRadius="17" Background="#F007080C" BorderBrush="#FF2A3148" BorderThickness="1" Padding="14,0,6,0" Height="34"><StackPanel Orientation="Horizontal"><Ellipse x:Name="dot" Width="9" Height="9" Margin="0,0,9,0" VerticalAlignment="Center"><Ellipse.Fill><LinearGradientBrush><GradientStop Color="#5CE1E6" Offset="0"/><GradientStop Color="#FF5FA2" Offset="1"/></LinearGradientBrush></Ellipse.Fill></Ellipse><TextBlock x:Name="words" Foreground="#EEF0F6" FontFamily="Segoe UI" FontWeight="SemiBold" FontSize="13" VerticalAlignment="Center" Text="Apollo is in control"/><Border x:Name="stop" Margin="12,0,0,0" CornerRadius="12" Background="#FF5FA2" Padding="11,3" VerticalAlignment="Center" Cursor="Hand"><TextBlock Foreground="Black" FontFamily="Segoe UI" FontWeight="SemiBold" FontSize="12" Text="Stop"/></Border></StackPanel></Border>' $false
$words = $label.w.FindName('words'); $pill = $label.w.FindName('pill'); $dot = $label.w.FindName('dot'); $stopB = $label.w.FindName('stop')
$ptr = New-Win '<Canvas><Ellipse x:Name="ring" Width="34" Height="34" Canvas.Left="4" Canvas.Top="4" Stroke="#5CE1E6" StrokeThickness="2.5" Opacity="0"/><Path Canvas.Left="20" Canvas.Top="20" Data="M1,1 L1,23 L7,17 L11,27 L15,25 L11,15 L19,15 Z" Stroke="White" StrokeThickness="1.6"><Path.Fill><LinearGradientBrush StartPoint="0,0" EndPoint="1,1"><GradientStop Color="#5CE1E6" Offset="0"/><GradientStop Color="#FF5FA2" Offset="1"/></LinearGradientBrush></Path.Fill></Path></Canvas>' $true
$ring = $ptr.w.FindName('ring')
$S = @{ on = $false; mouse = $false; esc = $false; at = $null; from = $null; to = $null; t0 = 0; mine = 0; last = $null; far = 0; since = 0; hit = 0; screens = '' }
$clock = [Diagnostics.Stopwatch]::StartNew()
function Say($e) { $out.WriteLine('{"event":"' + $e + '"}') }
$stopB.Add_MouseLeftButtonDown({ Say 'button' })
$hook = [System.Windows.Interop.HwndSourceHook] { param($hwnd, $msg, $wp, $lp, [ref]$handled) if ($msg -eq 0x312) { Say 'esc'; $handled.Value = $true }; [IntPtr]::Zero }
[System.Windows.Interop.HwndSource]::FromHwnd($label.h).AddHook($hook)
function Esc([bool]$on) { if ($on -and -not $S.esc) { $S.esc = $API::RegisterHotKey($label.h, 7, 0, 0x1b) } elseif (-not $on -and $S.esc) { [void]$API::UnregisterHotKey($label.h, 7); $S.esc = $false } }
function Lay-Out {
  $all = [System.Windows.Forms.Screen]::AllScreens; $key = ($all | ForEach-Object { "$($_.Bounds)" }) -join '|'
  if ($key -ne $S.screens) { foreach ($e in $edges) { $e.w.Close() }; $edges.Clear(); foreach ($sc in $all) { foreach ($d in @('0,0', '0,1'), @('0,1', '0,0'), @('0,0', '1,0'), @('1,0', '0,0')) { [void]$edges.Add((New-Win (& $edge $d[0] $d[1]) $true)) } }; $S.screens = $key }
  $i = 0
  foreach ($sc in $all) { $b = $sc.Bounds; $r = @($b.X, $b.Y, $b.Width, $glow), @($b.X, ($b.Bottom - $glow), $b.Width, $glow), @($b.X, $b.Y, $glow, $b.Height), @(($b.Right - $glow), $b.Y, $glow, $b.Height); foreach ($q in $r) { $edges[$i].w.Show(); Put $edges[$i] $q[0] $q[1] $q[2] $q[3]; $i++ } }
}
function Place-Label { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; foreach ($v in $words, $words.Parent, $pill) { $v.InvalidateMeasure() }; $pill.Measure([System.Windows.Size]::new(2000, 200)); $k = [System.Windows.PresentationSource]::FromVisual($pill).CompositionTarget.TransformToDevice.M11; $w = [int]($pill.DesiredSize.Width * $k) + 4; $h = [int](34 * $k) + 2; Put $label ($b.X + ($b.Width - $w) / 2) ($b.Y + 10) $w $h }
function Do-It($r) {
  switch ([string]$r.do) {
    'show' { if ($r.text) { $words.Text = [string]$r.text }; $S.mouse = [bool]$r.mouse; if (-not $S.on) { $S.on = $true; $S.last = $null; Lay-Out; $label.w.Show() }; Place-Label; Esc ([bool]$r.esc) }
    'hide' { $S.on = $false; Esc $false; foreach ($e in $edges) { $e.w.Hide() }; $label.w.Hide(); $ptr.w.Hide(); $S.at = $null }
    'point' { $p = @([double]$r.x, [double]$r.y); if (-not $S.at) { $c = [System.Windows.Forms.Cursor]::Position; $S.at = @([double]$c.X, [double]$c.Y); $ptr.w.Show() }; $S.from = $S.at; $S.to = $p; $S.t0 = $clock.ElapsedMilliseconds; if ($r.hit) { $S.hit = $S.t0 + 150 } }
    'mine' { $S.mine = $clock.ElapsedMilliseconds + [int]$r.ms; $S.last = $null }
    'esc' { Esc ([bool]$r.on) }
    'ping' { $out.WriteLine('{"event":"pong"}') }
  }
}
# lines come in on another thread, so the glow never waits for them
$q = [System.Collections.Concurrent.ConcurrentQueue[string]]::new()
$rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $rs.SessionStateProxy.SetVariable('q', $q)
$reader = [powershell]::Create(); $reader.Runspace = $rs
[void]$reader.AddScript({ $u = New-Object System.Text.UTF8Encoding $false; $r = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $u); while ($null -ne ($l = $r.ReadLine())) { $q.Enqueue($l) }; $q.Enqueue('{"do":"quit"}') }).BeginInvoke()
$app = [System.Windows.Threading.Dispatcher]::CurrentDispatcher
$tick = New-Object System.Windows.Threading.DispatcherTimer ([System.Windows.Threading.DispatcherPriority]::Render); $tick.Interval = [TimeSpan]::FromMilliseconds(15)
$tick.Add_Tick({
  try {
    $l = $null; while ($q.TryDequeue([ref]$l)) { $r = $l | ConvertFrom-Json; if ($r.do -eq 'quit') { $app.InvokeShutdown(); return }; Do-It $r }
    if (-not $S.on) { if ($tick.Interval.TotalMilliseconds -lt 40) { $tick.Interval = [TimeSpan]::FromMilliseconds(45) }; return }
    if ($tick.Interval.TotalMilliseconds -gt 20) { $tick.Interval = [TimeSpan]::FromMilliseconds(15) }
    $now = $clock.ElapsedMilliseconds
    $soft = 0.62 + 0.38 * (0.5 + 0.5 * [Math]::Sin($now / 390.0)); foreach ($e in $edges) { $e.w.Content.Opacity = $soft }; $dot.Opacity = 0.35 + 0.65 * (0.5 + 0.5 * [Math]::Sin($now / 200.0))
    if ($S.to) { $k = [Math]::Min(1, ($now - $S.t0) / 150.0); $k = 1 - [Math]::Pow(1 - $k, 3); $S.at = @(($S.from[0] + ($S.to[0] - $S.from[0]) * $k), ($S.from[1] + ($S.to[1] - $S.from[1]) * $k)); Put $ptr ($S.at[0] - 21) ($S.at[1] - 21) 64 64; if ($k -ge 1) { $S.to = $null } }
    if ($S.hit) { $d = $now - $S.hit; if ($d -ge 0 -and $d -lt 380) { $ring.Opacity = 1 - $d / 380.0; $z = 0.3 + $d / 380.0; $ring.RenderTransform = [System.Windows.Media.ScaleTransform]::new($z, $z, 17, 17) } elseif ($d -ge 380) { $ring.Opacity = 0; $S.hit = 0 } }
    # his own hand on the mouse: a real push, not a nudge of the desk
    if ($S.mouse) {
      $c = [System.Windows.Forms.Cursor]::Position
      if ($now -lt $S.mine -or -not $S.last) { $S.last = $c; $S.far = 0; $S.since = $now }
      else { $S.far += [Math]::Abs($c.X - $S.last.X) + [Math]::Abs($c.Y - $S.last.Y); $S.last = $c; if ($S.far -gt 140) { Say 'mouse'; $S.far = 0; $S.mouse = $false } elseif ($now - $S.since -gt 450) { $S.far = 0; $S.since = $now } }
    }
  } catch { $out.WriteLine((ConvertTo-Json @{ event = 'oops'; error = [string]$_.Exception.Message } -Compress)) }
})
$tick.Start(); $out.WriteLine('{"event":"ready"}')
[System.Windows.Threading.Dispatcher]::Run()
