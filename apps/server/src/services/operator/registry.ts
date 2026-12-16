import path from 'node:path';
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
  type ToolScope,
  type WorkspaceMode
} from '@sv/shared';
import { config } from '../../config.js';
import { parseAssistantProviders } from '../assistant-providers.js';
import { callExternalMcpTool, discoverExternalMcpTools, type ExternalMcpToolEntry } from './mcp-client.js';
import {
  getAllowedRoots,
  getProjectRoot,
  isOperatorEnabled,
  redactSecrets,
  redactText
} from './safety.js';
import { SYSTEM_TOOL_MAP, SYSTEM_TOOL_SPECS, validateProjectCommandSafety } from './tools-system.js';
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
  projectId?: string | null;
  projectWorkspaceRoot?: string | null;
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
  scope?: ToolScope;
  riskLevel: ToolRiskLevel;
  reason: string;
  friendlyLabel?: string;
  friendlyDetail?: string;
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

const GENERAL_TOOL_NAMES = new Set(['search_help_centre']);
const PROJECT_DEV_TOOL_NAMES = new Set([
  'fs_list',
  'fs_read',
  'fs_search',
  'fs_write',
  'fs_edit',
  'fs_mkdir',
  'fs_move',
  'fs_delete',
  'fs_restore_backup',
  'git_inspect',
  'git_commit',
  'project_run_command'
]);
const DYNAMIC_READ_CAPABLE_TOOLS = new Set(['shell_exec', 'project_run_command', 'db_query', 'http_request']);

export function getToolScope(toolName: string): ToolScope {
  if (GENERAL_TOOL_NAMES.has(toolName)) return 'general';
  if (WORKSPACE_TOOL_MAP.has(toolName)) return 'project_workspace';
  if (PROJECT_DEV_TOOL_NAMES.has(toolName)) return 'project_dev';
  return 'admin_server';
}

function shortPathDetail(rawPath: unknown): string | undefined {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return undefined;
  const trimmed = rawPath.trim();
  const base = path.posix.basename(trimmed.replace(/\\/g, '/'));
  return base || trimmed.slice(0, 60);
}

function clipText(raw: unknown, max = 80): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = redactText(raw.trim());
  if (!trimmed) return undefined;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

