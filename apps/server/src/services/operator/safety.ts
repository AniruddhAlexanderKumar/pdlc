import { randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import net from 'node:net';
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

const FORBIDDEN_WORKSPACE_PREFIXES = ['/etc', '/root', '/proc', '/sys'] as const;

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '100.100.100.200',
  'fd00:ec2::254'
]);

const BLOCKED_LOOPBACK_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback'
]);

export function isOperatorEnabled(): boolean {
  if (config.isProd) return false;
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

export function getProjectWorkspacesRoot(): string {
  const configured = (process.env.PROJECT_WORKSPACES_ROOT ?? config.PROJECT_WORKSPACES_ROOT).trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(os.tmpdir(), 'orbit-project-workspaces');
}

function safeSegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error('Invalid workspace or project identifier segment');
  }
  return cleaned;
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

export function sanitizeSubprocessEnv(
  extraEnv?: Record<string, string>,
  sandboxHome?: string
): Record<string, string> {
  const env: Record<string, string> = {
    PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    LANG: process.env.LANG || 'C.UTF-8',
    ...(process.env.LC_ALL ? { LC_ALL: process.env.LC_ALL } : {}),
    TERM: process.env.TERM || 'xterm-256color',
    NODE_ENV: 'development',
    HOME: sandboxHome || '/tmp',
    TMPDIR: '/tmp'
  };
  if (extraEnv) {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (
        typeof v === 'string' &&
        !/^(?:DATABASE_URL|AI_API_KEY|AI_NVIDIA_API_KEY|SV_FOUNDER_|ASSISTANT_|OPERATOR_|PROJECT_WORKSPACES_ROOT)/i.test(k)
      ) {
        if ((k === 'HOME' || k === 'TMPDIR') && sandboxHome) continue;
        env[k] = v;
      }
    }
  }
  return env;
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
  const lowerNormalized = normalized.toLowerCase();
  const base = path.posix.basename(lowerNormalized);

  // .env and .env.* (except .env.example)
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    return true;
  }

  // Private keys & certs
  if (base.endsWith('.pem') || base.endsWith('.key')) {
    return true;
  }
  if (/^id_rsa(?:[._-].*)?$/i.test(base) || /^id_(?:ed25519|ecdsa|dsa)(?:\..+)?$/i.test(base)) {
    return true;
  }

  // System password/environ files
  if (
    lowerNormalized === '/etc/shadow' ||
    lowerNormalized === '/etc/gshadow' ||
    lowerNormalized === '/etc/passwd' ||
    lowerNormalized === '/etc/master.passwd'
  ) {
    return true;
  }
  if (/^\/proc\/[^/]+\/environ$/.test(lowerNormalized)) {
    return true;
  }

  // Sensitive dotfiles and directories (.ssh, .aws, .kube, .git/config, .npmrc, .netrc)
  if (/(?:^|\/)\.(?:ssh|aws|kube)(?:\/|$)/.test(lowerNormalized)) {
    return true;
  }
  if (/(?:^|\/)\.git\/config$/.test(lowerNormalized)) {
    return true;
  }
  if (base === '.npmrc' || base === '.netrc') {
    return true;
  }

  for (const dirName of ['.ssh', '.aws', '.kube']) {
    const homeSub = path.posix.normalize(path.join(os.homedir(), dirName).replace(/\\/g, '/')).toLowerCase();
    if (lowerNormalized === homeSub || lowerNormalized.startsWith(`${homeSub}/`)) {
      return true;
    }
  }

  return false;
}

