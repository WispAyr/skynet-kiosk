/**
 * Browser Plugin — controls Chrome/Edge in kiosk mode on Windows.
 * Uses PowerShell to manage browser processes.
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
let log = console.log;
let config = {};
let currentUrl = null;

export default {
  async init(ctx) {
    log = ctx.log;
    config = ctx.config;
    currentUrl = config.defaultUrl;
  },

  async handleCommand(action, data) {
    switch (action) {
      case 'navigate':
        return await navigate(data.url);
      case 'refresh':
        return await refresh();
      case 'restart':
        return await restartBrowser(data?.url);
      case 'launch':
        return await launchBrowser(data?.url);
      case 'kill':
        return await killBrowser();
      case 'status':
        return await getStatus();
      default:
        throw new Error(`Unknown browser action: ${action}`);
    }
  }
};

async function navigate(url) {
  if (!url) throw new Error('URL is required');
  currentUrl = url;

  // Kill existing browser and relaunch with new URL
  await killBrowser();
  await sleep(1000);
  await launchBrowser(url);

  return { success: true, url, message: `Navigated to ${url}` };
}

async function refresh() {
  // Send F5 via PowerShell
  try {
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait("{F5}")
`;
    await execAsync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`, {
      timeout: 5000
    });
    return { success: true, message: 'Browser refreshed (F5)' };
  } catch (err) {
    // Fallback: restart browser
    log(`F5 refresh failed, restarting browser: ${err.message}`);
    return await restartBrowser();
  }
}

async function restartBrowser(url) {
  await killBrowser();
  await sleep(2000);
  return await launchBrowser(url || currentUrl);
}

async function launchBrowser(url) {
  const targetUrl = url || currentUrl || config.defaultUrl;
  const browserPath = config.browserPath || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const isKiosk = config.kioskMode !== false;

  const args = [
    `"${browserPath}"`,
    isKiosk ? '--kiosk' : '',
    '--disable-infobars',
    '--disable-session-crashed-bubble',
    '--noerrdialogs',
    '--no-first-run',
    '--disable-features=TranslateUI',
    '--autoplay-policy=no-user-gesture-required',
    '--start-fullscreen',
    `"${targetUrl}"`
  ].filter(Boolean).join(' ');

  try {
    // Start process detached
    const ps = `Start-Process -FilePath "${browserPath}" -ArgumentList '${isKiosk ? '--kiosk ' : ''}--disable-infobars --disable-session-crashed-bubble --noerrdialogs --no-first-run --disable-features=TranslateUI --autoplay-policy=no-user-gesture-required --start-fullscreen "${targetUrl}"'`;
    await execAsync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, {
      timeout: 10000
    });

    currentUrl = targetUrl;
    return { success: true, url: targetUrl, message: `Browser launched: ${targetUrl}` };
  } catch (err) {
    throw new Error(`Failed to launch browser: ${err.message}`);
  }
}

async function killBrowser() {
  try {
    // Kill Chrome and Edge
    await execAsync('powershell -NoProfile -Command "Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force; Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force"', {
      timeout: 10000
    });
    return { success: true, message: 'Browser processes killed' };
  } catch (err) {
    // Process might not exist, that's fine
    return { success: true, message: 'No browser processes found or killed' };
  }
}

async function getStatus() {
  try {
    const { stdout } = await execAsync(
      'powershell -NoProfile -Command "Get-Process chrome,msedge -ErrorAction SilentlyContinue | Select-Object ProcessName,Id,CPU,WorkingSet64 | ConvertTo-Json"',
      { timeout: 5000 }
    );

    let processes = [];
    if (stdout.trim()) {
      const parsed = JSON.parse(stdout);
      processes = Array.isArray(parsed) ? parsed : [parsed];
    }

    return {
      running: processes.length > 0,
      processes: processes.length,
      currentUrl,
      details: processes
    };
  } catch {
    return { running: false, processes: 0, currentUrl };
  }
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}
