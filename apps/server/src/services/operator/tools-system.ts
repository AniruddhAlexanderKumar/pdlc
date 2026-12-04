import { execFile, spawn } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { z } from 'zod';
import type { AssistantMode, ToolCategory, ToolRiskLevel } from '@sv/shared';
import { config } from '../../config.js';
import { db } from '../../db/index.js';
import { collectSystemSnapshot, getDiskInfo, getInstalledCliTools } from './environment.js';
import {
  getBackgroundJobLogs,
  listBackgroundJobs,
  startBackgroundJob,
  stopBackgroundJob
} from './process-manager.js';
import {
  assertSafeNetworkTarget,
  classifyShellCommandRisk,
  classifySqlRisk,
  createBackupBeforeWrite,
  getProjectRoot,
  isBlockedNetworkHostOrIp,
  isSensitiveSecretPath,
  isWithinRoot,
  redactSecrets,
  redactText,
  resolveSafePath,
  restoreBackup,
  safeFetchWithSsrfGuard,
  sanitizeSubprocessEnv
} from './safety.js';

const execFileAsync = promisify(execFile);

const MAX_OUTPUT_BYTES = 64 * 1024;
const PROJECT_COMMAND_MAX_TIMEOUT_MS = 30_000;
const BLOCKED_DB_QUERY_IDENTIFIERS_RE =
  /\b(?:sessions|password_resets|email_verifications|founder_sessions|password_hash)\b/i;

export interface SystemToolRunOptions {
  signal?: AbortSignal;
  mode?: AssistantMode;
  projectId?: string | null;
  projectWorkspaceRoot?: string | null;
}

export interface SystemToolSpec {
  name: string;
  category: ToolCategory;
  defaultRiskLevel: ToolRiskLevel;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  classifyRisk?: (
    args: Record<string, unknown>,
    runOptions?: SystemToolRunOptions
  ) => { riskLevel: ToolRiskLevel; reason: string };
  execute: (
    args: Record<string, unknown>,
    signal?: AbortSignal,
    runOptions?: SystemToolRunOptions
  ) => Promise<unknown>;
}

function parseArgs<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path.join('.');
    throw new Error(field ? `${field}: ${first.message}` : first?.message || 'Invalid tool arguments');
  }
  return parsed.data;
}

function truncateText(text: string, maxBytes = MAX_OUTPUT_BYTES): { text: string; truncated: boolean } {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return { text, truncated: false };
  }
  const buf = Buffer.from(text, 'utf8').subarray(0, maxBytes);
  return {
    text: buf.toString('utf8') + '\n... [output truncated]',
    truncated: true
  };
}

interface ToolPathContext {
  baseDir: string;
  allowedRoots?: string[];
  backupRootDir?: string;
  isHostRepo: boolean;
}

function resolveToolPathContext(runOptions?: SystemToolRunOptions): ToolPathContext {
  if (runOptions?.mode !== 'operator') {
    const rawRoot = runOptions?.projectWorkspaceRoot?.trim();
    if (!rawRoot) {
      throw new Error('Project workspace directory is required for project file and development tools.');
    }
    const root = path.resolve(rawRoot);
    return {
      baseDir: root,
      allowedRoots: [root],
      backupRootDir: root,
      isHostRepo: false
    };
  }
  const hostRoot = getProjectRoot();
  return {
    baseDir: hostRoot,
    allowedRoots: undefined,
    backupRootDir: undefined,
    isHostRepo: true
  };
}

