import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
  Square,
  Terminal,
  XCircle
} from 'lucide-react';
import type {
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

const TOOL_STATUS_META: Record<AssistantToolCallStatus, { label: string; tone: string; icon: typeof CheckCircle2 }> = {
  running: {
    label: 'running',
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300',
    icon: Loader2
  },
  awaiting_approval: {
    label: 'awaiting_approval',
    tone: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300',
    icon: ShieldAlert
  },
  approved: {
    label: 'approved',
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300',
    icon: CheckCircle2
  },
  succeeded: {
    label: 'succeeded',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300',
    icon: CheckCircle2
  },
  failed: {
    label: 'failed',
    tone: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300',
    icon: XCircle
  },
  denied: {
    label: 'denied',
    tone: 'border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
    icon: Ban
  }
};

const RUN_STATUS_META: Record<AssistantRunStatus, { label: string; tone: string }> = {
  running: {
    label: 'Running',
    tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300'
  },
  awaiting_approval: {
    label: 'Awaiting approval',
    tone: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300'
  },
  completed: {
    label: 'Completed',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
  },
  failed: {
    label: 'Failed',
    tone: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300'
  },
  aborted: {
    label: 'Stopped',
    tone: 'border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
  }
};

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

export function ToolStatusBadge({ status }: { status: AssistantToolCallStatus }) {
  const meta = TOOL_STATUS_META[status] ?? TOOL_STATUS_META.running;
  const Icon = meta.icon;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', meta.tone)}>
      <Icon className={cx('h-3 w-3 shrink-0', status === 'running' && 'animate-spin')} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export function RunStatusBadge({ status }: { status: AssistantRunStatus }) {
  const meta = RUN_STATUS_META[status] ?? RUN_STATUS_META.running;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold', meta.tone)}>
      {status === 'running' && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {meta.label}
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
  isAborting
}: {
  run: AssistantRunRecord;
  streamingDelta?: string;
  onAbort?: (runId: string) => void;
  isAborting?: boolean;
}) {
  const isActive = run.status === 'running' || run.status === 'awaiting_approval';
  const [open, setOpen] = useState(isActive || run.status === 'failed');
  const toolCalls = run.toolCalls ?? [];

  return (
    <section
      aria-label={`Operator run trace (${run.status})`}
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
          <span className="font-semibold text-zinc-800 dark:text-zinc-100">
            {run.mode === 'operator' ? 'Operator Execution' : 'Assistant Run'}
          </span>
          <RunStatusBadge status={run.status} />
          <span className="rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
            {policyLabel(run.policy)}
          </span>
          <span className="tabular-nums text-[11px] font-medium text-zinc-500">
            Step {run.stepCount} / {run.maxSteps}
          </span>
          <span className="text-[11px] text-zinc-500">
            · {toolCalls.length} {toolCalls.length === 1 ? 'tool call' : 'tool calls'}
          </span>
        </button>

        {isActive && onAbort && (
          <Button
            size="sm"
            variant="danger"
            loading={isAborting}
            icon={<Square className="h-3 w-3 fill-current" aria-hidden="true" />}
            onClick={() => onAbort(run.id)}
          >
            Stop Run
          </Button>
        )}
      </div>

      {open && (
        <div className="space-y-2 border-t border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          {toolCalls.length === 0 ? (
            <p className="text-xs text-zinc-500">
              {run.status === 'running' ? 'Planning next step…' : 'No tool calls were executed in this run.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {toolCalls.map((tc) => (
                <ToolCallRow
                  key={tc.id}
                  toolCall={tc}
                  defaultExpanded={tc.status === 'failed' || tc.status === 'awaiting_approval'}
                />
              ))}
            </div>
          )}

          {streamingDelta && (
            <div className="rounded-lg border border-zinc-200 bg-white p-3 text-sm leading-6 whitespace-pre-wrap break-words text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
              {streamingDelta}
            </div>
          )}

          {run.error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
              {run.error}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
