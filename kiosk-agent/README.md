# Skynet Kiosk Agent

Remote management agent for Windows kiosk displays. Connects outbound to the Skynet Kiosk Hub via WebSocket — no inbound ports needed.

## Quick Install (Windows)

```powershell
# Run as Administrator
powershell -ExecutionPolicy Bypass -File install.ps1
```

The installer will:
1. Install Node.js LTS if not present
2. Prompt for kiosk ID and hub URL
3. Install dependencies
4. Set up as a Windows service (scheduled task)
5. Start the agent

## Manual Setup

```powershell
# Install dependencies
npm install --production

# Edit config
notepad config.json

# Run
node agent.js
```

## Configuration

Edit `config.json`:

| Field | Description | Default |
|-------|-------------|---------|
| `kioskId` | Unique identifier | `pavilion-1` |
| `kioskName` | Display name | `Pavilion Screen 1` |
| `hubUrl` | Hub WebSocket URL | `ws://192.168.195.33:3750` |
| `hubToken` | Authentication token | (shared secret) |
| `heartbeatInterval` | Heartbeat interval ms | `30000` |
| `browserPath` | Path to Chrome/Edge | `C:\Program Files\Google\Chrome\...` |
| `defaultUrl` | URL to display | signage URL |
| `kioskMode` | Launch browser in kiosk mode | `true` |

## Plugins

| Plugin | Actions | Description |
|--------|---------|-------------|
| `heartbeat` | `collect` | System metrics (CPU, RAM, disk, network) |
| `screenshot` | `capture` | Screen capture via PowerShell/.NET |
| `browser` | `navigate`, `refresh`, `restart`, `launch`, `kill`, `status` | Chrome/Edge kiosk control |
| `shell` | `exec`, `powershell` | Arbitrary command execution |
| `system` | `reboot`, `shutdown`, `info`, `lock`, `display-off`, `display-on` | System management |
| `updater` | `update-plugin`, `list-plugins`, `get-plugin`, `self-update`, `restart` | OTA updates |

## Architecture

```
[Windows Kiosk] → WebSocket → [Kiosk Hub on PU2:3750]
                                    ↑
                              REST API ← [Skynet / You]
```

The agent connects **outbound** — works behind NAT, firewalls, etc.
