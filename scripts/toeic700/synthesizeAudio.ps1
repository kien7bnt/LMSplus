param(
  [Parameter(Mandatory = $true)]
  [string]$ManifestPath,
  [int]$Workers = 1,
  [int]$SpeechRate = 0,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$absManifest = if ([System.IO.Path]::IsPathRooted($ManifestPath)) {
  [System.IO.Path]::GetFullPath($ManifestPath)
} else {
  [System.IO.Path]::GetFullPath((Join-Path (Get-Location).Path $ManifestPath))
}
if (-not (Test-Path -LiteralPath $absManifest)) {
  throw "Audio manifest not found: $ManifestPath ($absManifest)"
}

$rawJson = Get-Content -LiteralPath $absManifest -Raw -Encoding UTF8
$jobs = $rawJson | ConvertFrom-Json
if ($null -eq $jobs) { $jobs = @() }
if ($jobs -isnot [System.Array]) { $jobs = @($jobs) }

function Test-ValidWav([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $false }
  $item = Get-Item -LiteralPath $Path
  if ($item.Length -lt 1024) { return $false }
  $fs = [System.IO.File]::OpenRead($Path)
  try {
    $buf = New-Object byte[] 12
    $read = $fs.Read($buf, 0, 12)
    if ($read -lt 12) { return $false }
    $riff = [System.Text.Encoding]::ASCII.GetString($buf, 0, 4)
    $wave = [System.Text.Encoding]::ASCII.GetString($buf, 8, 4)
    return ($riff -eq 'RIFF' -and $wave -eq 'WAVE')
  } finally {
    $fs.Dispose()
  }
}

$baseDir = (Get-Location).Path
$pending = New-Object System.Collections.Generic.List[object]
foreach ($job in $jobs) {
  $outAbs = if ([System.IO.Path]::IsPathRooted($job.outPath)) {
    $job.outPath
  } else {
    [System.IO.Path]::GetFullPath((Join-Path $baseDir $job.outPath))
  }
  $dir = Split-Path -Parent $outAbs
  if ($dir -and -not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  if (-not $Force -and (Test-ValidWav $outAbs)) {
    continue
  }
  $pending.Add([PSCustomObject]@{
    id = $job.id
    outPath = $outAbs
    segments = $job.segments
  })
}

Write-Host ("[synthesizeAudio] Total: {0}, Pending: {1}, Single-Instance SAPI" -f $jobs.Count, $pending.Count)
if ($pending.Count -eq 0) {
  exit 0
}

Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $installed = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name })
  $femaleVoice = if ($installed -contains 'Microsoft Zira Desktop') { 'Microsoft Zira Desktop' } else { ($installed | Select-Object -First 1) }
  $maleVoice = if ($installed -contains 'Microsoft David Desktop') { 'Microsoft David Desktop' } elseif ($installed.Count -gt 1) { $installed[1] } else { $femaleVoice }

  $fmt = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
    16000,
    [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono
  )

  $done = 0
  foreach ($job in $pending) {
    $tmpPath = "$($job.outPath).tmp"
    $synth.SetOutputToWaveFile($tmpPath, $fmt)

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.Append('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">')
    if ($SpeechRate -ne 0) {
      $sign = if ($SpeechRate -gt 0) { '+' } else { '' }
      [void]$sb.Append(('<prosody rate="{0}{1}%">' -f $sign, ($SpeechRate * 8)))
    }

    $segments = @($job.segments)
    $count = $segments.Count
    $idx = 0
    foreach ($seg in $segments) {
      $v = if ($seg.voice -eq 'male') { $maleVoice } else { $femaleVoice }
      $escaped = [System.Security.SecurityElement]::Escape([string]$seg.text)
      [void]$sb.Append(('<voice name="{0}">{1}</voice>' -f $v, $escaped))
      $pause = if ($seg.pauseMs) { [int]$seg.pauseMs } else { 420 }
      if ($pause -gt 0 -and $idx -lt ($count - 1)) {
        [void]$sb.Append(('<break time="{0}ms"/>' -f $pause))
      }
      $idx++
    }

    if ($SpeechRate -ne 0) {
      [void]$sb.Append('</prosody>')
    }
    [void]$sb.Append('</speak>')

    $synth.SpeakSsml($sb.ToString())
    $synth.SetOutputToNull()

    if (Test-Path -LiteralPath $job.outPath) {
      Remove-Item -LiteralPath $job.outPath -Force
    }
    Move-Item -LiteralPath $tmpPath -Destination $job.outPath -Force
    $done++
    if ($done % 25 -eq 0 -or $done -eq $pending.Count) {
      Write-Host ("[synthesizeAudio] Completed {0}/{1}" -f $done, $pending.Count)
    }
  }
} finally {
  try { $synth.SetOutputToNull() } catch {}
  $synth.Dispose()
}

Write-Host "[synthesizeAudio] All audio files generated successfully."
