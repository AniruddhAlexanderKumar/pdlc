import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { z } from 'zod';
import type { OperatorMcpServerStatus } from '@sv/shared';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { getProjectRoot, redactSecrets, redactText } from './safety.js';

const mcpServerConfigSchema = z.object({
  name: z.string().trim().min(1).max(64),
  transport: z.enum(['stdio', 'http']),
  command: z.string().trim().min(1).optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  url: z.string().url().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  timeoutMs: z.number().int().min(500).max(120_000).optional()
});

export type ExternalMcpServerConfig = z.infer<typeof mcpServerConfigSchema>;

export interface ExternalMcpToolEntry {
  qualifiedName: string;
  serverName: string;
  remoteToolName: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface McpToolWire {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

const DISCOVERY_CACHE_TTL_MS = 30_000;
const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200'
]);

function isBlockedMcpUrl(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'Invalid MCP server URL';
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    return `Blocked metadata host: ${host}`;
  }
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    return 'HTTP MCP servers must use https:// or localhost http://';
  }
  if (parsed.username || parsed.password) {
    return 'MCP server URL must not contain embedded credentials';
  }
  return null;
}

export function parseExternalMcpConfigs(): ExternalMcpServerConfig[] {
  const raw = (process.env.OPERATOR_MCP_SERVERS ?? config.OPERATOR_MCP_SERVERS).trim();
  if (!raw) return [];
  try {
    const parsedJson = JSON.parse(raw);
    const parsed = z.array(mcpServerConfigSchema).safeParse(parsedJson);
    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues.length }, 'Invalid OPERATOR_MCP_SERVERS configuration');
      return [];
    }
    return parsed.data;
  } catch {
    logger.warn('OPERATOR_MCP_SERVERS is not valid JSON');
    return [];
  }
}

function sanitizeIdentifier(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '') || 'tool';
}

function normalizeInputSchema(schema: Record<string, unknown> | undefined): ExternalMcpToolEntry['inputSchema'] {
  const props =
    schema && typeof schema.properties === 'object' && schema.properties !== null && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : {};
  const required = Array.isArray(schema?.required)
    ? schema.required.filter((item): item is string => typeof item === 'string')
    : undefined;
  return {
    type: 'object',
    properties: props,
    ...(required && required.length > 0 ? { required } : {})
  };
}

class StdioMcpConnection {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private nextId = 1;
  private initialized = false;
  private pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

  constructor(private readonly cfg: ExternalMcpServerConfig) {}

  private ensureProcess(): ChildProcessWithoutNullStreams {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }
    if (!this.cfg.command) {
      throw new Error(`MCP stdio server "${this.cfg.name}" is missing command`);
    }
    const child = spawn(this.cfg.command, this.cfg.args ?? [], {
      cwd: getProjectRoot(),
      env: this.cfg.env ? { ...process.env, ...this.cfg.env } : process.env,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    child.unref();

    this.proc = child;
    this.initialized = false;
    this.buffer = '';

    child.stdout.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed) as JsonRpcResponse;
          if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id)!;
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error) {
              entry.reject(new Error(redactText(msg.error.message || 'MCP server error')));
            } else {
              entry.resolve(msg.result);
            }
          }
        } catch {
          // Ignore non-JSON stdout noise
        }
      }
    });

    child.once('error', (err) => {
      this.rejectAll(new Error(redactText(err.message)));
      this.proc = null;
      this.initialized = false;
    });

    child.once('close', (code) => {
      this.rejectAll(new Error(`MCP stdio server "${this.cfg.name}" exited with code ${code ?? 'null'}`));
      this.proc = null;
      this.initialized = false;
    });

    return child;
  }

  private rejectAll(err: Error) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  private async request(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    const proc = this.ensureProcess();
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      proc.stdin.write(payload, (err) => {
        if (err) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(new Error(redactText(err.message)));
        }
      });
    });
  }

  private notify(method: string, params: Record<string, unknown>) {
    if (!this.proc || this.proc.killed || this.proc.exitCode !== null) return;
    try {
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    } catch {
      // Ignore notification write errors
    }
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized && this.proc && this.proc.exitCode === null) return;
    const timeoutMs = this.cfg.timeoutMs ?? 6_000;
    await this.request(
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'sv-operator', version: '1.0.0' }
      },
      timeoutMs
    );
    this.notify('notifications/initialized', {});
    this.initialized = true;
  }

  async listTools(): Promise<McpToolWire[]> {
    await this.ensureInitialized();
    const res = (await this.request('tools/list', {}, this.cfg.timeoutMs ?? 6_000)) as { tools?: McpToolWire[] } | null;
    return Array.isArray(res?.tools) ? res.tools : [];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureInitialized();
    return this.request('tools/call', { name, arguments: args }, this.cfg.timeoutMs ?? 30_000);
  }

  close() {
    this.rejectAll(new Error('MCP client shutting down'));
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      try {
        this.proc.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
    this.proc = null;
    this.initialized = false;
  }
}

