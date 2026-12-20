<#
  NOESIS clipboard helper (Windows PowerShell 5.1, nothing to install).

  Watches the Windows clipboard and sends each new text, link or image to NOESIS:
  - skips anything an app marks as private (most password managers and banking apps do),
    apps on the exclude list, and anything that looks like a password, card number or API key;
  - reads the text in images with Windows' built-in OCR, on this PC;
  - shrinks images (max 1600 px, smaller of PNG/JPEG, 1 MB cap) and makes a thumbnail;
  - keeps items in a local queue when the internet is down;
  - checks the pause switch and exclude list on the Clipboard page every 30 seconds;
  - reads the text in images pasted on the website (from a phone or school PC) when this PC is on.

  It never writes clipboard contents to its log.

  Run:   powershell -NoProfile -ExecutionPolicy Bypass -STA -File noesis-clip.ps1
  Check: powershell -NoProfile -ExecutionPolicy Bypass -STA -File noesis-clip.ps1 -Test
  Install at logon: install.ps1 in this folder.
#>
param([switch]$Test, [switch]$SelfTest)

$ErrorActionPreference = 'Stop'
$Version = '1.0.0'
$AppDir = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'NOESIS' } else { Join-Path ([IO.Path]::GetTempPath()) 'NOESIS' }
$ConfigPath = if ($env:APPDATA) { Join-Path $env:APPDATA 'NOESIS\clipboard.json' } else { Join-Path $AppDir 'clipboard.json' }
$QueueDir = Join-Path $AppDir 'clip-queue'
$LogPath = Join-Path $AppDir 'clip.log'
$SettingsCache = Join-Path $AppDir 'clip-settings.json'
$MaxText = 50000
$MaxQueue = 300
if (-not (Test-Path $AppDir)) { New-Item -ItemType Directory -Path $AppDir -Force | Out-Null }

# ---------------------------------------------------------------- log (never contents)
function Write-Log([string]$msg) {
  try {
    if (-not (Test-Path $AppDir)) { New-Item -ItemType Directory -Path $AppDir -Force | Out-Null }
    if ((Test-Path $LogPath) -and (Get-Item $LogPath).Length -gt 1MB) { Move-Item $LogPath "$LogPath.old" -Force }
    Add-Content -Path $LogPath -Value ("{0}  {1}" -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $msg) -Encoding UTF8
  } catch { }
  if ($Test -or $SelfTest) { Write-Host $msg }
}

# ---------------------------------------------------------------- secrets (same rules as src/core/clipboard.ts)
function Test-Luhn([string]$d) {
  $sum = 0; $alt = $false
  for ($i = $d.Length - 1; $i -ge 0; $i--) {
    $n = [int][string]$d[$i]
    if ($alt) { $n *= 2; if ($n -gt 9) { $n -= 9 } }
    $sum += $n; $alt = -not $alt
  }
  return ($sum % 10) -eq 0
}
$KeyPatterns = @(
  '-----BEGIN [A-Z ]*PRIVATE KEY-----',
  '\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}',
  '\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}',
  '\bAKIA[0-9A-Z]{16}\b',
  '\bxox[baprs]-[A-Za-z0-9-]{10,}',
  '\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}',
  '\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}',
  '\bAIza[0-9A-Za-z_-]{35}\b',
  '\b\d{8,10}:[A-Za-z0-9_-]{35}\b',
  '(?i)\b(?:password|passwd|pwd|passcode|pin)\s*[:=]\s*\S{4,}'
)
function Test-PasswordShape([string]$text) {
  $t = $text.Trim()
  if ($t.Length -lt 8 -or $t.Length -gt 64 -or $t -match '\s') { return $false }
  if ($t -match '^(?i)(https?://|www\.)' -or $t -match '^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$' -or $t -match '[\\/]') { return $false }
  return ($t -cmatch '[a-z]') -and ($t -cmatch '[A-Z]') -and ($t -match '\d')
}
function Get-SecretReason([string]$text, [bool]$passwordShape = $true) {
  if ([string]::IsNullOrEmpty($text)) { return $null }
  foreach ($m in [regex]::Matches($text, '(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)')) {
    $d = $m.Value -replace '[ -]', ''
    if ($d.Length -ge 13 -and $d.Length -le 19 -and $d -notmatch '^(\d)\1+$' -and (Test-Luhn $d)) { return 'card number' }
  }
  foreach ($p in $KeyPatterns) { if ([regex]::IsMatch($text, $p)) { return 'key or password' } }
  if ($passwordShape -and (Test-PasswordShape $text)) { return 'password' }
  return $null
}
function Get-Sha256([byte[]]$bytes) {
  $h = [Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($h.ComputeHash($bytes)) -replace '-', '').ToLower() } finally { $h.Dispose() }
}

