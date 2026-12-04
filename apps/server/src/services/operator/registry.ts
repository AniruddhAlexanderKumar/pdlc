import {
  TOOL_CATEGORIES,
  type AssistantMode,
  type OperatorCapabilitySummary,
  type OperatorMcpServerStatus,
  type OperatorToolDescriptor,
  type OperatorPolicy,
  type Role,
  type ToolCategory,
  type ToolRiskLevel,
  type WorkspaceMode
} from '@sv/shared';
import { config } from '../../config.js';
import { callExternalMcpTool, discoverExternalMcpTools, type ExternalMcpToolEntry } from './mcp-client.js';
import {
  getAllowedRoots,
  getProjectRoot,
  isOperatorEnabled,
  redactSecrets,
  redactText
} from './safety.js';
import { SYSTEM_TOOL_MAP, SYSTEM_TOOL_SPECS } from './tools-system.js';
import { WORKSPACE_TOOL_MAP, WORKSPACE_TOOL_SPECS } from './tools-workspace.js';

export interface ToolExecutionActor {
  workspaceId: string;
  userId: string;
  role?: Role | string;
  workspaceMode?: WorkspaceMode | string;
  isAdmin?: boolean;
}

export interface ToolExecutionContext {
  actor: ToolExecutionActor;
  mode: AssistantMode;
  policy: OperatorPolicy;
  conversationId?: string;
  runId?: string;
  signal?: AbortSignal;
}

export interface OpenAiToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required?: string[];
      additionalProperties?: boolean;
    };
  };
}

export interface ResolvedToolCallPlan {
  toolName: string;
  category: ToolCategory;
  riskLevel: ToolRiskLevel;
  reason: string;
  redactedArgs: Record<string, unknown>;
  requiresApproval: boolean;
  blockedByPolicy: boolean;
  blockReason?: string;
}

export interface ToolExecutionOutput {
  ok: boolean;
  result: unknown;
  errorText?: string;
  backupPath?: string | null;
  durationMs: number;
  redactedArgs: Record<string, unknown>;
  redactedResult: unknown;
}

const DYNAMIC_READ_CAPABLE_TOOLS = new Set(['shell_exec', 'db_query', 'http_request']);

function canUseOperatorMode(actor: ToolExecutionActor, mode: AssistantMode): boolean {
  return Boolean(actor.isAdmin) && isOperatorEnabled() && mode === 'operator';
}

function normalizeArgs(rawArgs: unknown): Record<string, unknown> {
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }
  return {};
}

function workspaceToolDescriptor(spec: (typeof WORKSPACE_TOOL_SPECS)[number]): OperatorToolDescriptor {
  return {
    name: spec.name,
    category: 'workspace',
    riskLevel: spec.riskLevel,
    description: spec.description,
    source: 'workspace_mcp'
  };
}

function systemToolDescriptor(spec: (typeof SYSTEM_TOOL_SPECS)[number]): OperatorToolDescriptor {
  return {
    name: spec.name,
    category: spec.category,
    riskLevel: spec.defaultRiskLevel,
    description: spec.description,
    source: 'builtin'
  };
}

function externalMcpDescriptor(entry: ExternalMcpToolEntry): OperatorToolDescriptor {
  return {
    name: entry.qualifiedName,
    category: 'mcp',
    riskLevel: 'destructive_or_external',
    description: entry.description,
    source: 'external_mcp',
    serverName: entry.serverName
  };
}

export async function getAvailableToolDefinitions(
  actor: ToolExecutionActor,
  mode: AssistantMode,
  policy: OperatorPolicy
): Promise<{
  definitions: OpenAiToolDefinition[];
  descriptors: OperatorToolDescriptor[];
  mcpServers: OperatorMcpServerStatus[];
}> {
  const definitions: OpenAiToolDefinition[] = [];
  const descriptors: OperatorToolDescriptor[] = [];

  for (const spec of WORKSPACE_TOOL_SPECS) {
    if (policy === 'read_only' && spec.riskLevel !== 'read') continue;
    descriptors.push(workspaceToolDescriptor(spec));
    definitions.push({
      type: 'function',
      function: {
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters
      }
    });
  }

  if (!canUseOperatorMode(actor, mode)) {
    return { definitions, descriptors, mcpServers: [] };
  }

  for (const spec of SYSTEM_TOOL_SPECS) {
    if (policy === 'read_only' && spec.defaultRiskLevel !== 'read' && !DYNAMIC_READ_CAPABLE_TOOLS.has(spec.name)) {
      continue;
    }
    descriptors.push(systemToolDescriptor(spec));
    definitions.push({
      type: 'function',
      function: {
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters
      }
    });
  }

  const external = await discoverExternalMcpTools();
  if (policy !== 'read_only') {
    for (const entry of external.tools) {
      descriptors.push(externalMcpDescriptor(entry));
      definitions.push({
        type: 'function',
        function: {
          name: entry.qualifiedName,
          description: entry.description,
          parameters: entry.inputSchema
        }
      });
    }
  }

  return {
    definitions,
    descriptors,
    mcpServers: external.servers
  };
}

