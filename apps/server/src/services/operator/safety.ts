import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ToolRiskLevel } from '@sv/shared';
import { config } from '../../config.js';

const SECRET_ENV_KEY_RE = /(KEY|SECRET|PASSWORD|TOKEN|DATABASE_URL|DSN|AUTH|COOKIE|PRIVATE)/i;
const TRIVIAL_VALUES = new Set(['true', 'false', 'yes', 'no', 'null', 'undefined', 'none', 'test', 'dev', 'development', 'production']);

const POSTGRES_URL_RE = /(postgres(?:ql)?:\/\/[^:\s/@"'`]+:)([^@\s/"'`]+)(@)/gi;
const BEARER_RE = /(\bBearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi;
const PEM_PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;

const SENSITIVE_OBJECT_KEY_RE =
  /^(?:password|passwd|secret|api_?key|private_?key|access_?token|refresh_?token|auth_?token|id_?token|bearer|cookie|session_?id|database_?url|dsn|authorization|credentials|client_?secret)$/i;

export function isOperatorEnabled(): boolean {
  const raw = process.env.ASSISTANT_OPERATOR_ENABLED;
  if (raw !== undefined) {
    return ['true', '1', 'yes'].includes(raw.trim().toLowerCase());
  }
  return config.ASSISTANT_OPERATOR_ENABLED;
}

export function getProjectRoot(): string {
  const configured = (process.env.OPERATOR_PROJECT_ROOT ?? config.OPERATOR_PROJECT_ROOT).trim();
  return configured ? path.resolve(configured) : process.cwd();
}

export function getAllowedRoots(override?: string[]): string[] {
  if (override && override.length > 0) {
    if (override.includes('*')) return ['*'];
    return override.map((entry) => path.resolve(getProjectRoot(), entry));
  }
  const raw = (process.env.OPERATOR_ALLOWED_ROOTS ?? config.OPERATOR_ALLOWED_ROOTS).trim();
  if (raw === '*') return ['*'];
  const projectRoot = getProjectRoot();
  if (raw) {
    const parsed = raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => path.resolve(projectRoot, item));
    if (parsed.length > 0) return parsed;
  }
  const defaults = [projectRoot, '/tmp'];
  const sysTmp = os.tmpdir();
  if (!defaults.includes(sysTmp)) defaults.push(sysTmp);
  return defaults;
}

function getActiveSecretValues(): string[] {
  const values: string[] = [];
  for (const [key, val] of Object.entries(process.env)) {
    if (!val || !SECRET_ENV_KEY_RE.test(key)) continue;
    const trimmed = val.trim();
    if (trimmed.length < 5) continue;
    if (TRIVIAL_VALUES.has(trimmed.toLowerCase())) continue;
    values.push(trimmed);
  }
  // Longer secrets first so substrings do not cause partial masking
  values.sort((a, b) => b.length - a.length);
  return values;
}

export function redactText(text: string): string {
  if (!text) return text;
  let out = text;
  out = out.replace(PEM_PRIVATE_KEY_RE, '[REDACTED PRIVATE KEY]');
  out = out.replace(POSTGRES_URL_RE, '$1[REDACTED]$3');
  out = out.replace(BEARER_RE, '$1[REDACTED]');
  for (const secret of getActiveSecretValues()) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

export function redactSecrets(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
  if (depth >= 20) return '[Max Depth]';

  if (Array.isArray(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    return value.map((item) => redactSecrets(item, seen, depth + 1));
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_OBJECT_KEY_RE.test(key) && typeof val === 'string' && val.length > 0) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactSecrets(val, seen, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

export function isSensitiveSecretPath(targetPath: string): boolean {
  const trimmed = targetPath.trim();
  if (!trimmed) return false;

  const expanded =
    trimmed === '~'
      ? os.homedir()
      : trimmed.startsWith('~/')
        ? path.join(os.homedir(), trimmed.slice(2))
        : trimmed;

  const normalized = path.posix.normalize(expanded.replace(/\\/g, '/'));
  const base = path.posix.basename(normalized).toLowerCase();

  // .env and .env.* (except .env.example)
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    return true;
  }

  // Private keys & certs
  if (base.endsWith('.pem') || base.endsWith('.key')) {
    return true;
  }
  if (/^id_(?:rsa|ed25519|ecdsa|dsa)(?:\..+)?$/i.test(base)) {
    return true;
  }

  // System password/environ files
  if (normalized === '/etc/shadow' || normalized === '/etc/gshadow' || normalized === '/etc/master.passwd') {
    return true;
  }
  if (/^\/proc\/[^/]+\/environ$/.test(normalized)) {
    return true;
  }

  // SSH directory (~/.ssh/* or any /.ssh/ segment)
  const sshDir = path.posix.normalize(path.join(os.homedir(), '.ssh').replace(/\\/g, '/'));
  if (
    normalized === sshDir ||
    normalized.startsWith(`${sshDir}/`) ||
    trimmed === '~/.ssh' ||
    trimmed.startsWith('~/.ssh/') ||
    /(?:^|\/)\.ssh(?:\/|$)/.test(normalized)
  ) {
    return true;
  }

  return false;
}

function isWithinRoot(candidate: string, root: string): boolean {
  const resolvedRoot = path.resolve(root);
  const rel = path.relative(resolvedRoot, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function nearestExistingRealpath(targetPath: string): string | null {
  let current = targetPath;
  while (true) {
    try {
      return fs.realpathSync(current);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

export function resolveSafePath(rawPath: string, allowedRoots?: string[]): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Path must be a non-empty string');
  }
  if (rawPath.includes('\0')) {
    throw new Error('Invalid null byte in path');
  }

  const trimmed = rawPath.trim();
  const expanded =
    trimmed === '~'
      ? os.homedir()
      : trimmed.startsWith('~/')
        ? path.join(os.homedir(), trimmed.slice(2))
        : trimmed;

  const projectRoot = getProjectRoot();
  const resolved = path.resolve(projectRoot, expanded);

  if (isSensitiveSecretPath(trimmed) || isSensitiveSecretPath(resolved)) {
    throw new Error(`Access denied to sensitive secret path: ${rawPath}`);
  }

  const roots = getAllowedRoots(allowedRoots);
  const wildcard = roots.includes('*');

  if (!wildcard) {
    const insideLogicalRoot = roots.some((root) => isWithinRoot(resolved, root));
    if (!insideLogicalRoot) {
      throw new Error(`Path "${rawPath}" resolves outside allowed roots (${roots.join(', ')})`);
    }
  }

  // Resolve symlinks to prevent symlink escapes into sensitive paths or outside allowed roots
  let realTarget: string | null = null;
  try {
    realTarget = fs.realpathSync(resolved);
  } catch {
    realTarget = null;
  }

  if (realTarget) {
    if (isSensitiveSecretPath(realTarget)) {
      throw new Error(`Access denied to sensitive secret path: ${rawPath}`);
    }
    if (!wildcard) {
      const insideRealRoot = roots.some((root) => {
        try {
          return isWithinRoot(realTarget!, fs.realpathSync(root));
        } catch {
          return isWithinRoot(realTarget!, root);
        }
      });
      if (!insideRealRoot) {
        throw new Error(`Path "${rawPath}" symlink target is outside allowed roots`);
      }
    }
  } else if (!wildcard) {
    const realAncestor = nearestExistingRealpath(resolved);
    if (realAncestor) {
      const insideRealRoot = roots.some((root) => {
        try {
          return isWithinRoot(realAncestor, fs.realpathSync(root));
        } catch {
          return isWithinRoot(realAncestor, root);
        }
      });
      if (!insideRealRoot) {
        throw new Error(`Path "${rawPath}" parent symlink target is outside allowed roots`);
      }
    }
  }

  return resolved;
}

export async function createBackupBeforeWrite(absPath: string): Promise<string | null> {
  let stat: fs.Stats;
  try {
    stat = await fsPromises.stat(absPath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  const projectRoot = getProjectRoot();
  const rel = path.relative(projectRoot, absPath);
  const safeRel =
    !rel.startsWith('..') && !path.isAbsolute(rel) && rel !== ''
      ? rel
      : path.join('_external', absPath.replace(/^\/+/, '').replace(/\.\./g, '__'));

  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`;
  const backupPath = path.join(projectRoot, '.operator-backups', stamp, safeRel);

  await fsPromises.mkdir(path.dirname(backupPath), { recursive: true });
  await fsPromises.copyFile(absPath, backupPath);
  return backupPath;
}

export async function restoreBackup(backupPath: string, targetPath: string, allowedRoots?: string[]): Promise<void> {
  const safeBackup = resolveSafePath(backupPath, allowedRoots);
  const safeTarget = resolveSafePath(targetPath, allowedRoots);

  const stat = await fsPromises.stat(safeBackup);
  if (!stat.isFile()) {
    throw new Error(`Backup path is not a regular file: ${backupPath}`);
  }

  await fsPromises.mkdir(path.dirname(safeTarget), { recursive: true });
  await fsPromises.copyFile(safeBackup, safeTarget);
}

const DESTRUCTIVE_SHELL_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(?:^|[;&|(\s`])rm\s+/i, reason: 'Removes files or directories (rm)' },
  { pattern: /(?:^|[;&|(\s`])(?:rmdir|shred|unlink)\s+/i, reason: 'Deletes files or directories' },
  { pattern: /(?:^|[;&|(\s`])dd\s+/i, reason: 'Low-level block/disk copy (dd)' },
  { pattern: /(?:^|[;&|(\s`])mkfs(?:\.[a-z0-9]+)?\b/i, reason: 'Formats a filesystem (mkfs)' },
  { pattern: /(?:^|[;&|(\s`])(?:fdisk|parted|wipefs)\b/i, reason: 'Modifies disk partitions' },
  { pattern: /(?:^|[;&|(\s`])(?:shutdown|reboot|poweroff|halt)\b/i, reason: 'Shuts down or reboots host' },
  { pattern: /(?:^|[;&|(\s`])chmod\s+(?:-[A-Za-z]*R|--recursive)\b/i, reason: 'Recursive permission change (chmod -R)' },
  { pattern: /(?:^|[;&|(\s`])(?:chown|chgrp)\b/i, reason: 'Changes file ownership' },
  { pattern: /(?:^|[;&|(\s`])(?:sudo|su|doas)\b/i, reason: 'Privilege escalation command' },
  { pattern: /\b(?:curl|wget)\b[^|]*\|\s*(?:ba)?sh\b/i, reason: 'Pipes remote script directly into shell' },
  { pattern: /\bsystemctl\s+(?:stop|restart|reload|disable|enable|start|mask|unmask)\b/i, reason: 'Changes system service state' },
  { pattern: /\bservice\s+\S+\s+(?:stop|restart|reload|start)\b/i, reason: 'Changes system service state' },
  { pattern: /(?:^|[;&|(\s`])(?:kill|pkill|killall)\b/i, reason: 'Terminates running processes' },
  { pattern: /\bgit\s+push\b/i, reason: 'Pushes commits to remote repository' },
  { pattern: /\bgit\s+reset\s+--hard\b/i, reason: 'Discards uncommitted changes (git reset --hard)' },
  { pattern: /\bgit\s+clean\b/i, reason: 'Deletes untracked files (git clean)' },
  { pattern: /\bgit\s+branch\s+-[dD]\b/i, reason: 'Deletes git branch' },
  { pattern: /\bgit\s+rebase\b/i, reason: 'Rewrites git history (git rebase)' },
  { pattern: /\bnpm\s+publish\b/i, reason: 'Publishes package to registry' },
  { pattern: /\bdocker\s+(?:rm|rmi|stop|kill|system\s+prune)\b/i, reason: 'Destructive/state-changing Docker command' },
  { pattern: /\b(?:dropdb|pg_restore)\b/i, reason: 'Destructive database operation' },
  { pattern: /\bpsql\b[^;&|]*\b(?:DROP|TRUNCATE|DELETE|ALTER|UPDATE|INSERT)\b/i, reason: 'Mutating SQL executed via psql' },
  { pattern: /(?:^|[;&|(\s`])(?:scp|rsync|ssh)\b/i, reason: 'External network transfer or remote shell' },
  { pattern: /\bcurl\b[^|]*(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--request\s+(?:POST|PUT|PATCH|DELETE)|--data|-d\s|-F\s)/i, reason: 'External mutating HTTP request via curl' }
];

const WRITE_SHELL_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\b(?:npm|pnpm|yarn)\s+(?:install|i|ci|update|uninstall|add|remove|run\s+(?:build|migrate|db:))/i, reason: 'Modifies dependencies or builds project' },
  { pattern: /\b(?:pip|pip3)\s+install\b/i, reason: 'Installs Python packages' },
  { pattern: /\bgit\s+(?:add|commit|checkout|switch|stash|merge|tag|fetch|pull|clone|init)\b/i, reason: 'Modifies local git state' },
  { pattern: /(?:^|[;&|(\s`])(?:mkdir|touch|cp|mv|ln|tee|chmod)\b/i, reason: 'Writes or modifies workspace files' },
  { pattern: /\b(?:sed|perl)\s+-i\b/i, reason: 'Edits file in place' },
  { pattern: /(?:^|[^2&])>{1,2}\s*[^&\s]/, reason: 'Redirects output to a file' },
  { pattern: /\b(?:tsc|vite|esbuild|make|cargo\s+build|go\s+build)\b/i, reason: 'Builds workspace artifacts' }
];

const READ_SHELL_PREFIXES =
  /^(?:ls|ll|la|dir|cat|head|tail|less|more|rg|grep|egrep|fgrep|ag|pwd|whoami|id|uname|hostname|date|uptime|df|du|free|ps|ss|netstat|ip|which|whereis|command\s+-v|type|stat|file|wc|sort|uniq|diff|echo|printf|true|false|test|\[|basename|dirname|realpath|readlink|jq|yq|tree|lsof|pgrep)\b/i;

function splitShellSegments(command: string): string[] {
  return command
    .split(/(?:\|\||&&|[;\n|])+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function isReadOnlyShellSegment(segment: string): boolean {
  if (/\b(?:find)\b/i.test(segment)) {
    return !/\s-(?:delete|exec|execdir|ok)\b/i.test(segment);
  }
  if (/^git\s+(?:status|log|diff|show|branch|rev-parse|describe|remote\s+-v|ls-files|config\s+--get|config\s+--list)\b/i.test(segment)) {
    return !/\bbranch\s+-[dDmM]\b/.test(segment);
  }
  if (/^systemctl\s+(?:status|is-active|is-enabled|list-units)\b/i.test(segment)) {
    return true;
  }
  if (/^journalctl\b/i.test(segment)) {
    return !/\s--(?:vacuum|rotate|flush)\b/i.test(segment);
  }
  if (/^(?:node|npm|npx|tsx|python3?|go|rustc|cargo|docker|psql)\s+(?:-v|--version|-V|version|info)\b/i.test(segment)) {
    return true;
  }
  if (/^npm\s+(?:run\s+(?:typecheck|lint|test)|test|ls|list|outdated|audit)\b/i.test(segment)) {
    return !/--fix\b/i.test(segment);
  }
  if (/^(?:node\s+--import\s+tsx\s+--test|npx\s+tsc\s+--noEmit|tsc\s+--noEmit)\b/i.test(segment)) {
    return true;
  }
  return READ_SHELL_PREFIXES.test(segment);
}

export function classifyShellCommandRisk(command: string): { riskLevel: ToolRiskLevel; reason: string } {
  const trimmed = command.trim();
  if (!trimmed) {
    return { riskLevel: 'read', reason: 'Empty command' };
  }

  for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { riskLevel: 'destructive_or_external', reason: rule.reason };
    }
  }

  // Command substitution $(...) or backticks could hide writes/mutations
  if (/\$\([^)]+\)|`[^`]+`/.test(trimmed)) {
    return { riskLevel: 'write_reversible', reason: 'Command contains subshell substitution' };
  }

  for (const rule of WRITE_SHELL_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { riskLevel: 'write_reversible', reason: rule.reason };
    }
  }

  const segments = splitShellSegments(trimmed);
  if (segments.length > 0 && segments.every(isReadOnlyShellSegment)) {
    return { riskLevel: 'read', reason: 'Read-only inspection or test command' };
  }

  return { riskLevel: 'write_reversible', reason: 'Command may modify workspace state' };
}

function stripSqlComments(sqlText: string): string {
  return sqlText
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .trim();
}

const DESTRUCTIVE_SQL_KEYWORD_RE =
  /\b(DROP|TRUNCATE|DELETE|ALTER|UPDATE|INSERT|CREATE|GRANT|REVOKE|MERGE|COPY|VACUUM|REINDEX|CLUSTER|LOCK|CALL|DO|SET\s+ROLE|SET\s+SESSION)\b/i;

export function classifySqlRisk(sqlQuery: string): { riskLevel: ToolRiskLevel; reason: string } {
  const cleaned = stripSqlComments(sqlQuery);
  if (!cleaned) {
    return { riskLevel: 'read', reason: 'Empty SQL query' };
  }

  const keywordMatch = cleaned.match(DESTRUCTIVE_SQL_KEYWORD_RE);
  if (keywordMatch) {
    return {
      riskLevel: 'destructive_or_external',
      reason: `SQL contains mutating or DDL keyword (${keywordMatch[1].toUpperCase()})`
    };
  }

  const statements = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  if (statements.length === 0) {
    return { riskLevel: 'read', reason: 'Empty SQL query' };
  }

  for (const stmt of statements) {
    if (!/^(?:SELECT|WITH|EXPLAIN|SHOW)\b/i.test(stmt)) {
      return {
        riskLevel: 'destructive_or_external',
        reason: 'SQL statement is not a read-only SELECT/EXPLAIN/SHOW query'
      };
    }
  }

  return { riskLevel: 'read', reason: 'Read-only SQL query' };
}