if ($SelfTest) {
  # runs anywhere (also on Linux pwsh): the secret rules must agree with the website's
  $cases = @(
    @('4111 1111 1111 1111', 'card number'), @('4111-1111-1111-1112', $null), @('my card is 5500005555555559 ok', 'card number'),
    @('Hunter2025!', 'password'), @('correct horse battery staple', $null), @('useState()', $null), @('the essay on fiscal drag', $null),
    @('07700 900123', $null), @('sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345', 'key or password'), @('password: blue42cat', 'key or password'),
    @('https://example.com/Page2024', $null), @('Order ID 1234567890123', $null), @('2026-12-20', $null)
  )
  $bad = 0
  foreach ($c in $cases) { $got = Get-SecretReason $c[0]; if ($got -ne $c[1]) { $bad++; Write-Host "FAIL '$($c[0])' got '$got' want '$($c[1])'" } }
  if ($bad) { Write-Host "$bad secret rule(s) failed"; exit 1 } else { Write-Host "secret rules: all $($cases.Count) cases ok"; exit 0 }
}

# ---------------------------------------------------------------- Windows bits
$Win32 = @'
using System;
using System.Runtime.InteropServices;
public static class NoesisClip {
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] public static extern IntPtr GetClipboardOwner();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern uint RegisterClipboardFormat(string name);
  [DllImport("user32.dll")] public static extern bool IsClipboardFormatAvailable(uint format);
}
'@
function Initialize-Windows {
  if (-not ('NoesisClip' -as [type])) { Add-Type -TypeDefinition $Win32 -Language CSharp }
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $script:FmtExclude = [NoesisClip]::RegisterClipboardFormat('ExcludeClipboardContentFromMonitorProcessing')
  $script:FmtIgnore = [NoesisClip]::RegisterClipboardFormat('Clipboard Viewer Ignore')
  $script:FmtHistory = [NoesisClip]::RegisterClipboardFormat('CanIncludeInClipboardHistory')
}

$script:Ocr = $null
function Initialize-Ocr {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType = WindowsRuntime]
    $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
    $script:AsTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $script:Ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $script:Ocr) { $script:Ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-GB')) }
    if (-not $script:Ocr) { Write-Log 'OCR: no OCR language installed (Settings > Time & language > Language: add English)' }
  } catch { $script:Ocr = $null; Write-Log "OCR unavailable: $($_.Exception.Message)" }
}
function Wait-WinRt($op, [Type]$type) {
  $task = $script:AsTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(20000)) { throw 'OCR timed out' }
  return $task.Result
}

