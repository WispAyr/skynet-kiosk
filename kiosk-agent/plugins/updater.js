/**
 * Updater Plugin — receives new plugin code from hub, hot-reloads plugins.
 * Also handles agent self-update and restart.
 */

import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const AGENT_DIR = join(__dirname, '..');
let log = console.log;

export default {
  async init(ctx) {
    log = ctx.log;
  },

  async handleCommand(action, data) {
    switch (action) {
      case 'update-plugin':
        return await updatePlugin(data);
      case 'list-plugins':
        return listPlugins();
      case 'get-plugin':
        return getPlugin(data);
      case 'self-update':
        return await selfUpdate(data);
      case 'restart':
        return await restartAgent();
      default:
        throw new Error(`Unknown updater action: ${action}`);
    }
  }
};

async function updatePlugin(data) {
  const { name, code } = data;
  if (!name || !code) throw new Error('name and code are required');

  const pluginPath = join(__dirname, `${name}.js`);
  writeFileSync(pluginPath, code, 'utf-8');
  log(`Plugin ${name} updated on disk`);

  return { success: true, plugin: name, message: `Plugin ${name} written. Hub will trigger hot-reload.` };
}

function listPlugins() {
  const files = readdirSync(__dirname).filter(f => f.endsWith('.js'));
  return {
    plugins: files.map(f => f.replace('.js', '')),
    count: files.length
  };
}

function getPlugin(data) {
  const { name } = data;
  if (!name) throw new Error('name is required');

  const pluginPath = join(__dirname, `${name}.js`);
  if (!existsSync(pluginPath)) throw new Error(`Plugin ${name} not found`);

  return {
    name,
    code: readFileSync(pluginPath, 'utf-8')
  };
}

async function selfUpdate(data) {
  const { files } = data;
  if (!files || typeof files !== 'object') throw new Error('files object is required');

  // Write each file
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(AGENT_DIR, relativePath);
    writeFileSync(fullPath, content, 'utf-8');
    log(`Updated: ${relativePath}`);
  }

  // Run npm install if package.json was updated
  if (files['package.json']) {
    log('package.json updated, running npm install...');
    try {
      await execAsync('npm install', { cwd: AGENT_DIR, timeout: 60000 });
    } catch (err) {
      log(`npm install failed: ${err.message}`);
    }
  }

  return { success: true, filesUpdated: Object.keys(files), message: 'Agent updated. Use restart action to apply.' };
}

async function restartAgent() {
  log('Agent restart requested...');

  // Schedule restart in 2 seconds
  setTimeout(() => {
    log('Restarting agent process...');
    process.exit(0); // PM2 or service manager will restart
  }, 2000);

  return { success: true, message: 'Agent will restart in 2 seconds' };
}
