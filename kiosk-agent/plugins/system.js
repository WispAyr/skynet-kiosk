/**
 * System Plugin — reboot, shutdown, and system info.
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { hostname, platform, arch, totalmem, freemem, uptime, cpus } from 'node:os';

const execAsync = promisify(exec);
let log = console.log;

export default {
  async init(ctx) {
    log = ctx.log;
  },

  async handleCommand(action, data) {
    switch (action) {
      case 'reboot':
        return await reboot(data);
      case 'shutdown':
        return await shutdown(data);
      case 'info':
        return getSystemInfo();
      case 'lock':
        return await lockScreen();
      case 'display-off':
        return await displayOff();
      case 'display-on':
        return await displayOn();
      default:
        throw new Error(`Unknown system action: ${action}`);
    }
  }
};

async function reboot(data = {}) {
  const delay = data.delay || 5; // seconds
  log(`System reboot requested in ${delay}s`);

  if (platform() === 'win32') {
    await execAsync(`shutdown /r /t ${delay} /c "Skynet Kiosk reboot"`, { timeout: 5000 });
  } else {
    await execAsync(`sudo shutdown -r +${Math.ceil(delay / 60)} "Skynet reboot"`, { timeout: 5000 });
  }

  return { success: true, message: `Reboot scheduled in ${delay}s` };
}

async function shutdown(data = {}) {
  const delay = data.delay || 5;
  log(`System shutdown requested in ${delay}s`);

  if (platform() === 'win32') {
    await execAsync(`shutdown /s /t ${delay} /c "Skynet Kiosk shutdown"`, { timeout: 5000 });
  } else {
    await execAsync(`sudo shutdown -h +${Math.ceil(delay / 60)} "Skynet shutdown"`, { timeout: 5000 });
  }

  return { success: true, message: `Shutdown scheduled in ${delay}s` };
}

function getSystemInfo() {
  return {
    hostname: hostname(),
    platform: platform(),
    arch: arch(),
    nodeVersion: process.version,
    totalMemory: totalmem(),
    freeMemory: freemem(),
    usedMemory: totalmem() - freemem(),
    memoryUsagePercent: Math.round(((totalmem() - freemem()) / totalmem()) * 100),
    uptime: uptime(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model || 'unknown',
    pid: process.pid,
    agentUptime: process.uptime()
  };
}

async function lockScreen() {
  if (platform() === 'win32') {
    await execAsync('rundll32.exe user32.dll,LockWorkStation', { timeout: 5000 });
    return { success: true, message: 'Screen locked' };
  }
  throw new Error('Lock screen only supported on Windows');
}

async function displayOff() {
  if (platform() === 'win32') {
    const ps = `(Add-Type '[DllImport("user32.dll")] public static extern int SendMessage(int hWnd, int hMsg, int wParam, int lParam);' -Name a -Pas)::SendMessage(-1,0x0112,0xF170,2)`;
    await execAsync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { timeout: 5000 });
    return { success: true, message: 'Display turned off' };
  }
  throw new Error('Display off only supported on Windows');
}

async function displayOn() {
  if (platform() === 'win32') {
    // Move mouse to wake display
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(100,100)
`;
    await execAsync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`, { timeout: 5000 });
    return { success: true, message: 'Display awakened' };
  }
  throw new Error('Display on only supported on Windows');
}
