import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Archive,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  Database,
  FolderOpen,
  GitBranch,
  Globe,
  Layers,
  Loader2,
  Plug,
  Server,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  XCircle
} from 'lucide-react';
import type {
  AssistantPendingApproval,
  AssistantRunRecord,
  AssistantRunStatus,
  AssistantToolCallRecord,
  AssistantToolCallStatus,
  OperatorPolicy,
  ToolCategory,
  ToolRiskLevel
} from '@sv/shared';
import { Button, cx } from '../ui';

const CATEGORY_META: Record<ToolCategory, { label: string; icon: typeof Terminal; tone: string }> = {
  filesystem: {
    label: 'filesystem',
    icon: FolderOpen,
    tone: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/60 dark:text-sky-300'
  },
  shell: {
    label: 'shell',
    icon: Terminal,
    tone: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900/60 dark:bg-violet-950/60 dark:text-violet-300'
  },
  database: {
    label: 'database',
    icon: Database,
    tone: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/60 dark:text-indigo-300'
  },
  process: {
    label: 'process',
    icon: Cpu,
    tone: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900/60 dark:bg-teal-950/60 dark:text-teal-300'
  },
  system: {
    label: 'system',
    icon: Server,
    tone: 'border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
  },
  network: {
    label: 'network',
    icon: Globe,
    tone: 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-900/60 dark:bg-cyan-950/60 dark:text-cyan-300'
  },
  git: {
    label: 'git',
    icon: GitBranch,
    tone: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/60 dark:bg-orange-950/60 dark:text-orange-300'
  },
  workspace: {
    label: 'workspace',
    icon: Layers,
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300'
  },
  mcp: {
    label: 'mcp',
    icon: Plug,
    tone: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-900/60 dark:bg-fuchsia-950/60 dark:text-fuchsia-300'
  }
};

const RISK_META: Record<ToolRiskLevel, { label: string; tone: string }> = {
  read: {
    label: 'read',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
  },
  write_reversible: {
    label: 'write',
    tone: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300'
  },
  destructive_or_external: {
    label: 'destructive',
    tone: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300'
  }
};

const TOOL_STATUS_META: Record<AssistantToolCallStatus, { label: string; friendlyLabel: string; tone: string; icon: typeof CheckCircle2 }> = {
  running: {
    label: 'running',
    friendlyLabel: 'Working',
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300',
    icon: Loader2
  },
  awaiting_approval: {
    label: 'awaiting_approval',
    friendlyLabel: 'Needs confirmation',
    tone: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300',
    icon: ShieldAlert
  },
  approved: {
    label: 'approved',
    friendlyLabel: 'Approved',
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300',
    icon: CheckCircle2
  },
  succeeded: {
    label: 'succeeded',
    friendlyLabel: 'Done',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300',
    icon: CheckCircle2
  },
  failed: {
    label: 'failed',
    friendlyLabel: 'Could not complete',
    tone: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300',
    icon: XCircle
  },
  denied: {
    label: 'denied',
    friendlyLabel: 'Cancelled',
    tone: 'border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
    icon: Ban
  }
};

const RUN_STATUS_META: Record<AssistantRunStatus, { label: string; friendlyLabel: string; tone: string }> = {
  running: {
    label: 'Running',
    friendlyLabel: 'Working',
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300'
  },
  awaiting_approval: {
    label: 'Awaiting approval',
    friendlyLabel: 'Needs confirmation',
    tone: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300'
  },
  completed: {
    label: 'Completed',
    friendlyLabel: 'Completed',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
  },
  failed: {
    label: 'Failed',
    friendlyLabel: 'Could not complete',
    tone: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300'
  },
  aborted: {
    label: 'Stopped',
    friendlyLabel: 'Stopped',
    tone: 'border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
  }
};