export function isWithinRoot(candidate: string, root: string): boolean {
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

export function resolveProjectWorkspaceRoot(
  workspaceId: string,
  projectId: string,
  dbWorkspaceRoot?: string | null
): string {
  const trimmed = dbWorkspaceRoot?.trim();
  if (!trimmed) {
    return path.join(getProjectWorkspacesRoot(), safeSegment(workspaceId), safeSegment(projectId));
  }

  if (trimmed.includes('\0') || !path.isAbsolute(trimmed)) {
    throw new Error(`Invalid project workspace root: ${trimmed}`);
  }

  const normalized = path.resolve(trimmed);
  if (normalized === '/') {
    throw new Error('Project workspace root cannot be filesystem root');
  }
  for (const prefix of FORBIDDEN_WORKSPACE_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      throw new Error(`Forbidden project workspace root: ${normalized}`);
    }
  }

  const serverCwd = path.resolve(process.cwd());
  const serverEnvPath = path.join(serverCwd, '.env');
  const workspacesRoot = getProjectWorkspacesRoot();
  if (
    normalized === serverCwd ||
    isWithinRoot(serverCwd, normalized) ||
    isWithinRoot(serverEnvPath, normalized) ||
    (isWithinRoot(normalized, serverCwd) && !isWithinRoot(normalized, workspacesRoot))
  ) {
    throw new Error('Project workspace root cannot point to or contain the server repository or .env');
  }

  const allowed = getAllowedRoots();
  const wildcard = allowed.includes('*');
  const insideAllowed =
    wildcard ||
    isWithinRoot(normalized, workspacesRoot) ||
    allowed.some((root) => isWithinRoot(normalized, root));
  if (!insideAllowed) {
    throw new Error(`Project workspace root "${normalized}" is outside allowed workspace roots`);
  }

  const realAncestor = nearestExistingRealpath(normalized);
  if (realAncestor) {
    for (const prefix of FORBIDDEN_WORKSPACE_PREFIXES) {
      if (realAncestor === prefix || realAncestor.startsWith(`${prefix}/`)) {
        throw new Error(`Forbidden project workspace realpath: ${realAncestor}`);
      }
    }
    if (
      realAncestor === serverCwd ||
      isWithinRoot(serverCwd, realAncestor) ||
      isWithinRoot(serverEnvPath, realAncestor)
    ) {
      throw new Error('Project workspace realpath cannot target server repository');
    }
    if (!wildcard) {
      const realAllowed = [workspacesRoot, ...allowed].some((root) => {
        try {
          return isWithinRoot(realAncestor, fs.realpathSync(root));
        } catch {
          return isWithinRoot(realAncestor, root);
        }
      });
      if (!realAllowed) {
        throw new Error(`Project workspace symlink target "${realAncestor}" is outside allowed roots`);
      }
    }
  }

  return normalized;
}

export async function ensureProjectWorkspaceDir(
  workspaceId: string,
  projectId: string,
  dbWorkspaceRoot?: string | null
): Promise<string> {
  const dir = resolveProjectWorkspaceRoot(workspaceId, projectId, dbWorkspaceRoot);
  await fsPromises.mkdir(dir, { recursive: true });
  return dir;
}