# ---------------------------------------------------------------- images
function New-ScaledBitmap([System.Drawing.Image]$img, [double]$scale) {
  $w = [Math]::Max(1, [int][Math]::Round($img.Width * $scale)); $h = [Math]::Max(1, [int][Math]::Round($img.Height * $scale))
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::White)
    $g.DrawImage($img, 0, 0, $w, $h)
  } finally { $g.Dispose() }
  return $bmp
}
function ConvertTo-Bytes([System.Drawing.Image]$bmp, [string]$fmt, [long]$quality = 82) {
  $ms = New-Object IO.MemoryStream
  try {
    if ($fmt -eq 'png') { $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png) }
    else {
      $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
      $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
      $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), $quality
      $bmp.Save($ms, $codec, $ep)
    }
    return , $ms.ToArray()
  } finally { $ms.Dispose() }
}
function Get-ImageText([System.Drawing.Image]$img) {
  if (-not $script:Ocr) { return $null }
  # Windows OCR misses small text: enlarge small images, and stay under its size limit
  $longest = [Math]::Max($img.Width, $img.Height)
  $limit = [Math]::Min(4000, [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension)
  $scale = if ($longest -lt 1000) { [Math]::Min(2.0, $limit / $longest) } elseif ($longest -gt $limit) { $limit / $longest } else { 1.0 }
  $bmp = New-ScaledBitmap $img $scale
  try { $png = ConvertTo-Bytes $bmp 'png' } finally { $bmp.Dispose() }
  $ms = New-Object IO.MemoryStream (, $png)
  try {
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)
    $dec = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $sb = Wait-WinRt ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Wait-WinRt ($script:Ocr.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
    $sb.Dispose()
    return (($res.Lines | ForEach-Object { $_.Text }) -join "`n").Trim()
  } finally { $ms.Dispose() }
}
function ConvertTo-ClipImage([System.Drawing.Image]$img) {
  # smaller of PNG and JPEG at max 1600 px; shrink until under 1 MB
  $max = 1600; $best = $null; $mime = $null
  for ($i = 0; $i -lt 5; $i++) {
    $scale = [Math]::Min(1.0, $max / [Math]::Max($img.Width, $img.Height))
    $bmp = New-ScaledBitmap $img $scale
    try {
      $png = ConvertTo-Bytes $bmp 'png'
      $jpg = ConvertTo-Bytes $bmp 'jpg' $(if ($i) { 72 } else { 82 })
      if ($png.Length -le $jpg.Length) { $best = $png; $mime = 'image/png' } else { $best = $jpg; $mime = 'image/jpeg' }
      $w = $bmp.Width; $h = $bmp.Height
    } finally { $bmp.Dispose() }
    if ($best.Length -le 1000000) { break }
    $max = [int]($max * 0.8)
  }
  $tb = New-ScaledBitmap $img ([Math]::Min(1.0, 360 / [Math]::Max($img.Width, $img.Height)))
  try { $thumb = ConvertTo-Bytes $tb 'jpg' 72 } finally { $tb.Dispose() }
  return @{ bytes = $best; mime = $mime; width = $w; height = $h; thumb = $thumb }
}

# ---------------------------------------------------------------- config and talking to NOESIS
function Read-Config {
  if (-not (Test-Path $ConfigPath)) { throw "No config at $ConfigPath. Run install.ps1 first." }
  $c = Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not $c.url -or -not $c.token) { throw "Config at $ConfigPath needs url and token." }
  $script:Url = ([string]$c.url).TrimEnd('/')
  $script:Token = [string]$c.token
}
$script:Settings = [pscustomobject]@{ paused = $false; exclude_apps = @(); retention_days = 30 }
if (Test-Path $SettingsCache) { try { $script:Settings = Get-Content $SettingsCache -Raw | ConvertFrom-Json } catch { } }

function Invoke-Noesis([string]$method, $body) {
  $req = @{ Uri = "$script:Url/api/clipboard/agent"; Method = $method; Headers = @{ Authorization = "Bearer $script:Token" }; TimeoutSec = 30; UseBasicParsing = $true }
  if ($null -ne $body) {
    $req.ContentType = 'application/json; charset=utf-8'
    $req.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress -Depth 5))
  }
  return Invoke-RestMethod @req
}
function Get-HttpStatus($err) { try { return [int]$err.Exception.Response.StatusCode } catch { return 0 } }

