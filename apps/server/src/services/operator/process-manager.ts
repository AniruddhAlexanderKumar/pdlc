import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fsPromises from 'node:fs/promises';
import net from 'node:net';
import type { BackgroundJobStatus, BackgroundJobSummary } from '@sv/shared';
import { getProjectRoot, redactText, resolveSafePath, sanitizeSubprocessEnv } from './safety.js';

const MAX_CONCURRENT_JOBS = 20;
const MAX_STORED_JOBS = 100;
const MAX_LOG_LINES = 500;
const MAX_LOG_BYTES = 128 * 1024;

interface ManagedJob {
  id: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: BackgroundJobStatus;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  endedAt: string | null;
  child: ChildProcess;
  lines: string[];
  totalBytes: number;
  partialLine: string;
  stopRequested: boolean;
  listeners: Set<() => void>;
}

const jobs = new Map<string, ManagedJob>();
let cleanupRegistered = false;

function killProcessTree(job: ManagedJob, signal: NodeJS.Signals) {
  if (!job.child || job.child.killed || job.status !== 'running') return;
  try {
    if (job.pid && process.platform !== 'win32') {
      process.kill(-job.pid, signal);
      return;
    }
  } catch {
    // Fall back to direct child kill if process group no longer exists
  }
  try {
    job.child.kill(signal);
  } catch {
    // Ignore if already exited
  }
}

function cleanupAllJobs() {
  for (const job of jobs.values()) {
    if (job.status === 'running') {
      job.stopRequested = true;
      killProcessTree(job, 'SIGTERM');
    }
  }
}

function ensureCleanupHooks() {
  if (cleanupRegistered) return;
  cleanupRegistered = true;
  process.once('exit', cleanupAllJobs);
  process.once('SIGTERM', cleanupAllJobs);
  process.once('SIGINT', cleanupAllJobs);
}