export function formatToolFriendlyDescription(
  toolName: string,
  args: Record<string, unknown>
): { friendlyLabel: string; friendlyDetail?: string } {
  switch (toolName) {
    case 'search_help_centre':
      return { friendlyLabel: 'Searching Help Centre', friendlyDetail: clipText(args.query) };
    case 'list_workspace_projects':
      return { friendlyLabel: 'Listing workspace projects' };
    case 'get_project_details':
      return { friendlyLabel: 'Checking project details', friendlyDetail: clipText(args.project_key ?? args.projectKey) };
    case 'update_project_details':
      return { friendlyLabel: 'Updating project details', friendlyDetail: clipText(args.name) };
    case 'list_project_issues':
      return {
        friendlyLabel: 'Checking project tasks',
        friendlyDetail: clipText(args.status ? `Status: ${args.status}` : args.query)
      };
    case 'get_issue_details':
      return { friendlyLabel: 'Reading task details', friendlyDetail: clipText(args.issue_key ?? args.issueKey) };
    case 'create_issue':
      return { friendlyLabel: 'Creating project task', friendlyDetail: clipText(args.summary) };
    case 'update_issue':
      return { friendlyLabel: 'Updating project task', friendlyDetail: clipText(args.issue_key ?? args.issueKey) };
    case 'list_products':
      return { friendlyLabel: 'Listing workspace products' };
    case 'get_project_journey':
      return { friendlyLabel: 'Checking project milestones', friendlyDetail: clipText(args.project_key ?? args.projectKey) };
    case 'list_journey_records':
      return {
        friendlyLabel: 'Reviewing project evidence',
        friendlyDetail: clipText(args.kind ? `Type: ${args.kind}` : undefined)
      };
    case 'create_journey_record':
      return {
        friendlyLabel: 'Saving project evidence',
        friendlyDetail: clipText(args.label ?? (args.kind ? `Type: ${args.kind}` : undefined))
      };
    case 'list_designs':
      return {
        friendlyLabel: 'Checking project designs',
        friendlyDetail: clipText(args.kind ? `Kind: ${args.kind}` : undefined)
      };
    case 'create_project':
      return { friendlyLabel: 'Creating new project', friendlyDetail: clipText(args.name) };
    case 'fs_list':
      return { friendlyLabel: 'Browsing project files', friendlyDetail: shortPathDetail(args.path) };
    case 'fs_read':
      return { friendlyLabel: 'Reading project file', friendlyDetail: shortPathDetail(args.path) };
    case 'fs_search':
      return { friendlyLabel: 'Searching project files', friendlyDetail: clipText(args.pattern) };
    case 'fs_write':
      return { friendlyLabel: 'Writing project file', friendlyDetail: shortPathDetail(args.path) };
    case 'fs_edit':
      return { friendlyLabel: 'Updating project file', friendlyDetail: shortPathDetail(args.path) };
    case 'fs_mkdir':
      return { friendlyLabel: 'Creating project folder', friendlyDetail: shortPathDetail(args.path) };
    case 'fs_move': {
      const from = shortPathDetail(args.fromPath);
      const to = shortPathDetail(args.toPath);
      return {
        friendlyLabel: 'Moving project file',
        friendlyDetail: from && to ? `${from} → ${to}` : from ?? to
      };
    }
    case 'fs_delete':
      return { friendlyLabel: 'Deleting project file', friendlyDetail: shortPathDetail(args.path) };
    case 'fs_restore_backup':
      return { friendlyLabel: 'Restoring file backup', friendlyDetail: shortPathDetail(args.targetPath) };
    case 'git_inspect':
      return {
        friendlyLabel: 'Checking version history',
        friendlyDetail: clipText(args.action ? `Action: ${args.action}` : undefined)
      };
    case 'git_commit':
      return { friendlyLabel: 'Saving changes to version history', friendlyDetail: clipText(args.message) };
    case 'git_push':
      return { friendlyLabel: 'Pushing changes to remote repository', friendlyDetail: clipText(args.branch) };
    case 'project_run_command':
      return { friendlyLabel: 'Running project command', friendlyDetail: clipText(args.command) };
    case 'shell_exec':
      return { friendlyLabel: 'Running server command', friendlyDetail: clipText(args.command) };
    case 'bg_job_start':
      return { friendlyLabel: 'Starting background process', friendlyDetail: clipText(args.command) };
    case 'bg_job_list':
      return { friendlyLabel: 'Checking background processes' };
    case 'bg_job_logs':
      return { friendlyLabel: 'Reading process logs' };
    case 'bg_job_stop':
      return { friendlyLabel: 'Stopping background process' };
    case 'system_inspect':
      return { friendlyLabel: 'Checking system health' };
    case 'service_inspect':
      return { friendlyLabel: 'Checking service status', friendlyDetail: clipText(args.service) };
    case 'service_control':
      return {
        friendlyLabel: 'Managing system service',
        friendlyDetail: clipText(args.service && args.action ? `${args.action} ${args.service}` : args.service)
      };
    case 'db_inspect':
      return { friendlyLabel: 'Inspecting database schema', friendlyDetail: clipText(args.table) };
    case 'db_query':
      return { friendlyLabel: 'Running database query' };
    case 'http_request':
      return { friendlyLabel: 'Making network request', friendlyDetail: clipText(args.url) };
    case 'port_check':
      return {
        friendlyLabel: 'Checking network port',
        friendlyDetail: args.port ? `Port ${String(args.port)}` : undefined
      };
    default:
      if (toolName.startsWith('mcp__')) {
        return {
          friendlyLabel: 'Running external integration',
          friendlyDetail: toolName.replace(/^mcp__/, '').replace(/__/g, ' / ')
        };
      }
      return { friendlyLabel: 'Running assistant action' };
  }
}

function canUseOperatorMode(actor: ToolExecutionActor, mode: AssistantMode): boolean {
  return Boolean(actor.isAdmin) && isOperatorEnabled() && mode === 'operator';
}