const FRIENDLY_TOOL_LABELS: Record<string, string> = {
  list_workspace_projects: 'Checking workspace projects…',
  get_project_details: 'Loading project details…',
  list_project_issues: 'Checking project tasks…',
  get_issue_details: 'Checking task details…',
  list_products: 'Checking workspace products…',
  get_project_journey: 'Checking project milestones…',
  list_journey_records: 'Reviewing saved project records…',
  list_designs: 'Checking project designs…',
  search_help_centre: 'Searching Help Centre guides…',
  create_project: 'Creating a new project…',
  update_project_details: 'Updating project details…',
  create_issue: 'Creating a project task…',
  update_issue: 'Updating a project task…',
  create_journey_record: 'Saving a project record…',
  fs_list: 'Browsing project files…',
  fs_read: 'Reading a project file…',
  fs_search: 'Searching project files…',
  fs_write: 'Updating your project files…',
  fs_write_file: 'Updating your project files…',
  fs_edit: 'Updating your project files…',
  fs_mkdir: 'Creating a project folder…',
  fs_move: 'Moving a project file…',
  fs_delete: 'Removing a project file…',
  fs_restore_backup: 'Restoring a previous file version…',
  project_run_command: 'Running a project check…',
  shell_exec: 'Running a project check…',
  git_inspect: 'Checking version history…',
  git_commit: 'Saving project changes…',
  git_push: 'Sharing saved changes…',
  http_request: 'Checking an external resource…',
  port_check: 'Checking service availability…',
  system_inspect: 'Checking system status…',
  service_inspect: 'Checking service status…',
  service_control: 'Managing a service…',
  db_inspect: 'Checking data schema…',
  db_query: 'Querying project data…',
  bg_job_start: 'Starting a background task…',
  bg_job_list: 'Checking background tasks…',
  bg_job_logs: 'Reading task logs…',
  bg_job_stop: 'Stopping a background task…'
};

export function describeToolCallFriendly(
  tc: Pick<AssistantToolCallRecord | AssistantPendingApproval, 'toolName' | 'friendlyLabel' | 'friendlyDetail' | 'arguments'>
): { label: string; detail: string | null } {
  const args = tc.arguments ?? {};
  const fallbackLabel = tc.toolName.startsWith('mcp__')
    ? 'Checking connected project tool…'
    : FRIENDLY_TOOL_LABELS[tc.toolName] ?? 'Working on your request…';
  const label = tc.friendlyLabel?.trim() || fallbackLabel;

  let detail = tc.friendlyDetail?.trim() || null;
  if (!detail) {
    const filePath =
      typeof args.path === 'string'
        ? args.path
        : typeof args.targetPath === 'string'
          ? args.targetPath
          : typeof args.destination === 'string'
            ? args.destination
            : null;
    const summary =
      typeof args.summary === 'string'
        ? args.summary
        : typeof args.name === 'string'
          ? args.name
          : typeof args.query === 'string'
            ? args.query
            : null;
    detail = filePath || summary || null;
  }

  return { label, detail };
}

export function policyLabel(policy: OperatorPolicy): string {
  if (policy === 'read_only') return 'Read-Only';
  if (policy === 'supervised') return 'Supervised';
  return 'Autonomous';
}

export function formatJsonSafe(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function formatDurationMs(durationMs: number | null | undefined): string | null {
  if (durationMs === null || durationMs === undefined) return null;
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  return `${(durationMs / 1000).toFixed(2)} s`;
}

export function CategoryBadge({ category }: { category: ToolCategory }) {
  const meta = CATEGORY_META[category] ?? CATEGORY_META.system;
  const Icon = meta.icon;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium', meta.tone)}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export function RiskBadge({ riskLevel }: { riskLevel: ToolRiskLevel }) {
  const meta = RISK_META[riskLevel] ?? RISK_META.read;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium', meta.tone)}>
      {riskLevel === 'destructive_or_external' && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {meta.label}
    </span>
  );
}

export function ToolStatusBadge({ status, friendly = false }: { status: AssistantToolCallStatus; friendly?: boolean }) {
  const meta = TOOL_STATUS_META[status] ?? TOOL_STATUS_META.running;
  const Icon = meta.icon;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', meta.tone)}>
      <Icon className={cx('h-3 w-3 shrink-0', status === 'running' && 'animate-spin')} aria-hidden="true" />
      {friendly ? meta.friendlyLabel : meta.label}
    </span>
  );
}

export function RunStatusBadge({ status, friendly = false }: { status: AssistantRunStatus; friendly?: boolean }) {
  const meta = RUN_STATUS_META[status] ?? RUN_STATUS_META.running;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold', meta.tone)}>
      {status === 'running' && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {friendly ? meta.friendlyLabel : meta.label}
    </span>
  );
}

