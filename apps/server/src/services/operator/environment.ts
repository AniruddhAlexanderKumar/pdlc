import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { OperatorSystemSnapshot } from '@sv/shared';
import { sql } from 'kysely';
import { db } from '../../db/index.js';
import { listBackgroundJobs } from './process-manager.js';
import { getAllowedRoots, getProjectRoot, sanitizeSubprocessEnv } from './safety.js';

const execFileAsync = promisify(execFile);

const CLI_TOOLS = ['node', 'npm', 'python3', 'git', 'docker', 'psql', 'rg', 'curl', 'go', 'rustc'] as const;
const CLI_CACHE_TTL_MS = 30_000;

let cachedCliTools: { capturedAt: number; tools: Record<string, boolean> } | null = null;

async function execShort(file: string, args: string[], cwd?: string, timeoutMs = 1500): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(file, args, {
      cwd,
      env: sanitizeSubprocessEnv(undefined, cwd),
      timeout: timeoutMs,
      maxBuffer: 256 * 1024
    });
    return stdout.trim();
  } catch {
    return null;
  }
}

export async function getInstalledCliTools(): Promise<Record<string, boolean>> {
  if (cachedCliTools && Date.now() - cachedCliTools.capturedAt < CLI_CACHE_TTL_MS) {
    return { ...cachedCliTools.tools };
  }

  const entries = await Promise.all(
    CLI_TOOLS.map(async (tool) => {
      const cmd = process.platform === 'win32' ? 'where' : 'which';
      const out = await execShort(cmd, [tool], undefined, 1000);
      return [tool, Boolean(out)] as const;
    })
  );

  const tools = Object.fromEntries(entries);
  cachedCliTools = { capturedAt: Date.now(), tools };
  return { ...tools };
}

export async function getDiskInfo(targetPath: string): Promise<{ totalBytes: number; availableBytes: number; mount: string } | null> {
  if (process.platform === 'win32') return null;
  const out = await execShort('df', ['-kP', targetPath], undefined, 1500);
  if (!out) return null;
  const lines = out.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return null;
  const parts = lines[1].trim().split(/\s+/);
  if (parts.length < 6) return null;
  const totalKb = Number.parseInt(parts[1], 10);
  const availKb = Number.parseInt(parts[3], 10);
  const mount = parts[5];
  if (!Number.isFinite(totalKb) || !Number.isFinite(availKb)) return null;
  return {
    totalBytes: totalKb * 1024,
    availableBytes: availKb * 1024,
    mount
  };
}

async function inspectGit(projectRoot: string): Promise<OperatorSystemSnapshot['git']> {
  const [branch, headSha, porcelain] = await Promise.all([
    execShort('git', ['rev-parse', '--abbrev-ref', 'HEAD'], projectRoot),
    execShort('git', ['rev-parse', '--short', 'HEAD'], projectRoot),
    execShort('git', ['status', '--porcelain'], projectRoot)
  ]);
  if (!branch && !headSha && porcelain === null) {
    return undefined;
  }
  return {
    branch: branch ?? null,
    headSha: headSha ?? null,
    dirty: Boolean(porcelain && porcelain.length > 0)
  };
}

async function inspectDatabase(): Promise<OperatorSystemSnapshot['database']> {
  try {
    const queryPromise = sql<{ name: string }>`SELECT current_database() AS name`.execute(db);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('DB probe timeout')), 1500)
    );
    const result = await Promise.race([queryPromise, timeoutPromise]);
    return {
      connected: true,
      databaseName: result.rows[0]?.name ?? null
    };
  } catch {
    return {
      connected: false,
      databaseName: null
    };
  }
}

export async function collectSystemSnapshot(): Promise<OperatorSystemSnapshot> {
  const projectRoot = getProjectRoot();
  const allowedRoots = getAllowedRoots();
  const mem = process.memoryUsage();
  const load = os.loadavg();

  // Warm the CLI cache in parallel without adding env secrets to the snapshot
  const [git, database] = await Promise.all([
    inspectGit(projectRoot),
    inspectDatabase(),
    getInstalledCliTools()
  ]);

  const activeJobsCount = listBackgroundJobs().filter((job) => job.status === 'running').length;

  return {
    capturedAt: new Date().toISOString(),
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    pid: process.pid,
    uptimeSeconds: Math.round(os.uptime()),
    projectRoot,
    allowedRoots,
    cwd: process.cwd(),
    cpuCount: os.cpus().length,
    loadAverage: [
      Number((load[0] ?? 0).toFixed(2)),
      Number((load[1] ?? 0).toFixed(2)),
      Number((load[2] ?? 0).toFixed(2))
    ],
    memory: {
      totalBytes: os.totalmem(),
      freeBytes: os.freemem(),
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed
    },
    ...(git ? { git } : {}),
    database,
    activeJobsCount
  };
}

function formatGiB(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function formatSystemSnapshotForPrompt(snapshot: OperatorSystemSnapshot): string {
  const lines: string[] = [
    `Host: ${snapshot.hostname} (${snapshot.platform}/${snapshot.arch}), Node ${snapshot.nodeVersion}, PID ${snapshot.pid}`,
    `Project root: ${snapshot.projectRoot} | CWD: ${snapshot.cwd}`,
    `Allowed roots: ${snapshot.allowedRoots.join(', ')}`,
    `CPU: ${snapshot.cpuCount} cores (load avg ${snapshot.loadAverage.join(', ')}) | RAM: ${formatGiB(snapshot.memory.freeBytes)} free / ${formatGiB(snapshot.memory.totalBytes)} total`,
    `Git: ${snapshot.git ? `${snapshot.git.branch ?? 'detached'}@${snapshot.git.headSha ?? 'unknown'}${snapshot.git.dirty ? ' (dirty)' : ' (clean)'}` : 'unavailable'}`,
    `Database: ${snapshot.database?.connected ? `connected (${snapshot.database.databaseName ?? 'unknown'})` : 'disconnected'} | Active bg jobs: ${snapshot.activeJobsCount ?? 0}`
  ];

  if (cachedCliTools) {
    const installed = Object.entries(cachedCliTools.tools)
      .filter(([, ok]) => ok)
      .map(([name]) => name);
    if (installed.length > 0) {
      lines.push(`Available CLIs: ${installed.join(', ')}`);
    }
  }

  return lines.join('\n');
}