export function resolveSafePath(rawPath: string, allowedRoots?: string[], defaultBaseDir?: string): string {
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

  const baseDir = defaultBaseDir ? path.resolve(defaultBaseDir) : getProjectRoot();
  const resolved = path.resolve(baseDir, expanded);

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

export async function createBackupBeforeWrite(absPath: string, backupRootDir?: string): Promise<string | null> {
  let stat: fs.Stats;
  try {
    stat = await fsPromises.stat(absPath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  const baseRoot = backupRootDir ? path.resolve(backupRootDir) : getProjectRoot();
  const backupFolder = backupRootDir ? '.orbit-backups' : '.operator-backups';
  const rel = path.relative(baseRoot, absPath);
  const safeRel =
    !rel.startsWith('..') && !path.isAbsolute(rel) && rel !== ''
      ? rel
      : path.join('_external', absPath.replace(/^\/+/, '').replace(/\.\./g, '__'));

  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`;
  const backupPath = path.join(baseRoot, backupFolder, stamp, safeRel);

  await fsPromises.mkdir(path.dirname(backupPath), { recursive: true });
  await fsPromises.copyFile(absPath, backupPath);
  return backupPath;
}

export async function restoreBackup(
  backupPath: string,
  targetPath: string,
  allowedRoots?: string[],
  defaultBaseDir?: string
): Promise<void> {
  const safeBackup = resolveSafePath(backupPath, allowedRoots, defaultBaseDir);
  const safeTarget = resolveSafePath(targetPath, allowedRoots, defaultBaseDir);

  const stat = await fsPromises.stat(safeBackup);
  if (!stat.isFile()) {
    throw new Error(`Backup path is not a regular file: ${backupPath}`);
  }

  await fsPromises.mkdir(path.dirname(safeTarget), { recursive: true });
  await fsPromises.copyFile(safeBackup, safeTarget);
}

// ── Network / SSRF Protection ──────────────────────────────────────────────

function stripBracketsAndZone(host: string): string {
  let clean = host.trim().toLowerCase();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) {
    clean = clean.slice(0, zoneIdx);
  }
  return clean;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const octets = parts.map((p) => Number.parseInt(p, 10));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = octets;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function expandIpv6Groups(ip: string): number[] | null {
  const lower = ip.toLowerCase();
  // Handle IPv4-mapped IPv6 like ::ffff:127.0.0.1
  const lastColon = lower.lastIndexOf(':');
  let working = lower;
  let tailGroups: number[] = [];
  if (lastColon !== -1 && lower.slice(lastColon + 1).includes('.')) {
    const ipv4Part = lower.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Part)) return null;
    const octets = ipv4Part.split('.').map((n) => Number.parseInt(n, 10));
    tailGroups = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]];
    working = lower.slice(0, lastColon);
    if (working.endsWith(':')) working = working.slice(0, -1);
  }

  const dblIdx = working.indexOf('::');
  const targetGroups = 8 - tailGroups.length;
  let head: string[] = [];
  let tail: string[] = [];
  if (dblIdx !== -1) {
    const left = working.slice(0, dblIdx);
    const right = working.slice(dblIdx + 2);
    head = left ? left.split(':') : [];
    tail = right ? right.split(':') : [];
    const missing = targetGroups - (head.length + tail.length);
    if (missing < 0) return null;
    const zeros = new Array<string>(missing).fill('0');
    head = [...head, ...zeros, ...tail];
  } else {
    head = working ? working.split(':') : [];
    if (head.length !== targetGroups) return null;
  }

  const parsed = head.map((g) => Number.parseInt(g, 16));
  if (parsed.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return [...parsed, ...tailGroups];
}

function isBlockedIpv6(ip: string): boolean {
  const groups = expandIpv6Groups(ip);
  if (!groups) return true;

  // Unspecified (::)
  if (groups.every((g) => g === 0)) return true;
  // Loopback (::1)
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true;
  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::0:0/96
  const isV4Mapped =
    groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0);
  if (isV4Mapped) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    const d = groups[7] & 0xff;
    return isBlockedIpv4(`${a}.${b}.${c}.${d}`);
  }
  // Link-local fe80::/10
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // Unique Local Address fc00::/7
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // Multicast ff00::/8
  if ((groups[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedNetworkHostOrIp(rawHost: string): boolean {
  const clean = stripBracketsAndZone(rawHost);
  if (!clean) return true;
  if (BLOCKED_METADATA_HOSTS.has(clean)) return true;
  if (BLOCKED_LOOPBACK_HOSTS.has(clean) || clean.endsWith('.localhost')) return true;
  if (clean.endsWith('.internal') || clean.endsWith('.local')) return true;

  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) return isBlockedIpv4(clean);
  if (ipVersion === 6) return isBlockedIpv6(clean);
  return false;
}

export async function assertSafeNetworkTarget(hostname: string): Promise<void> {
  const clean = stripBracketsAndZone(hostname);
  if (isBlockedNetworkHostOrIp(clean)) {
    throw new Error(`Access to private, loopback, or metadata host '${hostname}' is blocked.`);
  }
  if (net.isIP(clean)) return;

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(clean, { all: true });
  } catch {
    return;
  }
  for (const addr of resolved) {
    if (isBlockedNetworkHostOrIp(addr.address)) {
      throw new Error(`Host '${hostname}' resolved to blocked private/loopback/metadata IP '${addr.address}'.`);
    }
  }
}

export async function safeFetchWithSsrfGuard(
  rawUrl: string,
  init: RequestInit = {},
  options: { maxRedirects?: number; allowedProtocols?: readonly string[] } = {}
): Promise<{ response: Response; finalUrl: string }> {
  const allowedProtocols = options.allowedProtocols ?? ['http:', 'https:'];
  const maxRedirects = options.maxRedirects ?? 5;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new Error(`Invalid URL: ${currentUrl}`);
    }
    if (!allowedProtocols.includes(parsed.protocol)) {
      throw new Error(`Blocked URL protocol: ${parsed.protocol}`);
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs with embedded credentials are blocked.');
    }

    await assertSafeNetworkTarget(parsed.hostname);

    const response = await fetch(parsed.toString(), {
      ...init,
      redirect: 'manual'
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: parsed.toString() };
      }
      if (hop === maxRedirects) {
        throw new Error(`Too many HTTP redirects (max ${maxRedirects}).`);
      }
      const nextUrl = new URL(location, parsed);
      if (!allowedProtocols.includes(nextUrl.protocol)) {
        throw new Error(`Redirect to disallowed protocol '${nextUrl.protocol}' is blocked.`);
      }
      await assertSafeNetworkTarget(nextUrl.hostname);
      currentUrl = nextUrl.toString();
      continue;
    }

    return { response, finalUrl: parsed.toString() };
  }

  throw new Error('Redirect handling failed.');
}

// ── Shell & SQL Risk Classification ────────────────────────────────────────

const DESTRUCTIVE_SHELL_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /(?:^|[;&|(\s`])rm(?:\s|$)/i, reason: 'Removes files or directories (rm)' },
  { pattern: /(?:^|[;&|(\s`])(?:rmdir|shred|unlink)(?:\s|$)/i, reason: 'Deletes files or directories' },
  { pattern: /(?:^|[;&|(\s`])dd(?:\s|$)/i, reason: 'Low-level block/disk copy (dd)' },
  { pattern: /(?:^|[;&|(\s`])mkfs(?:\.[a-z0-9]+)?\b/i, reason: 'Formats a filesystem (mkfs)' },
  { pattern: /(?:^|[;&|(\s`])(?:fdisk|parted|wipefs)\b/i, reason: 'Modifies disk partitions' },
  { pattern: /(?:^|[;&|(\s`])(?:shutdown|reboot|poweroff|halt)\b/i, reason: 'Shuts down or reboots host' },
  { pattern: /(?:^|[;&|(\s`])chmod\s+(?:-[A-Za-z]*R|--recursive)\b/i, reason: 'Recursive permission change (chmod -R)' },
  { pattern: /(?:^|[;&|(\s`])(?:chown|chgrp)\b/i, reason: 'Changes file ownership' },
  { pattern: /(?:^|[;&|(\s`])(?:sudo|su|doas)\b/i, reason: 'Privilege escalation command' },
  { pattern: /(?:^|[;&|(\s`])(?:\/usr\/bin\/|\/bin\/)?(?:env|printenv)(?:\s|$)/i, reason: 'Inspects process environment variables' },
  { pattern: /(?:^|[;&|(\s`])export(?:\s|$)/i, reason: 'Inspects or modifies exported environment variables' },
  { pattern: /(?:^|[;&|(\s`])systemctl\b/i, reason: 'Interacts with systemd services (systemctl)' },
  { pattern: /\bpython3?\s+(?:-[A-Za-z]*c|--command)\b/i, reason: 'Inline Python execution (python -c)' },
  { pattern: /\bnode\s+(?:-[A-Za-z]*[ep]|--eval|--print)\b/i, reason: 'Inline Node.js execution (node -e)' },
  { pattern: /\b(?:curl|wget)\b[^|]*\|\s*(?:ba)?sh\b/i, reason: 'Pipes remote script directly into shell' },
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

const RISK_RANK: Record<ToolRiskLevel, number> = {
  read: 0,
  write_reversible: 1,
  destructive_or_external: 2
};

function splitShellSegments(command: string): string[] {
  return command
    .split(/(?:\|\||&&|[;\n|])+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function extractSubshellBodies(command: string): string[] {
  const bodies: string[] = [];
  const backtickRe = /`([^`]+)`/g;
  let match: RegExpExecArray | null;
  while ((match = backtickRe.exec(command)) !== null) {
    if (match[1].trim()) bodies.push(match[1].trim());
  }

  for (let i = 0; i < command.length - 1; i++) {
    if (command[i] === '$' && command[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      while (j < command.length && depth > 0) {
        if (command[j] === '(') depth++;
        else if (command[j] === ')') depth--;
        j++;
      }
      if (depth === 0) {
        const inner = command.slice(i + 2, j - 1).trim();
        if (inner) bodies.push(inner);
      }
    }
  }
  return bodies;
}

function segmentTouchesSensitivePath(segment: string): boolean {
  const rawTokens = segment.split(/\s+/).filter(Boolean);
  for (const rawTok of rawTokens) {
    const cleaned = rawTok.replace(/^['"`(]+|['"`),;]+$/g, '');
    if (!cleaned) continue;
    if (isSensitiveSecretPath(cleaned)) return true;
    const eqIdx = cleaned.indexOf('=');
    if (eqIdx > 0 && eqIdx < cleaned.length - 1) {
      const rhs = cleaned.slice(eqIdx + 1).replace(/^['"]+|['"]+$/g, '');
      if (isSensitiveSecretPath(rhs)) return true;
    }
  }
  return false;
}

function isReadOnlyShellSegment(segment: string): boolean {
  if (/\b(?:find)\b/i.test(segment)) {
    return !/\s-(?:delete|exec|execdir|ok|fprint|fprintf|fls)\b/i.test(segment);
  }
  if (/^git\s+(?:status|log|diff|show|branch|rev-parse|describe|remote\s+-v|ls-files|config\s+--get|config\s+--list)\b/i.test(segment)) {
    return !/\bbranch\s+-[dDmM]\b/.test(segment);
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

function classifySingleSegment(segment: string): { riskLevel: ToolRiskLevel; reason: string } {
  if (segmentTouchesSensitivePath(segment)) {
    return { riskLevel: 'destructive_or_external', reason: 'Command references a sensitive secret path' };
  }
  for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
    if (rule.pattern.test(segment)) {
      return { riskLevel: 'destructive_or_external', reason: rule.reason };
    }
  }
  for (const rule of WRITE_SHELL_PATTERNS) {
    if (rule.pattern.test(segment)) {
      return { riskLevel: 'write_reversible', reason: rule.reason };
    }
  }
  if (isReadOnlyShellSegment(segment)) {
    return { riskLevel: 'read', reason: 'Read-only inspection or test command' };
  }
  return { riskLevel: 'write_reversible', reason: 'Command may modify workspace state' };
}

export function classifyShellCommandRisk(command: string): { riskLevel: ToolRiskLevel; reason: string } {
  const trimmed = command.trim();
  if (!trimmed) {
    return { riskLevel: 'read', reason: 'Empty command' };
  }

  let highest: { riskLevel: ToolRiskLevel; reason: string } = {
    riskLevel: 'read',
    reason: 'Read-only inspection or test command'
  };

  const elevate = (candidate: { riskLevel: ToolRiskLevel; reason: string }) => {
    if (RISK_RANK[candidate.riskLevel] > RISK_RANK[highest.riskLevel]) {
      highest = candidate;
    }
  };

  // Check whole command for cross-pipe patterns like curl ... | sh
  for (const rule of DESTRUCTIVE_SHELL_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      elevate({ riskLevel: 'destructive_or_external', reason: rule.reason });
    }
  }

  const subshells = extractSubshellBodies(trimmed);
  if (subshells.length > 0) {
    elevate({ riskLevel: 'write_reversible', reason: 'Command contains subshell substitution' });
  }

  const allSegments = [...splitShellSegments(trimmed)];
  for (const body of subshells) {
    allSegments.push(...splitShellSegments(body));
  }

  for (const segment of allSegments) {
    elevate(classifySingleSegment(segment));
    if (highest.riskLevel === 'destructive_or_external') {
      return highest;
    }
  }

  return highest;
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