function extractCommandStreams(result: unknown): { stdout: string | null; stderr: string | null } {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return { stdout: null, stderr: null };
  }
  const obj = result as Record<string, unknown>;
  const stdout = typeof obj.stdout === 'string' && obj.stdout.length > 0 ? obj.stdout : null;
  const stderr = typeof obj.stderr === 'string' && obj.stderr.length > 0 ? obj.stderr : null;
  return { stdout, stderr };
}

function FriendlyToolRow({ toolCall }: { toolCall: AssistantToolCallRecord }) {
  const { label, detail } = describeToolCallFriendly(toolCall);
  const duration = formatDurationMs(toolCall.durationMs);
  const meta = TOOL_STATUS_META[toolCall.status] ?? TOOL_STATUS_META.running;
  const Icon = meta.icon;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/90 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/80">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Icon
          className={cx(
            'h-3.5 w-3.5 shrink-0',
            toolCall.status === 'running' && 'animate-spin text-blue-600 dark:text-blue-400',
            toolCall.status === 'succeeded' && 'text-emerald-600 dark:text-emerald-400',
            toolCall.status === 'failed' && 'text-rose-600 dark:text-rose-400',
            toolCall.status === 'awaiting_approval' && 'text-amber-600 dark:text-amber-400',
            toolCall.status === 'denied' && 'text-zinc-500'
          )}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">{label}</p>
          {detail && <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{detail}</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ToolStatusBadge status={toolCall.status} friendly />
        {duration && <span className="tabular-nums text-[11px] text-zinc-400">{duration}</span>}
      </div>
    </div>
  );
}