function isAiConfigured(): boolean {
  try {
    return (
      parseAssistantProviders(process.env, {
        name: 'configured AI',
        baseUrl: config.aiBaseUrl,
        model: config.AI_MODEL,
        apiKey: config.AI_API_KEY
      }).length > 0
    );
  } catch {
    return false;
  }
}

function normalizeArgs(rawArgs: unknown): Record<string, unknown> {
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }
  return {};
}

function workspaceToolDescriptor(spec: (typeof WORKSPACE_TOOL_SPECS)[number]): OperatorToolDescriptor {
  const scope = getToolScope(spec.name);
  return {
    name: spec.name,
    category: 'workspace',
    riskLevel: spec.riskLevel,
    description: spec.description,
    source: 'workspace_mcp',
    scope,
    friendlyLabel: formatToolFriendlyDescription(spec.name, {}).friendlyLabel
  };
}

function systemToolDescriptor(spec: (typeof SYSTEM_TOOL_SPECS)[number]): OperatorToolDescriptor {
  const scope = getToolScope(spec.name);
  return {
    name: spec.name,
    category: spec.category,
    riskLevel: spec.defaultRiskLevel,
    description: spec.description,
    source: 'builtin',
    scope,
    friendlyLabel: formatToolFriendlyDescription(spec.name, {}).friendlyLabel
  };
}

function externalMcpDescriptor(entry: ExternalMcpToolEntry): OperatorToolDescriptor {
  return {
    name: entry.qualifiedName,
    category: 'mcp',
    riskLevel: 'destructive_or_external',
    description: entry.description,
    source: 'external_mcp',
    serverName: entry.serverName,
    scope: 'admin_server',
    friendlyLabel: formatToolFriendlyDescription(entry.qualifiedName, {}).friendlyLabel
  };
}

