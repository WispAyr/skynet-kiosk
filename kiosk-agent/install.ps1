#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Skynet Kiosk Agent Installer
.DESCRIPTION
    Installs the Skynet Kiosk Agent on a Windows machine.
    - Installs Node.js LTS if not present
    - Installs npm dependencies
    - Creates config.json from user input
    - Sets up as a scheduled task to run on boot
.NOTES
    Run as Administrator: powershell -ExecutionPolicy Bypass -File install.ps1
#>

param(
    [string]$KioskId,
    [string]$KioskName,
    [string]$HubUrl = "ws://192.168.195.33:3750",
    [string]$HubToken = "skynet-kiosk-token-2025",
    [string]$BrowserPath = "C:\Program Files\Google\Chrome\Application\chrome.exe",
    [string]$DefaultUrl = "http://192.168.195.33:3400/pavilion/promo-carousel.html"
)

$ErrorActionPreference = "Stop"
$AgentDir = $PSScriptRoot
$TaskName = "SkynetKioskAgent"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Skynet Kiosk Agent Installer" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# ─── Check Node.js ──────────────────────────────────────────────

function Install-NodeJS {
    Write-Host "[1/5] Checking Node.js..." -ForegroundColor Yellow

    $nodeVersion = $null
    try {
        $nodeVersion = & node --version 2>$null
    } catch {}

    if ($nodeVersion) {
        Write-Host "  Node.js found: $nodeVersion" -ForegroundColor Green
        return
    }

    Write-Host "  Node.js not found. Installing..." -ForegroundColor Yellow

    $nodeInstaller = Join-Path $env:TEMP "node-lts-installer.msi"
    $nodeUrl = "https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi"

    Write-Host "  Downloading Node.js LTS..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeInstaller -UseBasicParsing

    Write-Host "  Installing Node.js (this may take a minute)..."
    Start-Process msiexec.exe -ArgumentList "/i `"$nodeInstaller`" /qn /norestart" -Wait -NoNewWindow

    # Refresh PATH
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")

    # Verify
    try {
        $nodeVersion = & node --version
        Write-Host "  Node.js installed: $nodeVersion" -ForegroundColor Green
    } catch {
        Write-Host "  ERROR: Node.js installation failed. Please install manually from https://nodejs.org" -ForegroundColor Red
        exit 1
    }

    # Cleanup
    Remove-Item $nodeInstaller -Force -ErrorAction SilentlyContinue
}

# ─── Gather Configuration ──────────────────────────────────────

function Get-Configuration {
    Write-Host "[2/5] Configuring agent..." -ForegroundColor Yellow

    if (-not $KioskId) {
        $script:KioskId = Read-Host "  Enter Kiosk ID (e.g., pavilion-1)"
    }
    if (-not $KioskId) {
        Write-Host "  ERROR: Kiosk ID is required" -ForegroundColor Red
        exit 1
    }

    if (-not $KioskName) {
        $defaultName = $KioskId -replace '-', ' ' -replace '(\b\w)', { $_.Groups[1].Value.ToUpper() }
        $script:KioskName = Read-Host "  Enter Kiosk Name [$defaultName]"
        if (-not $KioskName) { $script:KioskName = $defaultName }
    }

    $script:HubUrl = Read-Host "  Hub WebSocket URL [$HubUrl]"
    if (-not $script:HubUrl) { $script:HubUrl = $HubUrl }

    Write-Host ""
    Write-Host "  Configuration:" -ForegroundColor Cyan
    Write-Host "    Kiosk ID:    $KioskId"
    Write-Host "    Kiosk Name:  $KioskName"
    Write-Host "    Hub URL:     $($script:HubUrl)"
    Write-Host "    Browser:     $BrowserPath"
    Write-Host "    Default URL: $DefaultUrl"
    Write-Host ""
}

# ─── Create Config ──────────────────────────────────────────────

function Create-Config {
    Write-Host "[3/5] Creating config.json..." -ForegroundColor Yellow

    $config = @{
        kioskId = $KioskId
        kioskName = $KioskName
        hubUrl = $script:HubUrl
        hubToken = $HubToken
        heartbeatInterval = 30000
        browserPath = $BrowserPath
        defaultUrl = $DefaultUrl
        kioskMode = $true
    } | ConvertTo-Json -Depth 3

    $configPath = Join-Path $AgentDir "config.json"
    Set-Content -Path $configPath -Value $config -Encoding UTF8
    Write-Host "  Config written to: $configPath" -ForegroundColor Green
}

# ─── Install Dependencies ──────────────────────────────────────

function Install-Dependencies {
    Write-Host "[4/5] Installing npm dependencies..." -ForegroundColor Yellow
    Push-Location $AgentDir
    try {
        & npm install --production 2>&1 | Write-Host
        Write-Host "  Dependencies installed" -ForegroundColor Green
    } catch {
        Write-Host "  WARNING: npm install failed: $_" -ForegroundColor Yellow
    }
    Pop-Location
}

# ─── Install Service ───────────────────────────────────────────

function Install-Service {
    Write-Host "[5/5] Setting up Windows service..." -ForegroundColor Yellow

    $nodePath = (Get-Command node).Source
    $agentJs = Join-Path $AgentDir "agent.js"

    # Remove existing task if present
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($existing) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "  Removed existing scheduled task" -ForegroundColor Yellow
    }

    # Create scheduled task that runs on boot and on logon
    $action = New-ScheduledTaskAction `
        -Execute $nodePath `
        -Argument "`"$agentJs`"" `
        -WorkingDirectory $AgentDir

    $triggerBoot = New-ScheduledTaskTrigger -AtStartup
    $triggerLogon = New-ScheduledTaskTrigger -AtLogOn

    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -RestartInterval (New-TimeSpan -Minutes 1) `
        -RestartCount 999 `
        -ExecutionTimeLimit ([TimeSpan]::Zero)

    $principal = New-ScheduledTaskPrincipal `
        -UserId "SYSTEM" `
        -LogonType ServiceAccount `
        -RunLevel Highest

    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $action `
        -Trigger @($triggerBoot, $triggerLogon) `
        -Settings $settings `
        -Principal $principal `
        -Description "Skynet Kiosk Agent — connects to hub for remote management" `
        -Force

    Write-Host "  Scheduled task created: $TaskName" -ForegroundColor Green

    # Start the task now
    Start-ScheduledTask -TaskName $TaskName
    Write-Host "  Agent started!" -ForegroundColor Green
}

# ─── Main ──────────────────────────────────────────────────────

try {
    Install-NodeJS
    Get-Configuration
    Create-Config
    Install-Dependencies
    Install-Service

    Write-Host ""
    Write-Host "============================================" -ForegroundColor Green
    Write-Host "  Installation Complete!" -ForegroundColor Green
    Write-Host "============================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "  The Skynet Kiosk Agent is now running."
    Write-Host "  It will auto-start on boot."
    Write-Host ""
    Write-Host "  To check status:"
    Write-Host "    Get-ScheduledTask -TaskName '$TaskName'"
    Write-Host ""
    Write-Host "  To stop:"
    Write-Host "    Stop-ScheduledTask -TaskName '$TaskName'"
    Write-Host ""
    Write-Host "  To uninstall:"
    Write-Host "    Unregister-ScheduledTask -TaskName '$TaskName' -Confirm:`$false"
    Write-Host ""
} catch {
    Write-Host ""
    Write-Host "ERROR: $_" -ForegroundColor Red
    Write-Host $_.ScriptStackTrace -ForegroundColor Red
    exit 1
}