export async function getOperatorCapabilities(actor: ToolExecutionActor): Promise<OperatorCapabilitySummary> {
  const enabled = isOperatorEnabled();
  const availableToUser = Boolean(actor.isAdmin) && enabled;

  const descriptors: OperatorToolDescriptor[] = WORKSPACE_TOOL_SPECS.map(workspaceToolDescriptor);
  let mcpServers: OperatorMcpServerStatus[] = [];

  if (availableToUser) {
    for (const spec of SYSTEM_TOOL_SPECS) {
      descriptors.push(systemToolDescriptor(spec));
    }
    const external = await discoverExternalMcpTools();
    mcpServers = external.servers;
    for (const entry of external.tools) {
      descriptors.push(externalMcpDescriptor(entry));
    }
  }

  return {
    enabled,
    availableToUser,
    defaultMode: 'workspace',
    defaultPolicy: 'autonomous',
    maxSteps: config.OPERATOR_MAX_STEPS,
    commandTimeoutMs: config.OPERATOR_COMMAND_TIMEOUT_MS,
    projectRoot: availableToUser ? getProjectRoot() : '',
    allowedRoots: availableToUser ? getAllowedRoots() : [],
    categories: TOOL_CATEGORIES,
    tools: descriptors,
    mcpServers
  };
}

export async function inspectToolCall(
  toolName: string,
  rawArgs: unknown,
  policy: OperatorPolicy,
  actor: ToolExecutionActor,
  mode: AssistantMode
): Promise<ResolvedToolCallPlan> {
  const args = normalizeArgs(rawArgs);
  const redactedArgs = redactSecrets(args) as Record<string, unknown>;

  const workspaceSpec = WORKSPACE_TOOL_MAP.get(toolName);
  if (workspaceSpec) {
    const riskLevel = workspaceSpec.riskLevel;
    const blockedByPolicy = policy === 'read_only' && riskLevel !== 'read';
    const requiresApproval =
      !blockedByPolicy &&
      (riskLevel === 'destructive_or_external' || (policy === 'supervised' && riskLevel === 'write_reversible'));

    return {
      toolName,
      category: 'workspace',
      riskLevel,
      reason: riskLevel === 'read' ? 'Read-only workspace query' : 'Reversible workspace mutation',
      redactedArgs,
      requiresApproval,
      blockedByPolicy,
      ...(blockedByPolicy ? { blockReason: `Tool "${toolName}" is blocked under read_only policy.` } : {})
    };
  }

  const systemSpec = SYSTEM_TOOL_MAP.get(toolName);
  if (systemSpec) {
    const classification = systemSpec.classifyRisk
      ? systemSpec.classifyRisk(args)
      : { riskLevel: systemSpec.defaultRiskLevel, reason: systemSpec.description };

    if (!canUseOperatorMode(actor, mode)) {
      return {
        toolName,
        category: systemSpec.category,
        riskLevel: classification.riskLevel,
        reason: classification.reason,
        redactedArgs,
        requiresApproval: false,
        blockedByPolicy: true,
        blockReason: !actor.isAdmin
          ? 'Operator tools require administrator privileges.'
          : !isOperatorEnabled()
            ? 'Server operator mode is disabled by configuration.'
            : 'Switch conversation mode to operator to use server operator tools.'
      };
    }

    const blockedByPolicy = policy === 'read_only' && classification.riskLevel !== 'read';
    const requiresApproval =
      !blockedByPolicy &&
      (classification.riskLevel === 'destructive_or_external' ||
        (policy === 'supervised' && classification.riskLevel === 'write_reversible'));

    return {
      toolName,
      category: systemSpec.category,
      riskLevel: classification.riskLevel,
      reason: classification.reason,
      redactedArgs,
      requiresApproval,
      blockedByPolicy,
      ...(blockedByPolicy
        ? {
            blockReason: `Tool "${toolName}" (${classification.riskLevel}: ${classification.reason}) is blocked under read_only policy.`
          }
        : {})
    };
  }

  if (toolName.startsWith('mcp__')) {
    const riskLevel: ToolRiskLevel = 'destructive_or_external';
    if (!canUseOperatorMode(actor, mode)) {
      return {
        toolName,
        category: 'mcp',
        riskLevel,
        reason: 'External MCP tool invocation',
        redactedArgs,
        requiresApproval: false,
        blockedByPolicy: true,
        blockReason: 'External MCP tools require administrator privileges in operator mode.'
      };
    }

    const external = await discoverExternalMcpTools();
    const entry = external.tools.find((t) => t.qualifiedName === toolName);
    if (!entry) {
      return {
        toolName,
        category: 'mcp',
        riskLevel,
        reason: 'Unknown external MCP tool',
        redactedArgs,
        requiresApproval: false,
        blockedByPolicy: true,
        blockReason: `External MCP tool "${toolName}" is not available.`
      };
    }

    const blockedByPolicy = policy === 'read_only';
    return {
      toolName,
      category: 'mcp',
      riskLevel,
      reason: `External MCP tool on server "${entry.serverName}"`,
      redactedArgs,
      requiresApproval: !blockedByPolicy,
      blockedByPolicy,
      ...(blockedByPolicy ? { blockReason: `External MCP tool "${toolName}" is blocked under read_only policy.` } : {})
    };
  }

  return {
    toolName,
    category: 'system',
    riskLevel: 'destructive_or_external',
    reason: 'Unknown tool',
    redactedArgs,
    requiresApproval: false,
    blockedByPolicy: true,
    blockReason: `Unknown tool: ${toolName}`
  };
}

