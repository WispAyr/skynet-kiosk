/**
 * Heartbeat Plugin — collects system metrics.
 * Uses systeminformation for cross-platform metrics,
 * with PowerShell fallback on Windows.
 */

let si;
let log = console.log;

export default {
  async init(ctx) {
    log = ctx.log;
    try {
      si = await import('systeminformation');
    } catch {
      log('systeminformation not available, using fallback metrics');
    }
  },

  async handleCommand(action, _data) {
    if (action === 'collect') {
      return await collectMetrics();
    }
    throw new Error(`Unknown heartbeat action: ${action}`);
  }
};

async function collectMetrics() {
  if (si) {
    try {
      const [cpu, mem, disk, osInfo, networkInterfaces, time] = await Promise.all([
        si.currentLoad(),
        si.mem(),
        si.fsSize(),
        si.osInfo(),
        si.networkInterfaces(),
        si.time()
      ]);

      const ips = networkInterfaces
        .filter(n => !n.internal && n.ip4)
        .map(n => ({ iface: n.iface, ip: n.ip4, mac: n.mac }));

      return {
        cpu: Math.round(cpu.currentLoad),
        ram: Math.round((mem.used / mem.total) * 100),
        ramTotal: mem.total,
        ramUsed: mem.used,
        disk: disk.length > 0 ? Math.round((disk[0].used / disk[0].size) * 100) : null,
        diskTotal: disk.length > 0 ? disk[0].size : null,
        diskUsed: disk.length > 0 ? disk[0].used : null,
        hostname: osInfo.hostname,
        platform: osInfo.platform,
        os: `${osInfo.distro} ${osInfo.release}`,
        uptime: time.uptime,
        ips
      };
    } catch (err) {
      log(`Metrics collection error: ${err.message}`);
      return { error: err.message, timestamp: Date.now() };
    }
  }

  // Fallback: basic Node.js metrics
  const os = await import('node:os');
  return {
    cpu: null,
    ram: Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100),
    ramTotal: os.totalmem(),
    ramUsed: os.totalmem() - os.freemem(),
    hostname: os.hostname(),
    platform: os.platform(),
    uptime: os.uptime(),
    ips: os.networkInterfaces()
  };
}