export async function getAvailableToolDefinitions(
  actor: ToolExecutionActor,
  mode: AssistantMode,
  policy: OperatorPolicy,
  projectId?: string | null
): Promise<{
  definitions: OpenAiToolDefinition[];
  descriptors: OperatorToolDescriptor[];
  mcpServers: OperatorMcpServerStatus[];
}> {
  const definitions: OpenAiToolDefinition[] = [];
  const descriptors: OperatorToolDescriptor[] = [];
  const isOperator = canUseOperatorMode(actor, mode);
  const hasProject = Boolean(projectId);

  for (const spec of WORKSPACE_TOOL_SPECS) {
    const scope = getToolScope(spec.name);
    if (scope !== 'general' && !hasProject && !isOperator) continue;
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

  if (!config.isProd && (hasProject || isOperator)) {
    for (const spec of SYSTEM_TOOL_SPECS) {
      const scope = getToolScope(spec.name);
      if (scope === 'admin_server' && !isOperator) continue;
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
  }

  if (!isOperator) {
    return { definitions, descriptors, mcpServers: [] };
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

export async function getOperatorCapabilities(
  actor: ToolExecutionActor,
  projectId?: string | null
): Promise<OperatorCapabilitySummary> {
  const enabled = isOperatorEnabled();
  const availableToUser = Boolean(actor.isAdmin) && enabled;
  const hasProject = Boolean(projectId);

  const descriptors: OperatorToolDescriptor[] = [];
  for (const spec of WORKSPACE_TOOL_SPECS) {
    const scope = getToolScope(spec.name);
    if (scope === 'general' || hasProject || availableToUser) {
      descriptors.push(workspaceToolDescriptor(spec));
    }
  }

  let mcpServers: OperatorMcpServerStatus[] = [];

  if (!config.isProd && (hasProject || availableToUser)) {
    for (const spec of SYSTEM_TOOL_SPECS) {
      const scope = getToolScope(spec.name);
      if (scope === 'admin_server' && !availableToUser) continue;
      descriptors.push(systemToolDescriptor(spec));
    }
  }

  if (availableToUser) {
    const external = await discoverExternalMcpTools();
    mcpServers = external.servers;
    for (const entry of external.tools) {
      descriptors.push(externalMcpDescriptor(entry));
    }
  }

  return {
    enabled,
    availableToUser,
    aiEnabled: isAiConfigured(),
    projectToolsEnabled: hasProject,
    defaultMode: 'workspace',
    defaultPolicy: 'autonomous',
    maxSteps: config.OPERATOR_MAX_STEPS,
    commandTimeoutMs: config.OPERATOR_COMMAND_TIMEOUT_MS,
    projectRoot: availableToUser ? getProjectRoot() : '',
    allowedRoots: availableToUser ? getAllowedRoots() : [],
    categories: TOOL_CATEGORIES,
    tools: descriptors,
    mcpServers,
    rateLimits: {
      globalRpmLimit: config.ASSISTANT_GLOBAL_RPM_LIMIT,
      userRpmLimit: config.ASSISTANT_USER_RPM_LIMIT,
      maxConcurrentRunsPerUser: config.ASSISTANT_MAX_CONCURRENT_RUNS_USER,
      maxModelCallsPerRun: config.ASSISTANT_RUN_MAX_MODEL_CALLS,
      maxTokensPerRun: config.ASSISTANT_RUN_MAX_TOKENS
    }
  };
}

export async function inspectToolCall(
  toolName: string,
  rawArgs: unknown,
  policy: OperatorPolicy,
  actor: ToolExecutionActor,
  mode: AssistantMode,
  projectId?: string | null,
  projectWorkspaceRoot?: string | null
): Promise<ResolvedToolCallPlan> {
  const args = normalizeArgs(rawArgs);
  const redactedArgs = redactSecrets(args) as Record<string, unknown>;
  const friendly = formatToolFriendlyDescription(toolName, redactedArgs);
  const scope = getToolScope(toolName);
  const isOperator = canUseOperatorMode(actor, mode);

  const workspaceSpec = WORKSPACE_TOOL_MAP.get(toolName);
  if (workspaceSpec) {
    const riskLevel = workspaceSpec.riskLevel;
    if (scope !== 'general' && !isOperator && !projectId) {
      return {
        toolName,
        category: 'workspace',
        scope,
        riskLevel,
        reason: 'Project selection required',
        friendlyLabel: friendly.friendlyLabel,
        friendlyDetail: friendly.friendlyDetail,
        redactedArgs,
        requiresApproval: false,
        blockedByPolicy: true,
        blockReason: 'Tool access is scoped to the selected project'
      };
    }

    if (scope !== 'general' && projectId) {
      const candidateId = args.projectId ?? args.project_id;
      if (typeof candidateId === 'string' && candidateId.trim() && candidateId.trim() !== projectId) {
        return {
          toolName,
          category: 'workspace',
          scope,
          riskLevel,
          reason: 'Cross-project access denied',
          friendlyLabel: friendly.friendlyLabel,
          friendlyDetail: friendly.friendlyDetail,
          redactedArgs,
          requiresApproval: false,
          blockedByPolicy: true,
          blockReason: 'Tool access is scoped to the selected project'
        };
      }
    }

    const blockedByPolicy = policy === 'read_only' && riskLevel !== 'read';
    const requiresApproval =
      !blockedByPolicy &&
      (riskLevel === 'destructive_or_external' || (policy === 'supervised' && riskLevel === 'write_reversible'));

    return {
      toolName,
      category: 'workspace',
      scope,
      riskLevel,
      reason: riskLevel === 'read' ? 'Read-only workspace query' : 'Reversible workspace mutation',
      friendlyLabel: friendly.friendlyLabel,
      friendlyDetail: friendly.friendlyDetail,
      redactedArgs,
      requiresApproval,
      blockedByPolicy,
      ...(blockedByPolicy ? { blockReason: `Tool "${toolName}" is blocked under read_only policy.` } : {})
    };
  }

  const systemSpec = SYSTEM_TOOL_MAP.get(toolName);
  if (systemSpec) {
    const classification = systemSpec.classifyRisk
      ? systemSpec.classifyRisk(args, { mode, projectId, projectWorkspaceRoot })
      : { riskLevel: systemSpec.defaultRiskLevel, reason: systemSpec.description };

    if (scope === 'admin_server' && !isOperator) {
      return {
        toolName,
        category: systemSpec.category,
        scope,
        riskLevel: classification.riskLevel,
        reason: classification.reason,
        friendlyLabel: friendly.friendlyLabel,
        friendlyDetail: friendly.friendlyDetail,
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

    if (scope === 'project_dev' && (config.isProd || (!isOperator && !projectId))) {
      return {
        toolName,
        category: systemSpec.category,
        scope,
        riskLevel: classification.riskLevel,
        reason: classification.reason,
        friendlyLabel: friendly.friendlyLabel,
        friendlyDetail: friendly.friendlyDetail,
        redactedArgs,
        requiresApproval: false,
        blockedByPolicy: true,
        blockReason: config.isProd ? 'Host development tools are disabled.' : 'Select a project to use project development tools.'
      };
    }

    if (toolName === 'project_run_command' && !isOperator) {
      const cmd = typeof args.command === 'string' ? args.command : '';
      const safetyErr = validateProjectCommandSafety(cmd, projectWorkspaceRoot);
      if (safetyErr) {
        return {
          toolName,
          category: systemSpec.category,
          scope,
          riskLevel: 'destructive_or_external',
          reason: safetyErr,
          friendlyLabel: friendly.friendlyLabel,
          friendlyDetail: friendly.friendlyDetail,
          redactedArgs,
          requiresApproval: false,
          blockedByPolicy: true,
          blockReason: safetyErr
        };
      }
    }

    const blockedByPolicy = policy === 'read_only' && classification.riskLevel !== 'read';
    const requiresApproval =
      !blockedByPolicy &&
      (classification.riskLevel === 'destructive_or_external' ||
        (policy === 'supervised' && classification.riskLevel === 'write_reversible'));

    return {
      toolName,
      category: systemSpec.category,
      scope,
      riskLevel: classification.riskLevel,
      reason: classification.reason,
      friendlyLabel: friendly.friendlyLabel,
      friendlyDetail: friendly.friendlyDetail,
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
    if (!isOperator) {
      return {
        toolName,
        category: 'mcp',
        scope: 'admin_server',
        riskLevel,
        reason: 'External MCP tool invocation',
        friendlyLabel: friendly.friendlyLabel,
        friendlyDetail: friendly.friendlyDetail,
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
        scope: 'admin_server',
        riskLevel,
        reason: 'Unknown external MCP tool',
        friendlyLabel: friendly.friendlyLabel,
        friendlyDetail: friendly.friendlyDetail,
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
      scope: 'admin_server',
      riskLevel,
      reason: `External MCP tool on server "${entry.serverName}"`,
      friendlyLabel: friendly.friendlyLabel,
      friendlyDetail: friendly.friendlyDetail,
      redactedArgs,
      requiresApproval: !blockedByPolicy,
      blockedByPolicy,
      ...(blockedByPolicy ? { blockReason: `External MCP tool "${toolName}" is blocked under read_only policy.` } : {})
    };
  }

  return {
    toolName,
    category: 'system',
    scope: 'admin_server',
    riskLevel: 'destructive_or_external',
    reason: 'Unknown tool',
    friendlyLabel: friendly.friendlyLabel,
    friendlyDetail: friendly.friendlyDetail,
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
  const plan = await inspectToolCall(
    toolName,
    args,
    ctx.policy,
    ctx.actor,
    ctx.mode,
    ctx.projectId,
    ctx.projectWorkspaceRoot
  );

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
      rawResult = await workspaceSpec.execute(ctx.actor, args, {
        projectId: ctx.projectId,
        mode: ctx.mode
      });
    } else {
      const systemSpec = SYSTEM_TOOL_MAP.get(toolName);
      if (systemSpec) {
        rawResult = await systemSpec.execute(args, ctx.signal, {
          signal: ctx.signal,
          mode: ctx.mode,
          projectId: ctx.projectId,
          projectWorkspaceRoot: ctx.projectWorkspaceRoot
        });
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
