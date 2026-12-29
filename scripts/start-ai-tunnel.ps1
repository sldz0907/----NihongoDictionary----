$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$aiDir = Join-Path $root 'backend\ai'
$aiPython = Join-Path $aiDir '.venv\Scripts\python.exe'
$envFile = Join-Path $aiDir '.env.local'

if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#')) { return }
    $idx = $line.IndexOf('=')
    if ($idx -gt 0) {
      $key = $line.Substring(0, $idx).Trim()
      $val = $line.Substring($idx + 1).Trim()
      [System.Environment]::SetEnvironmentVariable($key, $val, 'Process')
    }
  }
  Write-Host '[kotoba-ai] Loaded backend/ai/.env.local'
}

$cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
$cloudflared = if ($cfCmd) { $cfCmd.Source } else { 'D:\Kotoba-local\tools\cloudflared.exe' }
if (-not (Test-Path $cloudflared)) {
  throw 'cloudflared not found. Download cloudflared-windows-amd64.exe from https://github.com/cloudflare/cloudflared/releases/latest into D:\Kotoba-local\tools\cloudflared.exe'
}

$aiProc = $null
$cfProc = $null
$cfLog = Join-Path ([System.IO.Path]::GetTempPath()) 'kotoba-cloudflared.log'
if (Test-Path $cfLog) { Remove-Item -Force $cfLog -ErrorAction SilentlyContinue }

try {
  $portOpen = $false
  try {
    $h = Invoke-WebRequest 'http://127.0.0.1:8001/health' -UseBasicParsing -TimeoutSec 2
    if ($h.StatusCode -eq 200) { $portOpen = $true }
  } catch { }

  if ($portOpen) {
    Write-Host '[kotoba-ai] AI service already listening on http://127.0.0.1:8001'
  } else {
    if (-not (Test-Path $aiPython)) {
      throw "Python venv not found at $aiPython"
    }
    Write-Host '[kotoba-ai] Starting FastAPI AI service on http://127.0.0.1:8001 ...'
    $aiProc = Start-Process -FilePath $aiPython `
      -ArgumentList '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8001' `
      -WorkingDirectory $aiDir -NoNewWindow -PassThru

    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Seconds 1
      try {
        $resp = Invoke-WebRequest 'http://127.0.0.1:8001/health' -UseBasicParsing -TimeoutSec 2
        if ($resp.StatusCode -eq 200) { $ready = $true; break }
      } catch { }
    }
    if (-not $ready) { throw 'AI service did not become healthy on port 8001 within 30s.' }
    Write-Host '[kotoba-ai] AI service ready!'
  }

  Write-Host '[cloudflared] Starting Cloudflare Quick Tunnel ...'
  $cfProc = Start-Process -FilePath $cloudflared `
    -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:8001', '--no-autoupdate', '--logfile', $cfLog `
    -NoNewWindow -PassThru

  $tunnelUrl = $null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $cfLog) {
      $content = Get-Content $cfLog -Raw -ErrorAction SilentlyContinue
      if ($content -match 'https://[a-z0-9-]+\.trycloudflare\.com') {
        $tunnelUrl = $Matches[0]
        break
      }
    }
    if ($cfProc.HasExited) { throw "cloudflared exited unexpectedly with code $($cfProc.ExitCode)." }
  }

  if (-not $tunnelUrl) { throw 'Timed out waiting for trycloudflare.com URL.' }

  $renderHealthUrl = if ($env:KOTOBA_RENDER_HEALTH_URL) { $env:KOTOBA_RENDER_HEALTH_URL } else { 'https://kotoba-dht9.onrender.com/api/v1/health' }

  Write-Host ''
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host "  Tunnel URL (AiService__BaseUrl): $tunnelUrl" -ForegroundColor Cyan
  Write-Host '  Update on Render Env:' -ForegroundColor Yellow
  Write-Host '    https://dashboard.render.com/web/srv-dcocvvqvcj2c7384f0p0/env' -ForegroundColor White
  Write-Host '  Quick check after update:' -ForegroundColor Yellow
  Write-Host '    https://kotoba-dht9.onrender.com/api/v1/health/ai' -ForegroundColor White
  Write-Host "  Render keep-alive: HEAD $renderHealthUrl every 5 min" -ForegroundColor Gray
  Write-Host '  Press Ctrl+C to stop AI server and tunnel.' -ForegroundColor Gray
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host ''

  $lastKeepAlive = [DateTime]::MinValue
  while (-not $cfProc.HasExited) {
    if (([DateTime]::UtcNow - $lastKeepAlive).TotalSeconds -ge 300) {
      $lastKeepAlive = [DateTime]::UtcNow
      try {
        Invoke-WebRequest -Uri $renderHealthUrl -Method Head -UseBasicParsing -TimeoutSec 10 | Out-Null
      } catch { }
    }
    Start-Sleep -Seconds 2
  }
} finally {
  if ($cfProc -and -not $cfProc.HasExited) { Stop-Process -Id $cfProc.Id -Force -ErrorAction SilentlyContinue }
  if ($aiProc -and -not $aiProc.HasExited) { Stop-Process -Id $aiProc.Id -Force -ErrorAction SilentlyContinue }
}
