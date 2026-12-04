/**
 * Shared types and constants for Orbit (AI project companion & operator mode).
 *
 * Used across `@sv/server` (execution engine, DB mapping, SSE streaming, routes)
 * and `@sv/web` (Orbit UI, live run timeline, approval cards, usage dashboard).
 */

export const ASSISTANT_PRODUCT_NAME = 'Orbit';
export const ASSISTANT_TAGLINE = 'Your AI project companion';

export const ASSISTANT_MODES = ['workspace', 'operator'] as const;
export type AssistantMode = (typeof ASSISTANT_MODES)[number];
export const DEFAULT_ASSISTANT_MODE: AssistantMode = 'workspace';

export const OPERATOR_POLICIES = ['autonomous', 'supervised', 'read_only'] as const;
export type OperatorPolicy = (typeof OPERATOR_POLICIES)[number];
export const DEFAULT_OPERATOR_POLICY: OperatorPolicy = 'autonomous';

export const TOOL_RISK_LEVELS = ['read', 'write_reversible', 'destructive_or_external'] as const;
export type ToolRiskLevel = (typeof TOOL_RISK_LEVELS)[number];

export const TOOL_SCOPES = ['general', 'project_workspace', 'project_dev', 'admin_server'] as const;
export type ToolScope = (typeof TOOL_SCOPES)[number];