function Save-ToQueue($item) {
  if (-not (Test-Path $QueueDir)) { New-Item -ItemType Directory -Path $QueueDir -Force | Out-Null }
  $old = @(Get-ChildItem $QueueDir -Filter *.json | Sort-Object Name)
  if ($old.Count -ge $MaxQueue) { $old | Select-Object -First ($old.Count - $MaxQueue + 1) | Remove-Item -Force }
  $item | ConvertTo-Json -Compress -Depth 5 | Set-Content -Path (Join-Path $QueueDir ("{0}.json" -f [DateTime]::UtcNow.Ticks)) -Encoding UTF8
}
function Send-Item($item) {
  try {
    $r = Invoke-Noesis 'POST' $item
    if ($r.ok) { Write-Log ("sent {0}{1}" -f $(if ($item.image) { 'image' } else { 'text' }), $(if ($r.bumped) { ' (already there: moved to top)' } else { '' })) }
    else { Write-Log "not saved: $($r.skipped)$($r.error)" }
    return $true
  } catch {
    $code = Get-HttpStatus $_
    if ($code -eq 401) { Write-Log 'NOESIS refused the token (401). Check CLIPBOARD_TOKEN in Vercel matches clipboard.json.'; return $false }
    if ($code -ge 400 -and $code -lt 500) { Write-Log "NOESIS rejected an item ($code)"; return $true }
    Write-Log "offline or NOESIS error ($code): queued"
    Save-ToQueue $item
    return $false
  }
}
function Send-Queue {
  if (-not (Test-Path $QueueDir)) { return }
  foreach ($f in (Get-ChildItem $QueueDir -Filter *.json | Sort-Object Name)) {
    try { $item = Get-Content $f.FullName -Raw -Encoding UTF8 | ConvertFrom-Json } catch { Remove-Item $f.FullName -Force; continue }
    try { $null = Invoke-Noesis 'POST' $item }
    catch {
      $code = Get-HttpStatus $_
      if ($code -ge 500 -or $code -eq 0 -or $code -eq 401) { Write-Log "queue: still can't send ($code): $($_.Exception.Message)"; return }
    }
    Remove-Item $f.FullName -Force
    Write-Log 'sent a queued item'
  }
}
function Sync-Settings {
  try {
    $r = Invoke-Noesis 'GET' $null
    $script:Settings = [pscustomobject]@{ paused = [bool]$r.paused; exclude_apps = @($r.exclude_apps | ForEach-Object { ([string]$_).ToLower() }); retention_days = $r.retention_days }
    $script:Settings | ConvertTo-Json -Compress | Set-Content $SettingsCache -Encoding UTF8
    return $r
  } catch {
    if ((Get-HttpStatus $_) -eq 401) { Write-Log 'NOESIS refused the token (401).' }
    return $null
  }
}
function Read-PendingImages($r) {
  # images pasted on the website from somewhere else: read their text here
  if (-not $r -or -not $script:Ocr) { return }
  foreach ($p in @($r.pending)) {
    if (-not $p.id) { continue }
    try {
      $bytes = (Invoke-WebRequest -Uri $p.url -UseBasicParsing -TimeoutSec 30).Content
      $ms = New-Object IO.MemoryStream (, [byte[]]$bytes)
      try { $img = [System.Drawing.Image]::FromStream($ms); try { $text = Get-ImageText $img } finally { $img.Dispose() } } finally { $ms.Dispose() }
      $null = Invoke-Noesis 'POST' @{ op = 'ocr'; id = $p.id; text = $text; status = 'done' }
      Write-Log 'read the text of a pasted image'
    } catch {
      Write-Log "couldn't read a pasted image: $($_.Exception.Message)"
      try { $null = Invoke-Noesis 'POST' @{ op = 'ocr'; id = $p.id; text = $null; status = 'failed' } } catch { }
    }
  }
}

