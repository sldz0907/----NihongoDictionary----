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

$aiProc = $null
$tunnelProc = $null
$cfLog = Join-Path ([System.IO.Path]::GetTempPath()) 'kotoba-cloudflared.log'
if (Test-Path $cfLog) { Remove-Item -Force $cfLog -ErrorAction SilentlyContinue }

$rawNgrokDomain = if ($env:NGROK_DOMAIN) { $env:NGROK_DOMAIN.Trim() } else { '' }
$ngrokDomain = $rawNgrokDomain -replace '^https?://', ''
$ngrokDomain = $ngrokDomain.TrimEnd('/')
$useNgrok = -not [string]::IsNullOrWhiteSpace($ngrokDomain)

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

  $renderHealthUrl = if ($env:KOTOBA_RENDER_HEALTH_URL) { $env:KOTOBA_RENDER_HEALTH_URL } else { 'https://kotoba-dht9.onrender.com/api/v1/health' }

  if ($useNgrok) {
    $ngrokCmd = Get-Command ngrok -ErrorAction SilentlyContinue
    $ngrok = if ($ngrokCmd) {
      $ngrokCmd.Source
    } elseif (Test-Path 'D:\Kotoba-local\tools\ngrok.exe') {
      'D:\Kotoba-local\tools\ngrok.exe'
    } elseif (Test-Path (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ngrok.exe')) {
      Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ngrok.exe'
    } else {
      Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\Ngrok.Ngrok_*') -Filter 'ngrok.exe' -Recurse -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $ngrok -or -not (Test-Path $ngrok)) {
      throw 'ngrok not found. Install via winget (Ngrok.Ngrok) or place ngrok.exe at D:\Kotoba-local\tools\ngrok.exe'
    }

    $localNgrokConfig = Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.yml'
    $altNgrokConfig = Join-Path $env:USERPROFILE '.config\ngrok\ngrok.yml'
    $hasConfigFile = (Test-Path $localNgrokConfig) -or (Test-Path $altNgrokConfig)
    if ([string]::IsNullOrWhiteSpace($env:NGROK_AUTHTOKEN) -and -not $hasConfigFile) {
      throw 'NGROK_AUTHTOKEN not found. Add NGROK_AUTHTOKEN=<your-token> to backend/ai/.env.local (or run ngrok config add-authtoken once).'
    }

    Write-Host "[ngrok] Starting fixed static tunnel for https://$ngrokDomain ..."
    $tunnelProc = Start-Process -FilePath $ngrok `
      -ArgumentList 'http', "--domain=$ngrokDomain", '127.0.0.1:8001' `
      -NoNewWindow -PassThru

    $tunnelReady = $false
    for ($i = 0; $i -lt 20; $i++) {
      Start-Sleep -Seconds 1
      if ($tunnelProc.HasExited) {
        throw "ngrok exited unexpectedly with code $($tunnelProc.ExitCode). Check NGROK_AUTHTOKEN and NGROK_DOMAIN in backend/ai/.env.local."
      }
      try {
        $tunnelsResp = Invoke-RestMethod 'http://127.0.0.1:4040/api/tunnels' -TimeoutSec 2
        if ($tunnelsResp.tunnels | Where-Object { $_.public_url -like "*$ngrokDomain*" }) {
          $tunnelReady = $true
          break
        }
      } catch { }
    }
    if (-not $tunnelReady) {
      throw "Timed out waiting for ngrok tunnel https://$ngrokDomain (20s)."
    }

    Write-Host ''
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host "  Fixed AI Tunnel URL (AiService__BaseUrl): https://$ngrokDomain" -ForegroundColor Cyan
    Write-Host '  Render Env (paste ONCE):' -ForegroundColor Yellow
    Write-Host '    https://dashboard.render.com/web/srv-dcocvvqvcj2c7384f0p0/env' -ForegroundColor White
    Write-Host '  AI Health Check:' -ForegroundColor Yellow
    Write-Host '    https://kotoba-dht9.onrender.com/api/v1/health/ai' -ForegroundColor White
    Write-Host "  Render keep-alive: HEAD $renderHealthUrl every 5 min" -ForegroundColor Gray
    Write-Host '  Press Ctrl+C to stop AI server and tunnel.' -ForegroundColor Gray
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host ''
  } else {
    $cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    $cloudflared = if ($cfCmd) { $cfCmd.Source } else { 'D:\Kotoba-local\tools\cloudflared.exe' }
    if (-not (Test-Path $cloudflared)) {
      throw 'cloudflared not found. Download cloudflared-windows-amd64.exe from https://github.com/cloudflare/cloudflared/releases/latest into D:\Kotoba-local\tools\cloudflared.exe'
    }

    Write-Host '[cloudflared] Starting Cloudflare Quick Tunnel ...'
    $tunnelProc = Start-Process -FilePath $cloudflared `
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
      if ($tunnelProc.HasExited) { throw "cloudflared exited unexpectedly with code $($tunnelProc.ExitCode)." }
    }

    if (-not $tunnelUrl) { throw 'Timed out waiting for trycloudflare.com URL.' }

    Write-Host ''
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host "  Tunnel URL (AiService__BaseUrl): $tunnelUrl" -ForegroundColor Cyan
    Write-Host '  Update on Render Env:' -ForegroundColor Yellow
    Write-Host '    https://dashboard.render.com/web/srv-dcocvvqvcj2c7384f0p0/env' -ForegroundColor White
    Write-Host '  Quick check after update:' -ForegroundColor Yellow
    Write-Host '    https://kotoba-dht9.onrender.com/api/v1/health/ai' -ForegroundColor White
    Write-Host '  Tip: Set NGROK_AUTHTOKEN + NGROK_DOMAIN in backend/ai/.env.local for a permanent fixed URL.' -ForegroundColor Gray
    Write-Host "  Render keep-alive: HEAD $renderHealthUrl every 5 min" -ForegroundColor Gray
    Write-Host '  Press Ctrl+C to stop AI server and tunnel.' -ForegroundColor Gray
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host ''
  }

  $lastKeepAlive = [DateTime]::MinValue
  while (-not $tunnelProc.HasExited) {
    if (([DateTime]::UtcNow - $lastKeepAlive).TotalSeconds -ge 300) {
      $lastKeepAlive = [DateTime]::UtcNow
      try {
        Invoke-WebRequest -Uri $renderHealthUrl -Method Head -UseBasicParsing -TimeoutSec 10 | Out-Null
      } catch { }
    }
    Start-Sleep -Seconds 2
  }
} finally {
  if ($tunnelProc -and -not $tunnelProc.HasExited) { Stop-Process -Id $tunnelProc.Id -Force -ErrorAction SilentlyContinue }
  if ($aiProc -and -not $aiProc.HasExited) { Stop-Process -Id $aiProc.Id -Force -ErrorAction SilentlyContinue }
}