export const TOOL_CATEGORIES = [
  'system',
  'filesystem',
  'shell',
  'process',
  'database',
  'network',
  'git',
  'workspace',
  'mcp'
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const ASSISTANT_RUN_STATUSES = [
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'aborted'
] as const;
export type AssistantRunStatus = (typeof ASSISTANT_RUN_STATUSES)[number];

export const ASSISTANT_TOOL_CALL_STATUSES = [
  'running',
  'awaiting_approval',
  'approved',
  'denied',
  'succeeded',
  'failed'
] as const;
export type AssistantToolCallStatus = (typeof ASSISTANT_TOOL_CALL_STATUSES)[number];

export const ASSISTANT_STREAM_EVENT_TYPES = [
  'run_started',
  'run_step',
  'assistant_delta',
  'tool_call_started',
  'tool_call_completed',
  'approval_required',
  'run_completed',
  'run_failed',
  'run_aborted'
] as const;
export type AssistantStreamEventType = (typeof ASSISTANT_STREAM_EVENT_TYPES)[number];

export function isAssistantMode(value: unknown): value is AssistantMode {
  return typeof value === 'string' && (ASSISTANT_MODES as readonly string[]).includes(value);
}

export function isOperatorPolicy(value: unknown): value is OperatorPolicy {
  return typeof value === 'string' && (OPERATOR_POLICIES as readonly string[]).includes(value);
}

export function isToolRiskLevel(value: unknown): value is ToolRiskLevel {
  return typeof value === 'string' && (TOOL_RISK_LEVELS as readonly string[]).includes(value);
}

export function isToolScope(value: unknown): value is ToolScope {
  return typeof value === 'string' && (TOOL_SCOPES as readonly string[]).includes(value);
}

export function isToolCategory(value: unknown): value is ToolCategory {
  return typeof value === 'string' && (TOOL_CATEGORIES as readonly string[]).includes(value);
}

export function isAssistantRunStatus(value: unknown): value is AssistantRunStatus {
  return typeof value === 'string' && (ASSISTANT_RUN_STATUSES as readonly string[]).includes(value);
}

export function isAssistantToolCallStatus(value: unknown): value is AssistantToolCallStatus {
  return typeof value === 'string' && (ASSISTANT_TOOL_CALL_STATUSES as readonly string[]).includes(value);
}

export interface AssistantToolCallRecord {
  id: string;
  runId: string;
  conversationId: string;
  workspaceId: string;
  userId: string;
  stepIndex: number;
  toolCallId: string;
  toolName: string;
  category: ToolCategory;
  riskLevel: ToolRiskLevel;
  friendlyLabel?: string;
  friendlyDetail?: string;
  scope?: ToolScope;
  arguments: Record<string, unknown>;
  status: AssistantToolCallStatus;
  result: unknown | null;
  errorText: string | null;
  backupPath: string | null;
  durationMs: number | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AssistantPendingApproval {
  toolCallRecordId: string;
  toolCallId: string;
  toolName: string;
  category: ToolCategory;
  riskLevel: ToolRiskLevel;
  friendlyLabel?: string;
  friendlyDetail?: string;
  scope?: ToolScope;
  stepIndex: number;
  arguments: Record<string, unknown>;
  reason: string;
  requestedAt: string;
}

export interface OperatorSystemSnapshot {
  capturedAt: string;
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  pid: number;
  uptimeSeconds: number;
  projectRoot: string;
  allowedRoots: string[];
  cwd: string;
  cpuCount: number;
  loadAverage: [number, number, number];
  memory: {
    totalBytes: number;
    freeBytes: number;
    rssBytes: number;
    heapUsedBytes: number;
  };
  git?: {
    branch: string | null;
    headSha: string | null;
    dirty: boolean;
  };
  database?: {
    connected: boolean;
    databaseName?: string | null;
  };
  activeJobsCount?: number;
}

export interface AssistantRunRecord {
  id: string;
  conversationId: string;
  workspaceId: string;
  projectId?: string | null;
  userId: string;
  userMessageId: string | null;
  assistantMessageId: string | null;
  mode: AssistantMode;
  policy: OperatorPolicy;
  status: AssistantRunStatus;
  stepCount: number;
  maxSteps: number;
  tokensUsed?: number;
  maxTokensBudget?: number;
  modelCallsUsed?: number;
  maxModelCalls?: number;
  sources?: Array<{ kind: string; id: string; title: string; path: string }>;
  pendingApproval: AssistantPendingApproval | null;
  environmentSnapshot: OperatorSystemSnapshot | null;
  summary: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  toolCalls?: AssistantToolCallRecord[];
}

export type AssistantStreamEvent =
  | {
      type: 'run_started';
      runId: string;
      conversationId: string;
      mode: AssistantMode;
      policy: OperatorPolicy;
      maxSteps: number;
      timestamp: string;
    }
  | {
      type: 'run_step';
      runId: string;
      stepIndex: number;
      maxSteps: number;
      timestamp: string;
    }
  | {
      type: 'assistant_delta';
      runId: string;
      stepIndex: number;
      delta: string;
      timestamp: string;
    }
  | {
      type: 'tool_call_started';
      runId: string;
      stepIndex: number;
      toolCall: AssistantToolCallRecord;
      timestamp: string;
    }
  | {
      type: 'tool_call_completed';
      runId: string;
      stepIndex: number;
      toolCall: AssistantToolCallRecord;
      timestamp: string;
    }
  | {
      type: 'approval_required';
      runId: string;
      stepIndex: number;
      approval: AssistantPendingApproval;
      timestamp: string;
    }
  | {
      type: 'run_completed';
      runId: string;
      assistantMessageId: string | null;
      summary: string | null;
      stepCount: number;
      timestamp: string;
    }
  | {
      type: 'run_failed';
      runId: string;
      error: string;
      stepCount: number;
      timestamp: string;
    }
  | {
      type: 'run_aborted';
      runId: string;
      reason: string | null;
      stepCount: number;
      timestamp: string;
    };

export type BackgroundJobStatus = 'running' | 'exited' | 'killed' | 'failed';

export interface BackgroundJobSummary {
  id: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: BackgroundJobStatus;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  endedAt: string | null;
  outputTail?: string;
}

export interface OperatorToolDescriptor {
  name: string;
  category: ToolCategory;
  riskLevel: ToolRiskLevel;
  description: string;
  source: 'builtin' | 'workspace_mcp' | 'external_mcp';
  serverName?: string;
  scope?: ToolScope;
  friendlyLabel?: string;
}

export interface OperatorMcpServerStatus {
  name: string;
  transport: 'stdio' | 'http' | 'sse';
  connected: boolean;
  toolCount: number;
  error?: string | null;
}

export interface OperatorCapabilitySummary {
  enabled: boolean;
  availableToUser: boolean;
  aiEnabled?: boolean;
  projectToolsEnabled?: boolean;
  defaultMode: AssistantMode;
  defaultPolicy: OperatorPolicy;
  maxSteps: number;
  commandTimeoutMs: number;
  projectRoot: string;
  allowedRoots: string[];
  categories: readonly ToolCategory[];
  tools: OperatorToolDescriptor[];
  mcpServers: OperatorMcpServerStatus[];
  rateLimits?: {
    globalRpmLimit: number;
    userRpmLimit: number;
    maxConcurrentRunsPerUser: number;
    maxModelCallsPerRun: number;
    maxTokensPerRun: number;
  };
}

export interface OrbitUsageStats {
  globalRpmLimit: number;
  effectiveRpmLimit: number;
  globalRpmUsed1m: number;
  globalRpmRemaining: number;
  userRpmLimit: number;
  activeRunsGlobal: number;
  maxConcurrentRunsGlobal: number;
  requestsLast1m: number;
  requestsLast5m: number;
  requestsLast1h: number;
  rateLimited429Last1h: number;
  tokensLast1h: number;
  tokensLast24h: number;
  avgModelCallsPerRun: number;
  topWorkspaces: Array<{ workspaceId: string; name: string; requests: number; tokens: number }>;
  topUsers: Array<{ userId: string; email: string; name: string; requests: number; tokens: number }>;
  capacityEstimates: Array<{
    avgCallsPerMessage: number;
    maxMessagesPerMinute: number;
    estimatedConcurrentUsers: number;
  }>;
}
