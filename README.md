# Skynet Kiosk Management System

Remote management system for Windows kiosk displays. Two components:

## Architecture

```
┌─────────────────────┐     WebSocket (outbound)     ┌──────────────────┐
│  Windows Kiosk      │ ─────────────────────────────→│  Kiosk Hub       │
│  (kiosk-agent)      │←─────────────────────────────│  (PU2:3750)      │
│                     │     Commands + Updates        │                  │
│  - Screenshots      │                              │  REST API        │←── Skynet / API calls
│  - Browser control  │                              │  WebSocket srv   │
│  - Shell exec       │                              │  Kiosk registry  │
│  - System mgmt      │                              │  Metrics store   │
│  - Self-update      │                              │                  │
└─────────────────────┘                              └──────────────────┘
```

## Quick Start

### Hub (PU2 / macOS)

```bash
cd /Users/noc/operations/kiosk-hub
npm install
pm2 start ecosystem.config.cjs
```

### Agent (Windows Kiosk)

```powershell
# Copy kiosk-agent folder to Windows machine, then:
powershell -ExecutionPolicy Bypass -File install.ps1
```

## API Examples

```bash
# List all kiosks
curl http://localhost:3750/api/kiosks

# Take screenshot
curl http://localhost:3750/api/kiosks/pavilion-1/screenshot > screenshot.png

# Change display URL
curl -X POST http://localhost:3750/api/kiosks/pavilion-1/browser/navigate \
  -H 'Content-Type: application/json' \
  -d '{"url": "http://192.168.195.33:3400/new-content.html"}'

# Run shell command
curl -X POST http://localhost:3750/api/kiosks/pavilion-1/shell \
  -H 'Content-Type: application/json' \
  -d '{"command": "Get-Process | Select-Object -First 5"}'

# Reboot kiosk
curl -X POST http://localhost:3750/api/kiosks/pavilion-1/reboot

# Broadcast to all kiosks
curl -X POST http://localhost:3750/api/kiosks/broadcast \
  -H 'Content-Type: application/json' \
  -d '{"plugin": "browser", "action": "refresh"}'
```

## Components

| Component | Location | Port |
|-----------|----------|------|
| Hub | `/Users/noc/operations/kiosk-hub` | 3750 |
| Agent | `/Users/noc/operations/kiosk-agent` | N/A (outbound only) |

## Security

- Agents authenticate with a shared token on WebSocket connect
- Token configured in `config.json` (agent) and `HUB_TOKEN` env var (hub)
- All communication is JSON over WebSocket
- Consider putting behind TLS/VPN for production