async function httpJsonRpc(
  cfg: ExternalMcpServerConfig,
  method: string,
  params: Record<string, unknown>,
  timeoutMs: number
): Promise<unknown> {
  if (!cfg.url) {
    throw new Error(`MCP HTTP server "${cfg.name}" is missing url`);
  }
  const urlErr = isBlockedMcpUrl(cfg.url);
  if (urlErr) {
    throw new Error(urlErr);
  }

  const response = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(cfg.headers ?? {})
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from MCP server "${cfg.name}"`);
  }

  const contentType = response.headers.get('content-type') || '';
  const rawBody = await response.text();
  let parsed: JsonRpcResponse | null = null;

  if (contentType.includes('text/event-stream')) {
    const dataLines = rawBody
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((line) => line && line !== '[DONE]');
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        parsed = JSON.parse(dataLines[i]) as JsonRpcResponse;
        break;
      } catch {
        // Try previous event line
      }
    }
  } else {
    parsed = JSON.parse(rawBody) as JsonRpcResponse;
  }

  if (!parsed) {
    throw new Error(`Invalid JSON-RPC response from MCP server "${cfg.name}"`);
  }
  if (parsed.error) {
    throw new Error(redactText(parsed.error.message || 'MCP server error'));
  }
  return parsed.result;
}

const stdioClients = new Map<string, StdioMcpConnection>();
let exitHookRegistered = false;

export function shutdownMcpClients() {
  for (const client of stdioClients.values()) {
    client.close();
  }
  stdioClients.clear();
}

function getStdioClient(cfg: ExternalMcpServerConfig): StdioMcpConnection {
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once('exit', shutdownMcpClients);
    process.once('SIGTERM', shutdownMcpClients);
  }
  let existing = stdioClients.get(cfg.name);
  if (!existing) {
    existing = new StdioMcpConnection(cfg);
    stdioClients.set(cfg.name, existing);
  }
  return existing;
}

let cachedDiscovery: {
  key: string;
  capturedAt: number;
  servers: OperatorMcpServerStatus[];
  tools: ExternalMcpToolEntry[];
} | null = null;

export async function discoverExternalMcpTools(forceRefresh = false): Promise<{
  servers: OperatorMcpServerStatus[];
  tools: ExternalMcpToolEntry[];
}> {
  const rawEnv = (process.env.OPERATOR_MCP_SERVERS ?? config.OPERATOR_MCP_SERVERS).trim();
  if (!rawEnv) {
    return { servers: [], tools: [] };
  }

  if (
    !forceRefresh &&
    cachedDiscovery &&
    cachedDiscovery.key === rawEnv &&
    Date.now() - cachedDiscovery.capturedAt < DISCOVERY_CACHE_TTL_MS
  ) {
    return {
      servers: cachedDiscovery.servers.map((s) => ({ ...s })),
      tools: [...cachedDiscovery.tools]
    };
  }

  const configs = parseExternalMcpConfigs();
  const servers: OperatorMcpServerStatus[] = [];
  const tools: ExternalMcpToolEntry[] = [];

  for (const cfg of configs) {
    try {
      let rawTools: McpToolWire[] = [];
      if (cfg.transport === 'stdio') {
        const client = getStdioClient(cfg);
        rawTools = await client.listTools();
      } else {
        const timeoutMs = cfg.timeoutMs ?? 6_000;
        await httpJsonRpc(
          cfg,
          'initialize',
          {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'sv-operator', version: '1.0.0' }
          },
          timeoutMs
        ).catch(() => undefined);
        const listRes = (await httpJsonRpc(cfg, 'tools/list', {}, timeoutMs)) as { tools?: McpToolWire[] } | null;
        rawTools = Array.isArray(listRes?.tools) ? listRes.tools : [];
      }

      const safeServer = sanitizeIdentifier(cfg.name);
      for (const t of rawTools) {
        if (!t || typeof t.name !== 'string' || !t.name.trim()) continue;
        const safeTool = sanitizeIdentifier(t.name);
        tools.push({
          qualifiedName: `mcp__${safeServer}__${safeTool}`,
          serverName: cfg.name,
          remoteToolName: t.name,
          description: t.description ? `[MCP:${cfg.name}] ${t.description}` : `[MCP:${cfg.name}] ${t.name}`,
          inputSchema: normalizeInputSchema(t.inputSchema)
        });
      }

      servers.push({
        name: cfg.name,
        transport: cfg.transport,
        connected: true,
        toolCount: rawTools.length,
        error: null
      });
    } catch (err) {
      servers.push({
        name: cfg.name,
        transport: cfg.transport,
        connected: false,
        toolCount: 0,
        error: redactText((err as Error).message)
      });
    }
  }

  cachedDiscovery = {
    key: rawEnv,
    capturedAt: Date.now(),
    servers,
    tools
  };

  return { servers, tools };
}

export async function callExternalMcpTool(qualifiedName: string, args: Record<string, unknown>): Promise<unknown> {
  const { tools } = await discoverExternalMcpTools();
  const entry = tools.find((t) => t.qualifiedName === qualifiedName);
  if (!entry) {
    throw new Error(`External MCP tool "${qualifiedName}" is not available`);
  }

  const cfg = parseExternalMcpConfigs().find((c) => c.name === entry.serverName);
  if (!cfg) {
    throw new Error(`MCP server "${entry.serverName}" configuration not found`);
  }

  const result =
    cfg.transport === 'stdio'
      ? await getStdioClient(cfg).callTool(entry.remoteToolName, args)
      : await httpJsonRpc(cfg, 'tools/call', { name: entry.remoteToolName, arguments: args }, cfg.timeoutMs ?? 30_000);

  return redactSecrets(result);
}
