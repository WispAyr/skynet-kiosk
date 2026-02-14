/**
 * Screenshot Plugin — captures the screen on Windows.
 * Uses PowerShell with .NET System.Drawing to capture the screen.
 * Falls back to nircmd if available.
 */

import { exec } from 'node:child_process';
import { readFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
let log = console.log;

export default {
  async init(ctx) {
    log = ctx.log;
  },

  async handleCommand(action, data) {
    switch (action) {
      case 'capture':
        return await captureScreen(data);
      default:
        throw new Error(`Unknown screenshot action: ${action}`);
    }
  }
};

async function captureScreen(data = {}) {
  const filename = `screenshot_${Date.now()}.png`;
  const filepath = join(tmpdir(), filename);

  try {
    // PowerShell screen capture using .NET
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$screens = [System.Windows.Forms.Screen]::AllScreens
$bounds = $screens[0].Bounds
$bitmap = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bitmap.Save('${filepath.replace(/\\/g, '\\\\')}', [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
Write-Output "OK"
`;

    await execAsync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`, {
      timeout: 10000
    });

    if (!existsSync(filepath)) {
      throw new Error('Screenshot file was not created');
    }

    const imageBuffer = readFileSync(filepath);
    const image = imageBuffer.toString('base64');

    // Cleanup
    try { unlinkSync(filepath); } catch {}

    return {
      image,
      width: null, // Could parse from bitmap if needed
      height: null,
      size: imageBuffer.length,
      timestamp: Date.now()
    };
  } catch (err) {
    // Cleanup on error
    try { if (existsSync(filepath)) unlinkSync(filepath); } catch {}

    // Try nircmd fallback
    try {
      return await captureWithNircmd(filepath);
    } catch {
      throw new Error(`Screenshot failed: ${err.message}`);
    }
  }
}

async function captureWithNircmd(filepath) {
  try {
    await execAsync(`nircmd savescreenshot "${filepath}"`, { timeout: 10000 });

    if (!existsSync(filepath)) {
      throw new Error('nircmd screenshot file not created');
    }

    const imageBuffer = readFileSync(filepath);
    const image = imageBuffer.toString('base64');
    try { unlinkSync(filepath); } catch {}

    return {
      image,
      size: imageBuffer.length,
      timestamp: Date.now(),
      method: 'nircmd'
    };
  } catch (err) {
    throw new Error(`nircmd fallback failed: ${err.message}`);
  }
}
