/**
 * Shell Plugin — executes shell/PowerShell commands on the kiosk.
 * Returns stdout, stderr, and exit code.
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
let log = console.log;

// Max output size to prevent massive payloads
const MAX_OUTPUT = 64 * 1024; // 64KB

export default {
  async init(ctx) {
    log = ctx.log;
  },

  async handleCommand(action, data) {
    switch (action) {
      case 'exec':
        return await executeCommand(data);
      case 'powershell':
        return await executePowerShell(data);
      default:
        throw new Error(`Unknown shell action: ${action}`);
    }
  }
};

async function executeCommand(data) {
  const { command, timeout = 30000, powershell = true, cwd } = data;

  if (!command) throw new Error('Command is required');

  const fullCommand = powershell
    ? `powershell -NoProfile -ExecutionPolicy Bypass -Command "${command.replace(/"/g, '\\"')}"`
    : command;

  log(`Executing: ${command} (powershell: ${powershell})`);

  try {
    const { stdout, stderr } = await execAsync(fullCommand, {
      timeout,
      maxBuffer: MAX_OUTPUT,
      cwd: cwd || undefined,
      windowsHide: true
    });

    return {
      success: true,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      exitCode: 0,
      command,
      powershell
    };
  } catch (err) {
    // exec rejects on non-zero exit code
    return {
      success: false,
      stdout: (err.stdout || '').trim(),
      stderr: (err.stderr || err.message || '').trim(),
      exitCode: err.code || 1,
      killed: err.killed || false,
      signal: err.signal || null,
      command,
      powershell
    };
  }
}

async function executePowerShell(data) {
  return executeCommand({ ...data, powershell: true });
}