function appendLogChunk(job: ManagedJob, chunk: Buffer | string) {
  const text = redactText(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
  const combined = job.partialLine + text;
  const parts = combined.split(/\r?\n/);
  job.partialLine = parts.pop() ?? '';

  for (const line of parts) {
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
    job.lines.push(line);
    job.totalBytes += lineBytes;
  }

  while (job.lines.length > MAX_LOG_LINES || job.totalBytes > MAX_LOG_BYTES) {
    const removed = job.lines.shift();
    if (removed === undefined) break;
    job.totalBytes = Math.max(0, job.totalBytes - (Buffer.byteLength(removed, 'utf8') + 1));
  }

  for (const notify of job.listeners) notify();
}

function flushPartialLine(job: ManagedJob) {
  if (job.partialLine) {
    const line = redactText(job.partialLine);
    job.partialLine = '';
    job.lines.push(line);
    job.totalBytes += Buffer.byteLength(line, 'utf8') + 1;
    while (job.lines.length > MAX_LOG_LINES || job.totalBytes > MAX_LOG_BYTES) {
      const removed = job.lines.shift();
      if (removed === undefined) break;
      job.totalBytes = Math.max(0, job.totalBytes - (Buffer.byteLength(removed, 'utf8') + 1));
    }
  }
}

function summarizeJob(job: ManagedJob, tailLines = 15): BackgroundJobSummary {
  const allLines = job.partialLine ? [...job.lines, job.partialLine] : job.lines;
  const tail = allLines.slice(-tailLines).join('\n');
  return {
    id: job.id,
    command: job.command,
    cwd: job.cwd,
    pid: job.pid,
    status: job.status,
    exitCode: job.exitCode,
    signal: job.signal,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    outputTail: tail
  };
}

function pruneFinishedJobs() {
  if (jobs.size <= MAX_STORED_JOBS) return;
  for (const [id, job] of jobs.entries()) {
    if (jobs.size <= MAX_STORED_JOBS) break;
    if (job.status !== 'running') {
      jobs.delete(id);
    }
  }
}

async function probeTcpPort(port: number, host = '127.0.0.1', timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.end();
      resolve(true);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}

export interface StartBackgroundJobOptions {
  command: string;
  cwd?: string;
  env?: Record<string, string>;
  waitForPort?: number;
  waitForPattern?: string;
  timeoutMs?: number;
}

export async function startBackgroundJob(
  options: StartBackgroundJobOptions
): Promise<{ job: BackgroundJobSummary; matched?: boolean; portReady?: boolean }> {
  ensureCleanupHooks();

  const runningCount = [...jobs.values()].filter((j) => j.status === 'running').length;
  if (runningCount >= MAX_CONCURRENT_JOBS) {
    throw new Error(`Maximum concurrent background jobs (${MAX_CONCURRENT_JOBS}) reached. Stop an existing job first.`);
  }

  const safeCwd = resolveSafePath(options.cwd ?? getProjectRoot());
  const stat = await fsPromises.stat(safeCwd);
  if (!stat.isDirectory()) {
    throw new Error(`Working directory is not a directory: ${safeCwd}`);
  }

  const id = randomUUID();
  const child = spawn('/bin/bash', ['-lc', options.command], {
    cwd: safeCwd,
    env: sanitizeSubprocessEnv(options.env, safeCwd),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32'
  });

  const job: ManagedJob = {
    id,
    command: redactText(options.command),
    cwd: safeCwd,
    pid: child.pid ?? null,
    status: 'running',
    exitCode: null,
    signal: null,
    startedAt: new Date().toISOString(),
    endedAt: null,
    child,
    lines: [],
    totalBytes: 0,
    partialLine: '',
    stopRequested: false,
    listeners: new Set()
  };

  jobs.set(id, job);
  pruneFinishedJobs();

  child.stdout?.on('data', (chunk: Buffer) => appendLogChunk(job, chunk));
  child.stderr?.on('data', (chunk: Buffer) => appendLogChunk(job, chunk));

  child.once('error', (err) => {
    appendLogChunk(job, `[process error] ${err.message}\n`);
    job.status = 'failed';
    job.endedAt = new Date().toISOString();
    for (const notify of job.listeners) notify();
  });

  child.once('close', (code, signal) => {
    flushPartialLine(job);
    job.exitCode = code;
    job.signal = signal;
    job.endedAt = new Date().toISOString();
    if (job.stopRequested) {
      job.status = 'killed';
    } else if (code === 0) {
      job.status = 'exited';
    } else {
      job.status = signal ? 'killed' : 'failed';
    }
    for (const notify of job.listeners) notify();
  });

  let matched: boolean | undefined;
  let portReady: boolean | undefined;

  if (options.waitForPattern || options.waitForPort) {
    const deadline = Date.now() + Math.min(Math.max(options.timeoutMs ?? 15_000, 500), 120_000);
    let patternRegex: RegExp | null = null;
    if (options.waitForPattern) {
      try {
        patternRegex = new RegExp(options.waitForPattern);
      } catch {
        patternRegex = null;
      }
    }

    const checkCondition = async (): Promise<boolean> => {
      if (options.waitForPattern) {
        const text = [...job.lines, job.partialLine].join('\n');
        const hit = patternRegex ? patternRegex.test(text) : text.includes(options.waitForPattern);
        if (hit) {
          matched = true;
          if (!options.waitForPort) return true;
        }
      }
      if (options.waitForPort) {
        const open = await probeTcpPort(options.waitForPort);
        if (open) {
          portReady = true;
          if (!options.waitForPattern || matched) return true;
        }
      }
      return false;
    };

    while (Date.now() < deadline) {
      if (await checkCondition()) break;
      if (job.status !== 'running') break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    if (options.waitForPattern && matched === undefined) matched = false;
    if (options.waitForPort && portReady === undefined) portReady = false;
  }

  return {
    job: summarizeJob(job),
    ...(matched !== undefined ? { matched } : {}),
    ...(portReady !== undefined ? { portReady } : {})
  };
}

export function listBackgroundJobs(): BackgroundJobSummary[] {
  return [...jobs.values()]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .map((job) => summarizeJob(job));
}

export function getBackgroundJobLogs(
  jobId: string,
  tailLines = 200
): { job: BackgroundJobSummary; logs: string } | null {
  const job = jobs.get(jobId);
  if (!job) return null;
  const boundedTail = Math.min(Math.max(tailLines, 1), MAX_LOG_LINES);
  const allLines = job.partialLine ? [...job.lines, job.partialLine] : job.lines;
  const logs = allLines.slice(-boundedTail).join('\n');
  return {
    job: summarizeJob(job, 15),
    logs
  };
}

export async function stopBackgroundJob(jobId: string): Promise<BackgroundJobSummary | null> {
  const job = jobs.get(jobId);
  if (!job) return null;
  if (job.status !== 'running') {
    return summarizeJob(job);
  }

  job.stopRequested = true;
  killProcessTree(job, 'SIGTERM');

  await new Promise<void>((resolve) => {
    if (job.status !== 'running') return resolve();
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      job.listeners.delete(onUpdate);
      clearTimeout(escalateTimer);
      clearTimeout(giveUpTimer);
      resolve();
    };
    const onUpdate = () => {
      if (job.status !== 'running') done();
    };
    job.listeners.add(onUpdate);
    const escalateTimer = setTimeout(() => {
      if (job.status === 'running') killProcessTree(job, 'SIGKILL');
    }, 2_000);
    const giveUpTimer = setTimeout(() => {
      if (job.status === 'running') {
        job.status = 'killed';
        job.endedAt = new Date().toISOString();
      }
      done();
    }, 3_500);
  });

  return summarizeJob(job);
}