function ToolCallRow({ toolCall, defaultExpanded = false }: { toolCall: AssistantToolCallRecord; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const duration = formatDurationMs(toolCall.durationMs);
  const { stdout, stderr } = extractCommandStreams(toolCall.result);
  const hasArguments = toolCall.arguments && Object.keys(toolCall.arguments).length > 0;
  const hasOutput = toolCall.result !== null && toolCall.result !== undefined;

  return (
    <div className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/80">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
          )}
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            Step {toolCall.stepIndex}
          </span>
          <span className="truncate font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">{toolCall.toolName}</span>
          <ToolStatusBadge status={toolCall.status} />
          <CategoryBadge category={toolCall.category} />
          <RiskBadge riskLevel={toolCall.riskLevel} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
          {toolCall.backupPath && (
            <span
              className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300"
              title={`Backup created at ${toolCall.backupPath}`}
            >
              <Archive className="h-3 w-3 shrink-0" aria-hidden="true" />
              {toolCall.backupPath}
            </span>
          )}
          {duration && <span className="tabular-nums font-mono">{duration}</span>}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2.5 border-t border-zinc-100 bg-zinc-50/70 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
          {hasArguments && (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Arguments (redacted)</p>
              <pre className="max-h-56 overflow-auto rounded-md border border-zinc-200 bg-white p-2 font-mono text-[11px] leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                {formatJsonSafe(toolCall.arguments)}
              </pre>
            </div>
          )}

          {toolCall.errorText && (
            <div className="rounded-md border border-rose-200 bg-rose-50 p-2 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
              <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide">Error</p>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]">{toolCall.errorText}</pre>
            </div>
          )}

          {stdout && (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">stdout</p>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md border border-zinc-200 bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-100 dark:border-zinc-800">
                {stdout}
              </pre>
            </div>
          )}

          {stderr && (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">stderr</p>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-rose-200 bg-rose-950/90 p-2 font-mono text-[11px] leading-relaxed text-rose-100 dark:border-rose-900">
                {stderr}
              </pre>
            </div>
          )}

          {hasOutput && (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Result</p>
              <pre className="max-h-64 overflow-auto rounded-md border border-zinc-200 bg-white p-2 font-mono text-[11px] leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                {formatJsonSafe(toolCall.result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OperatorRunTrace({
  run,
  streamingDelta,
  onAbort,
  isAborting,
  isAdmin = false,
  defaultTechnicalDetails
}: {
  run: AssistantRunRecord;
  streamingDelta?: string;
  onAbort?: (runId: string) => void;
  isAborting?: boolean;
  isAdmin?: boolean;
  defaultTechnicalDetails?: boolean;
}) {
  const isActive = run.status === 'running' || run.status === 'awaiting_approval';
  const [open, setOpen] = useState(isActive || run.status === 'failed');
  const [showTechnical, setShowTechnical] = useState(
    Boolean(isAdmin && (defaultTechnicalDetails ?? run.mode === 'operator'))
  );
  const toolCalls = run.toolCalls ?? [];

  if (!isAdmin && toolCalls.length === 0 && !isActive && !run.error && !streamingDelta && run.status === 'completed') {
    return null;
  }

  const friendlyTitle =
    run.status === 'running'
      ? 'Orbit is working'
      : run.status === 'awaiting_approval'
        ? 'Orbit needs your confirmation'
        : 'Orbit activity';

  const technicalMode = isAdmin && showTechnical;

  return (
    <section
      aria-label={technicalMode ? `Operator run trace (${run.status})` : `Orbit activity (${run.status})`}
      className={cx(
        'w-full max-w-[95%] self-start rounded-xl border text-xs shadow-xs sm:max-w-[88%]',
        run.status === 'awaiting_approval'
          ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30'
          : run.status === 'failed'
            ? 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/25'
            : 'border-zinc-200 bg-zinc-50/90 dark:border-zinc-800 dark:bg-zinc-900/70'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="flex min-w-0 flex-wrap items-center gap-2 text-left"
        >
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
          )}
          {!technicalMode && <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />}
          <span className="font-semibold text-zinc-800 dark:text-zinc-100">
            {technicalMode ? (run.mode === 'operator' ? 'Operator Execution' : 'Assistant Run') : friendlyTitle}
          </span>
          <RunStatusBadge status={run.status} friendly={!technicalMode} />
          {technicalMode ? (
            <>
              <span className="rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                {policyLabel(run.policy)}
              </span>
              <span className="tabular-nums text-[11px] font-medium text-zinc-500">
                Step {run.stepCount} / {run.maxSteps}
              </span>
              <span className="text-[11px] text-zinc-500">
                · {toolCalls.length} {toolCalls.length === 1 ? 'tool call' : 'tool calls'}
              </span>
            </>
          ) : (
            toolCalls.length > 0 && (
              <span className="text-[11px] text-zinc-500">
                · {toolCalls.length} {toolCalls.length === 1 ? 'step' : 'steps'}
              </span>
            )
          )}
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {isAdmin && (
            <button
              type="button"
              aria-pressed={showTechnical}
              onClick={() => setShowTechnical((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Code2 className="h-3 w-3" aria-hidden="true" />
              Technical details
            </button>
          )}
          {isActive && onAbort && (
            <Button
              size="sm"
              variant="danger"
              loading={isAborting}
              icon={<Square className="h-3 w-3 fill-current" aria-hidden="true" />}
              onClick={() => onAbort(run.id)}
            >
              Stop
            </Button>
          )}
        </div>
      </div>

      {open && (
        <div className="space-y-2 border-t border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          {toolCalls.length === 0 ? (
            <p className="text-xs text-zinc-500">
              {run.status === 'running'
                ? 'Reviewing your request…'
                : technicalMode
                  ? 'No tool calls were executed in this run.'
                  : 'No extra steps were needed.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {toolCalls.map((tc) =>
                technicalMode ? (
                  <ToolCallRow
                    key={tc.id}
                    toolCall={tc}
                    defaultExpanded={tc.status === 'failed' || tc.status === 'awaiting_approval'}
                  />
                ) : (
                  <FriendlyToolRow key={tc.id} toolCall={tc} />
                )
              )}
            </div>
          )}

          {run.error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
              {run.error}
            </div>
          )}
        </div>
      )}

      {streamingDelta && (
        <div className="border-t border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="min-w-0 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-200 bg-white p-3 text-sm leading-6 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              skipHtml
              components={{
                a: ({ children }) => <span>{children}</span>,
                img: () => null,
                pre: ({ children }) => <pre className="overflow-x-auto rounded bg-zinc-200 p-3 text-xs dark:bg-zinc-950">{children}</pre>,
                table: ({ children }) => <table className="my-2 border-collapse text-left">{children}</table>,
                td: ({ children }) => <td className="border px-2 py-1">{children}</td>,
                th: ({ children }) => <th className="border px-2 py-1">{children}</th>
              }}
            >
              {streamingDelta}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </section>
  );
}