export async function executeOperatorTool(
  ctx: ToolExecutionContext,
  toolName: string,
  rawArgs: unknown,
  options?: { approved?: boolean }
): Promise<ToolExecutionOutput> {
  const start = performance.now();
  const args = normalizeArgs(rawArgs);
  const plan = await inspectToolCall(toolName, args, ctx.policy, ctx.actor, ctx.mode);

  if (plan.blockedByPolicy) {
    const errText = plan.blockReason || `Tool "${toolName}" is blocked by policy.`;
    const errPayload = { error: errText };
    return {
      ok: false,
      result: errPayload,
      errorText: errText,
      backupPath: null,
      durationMs: Math.round(performance.now() - start),
      redactedArgs: plan.redactedArgs,
      redactedResult: errPayload
    };
  }

  if (plan.requiresApproval && !options?.approved) {
    const errText = `Approval required before executing "${toolName}" (${plan.riskLevel}: ${plan.reason}).`;
    const errPayload = { error: errText, requiresApproval: true };
    return {
      ok: false,
      result: errPayload,
      errorText: errText,
      backupPath: null,
      durationMs: Math.round(performance.now() - start),
      redactedArgs: plan.redactedArgs,
      redactedResult: errPayload
    };
  }

  try {
    let rawResult: unknown;
    const workspaceSpec = WORKSPACE_TOOL_MAP.get(toolName);
    if (workspaceSpec) {
      rawResult = await workspaceSpec.execute(ctx.actor, args);
    } else {
      const systemSpec = SYSTEM_TOOL_MAP.get(toolName);
      if (systemSpec) {
        rawResult = await systemSpec.execute(args, ctx.signal);
      } else if (toolName.startsWith('mcp__')) {
        rawResult = await callExternalMcpTool(toolName, args);
      } else {
        throw new Error(`Unknown tool: ${toolName}`);
      }
    }

    const redactedResult = redactSecrets(rawResult);
    const backupPath =
      redactedResult &&
      typeof redactedResult === 'object' &&
      !Array.isArray(redactedResult) &&
      typeof (redactedResult as Record<string, unknown>).backupPath === 'string'
        ? ((redactedResult as Record<string, unknown>).backupPath as string)
        : null;

    return {
      ok: true,
      result: redactedResult,
      backupPath,
      durationMs: Math.round(performance.now() - start),
      redactedArgs: plan.redactedArgs,
      redactedResult
    };
  } catch (err) {
    const errText = redactText((err as Error).message || 'Tool execution failed');
    const errPayload = { error: errText };
    return {
      ok: false,
      result: errPayload,
      errorText: errText,
      backupPath: null,
      durationMs: Math.round(performance.now() - start),
      redactedArgs: plan.redactedArgs,
      redactedResult: errPayload
    };
  }
}
