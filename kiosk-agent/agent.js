/**
 * Skynet Kiosk Agent
 * WebSocket client that connects outbound to the hub.
 * Plugin architecture — capabilities loaded from plugins/ directory.
 * Designed for Windows 10/11 kiosk displays.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = join(__dirname, 'config.json');
const PLUGINS_DIR = join(__dirname, 'plugins');

// ─── Load Config ───────────────────────────────────────────────────

let config;
try {
  config = JSON.parse(readFileSync(CONFIG_PATH, 'utf-8'));
} catch (err) {
  log(`FATAL: Cannot read config.json: ${err.message}`);
  process.exit(1);
}

const {
  kioskId,
  kioskName,
  hubUrl,
  hubToken,
  heartbeatInterval = 30000
} = config;

if (!kioskId || !hubUrl || !hubToken) {
  log('FATAL: config.json must have kioskId, hubUrl, and hubToken');
  process.exit(1);
}

// ─── Plugin Loader ─────────────────────────────────────────────────

/** @type {Map<string, object>} pluginName → { init, handleCommand, destroy } */
const plugins = new Map();

async function loadPlugins() {
  if (!existsSync(PLUGINS_DIR)) {
    log('No plugins directory found');
    return;
  }

  const files = readdirSync(PLUGINS_DIR).filter(f => f.endsWith('.js'));
  for (const file of files) {
    const name = file.replace('.js', '');
    try {
      const pluginUrl = pathToFileURL(join(PLUGINS_DIR, file)).href;
      // Use dynamic import with cache-busting for hot-reload
      const mod = await import(`${pluginUrl}?t=${Date.now()}`);
      const plugin = mod.default || mod;

      plugins.set(name, plugin);

      // Initialize plugin with config and agent context
      if (typeof plugin.init === 'function') {
        await plugin.init({ config, send, log: pluginLog(name) });
      }

      log(`Plugin loaded: ${name}`);
    } catch (err) {
      log(`Failed to load plugin ${name}: ${err.message}`);
    }
  }
}

/**
 * Hot-reload a single plugin.
 */
async function reloadPlugin(name, code) {
  const filePath = join(PLUGINS_DIR, `${name}.js`);

  // If code provided, write it first
  if (code) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(filePath, code, 'utf-8');
    log(`Plugin code written: ${name}`);
  }

  // Destroy old instance
  const existing = plugins.get(name);
  if (existing && typeof existing.destroy === 'function') {
    try { await existing.destroy(); } catch {}
  }

  // Re-import
  try {
    const pluginUrl = pathToFileURL(filePath).href;
    const mod = await import(`${pluginUrl}?t=${Date.now()}`);
    const plugin = mod.default || mod;
    plugins.set(name, plugin);

    if (typeof plugin.init === 'function') {
      await plugin.init({ config, send, log: pluginLog(name) });
    }

    log(`Plugin hot-reloaded: ${name}`);
    return true;
  } catch (err) {
    log(`Failed to reload plugin ${name}: ${err.message}`);
    return false;
  }
}

function pluginLog(name) {
  return (msg) => log(`[${name}] ${msg}`);
}

// ─── WebSocket Connection ──────────────────────────────────────────

let ws = null;
let reconnectDelay = 1000;
const MAX_RECONNECT_DELAY = 60000;
let heartbeatTimer = null;
let connected = false;

function connect() {
  log(`Connecting to hub: ${hubUrl}`);

  try {
    ws = new WebSocket(hubUrl, {
      headers: { 'X-Kiosk-Id': kioskId }
    });
  } catch (err) {
    log(`Connection error: ${err.message}`);
    scheduleReconnect();
    return;
  }

  ws.on('open', () => {
    log('WebSocket connected, authenticating...');
    reconnectDelay = 1000; // Reset on successful connection

    // Send auth
    ws.send(JSON.stringify({
      type: 'auth',
      kioskId,
      kioskName,
      token: hubToken,
      agentVersion: '1.0.0'
    }));
  });

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      log('Received invalid JSON from hub');
      return;
    }

    switch (msg.type) {
      case 'auth-ok':
        log('Authenticated with hub');
        connected = true;
        startHeartbeat();
        break;

      case 'command':
        await handleCommand(msg);
        break;

      case 'update':
        await handleUpdate(msg);
        break;

      case 'error':
        log(`Hub error: ${msg.error}`);
        break;

      default:
        log(`Unknown message type from hub: ${msg.type}`);
    }
  });

  ws.on('close', (code, reason) => {
    connected = false;
    stopHeartbeat();
    log(`Disconnected from hub (code: ${code}, reason: ${reason || 'none'})`);
    scheduleReconnect();
  });

  ws.on('error', (err) => {
    log(`WebSocket error: ${err.message}`);
    // on 'close' will fire after this, triggering reconnect
  });

  ws.on('pong', () => {
    // Hub is alive
  });
}