export function validateProjectCommandSafety(
  command: string,
  projectWorkspaceRoot?: string | null
): string | null {
  const tokens = command.split(/[\s;&|()<>]+/).filter(Boolean);
  for (const rawTok of tokens) {
    const cleaned = rawTok.replace(/^['"`]+|['"`]+$/g, '');
    if (!cleaned) continue;
    const candidates = [cleaned];
    const eqIdx = cleaned.indexOf('=');
    if (eqIdx > 0 && eqIdx < cleaned.length - 1) {
      candidates.push(cleaned.slice(eqIdx + 1).replace(/^['"]+|['"]+$/g, ''));
    }

    for (const candidate of candidates) {
      if (!candidate) continue;
      if (/^https?:\/\//i.test(candidate)) continue;
      if (isSensitiveSecretPath(candidate)) {
        return 'Command blocked: references a sensitive secret path.';
      }
      if (candidate === '~' || candidate.startsWith('~/')) {
        return 'Command blocked: home directory paths are outside the project workspace.';
      }
      if (candidate === '..' || candidate.startsWith('../') || candidate.includes('/../') || candidate.endsWith('/..')) {
        if (projectWorkspaceRoot) {
          const resolved = path.resolve(projectWorkspaceRoot, candidate);
          if (!isWithinRoot(resolved, projectWorkspaceRoot)) {
            return 'Command blocked: path traversal escapes project workspace root.';
          }
        } else {
          return 'Command blocked: parent directory traversal (..) is not allowed.';
        }
      }
      if (candidate.startsWith('/') && candidate !== '/dev/null') {
        if (projectWorkspaceRoot) {
          if (!isWithinRoot(candidate, projectWorkspaceRoot)) {
            return 'Command blocked: absolute path is outside project workspace root.';
          }
        } else {
          return 'Command blocked: absolute paths outside project workspace are not allowed.';
        }
      }
    }
  }
  return null;
}

async function runExecFile(
  file: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      cwd: options.cwd,
      env: sanitizeSubprocessEnv(undefined, options.cwd),
      timeout: options.timeoutMs ?? 15_000,
      maxBuffer: 2 * 1024 * 1024,
      signal: options.signal
    });
    return {
      stdout: redactText(stdout),
      stderr: redactText(stderr),
      exitCode: 0
    };
  } catch (err) {
    const e = err as Error & { stdout?: string | Buffer; stderr?: string | Buffer; code?: number | string };
    return {
      stdout: redactText(typeof e.stdout === 'string' ? e.stdout : e.stdout ? e.stdout.toString('utf8') : ''),
      stderr: redactText(typeof e.stderr === 'string' ? e.stderr : e.stderr ? e.stderr.toString('utf8') : e.message),
      exitCode: typeof e.code === 'number' ? e.code : 1
    };
  }
}

async function runSpawnedShell(
  command: string,
  safeCwd: string,
  env: Record<string, string>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{
  command: string;
  cwd: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}> {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/bash', ['-lc', command], {
      cwd: safeCwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32'
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const appendBounded = (current: string, chunk: Buffer) => {
      if (Buffer.byteLength(current, 'utf8') >= MAX_OUTPUT_BYTES) return current;
      return current + chunk.toString('utf8');
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = appendBounded(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendBounded(stderr, chunk);
    });

    const killTree = () => {
      try {
        if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM');
        else child.kill('SIGTERM');
      } catch {
        // Ignore
      }
      setTimeout(() => {
        try {
          if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      }, 1000).unref();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);

    const onAbort = () => {
      killTree();
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.once('close', (code, sig) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      const outClean = truncateText(redactText(stdout));
      const errClean = truncateText(redactText(stderr));
      resolve({
        command: redactText(command),
        cwd: safeCwd,
        exitCode: code,
        signal: sig,
        timedOut,
        durationMs: Math.round(performance.now() - start),
        stdout: outClean.text,
        stderr: errClean.text,
        truncated: outClean.truncated || errClean.truncated
      });
    });
  });
}

export const SYSTEM_TOOL_SPECS: SystemToolSpec[] = [
  // ── Filesystem ──────────────────────────────────────────────────────────
  {
    name: 'fs_list',
    category: 'filesystem',
    defaultRiskLevel: 'read',
    description: 'List files and directories under a safe path (defaults to project root).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path (relative to project root or absolute within allowed roots)' },
        recursive: { type: 'boolean', description: 'Whether to walk subdirectories recursively' },
        maxEntries: { type: 'number', description: 'Maximum entries to return (default 200, max 500)' }
      }
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(
        z.object({
          path: z.string().optional(),
          recursive: z.boolean().optional().default(false),
          maxEntries: z.number().int().min(1).max(500).optional().default(200)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const targetDir = resolveSafePath(args.path?.trim() || pathCtx.baseDir, pathCtx.allowedRoots, pathCtx.baseDir);
      const entries: Array<{ name: string; path: string; type: 'file' | 'dir' | 'other'; size: number }> = [];
      let truncated = false;

      async function walk(dir: string) {
        const items = await fsPromises.readdir(dir, { withFileTypes: true });
        items.sort((a, b) => a.name.localeCompare(b.name));
        for (const item of items) {
          if (entries.length >= args.maxEntries) {
            truncated = true;
            return;
          }
          const full = path.join(dir, item.name);
          if (isSensitiveSecretPath(full)) continue;
          if (
            args.recursive &&
            (item.name === '.git' ||
              item.name === 'node_modules' ||
              item.name === '.operator-backups' ||
              item.name === '.orbit-backups')
          ) {
            continue;
          }
          let size = 0;
          if (item.isFile()) {
            try {
              size = (await fsPromises.stat(full)).size;
            } catch {
              size = 0;
            }
          }
          entries.push({
            name: item.name,
            path: full,
            type: item.isDirectory() ? 'dir' : item.isFile() ? 'file' : 'other',
            size
          });
          if (args.recursive && item.isDirectory() && entries.length < args.maxEntries) {
            await walk(full);
          }
        }
      }

      await walk(targetDir);
      return { path: targetDir, count: entries.length, truncated, entries };
    }
  },
  {
    name: 'fs_read',
    category: 'filesystem',
    defaultRiskLevel: 'read',
    description: 'Read a text file with optional 1-based line range. Sensitive secret files are blocked.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to read' },
        startLine: { type: 'number', description: '1-based start line (default 1)' },
        endLine: { type: 'number', description: '1-based inclusive end line (default startLine + 199)' }
      },
      required: ['path']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(
        z.object({
          path: z.string().min(1),
          startLine: z.number().int().min(1).optional().default(1),
          endLine: z.number().int().min(1).optional()
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const absPath = resolveSafePath(args.path, pathCtx.allowedRoots, pathCtx.baseDir);
      const raw = await fsPromises.readFile(absPath, 'utf8');
      const allLines = raw.split(/\r?\n/);
      const totalLines = allLines.length;
      const start = Math.min(args.startLine, Math.max(totalLines, 1));
      const end = Math.min(args.endLine ?? start + 199, start + 399, totalLines);
      const slice = allLines.slice(start - 1, end).join('\n');
      const { text, truncated } = truncateText(redactText(slice));
      return {
        path: absPath,
        startLine: start,
        endLine: end,
        totalLines,
        truncated: truncated || end < totalLines,
        content: text
      };
    }
  },
  {
    name: 'fs_write',
    category: 'filesystem',
    defaultRiskLevel: 'write_reversible',
    description: 'Create or overwrite a file safely. Automatically creates a backup before overwriting an existing file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Target file path' },
        content: { type: 'string', description: 'Complete file content to write' },
        createDirs: { type: 'boolean', description: 'Create missing parent directories (default true)' }
      },
      required: ['path', 'content']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(
        z.object({
          path: z.string().min(1),
          content: z.string(),
          createDirs: z.boolean().optional().default(true)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const absPath = resolveSafePath(args.path, pathCtx.allowedRoots, pathCtx.baseDir);
      const backupPath = await createBackupBeforeWrite(absPath, pathCtx.backupRootDir);
      if (args.createDirs) {
        await fsPromises.mkdir(path.dirname(absPath), { recursive: true });
      }
      await fsPromises.writeFile(absPath, args.content, 'utf8');
      return {
        path: absPath,
        bytesWritten: Buffer.byteLength(args.content, 'utf8'),
        backupPath
      };
    }
  },
  {
    name: 'fs_edit',
    category: 'filesystem',
    defaultRiskLevel: 'write_reversible',
    description: 'Perform an exact search-and-replace edit on an existing file with automatic backup.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Target file path' },
        target: { type: 'string', description: 'Exact existing text to replace' },
        replacement: { type: 'string', description: 'Replacement text' },
        replaceAll: { type: 'boolean', description: 'Replace all occurrences instead of requiring a single match' }
      },
      required: ['path', 'target', 'replacement']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(
        z.object({
          path: z.string().min(1),
          target: z.string().min(1),
          replacement: z.string(),
          replaceAll: z.boolean().optional().default(false)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const absPath = resolveSafePath(args.path, pathCtx.allowedRoots, pathCtx.baseDir);
      const existing = await fsPromises.readFile(absPath, 'utf8');
      const parts = existing.split(args.target);
      const occurrences = parts.length - 1;
      if (occurrences === 0) {
        throw new Error(`Target text was not found in ${absPath}`);
      }
      if (occurrences > 1 && !args.replaceAll) {
        throw new Error(`Target text matched ${occurrences} times in ${absPath}; provide more context or set replaceAll=true.`);
      }
      const backupPath = await createBackupBeforeWrite(absPath, pathCtx.backupRootDir);
      const updated = args.replaceAll
        ? parts.join(args.replacement)
        : existing.replace(args.target, () => args.replacement);
      await fsPromises.writeFile(absPath, updated, 'utf8');
      return {
        path: absPath,
        replacements: args.replaceAll ? occurrences : 1,
        backupPath
      };
    }
  },
  {
    name: 'fs_mkdir',
    category: 'filesystem',
    defaultRiskLevel: 'write_reversible',
    description: 'Create a directory (recursively) within allowed roots.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path to create' }
      },
      required: ['path']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(z.object({ path: z.string().min(1) }), rawArgs);
      const pathCtx = resolveToolPathContext(runOptions);
      const absPath = resolveSafePath(args.path, pathCtx.allowedRoots, pathCtx.baseDir);
      await fsPromises.mkdir(absPath, { recursive: true });
      return { path: absPath, created: true };
    }
  },
  {
    name: 'fs_move',
    category: 'filesystem',
    defaultRiskLevel: 'write_reversible',
    description: 'Move or rename a file or directory within allowed roots (backs up destination if overwriting a file).',
    parameters: {
      type: 'object',
      properties: {
        fromPath: { type: 'string', description: 'Source path' },
        toPath: { type: 'string', description: 'Destination path' }
      },
      required: ['fromPath', 'toPath']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(z.object({ fromPath: z.string().min(1), toPath: z.string().min(1) }), rawArgs);
      const pathCtx = resolveToolPathContext(runOptions);
      const src = resolveSafePath(args.fromPath, pathCtx.allowedRoots, pathCtx.baseDir);
      const dst = resolveSafePath(args.toPath, pathCtx.allowedRoots, pathCtx.baseDir);
      const backupPath = await createBackupBeforeWrite(dst, pathCtx.backupRootDir);
      await fsPromises.mkdir(path.dirname(dst), { recursive: true });
      try {
        await fsPromises.rename(src, dst);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
          await fsPromises.cp(src, dst, { recursive: true });
          await fsPromises.rm(src, { recursive: true, force: true });
        } else {
          throw err;
        }
      }
      return { fromPath: src, toPath: dst, backupPath };
    }
  },
  {
    name: 'fs_delete',
    category: 'filesystem',
    defaultRiskLevel: 'destructive_or_external',
    description: 'Delete a file or directory (destructive; automatically backs up files before removal).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to delete' },
        recursive: { type: 'boolean', description: 'Required true to delete non-empty directories' }
      },
      required: ['path']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(
        z.object({
          path: z.string().min(1),
          recursive: z.boolean().optional().default(false)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const absPath = resolveSafePath(args.path, pathCtx.allowedRoots, pathCtx.baseDir);
      if (absPath === pathCtx.baseDir || absPath === getProjectRoot() || absPath === '/' || absPath === '/tmp') {
        throw new Error(`Refusing to delete protected root path: ${absPath}`);
      }
      const stat = await fsPromises.stat(absPath);
      const backupPath = stat.isFile() ? await createBackupBeforeWrite(absPath, pathCtx.backupRootDir) : null;
      if (stat.isDirectory()) {
        if (!args.recursive) {
          await fsPromises.rmdir(absPath);
        } else {
          await fsPromises.rm(absPath, { recursive: true, force: false });
        }
      } else {
        await fsPromises.unlink(absPath);
      }
      return { path: absPath, deleted: true, backupPath };
    }
  },
  {
    name: 'fs_search',
    category: 'filesystem',
    defaultRiskLevel: 'read',
    description: 'Search file contents using ripgrep (with Node fallback). Skips sensitive secret paths.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Text or regex pattern to search for' },
        path: { type: 'string', description: 'Directory or file to search (defaults to project root)' },
        glob: { type: 'string', description: 'Optional glob filter, e.g. "*.ts"' },
        maxResults: { type: 'number', description: 'Maximum matches (default 50, max 200)' }
      },
      required: ['pattern']
    },
    execute: async (rawArgs, signal, runOptions) => {
      const args = parseArgs(
        z.object({
          pattern: z.string().min(1).max(300),
          path: z.string().optional(),
          glob: z.string().max(120).optional(),
          maxResults: z.number().int().min(1).max(200).optional().default(50)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const searchRoot = resolveSafePath(args.path?.trim() || pathCtx.baseDir, pathCtx.allowedRoots, pathCtx.baseDir);
      const tools = await getInstalledCliTools();

      if (tools.rg) {
        const rgArgs = [
          '--no-heading',
          '--line-number',
          '--color',
          'never',
          '--max-count',
          String(args.maxResults),
          '--glob',
          '!.git/**',
          '--glob',
          '!node_modules/**',
          '--glob',
          '!.operator-backups/**',
          '--glob',
          '!.orbit-backups/**',
          '--glob',
          '!.env',
          '--glob',
          '!.env.*',
          '--glob',
          '!*.pem',
          '--glob',
          '!*.key'
        ];
        if (args.glob) rgArgs.push('--glob', args.glob);
        rgArgs.push('--', args.pattern, searchRoot);
        const res = await runExecFile('rg', rgArgs, { timeoutMs: 10_000, signal });
        const lines = res.stdout
          .split(/\r?\n/)
          .filter((line) => {
            if (!line) return false;
            const sep = line.indexOf(':');
            const filePart = sep > 0 ? line.slice(0, sep) : searchRoot;
            return !isSensitiveSecretPath(filePart);
          })
          .slice(0, args.maxResults)
          .map((line) => redactText(line));
        return { engine: 'rg', path: searchRoot, count: lines.length, matches: lines };
      }

      // Node fallback
      const matches: string[] = [];
      let regex: RegExp;
      try {
        regex = new RegExp(args.pattern);
      } catch {
        regex = new RegExp(args.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      }

      async function walk(target: string) {
        if (matches.length >= args.maxResults) return;
        const stat = await fsPromises.stat(target);
        if (stat.isFile()) {
          if (isSensitiveSecretPath(target) || stat.size > 1024 * 1024) return;
          const content = await fsPromises.readFile(target, 'utf8');
          const lines = content.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              matches.push(redactText(`${target}:${i + 1}:${lines[i]}`));
              if (matches.length >= args.maxResults) return;
            }
          }
          return;
        }
        if (stat.isDirectory()) {
          const items = await fsPromises.readdir(target, { withFileTypes: true });
          for (const item of items) {
            if (matches.length >= args.maxResults) return;
            if (
              item.name === '.git' ||
              item.name === 'node_modules' ||
              item.name === '.operator-backups' ||
              item.name === '.orbit-backups'
            ) {
              continue;
            }
            await walk(path.join(target, item.name));
          }
        }
      }

      await walk(searchRoot);
      return { engine: 'node', path: searchRoot, count: matches.length, matches };
    }
  },
  {
    name: 'fs_restore_backup',
    category: 'filesystem',
    defaultRiskLevel: 'write_reversible',
    description: 'Restore a file from an automatic backup created in .orbit-backups or .operator-backups.',
    parameters: {
      type: 'object',
      properties: {
        backupPath: { type: 'string', description: 'Path to the backup snapshot file' },
        targetPath: { type: 'string', description: 'Destination path to restore' }
      },
      required: ['backupPath', 'targetPath']
    },
    execute: async (rawArgs, _signal, runOptions) => {
      const args = parseArgs(z.object({ backupPath: z.string().min(1), targetPath: z.string().min(1) }), rawArgs);
      const pathCtx = resolveToolPathContext(runOptions);
      await restoreBackup(args.backupPath, args.targetPath, pathCtx.allowedRoots, pathCtx.baseDir);
      return {
        backupPath: resolveSafePath(args.backupPath, pathCtx.allowedRoots, pathCtx.baseDir),
        targetPath: resolveSafePath(args.targetPath, pathCtx.allowedRoots, pathCtx.baseDir),
        restored: true
      };
    }
  },

  // ── Shell & Process ─────────────────────────────────────────────────────
  {
    name: 'project_run_command',
    category: 'shell',
    defaultRiskLevel: 'write_reversible',
    description:
      'Execute a build, test, or inspection command strictly inside the selected project workspace directory.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command to run inside the project workspace' },
        cwd: { type: 'string', description: 'Optional relative subdirectory inside the project workspace' },
        timeoutMs: { type: 'number', description: 'Timeout in milliseconds (default 15000, max 30000)' }
      },
      required: ['command']
    },
    classifyRisk: (rawArgs, runOptions) => {
      const cmd = typeof rawArgs.command === 'string' ? rawArgs.command : '';
      const safetyErr = validateProjectCommandSafety(cmd, runOptions?.projectWorkspaceRoot);
      if (safetyErr) {
        return { riskLevel: 'destructive_or_external', reason: safetyErr };
      }
      return classifyShellCommandRisk(cmd);
    },
    execute: async (rawArgs, signal, runOptions) => {
      const args = parseArgs(
        z.object({
          command: z.string().min(1).max(10_000),
          cwd: z.string().optional(),
          timeoutMs: z.number().int().min(500).max(PROJECT_COMMAND_MAX_TIMEOUT_MS).optional()
        }),
        rawArgs
      );
      const rawRoot = runOptions?.projectWorkspaceRoot?.trim();
      if (!rawRoot) {
        throw new Error('Project workspace directory is required to run project commands.');
      }
      const projectRoot = path.resolve(rawRoot);
      const safetyErr = validateProjectCommandSafety(args.command, projectRoot);
      if (safetyErr) {
        throw new Error(safetyErr);
      }
      const safeCwd = resolveSafePath(args.cwd?.trim() || projectRoot, [projectRoot], projectRoot);
      const stat = await fsPromises.stat(safeCwd);
      if (!stat.isDirectory()) {
        throw new Error(`Working directory is not a directory: ${safeCwd}`);
      }
      const timeoutMs = Math.min(args.timeoutMs ?? 15_000, PROJECT_COMMAND_MAX_TIMEOUT_MS);
      return runSpawnedShell(
        args.command,
        safeCwd,
        sanitizeSubprocessEnv(undefined, projectRoot),
        timeoutMs,
        signal
      );
    }
  },
  {
    name: 'shell_exec',
    category: 'shell',
    defaultRiskLevel: 'write_reversible',
    description:
      'Execute a shell command in a safe working directory with structured stdout/stderr/exitCode and dynamic risk classification.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to run' },
        cwd: { type: 'string', description: 'Working directory (defaults to project root)' },
        timeoutMs: { type: 'number', description: 'Timeout in milliseconds (default OPERATOR_COMMAND_TIMEOUT_MS, max 300000)' }
      },
      required: ['command']
    },
    classifyRisk: (rawArgs) => {
      const cmd = typeof rawArgs.command === 'string' ? rawArgs.command : '';
      return classifyShellCommandRisk(cmd);
    },
    execute: async (rawArgs, signal) => {
      const args = parseArgs(
        z.object({
          command: z.string().min(1).max(20_000),
          cwd: z.string().optional(),
          timeoutMs: z.number().int().min(500).max(300_000).optional()
        }),
        rawArgs
      );
      const safeCwd = resolveSafePath(args.cwd?.trim() || getProjectRoot());
      const stat = await fsPromises.stat(safeCwd);
      if (!stat.isDirectory()) {
        throw new Error(`Working directory is not a directory: ${safeCwd}`);
      }

      const timeoutMs = args.timeoutMs ?? config.OPERATOR_COMMAND_TIMEOUT_MS;
      return runSpawnedShell(args.command, safeCwd, sanitizeSubprocessEnv(), timeoutMs, signal);
    }
  },
  {
    name: 'bg_job_start',
    category: 'process',
    defaultRiskLevel: 'write_reversible',
    description: 'Start a managed background process (dev server, watcher, long-running task) with redacted ring-buffered logs.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command to run in the background' },
        cwd: { type: 'string', description: 'Working directory (defaults to project root)' },
        waitForPort: { type: 'number', description: 'Optional local TCP port to wait for' },
        waitForPattern: { type: 'string', description: 'Optional log pattern/regex to wait for before returning' },
        timeoutMs: { type: 'number', description: 'Wait timeout in ms when waitForPort or waitForPattern is set' }
      },
      required: ['command']
    },
    classifyRisk: (rawArgs) => {
      const cmd = typeof rawArgs.command === 'string' ? rawArgs.command : '';
      const classified = classifyShellCommandRisk(cmd);
      if (classified.riskLevel === 'destructive_or_external') return classified;
      return { riskLevel: 'write_reversible', reason: 'Starts managed background process' };
    },
    execute: async (rawArgs) => {
      const args = parseArgs(
        z.object({
          command: z.string().min(1).max(20_000),
          cwd: z.string().optional(),
          waitForPort: z.number().int().min(1).max(65535).optional(),
          waitForPattern: z.string().max(300).optional(),
          timeoutMs: z.number().int().min(500).max(120_000).optional()
        }),
        rawArgs
      );
      return startBackgroundJob(args);
    }
  },
  {
    name: 'bg_job_list',
    category: 'process',
    defaultRiskLevel: 'read',
    description: 'List all managed background jobs and their current status.',
    parameters: {
      type: 'object',
      properties: {}
    },
    execute: async () => {
      const jobs = listBackgroundJobs();
      return { count: jobs.length, jobs };
    }
  },
  {
    name: 'bg_job_logs',
    category: 'process',
    defaultRiskLevel: 'read',
    description: 'Fetch redacted tail logs for a managed background job.',
    parameters: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'Background job UUID' },
        tailLines: { type: 'number', description: 'Number of trailing lines to return (default 200, max 500)' }
      },
      required: ['jobId']
    },
    execute: async (rawArgs) => {
      const args = parseArgs(
        z.object({
          jobId: z.string().min(1),
          tailLines: z.number().int().min(1).max(500).optional().default(200)
        }),
        rawArgs
      );
      const found = getBackgroundJobLogs(args.jobId, args.tailLines);
      if (!found) {
        throw new Error(`Background job '${args.jobId}' was not found.`);
      }
      return found;
    }
  },
  {
    name: 'bg_job_stop',
    category: 'process',
    defaultRiskLevel: 'write_reversible',
    description: 'Stop a running managed background job cleanly.',
    parameters: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'Background job UUID' }
      },
      required: ['jobId']
    },
    execute: async (rawArgs) => {
      const args = parseArgs(z.object({ jobId: z.string().min(1) }), rawArgs);
      const job = await stopBackgroundJob(args.jobId);
      if (!job) {
        throw new Error(`Background job '${args.jobId}' was not found.`);
      }
      return { job };
    }
  },
  {
    name: 'system_inspect',
    category: 'system',
    defaultRiskLevel: 'read',
    description: 'Inspect live host OS, CPU, memory, disk usage, git state, database health, and installed CLI tools.',
    parameters: {
      type: 'object',
      properties: {
        includeDisk: { type: 'boolean', description: 'Include disk usage for project root (default true)' },
        includeEnvKeys: { type: 'boolean', description: 'Include list of environment variable names (never values)' }
      }
    },
    execute: async (rawArgs) => {
      const args = parseArgs(
        z.object({
          includeDisk: z.boolean().optional().default(true),
          includeEnvKeys: z.boolean().optional().default(false)
        }),
        rawArgs
      );
      const [snapshot, installedTools, disk] = await Promise.all([
        collectSystemSnapshot(),
        getInstalledCliTools(),
        args.includeDisk ? getDiskInfo(getProjectRoot()) : Promise.resolve(null)
      ]);
      return {
        snapshot,
        installedTools,
        ...(disk ? { disk } : {}),
        ...(args.includeEnvKeys ? { envKeys: Object.keys(process.env).sort() } : {})
      };
    }
  },
  {
    name: 'service_inspect',
    category: 'system',
    defaultRiskLevel: 'read',
    description: 'Inspect systemd unit status and recent journal logs (read-only).',
    parameters: {
      type: 'object',
      properties: {
        service: { type: 'string', description: 'Optional systemd unit name (e.g. "postgresql")' },
        lines: { type: 'number', description: 'Number of journalctl log lines to fetch (default 40, max 200)' }
      }
    },
    execute: async (rawArgs, signal) => {
      const args = parseArgs(
        z.object({
          service: z.string().regex(/^[a-zA-Z0-9_.@-]+$/).optional(),
          lines: z.number().int().min(1).max(200).optional().default(40)
        }),
        rawArgs
      );
      if (!args.service) {
        return runExecFile('systemctl', ['list-units', '--type=service', '--state=running', '--no-pager'], { signal });
      }
      const [status, journal] = await Promise.all([
        runExecFile('systemctl', ['status', args.service, '--no-pager', '-n', String(args.lines)], { signal }),
        runExecFile('journalctl', ['-u', args.service, '-n', String(args.lines), '--no-pager'], { signal })
      ]);
      return { service: args.service, status, journal };
    }
  },
  {
    name: 'service_control',
    category: 'system',
    defaultRiskLevel: 'destructive_or_external',
    description: 'Start, stop, restart, or reload a systemd service (requires explicit approval).',
    parameters: {
      type: 'object',
      properties: {
        service: { type: 'string', description: 'Systemd unit name' },
        action: { type: 'string', enum: ['start', 'stop', 'restart', 'reload'] }
      },
      required: ['service', 'action']
    },
    execute: async (rawArgs, signal) => {
      const args = parseArgs(
        z.object({
          service: z.string().regex(/^[a-zA-Z0-9_.@-]+$/),
          action: z.enum(['start', 'stop', 'restart', 'reload'])
        }),
        rawArgs
      );
      const res = await runExecFile('systemctl', [args.action, args.service], { signal });
      return { service: args.service, action: args.action, ...res };
    }
  },

  // ── Database ────────────────────────────────────────────────────────────
  {
    name: 'db_inspect',
    category: 'database',
    defaultRiskLevel: 'read',
    description: 'Inspect PostgreSQL schema: tables, live row counts, indexes, applied Kysely migrations, and optional table columns.',
    parameters: {
      type: 'object',
      properties: {
        table: { type: 'string', description: 'Optional table name to inspect columns and indexes in detail' }
      }
    },
    execute: async (rawArgs) => {
      const args = parseArgs(
        z.object({ table: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/).optional() }),
        rawArgs
      );

      const [tablesRes, migrationsRes] = await Promise.all([
        sql<{ table_name: string; estimated_rows: number }>`
          SELECT t.table_name, COALESCE(s.n_live_tup, 0)::bigint AS estimated_rows
          FROM information_schema.tables t
          LEFT JOIN pg_stat_user_tables s ON s.schemaname = t.table_schema AND s.relname = t.table_name
          WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
          ORDER BY t.table_name
        `.execute(db),
        sql<{ name: string; timestamp: string }>`
          SELECT name, timestamp::text AS timestamp
          FROM kysely_migration
          ORDER BY timestamp DESC
          LIMIT 60
        `
          .execute(db)
          .catch(() => ({ rows: [] as Array<{ name: string; timestamp: string }> }))
      ]);

      let columns: Array<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }> = [];
      let indexes: Array<{ indexname: string; indexdef: string }> = [];

      if (args.table) {
        const [colRes, idxRes] = await Promise.all([
          sql<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>`
            SELECT column_name, data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = ${args.table}
            ORDER BY ordinal_position
          `.execute(db),
          sql<{ indexname: string; indexdef: string }>`
            SELECT indexname, indexdef
            FROM pg_indexes
            WHERE schemaname = 'public' AND tablename = ${args.table}
            ORDER BY indexname
          `.execute(db)
        ]);
        columns = colRes.rows;
        indexes = idxRes.rows;
      }

      return {
        tableCount: tablesRes.rows.length,
        tables: tablesRes.rows,
        appliedMigrations: migrationsRes.rows,
        ...(args.table ? { table: args.table, columns, indexes } : {})
      };
    }
  },
  {
    name: 'db_query',
    category: 'database',
    defaultRiskLevel: 'read',
    description:
      'Execute a SQL query against PostgreSQL. SELECT/EXPLAIN queries are read-only; writes/DDL require approval.',
    parameters: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'SQL query to execute' },
        limit: { type: 'number', description: 'Max rows to return (default 100, max 500)' }
      },
      required: ['sql']
    },
    classifyRisk: (rawArgs) => {
      const q = typeof rawArgs.sql === 'string' ? rawArgs.sql : '';
      if (BLOCKED_DB_QUERY_IDENTIFIERS_RE.test(q)) {
        return {
          riskLevel: 'destructive_or_external',
          reason: 'Query references restricted authentication table or column'
        };
      }
      return classifySqlRisk(q);
    },
    execute: async (rawArgs) => {
      const args = parseArgs(
        z.object({
          sql: z.string().min(1).max(20_000),
          limit: z.number().int().min(1).max(500).optional().default(100)
        }),
        rawArgs
      );
      if (BLOCKED_DB_QUERY_IDENTIFIERS_RE.test(args.sql)) {
        throw new Error(
          'Queries referencing restricted authentication tables or columns (sessions, password_resets, email_verifications, founder_sessions, password_hash) are blocked.'
        );
      }
      const classification = classifySqlRisk(args.sql);

      if (classification.riskLevel === 'read') {
        const res = await db.transaction().execute(async (trx) => {
          await sql`SET TRANSACTION READ ONLY`.execute(trx);
          await sql`SET LOCAL statement_timeout = '5000ms'`.execute(trx);
          return sql.raw<Record<string, unknown>>(args.sql).execute(trx);
        });
        const rows = res.rows.slice(0, args.limit);
        return {
          mode: 'read_only',
          rowCount: res.rows.length,
          truncated: res.rows.length > args.limit,
          rows: redactSecrets(rows)
        };
      }

      const res = await db.transaction().execute(async (trx) => {
        await sql`SET LOCAL statement_timeout = '5000ms'`.execute(trx);
        return sql.raw<Record<string, unknown>>(args.sql).execute(trx);
      });
      const rows = res.rows.slice(0, args.limit);
      return {
        mode: 'read_write',
        numAffectedRows: res.numAffectedRows !== undefined ? Number(res.numAffectedRows) : null,
        rowCount: res.rows.length,
        truncated: res.rows.length > args.limit,
        rows: redactSecrets(rows)
      };
    }
  },

  // ── Network & Git ───────────────────────────────────────────────────────
  {
    name: 'http_request',
    category: 'network',
    defaultRiskLevel: 'destructive_or_external',
    description:
      'Perform an HTTP request to public endpoints (blocks private, loopback, link-local, and cloud metadata targets).',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'http:// or https:// URL' },
        method: { type: 'string', enum: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] },
        headers: { type: 'object', additionalProperties: { type: 'string' } },
        body: { type: 'string' },
        timeoutMs: { type: 'number', description: 'Timeout in ms (default 15000, max 60000)' }
      },
      required: ['url']
    },
    classifyRisk: (rawArgs) => {
      const rawUrl = typeof rawArgs.url === 'string' ? rawArgs.url : '';
      const method = typeof rawArgs.method === 'string' ? rawArgs.method.toUpperCase() : 'GET';
      try {
        const parsed = new URL(rawUrl);
        if (isBlockedNetworkHostOrIp(parsed.hostname)) {
          return { riskLevel: 'destructive_or_external', reason: 'Blocked private, loopback, or metadata network target' };
        }
      } catch {
        // Invalid URL will be rejected at execution
      }
      return { riskLevel: 'destructive_or_external', reason: `External HTTP ${method} request` };
    },
    execute: async (rawArgs, signal) => {
      const args = parseArgs(
        z.object({
          url: z.string().url(),
          method: z.enum(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().default('GET'),
          headers: z.record(z.string(), z.string()).optional(),
          body: z.string().optional(),
          timeoutMs: z.number().int().min(500).max(60_000).optional().default(15_000)
        }),
        rawArgs
      );
      const parsed = new URL(args.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http:// and https:// URLs are supported.');
      }

      const timeoutSignal = AbortSignal.timeout(args.timeoutMs);
      const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      const { response, finalUrl } = await safeFetchWithSsrfGuard(
        parsed.toString(),
        {
          method: args.method,
          headers: args.headers,
          body: args.method === 'GET' || args.method === 'HEAD' ? undefined : args.body,
          signal: combinedSignal
        },
        { maxRedirects: 5, allowedProtocols: ['http:', 'https:'] }
      );

      const rawText = await response.text();
      const { text, truncated } = truncateText(redactText(rawText));
      const responseHeaders = redactSecrets(Object.fromEntries(response.headers.entries()));

      return {
        url: redactText(finalUrl),
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
        truncated,
        body: text
      };
    }
  },
  {
    name: 'port_check',
    category: 'network',
    defaultRiskLevel: 'read',
    description: 'Probe whether a public TCP host:port is accepting connections (blocks private/loopback/metadata targets).',
    parameters: {
      type: 'object',
      properties: {
        host: { type: 'string', description: 'Public hostname or IP' },
        port: { type: 'number', description: 'TCP port (1-65535)' },
        timeoutMs: { type: 'number', description: 'Timeout in ms (default 2000)' }
      },
      required: ['host', 'port']
    },
    execute: async (rawArgs) => {
      const args = parseArgs(
        z.object({
          host: z.string().trim().min(1),
          port: z.number().int().min(1).max(65535),
          timeoutMs: z.number().int().min(100).max(15_000).optional().default(2_000)
        }),
        rawArgs
      );
      await assertSafeNetworkTarget(args.host);
      const start = performance.now();

      return new Promise((resolve) => {
        const socket = net.createConnection({ host: args.host, port: args.port });
        let done = false;
        const finish = (open: boolean, error?: string) => {
          if (done) return;
          done = true;
          socket.destroy();
          resolve({
            host: args.host,
            port: args.port,
            open,
            durationMs: Math.round(performance.now() - start),
            ...(error ? { error } : {})
          });
        };
        socket.setTimeout(args.timeoutMs);
        socket.once('connect', () => finish(true));
        socket.once('timeout', () => finish(false, 'Connection timed out'));
        socket.once('error', (err) => finish(false, err.message));
      });
    }
  },
  {
    name: 'git_inspect',
    category: 'git',
    defaultRiskLevel: 'read',
    description: 'Inspect git repository state (status, diff, log, or branch).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'diff', 'log', 'branch'] },
        path: { type: 'string', description: 'Optional file/directory path filter' },
        limit: { type: 'number', description: 'Commit limit for log (default 15, max 50)' },
        staged: { type: 'boolean', description: 'Show staged diff when action=diff' }
      },
      required: ['action']
    },
    execute: async (rawArgs, signal, runOptions) => {
      const args = parseArgs(
        z.object({
          action: z.enum(['status', 'diff', 'log', 'branch']),
          path: z.string().optional(),
          limit: z.number().int().min(1).max(50).optional().default(15),
          staged: z.boolean().optional().default(false)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const root = pathCtx.baseDir;
      const targetPath = args.path ? resolveSafePath(args.path, pathCtx.allowedRoots, pathCtx.baseDir) : undefined;
      const gitArgs: string[] = [];

      if (args.action === 'status') {
        gitArgs.push('status', '--short', '--branch');
      } else if (args.action === 'diff') {
        gitArgs.push('diff');
        if (args.staged) gitArgs.push('--staged');
      } else if (args.action === 'log') {
        gitArgs.push('log', `-n`, String(args.limit), '--oneline', '--decorate');
      } else {
        gitArgs.push('branch', '-vv');
      }
      if (targetPath) {
        gitArgs.push('--', targetPath);
      }

      const res = await runExecFile('git', gitArgs, { cwd: root, signal });
      const { text, truncated } = truncateText(res.stdout);
      return { action: args.action, exitCode: res.exitCode, output: text, stderr: res.stderr, truncated };
    }
  },
  {
    name: 'git_commit',
    category: 'git',
    defaultRiskLevel: 'write_reversible',
    description: 'Stage specified files and create a local git commit.',
    parameters: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Commit message' },
        files: { type: 'array', items: { type: 'string' }, description: 'Specific file paths to stage' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Alias for files: specific file paths to stage' },
        all: { type: 'boolean', description: 'Stage all changes in a project workspace (disabled in host repo)' }
      },
      required: ['message']
    },
    execute: async (rawArgs, signal, runOptions) => {
      const args = parseArgs(
        z.object({
          message: z.string().trim().min(1).max(500),
          files: z.array(z.string().min(1)).optional(),
          paths: z.array(z.string().min(1)).optional(),
          all: z.boolean().optional().default(false)
        }),
        rawArgs
      );
      const pathCtx = resolveToolPathContext(runOptions);
      const root = pathCtx.baseDir;
      const explicitFiles = args.files && args.files.length > 0 ? args.files : args.paths;

      if (pathCtx.isHostRepo) {
        if (!explicitFiles || explicitFiles.length === 0) {
          throw new Error('git_commit in host repository mode requires explicit files (git add -A is disabled).');
        }
        const branchRes = await runExecFile('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, signal });
        const branchName = branchRes.stdout.trim();
        if (branchName === 'main' || branchName === 'master') {
          throw new Error(
            `Refusing direct git commit to '${branchName}' in host repository. Create or switch to a feature branch first.`
          );
        }
      }

      if (explicitFiles && explicitFiles.length > 0) {
        const safePaths = explicitFiles.map((p) => resolveSafePath(p, pathCtx.allowedRoots, pathCtx.baseDir));
        const addRes = await runExecFile('git', ['add', '--', ...safePaths], { cwd: root, signal });
        if (addRes.exitCode !== 0) {
          throw new Error(addRes.stderr || 'git add failed');
        }
      } else if (args.all) {
        const addRes = await runExecFile('git', ['add', '-A'], { cwd: root, signal });
        if (addRes.exitCode !== 0) {
          throw new Error(addRes.stderr || 'git add -A failed');
        }
      } else {
        throw new Error('Provide explicit files to stage for git_commit.');
      }

      const commitRes = await runExecFile('git', ['commit', '-m', args.message], { cwd: root, signal });
      if (commitRes.exitCode !== 0) {
        throw new Error(commitRes.stderr || commitRes.stdout || 'git commit failed');
      }
      return { committed: true, output: commitRes.stdout };
    }
  },
  {
    name: 'git_push',
    category: 'git',
    defaultRiskLevel: 'destructive_or_external',
    description: 'Push local commits to a remote repository (external action, requires explicit approval).',
    parameters: {
      type: 'object',
      properties: {
        remote: { type: 'string', description: 'Remote name (default origin)' },
        branch: { type: 'string', description: 'Optional branch name' },
        setUpstream: { type: 'boolean', description: 'Pass -u to set upstream' }
      }
    },
    execute: async (rawArgs, signal) => {
      const safeRef = z.string().regex(/^[a-zA-Z0-9._/-]+$/).refine((v) => !v.startsWith('-'));
      const args = parseArgs(
        z.object({
          remote: safeRef.optional().default('origin'),
          branch: safeRef.optional(),
          setUpstream: z.boolean().optional().default(false)
        }),
        rawArgs
      );
      const gitArgs = ['push'];
      if (args.setUpstream) gitArgs.push('-u');
      gitArgs.push(args.remote);
      if (args.branch) gitArgs.push(args.branch);

      const res = await runExecFile('git', gitArgs, { cwd: getProjectRoot(), timeoutMs: 30_000, signal });
      if (res.exitCode !== 0) {
        throw new Error(res.stderr || res.stdout || 'git push failed');
      }
      return { pushed: true, remote: args.remote, branch: args.branch ?? null, output: res.stdout || res.stderr };
    }
  }
];

export const SYSTEM_TOOL_MAP = new Map(SYSTEM_TOOL_SPECS.map((spec) => [spec.name, spec]));