# ---------------------------------------------------------------- reading the clipboard
function Get-ProcessNameOf([IntPtr]$hwnd) {
  if ($hwnd -eq [IntPtr]::Zero) { return $null }
  $procId = [uint32]0
  $null = [NoesisClip]::GetWindowThreadProcessId($hwnd, [ref]$procId)
  if (-not $procId) { return $null }
  try { return (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { return $null }
}
function Get-SourceApp {
  $n = Get-ProcessNameOf ([NoesisClip]::GetClipboardOwner())
  if (-not $n) { $n = Get-ProcessNameOf ([NoesisClip]::GetForegroundWindow()) }
  return $n
}
function Test-PrivateClip {
  if ([NoesisClip]::IsClipboardFormatAvailable($script:FmtExclude) -or [NoesisClip]::IsClipboardFormatAvailable($script:FmtIgnore)) { return $true }
  if ([NoesisClip]::IsClipboardFormatAvailable($script:FmtHistory)) {
    try {
      $s = [System.Windows.Forms.Clipboard]::GetData('CanIncludeInClipboardHistory')
      if ($s -is [IO.Stream]) { $b = New-Object byte[] 4; $null = $s.Read($b, 0, 4); if ([BitConverter]::ToInt32($b, 0) -eq 0) { return $true } }
    } catch { }
  }
  return $false
}
function Read-Clipboard {
  for ($i = 0; $i -lt 5; $i++) {
    try {
      if ([System.Windows.Forms.Clipboard]::ContainsText()) { return @{ text = [System.Windows.Forms.Clipboard]::GetText() } }
      if ([System.Windows.Forms.Clipboard]::ContainsImage()) { return @{ image = [System.Windows.Forms.Clipboard]::GetImage() } }
      return @{}   # files, rich-only formats: not captured
    } catch { Start-Sleep -Milliseconds 120 }   # another app has the clipboard open
  }
  return @{}
}

$script:LastHash = $null
function Invoke-Capture {
  if ($script:Settings.paused) { return }
  if (Test-PrivateClip) { Write-Log 'skipped: marked private by the app'; return }
  $app = Get-SourceApp
  if ($app -and (@($script:Settings.exclude_apps) -contains $app.ToLower())) { Write-Log "skipped: $app is excluded"; return }
  $c = Read-Clipboard
  $when = [DateTime]::UtcNow.ToString('o')
  if ($c.text) {
    $text = [string]$c.text
    if ($text.Length -gt $MaxText) { $text = $text.Substring(0, $MaxText) }
    if (-not $text.Trim()) { return }
    if (Get-SecretReason $text) { Write-Log 'skipped: looks like a password, card number or key'; return }
    $hash = Get-Sha256 ([Text.Encoding]::UTF8.GetBytes("t:" + $text.Trim()))
    if ($hash -eq $script:LastHash) { return }
    $script:LastHash = $hash
    $null = Send-Item @{ op = 'add'; kind = 'text'; text = $text; source_app = $app; copied_at = $when }
  } elseif ($c.image) {
    $img = $c.image
    try {
      $out = ConvertTo-ClipImage $img
      $hash = Get-Sha256 $out.bytes
      if ($hash -eq $script:LastHash) { return }
      $script:LastHash = $hash
      $ocr = $null; $status = 'failed'
      if ($script:Ocr) { try { $ocr = Get-ImageText $img; $status = 'done' } catch { Write-Log "OCR failed: $($_.Exception.Message)" } }
      if ($ocr -and (Get-SecretReason $ocr $false)) { Write-Log 'skipped image: its text looks like a card number or key'; return }
      $item = @{ op = 'add'; kind = 'image'; image = [Convert]::ToBase64String($out.bytes); thumb = [Convert]::ToBase64String($out.thumb); mime = $out.mime; width = $out.width; height = $out.height; source_app = $app; copied_at = $when; ocr_status = $status }
      if ($status -eq 'done') { $item.ocr_text = $ocr }
      $null = Send-Item $item
    } finally { $img.Dispose() }
  }
}

# ---------------------------------------------------------------- -Test: check everything once, end to end
if ($Test) {
  Write-Host "NOESIS clipboard helper ${Version}: checking..."
  Initialize-Windows; Initialize-Ocr; Read-Config
  Write-Host "config: $ConfigPath -> $script:Url"
  $r = Sync-Settings
  if (-not $r) { Write-Host 'FAIL: could not reach NOESIS with this token. Is CLIPBOARD_TOKEN set in Vercel (and redeployed)?'; exit 1 }
  Write-Host ("NOESIS: ok (capture {0}, {1} excluded apps, keep {2} days)" -f $(if ($r.paused) { 'PAUSED' } else { 'on' }), @($r.exclude_apps).Count, $r.retention_days)
  if ($script:Ocr) {
    $bmp = New-Object System.Drawing.Bitmap 900, 140
    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::White)
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
    $g.DrawString('NOESIS clipboard test 42', (New-Object System.Drawing.Font 'Segoe UI', 36), [System.Drawing.Brushes]::Black, 20, 30); $g.Dispose()
    $sw = [Diagnostics.Stopwatch]::StartNew(); $t = Get-ImageText $bmp; $sw.Stop()
    Write-Host ("OCR: read '{0}' in {1} ms {2}" -f $t, $sw.ElapsedMilliseconds, $(if ($t -match 'clipboard test 42') { '(ok)' } else { '(CHECK)' }))
    $out = ConvertTo-ClipImage $bmp
    $sent = Send-Item @{ op = 'add'; kind = 'image'; image = [Convert]::ToBase64String($out.bytes); thumb = [Convert]::ToBase64String($out.thumb); mime = $out.mime; width = $out.width; height = $out.height; source_app = 'noesis-clip test'; copied_at = [DateTime]::UtcNow.ToString('o'); ocr_status = 'done'; ocr_text = $t }
    $bmp.Dispose()
    Write-Host ("image upload: {0}" -f $(if ($sent) { 'ok' } else { 'FAILED' }))
  } else { Write-Host 'OCR: not available on this PC (images will be saved without text)' }
  $sent = Send-Item @{ op = 'add'; kind = 'text'; text = "NOESIS clipboard helper test $(Get-Date -Format 'HH:mm:ss')"; source_app = 'noesis-clip test'; copied_at = [DateTime]::UtcNow.ToString('o') }
  Write-Host ("text upload: {0}" -f $(if ($sent) { 'ok' } else { 'FAILED' }))
  Write-Host ("source app now: {0}; private-marked clipboard: {1}" -f (Get-SourceApp), (Test-PrivateClip))
  Write-Host 'Done. Open the Clipboard page: two test items should be at the top (delete them when you like).'
  exit 0
}

# ---------------------------------------------------------------- main loop
$mutex = New-Object Threading.Mutex($false, 'Local\NOESIS-Clipboard-Helper')
if (-not $mutex.WaitOne(0)) { exit 0 }   # already running
try {
  Initialize-Windows; Initialize-Ocr; Read-Config
  Write-Log "started $Version (OCR $(if ($script:Ocr) { 'on' } else { 'off' }))"
  $seq = [NoesisClip]::GetClipboardSequenceNumber()   # ignore whatever is on the clipboard at start
  $nextSync = [DateTime]::MinValue
  while ($true) {
    if ([DateTime]::UtcNow -ge $nextSync) {
      $nextSync = [DateTime]::UtcNow.AddSeconds(30)
      $r = Sync-Settings
      if ($r) { Send-Queue; Read-PendingImages $r }
    }
    $now = [NoesisClip]::GetClipboardSequenceNumber()
    if ($now -ne $seq) {
      Start-Sleep -Milliseconds 150   # let the app finish writing every format
      try { Invoke-Capture } catch { Write-Log "capture failed: $($_.Exception.Message)" }
      $seq = [NoesisClip]::GetClipboardSequenceNumber()
    }
    Start-Sleep -Milliseconds 400
  }
} finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