function scheduleReconnect() {
  log(`Reconnecting in ${reconnectDelay / 1000}s...`);
  setTimeout(() => {
    reconnectDelay = Math.min(reconnectDelay * 1.5, MAX_RECONNECT_DELAY);
    connect();
  }, reconnectDelay);
}

// ─── Send Helper ───────────────────────────────────────────────────

function send(data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ kioskId, ...data }));
  }
}

// ─── Heartbeat ─────────────────────────────────────────────────────

function startHeartbeat() {
  stopHeartbeat();

  // Send first heartbeat immediately
  triggerHeartbeat();

  heartbeatTimer = setInterval(triggerHeartbeat, heartbeatInterval);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

async function triggerHeartbeat() {
  const plugin = plugins.get('heartbeat');
  if (plugin && typeof plugin.handleCommand === 'function') {
    try {
      const data = await plugin.handleCommand('collect', {});
      send({ type: 'heartbeat', data });
    } catch (err) {
      log(`Heartbeat error: ${err.message}`);
    }
  }
}

// ─── Command Handler ───────────────────────────────────────────────

async function handleCommand(msg) {
  const { requestId, plugin: pluginName, action, data } = msg;

  const plugin = plugins.get(pluginName);
  if (!plugin) {
    send({
      type: 'response',
      requestId,
      error: `Unknown plugin: ${pluginName}`
    });
    return;
  }

  if (typeof plugin.handleCommand !== 'function') {
    send({
      type: 'response',
      requestId,
      error: `Plugin ${pluginName} does not handle commands`
    });
    return;
  }

  try {
    const result = await plugin.handleCommand(action, data || {});
    send({
      type: 'response',
      requestId,
      data: result
    });
  } catch (err) {
    log(`Command error [${pluginName}.${action}]: ${err.message}`);
    send({
      type: 'response',
      requestId,
      error: err.message
    });
  }
}

// ─── Update Handler ────────────────────────────────────────────────

async function handleUpdate(msg) {
  const { plugin: pluginName, code } = msg;
  log(`Received plugin update: ${pluginName}`);

  const success = await reloadPlugin(pluginName, code);
  send({
    type: 'event',
    event: success ? 'plugin-updated' : 'plugin-update-failed',
    data: { plugin: pluginName, success }
  });
}

// ─── Logging ───────────────────────────────────────────────────────

function log(msg) {
  console.log(`[${new Date().toISOString()}] [Agent:${kioskId}] ${msg}`);
}

// ─── Startup ───────────────────────────────────────────────────────

async function main() {
  log('Skynet Kiosk Agent starting...');
  log(`Kiosk ID: ${kioskId}`);
  log(`Kiosk Name: ${kioskName}`);
  log(`Hub URL: ${hubUrl}`);

  await loadPlugins();
  connect();
}

main().catch(err => {
  log(`FATAL: ${err.message}\n${err.stack}`);
  process.exit(1);
});

// ─── Process Safety ────────────────────────────────────────────────

process.on('uncaughtException', (err) => {
  log(`UNCAUGHT EXCEPTION: ${err.message}\n${err.stack}`);
  // Don't crash — reconnect logic will handle things
});

process.on('unhandledRejection', (reason) => {
  log(`UNHANDLED REJECTION: ${reason}`);
});

process.on('SIGINT', () => {
  log('Agent shutting down...');
  stopHeartbeat();
  if (ws) ws.close(1000, 'Agent shutdown');
  setTimeout(() => process.exit(0), 1000);
});

process.on('SIGTERM', () => {
  log('Agent SIGTERM, shutting down...');
  stopHeartbeat();
  if (ws) ws.close(1000, 'Agent shutdown');
  setTimeout(() => process.exit(0), 1000);
});
