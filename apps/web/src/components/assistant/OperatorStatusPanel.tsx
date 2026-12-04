import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Archive,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  FolderRoot,
  GitBranch,
  HardDrive,
  Plug,
  RefreshCw,
  Search,
  Server,
  Square,
  Terminal,
  Wrench,
  XCircle
} from 'lucide-react';
import type {
  AssistantRunRecord,
  AssistantToolCallRecord,
  BackgroundJobStatus,
  BackgroundJobSummary,
  OperatorCapabilitySummary,
  OperatorSystemSnapshot,
  ToolCategory
} from '@sv/shared';
import { get, post } from '../../api/client';
import { Button, Input, Modal, ProgressBar, Spinner, cx } from '../ui';
import {
  CategoryBadge,
  RiskBadge,
  RunStatusBadge,
  ToolStatusBadge,
  formatDurationMs,
  formatJsonSafe,
  policyLabel
} from './OperatorRunTrace';

export interface OperatorStatusResponse {
  snapshot: OperatorSystemSnapshot;
  capabilities: OperatorCapabilitySummary;
  jobs: BackgroundJobSummary[];
}

export interface OperatorAuditResponse {
  runs: AssistantRunRecord[];
  toolCalls: AssistantToolCallRecord[];
}

export interface OperatorJobLogsResponse {
  job: BackgroundJobSummary;
  logs: string | string[];
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0s';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function JobStatusBadge({ status }: { status: BackgroundJobStatus }) {
  const tone =
    status === 'running'
      ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300'
      : status === 'exited'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
        : status === 'killed'
          ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300'
          : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300';
  return <span className={cx('inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold', tone)}>{status}</span>;
}

type PanelTab = 'overview' | 'tools' | 'jobs' | 'audit';

export function OperatorStatusPanel({ mode = 'page' }: { mode?: 'drawer' | 'page' }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<PanelTab>('overview');
  const [toolFilter, setToolFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ToolCategory | 'all'>('all');
  const [viewingJobId, setViewingJobId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const statusQuery = useQuery({
    queryKey: ['assistant-admin-operator-status'],
    queryFn: () => get<OperatorStatusResponse>('/assistant-admin/operator/status'),
    refetchInterval: 10_000
  });

  const auditQuery = useQuery({
    queryKey: ['assistant-admin-operator-audit'],
    queryFn: () => get<OperatorAuditResponse>('/assistant-admin/operator/audit'),
    enabled: tab === 'audit' || mode === 'page',
    refetchInterval: tab === 'audit' ? 10_000 : false
  });

  const jobLogsQuery = useQuery({
    queryKey: ['assistant-admin-operator-job-logs', viewingJobId],
    queryFn: () => get<OperatorJobLogsResponse>(`/assistant-admin/operator/jobs/${viewingJobId}/logs`),
    enabled: Boolean(viewingJobId),
    refetchInterval: (query) => (query.state.data?.job.status === 'running' ? 2500 : false)
  });

  const stopJob = useMutation({
    mutationFn: (jobId: string) => post<{ job: BackgroundJobSummary }>(`/assistant-admin/operator/jobs/${jobId}/stop`),
    onSuccess: (_res, jobId) => {
      setActionError('');
      qc.invalidateQueries({ queryKey: ['assistant-admin-operator-status'] });
      qc.invalidateQueries({ queryKey: ['assistant-admin-operator-job-logs', jobId] });
    },
    onError: (err: Error) => setActionError(err.message)
  });

  const refreshAll = () => {
    setActionError('');
    void qc.invalidateQueries({ queryKey: ['assistant-admin-operator-status'] });
    void qc.invalidateQueries({ queryKey: ['assistant-admin-operator-audit'] });
    if (viewingJobId) void qc.invalidateQueries({ queryKey: ['assistant-admin-operator-job-logs', viewingJobId] });
  };

  const snapshot = statusQuery.data?.snapshot;
  const capabilities = statusQuery.data?.capabilities;
  const jobs = statusQuery.data?.jobs ?? [];
  const runningJobsCount = jobs.filter((j) => j.status === 'running').length;

  const filteredTools = useMemo(() => {
    const tools = capabilities?.tools ?? [];
    const q = toolFilter.trim().toLowerCase();
    return tools.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [capabilities?.tools, toolFilter, categoryFilter]);

  const memUsedBytes = snapshot ? Math.max(0, snapshot.memory.totalBytes - snapshot.memory.freeBytes) : 0;
  const memPercent = snapshot && snapshot.memory.totalBytes > 0 ? (memUsedBytes / snapshot.memory.totalBytes) * 100 : 0;

  if (statusQuery.isLoading) {
    return <Spinner label="Loading operator status" />;
  }

  if (statusQuery.isError) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
        Could not load operator status: {(statusQuery.error as Error).message}
      </div>
    );
  }

  const normalizedLogs = jobLogsQuery.data
    ? Array.isArray(jobLogsQuery.data.logs)
      ? jobLogsQuery.data.logs.join('\n')
      : jobLogsQuery.data.logs
    : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Operator console sections">
          {(
            [
              { id: 'overview', label: 'Host & Environment', icon: Server },
              {
                id: 'tools',
                label: `Tools (${capabilities?.tools.length ?? 0}) & MCP (${capabilities?.mcpServers.length ?? 0})`,
                icon: Wrench
              },
              {
                id: 'jobs',
                label: runningJobsCount > 0 ? `Jobs (${runningJobsCount} running)` : `Jobs (${jobs.length})`,
                icon: Terminal
              },
              { id: 'audit', label: 'Audit Trail', icon: Activity }
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(item.id)}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                  selected
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950 dark:text-blue-200'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>

        <Button
          size="sm"
          variant="secondary"
          icon={<RefreshCw className={cx('h-3.5 w-3.5', statusQuery.isFetching && 'animate-spin')} aria-hidden="true" />}
          onClick={refreshAll}
        >
          Refresh
        </Button>
      </div>

      {actionError && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
          {actionError}
        </p>
      )}

      {tab === 'overview' && snapshot && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-zinc-200 bg-white p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                <Server className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                Host &amp; Runtime
              </span>
              <span className="font-mono text-[11px] text-zinc-500">PID {snapshot.pid}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <div>
                <dt className="text-[11px] text-zinc-500">Hostname</dt>
                <dd className="truncate font-mono font-medium text-zinc-800 dark:text-zinc-200" title={snapshot.hostname}>
                  {snapshot.hostname}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-zinc-500">OS / Arch</dt>
                <dd className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                  {snapshot.platform} / {snapshot.arch}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-zinc-500">Node.js</dt>
                <dd className="font-mono font-medium text-zinc-800 dark:text-zinc-200">{snapshot.nodeVersion}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-zinc-500">Process Uptime</dt>
                <dd className="font-mono font-medium text-zinc-800 dark:text-zinc-200">{formatUptime(snapshot.uptimeSeconds)}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                <Cpu className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                CPU &amp; Memory
              </span>
              <span className="font-mono text-[11px] text-zinc-500">{snapshot.cpuCount} vCPU</span>
            </div>
            <div className="space-y-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-zinc-500">System RAM</span>
                  <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                    {formatBytes(memUsedBytes)} / {formatBytes(snapshot.memory.totalBytes)}
                  </span>
                </div>
                <ProgressBar value={memPercent} tone={memPercent > 88 ? 'rose' : memPercent > 70 ? 'amber' : 'emerald'} />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="block text-[11px] text-zinc-500">Load Avg (1/5/15m)</span>
                  <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                    {snapshot.loadAverage.map((n) => n.toFixed(2)).join(' · ')}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-500">Node RSS / Heap</span>
                  <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                    {formatBytes(snapshot.memory.rssBytes)} / {formatBytes(snapshot.memory.heapUsedBytes)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                <FolderRoot className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                Filesystem &amp; Git
              </span>
              {snapshot.git && (
                <span
                  className={cx(
                    'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                    snapshot.git.dirty
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  )}
                >
                  {snapshot.git.dirty ? 'dirty' : 'clean'}
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              <div>
                <span className="text-[11px] text-zinc-500">Project Root: </span>
                <span className="break-all font-mono text-zinc-800 dark:text-zinc-200">{snapshot.projectRoot}</span>
              </div>
              <div>
                <span className="text-[11px] text-zinc-500">CWD: </span>
                <span className="break-all font-mono text-zinc-800 dark:text-zinc-200">{snapshot.cwd}</span>
              </div>
              {snapshot.allowedRoots.length > 0 && (
                <div>
                  <span className="text-[11px] text-zinc-500">Allowed Roots: </span>
                  <span className="break-all font-mono text-zinc-700 dark:text-zinc-300">
                    {snapshot.allowedRoots.join(', ')}
                  </span>
                </div>
              )}
              {snapshot.git && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="inline-flex items-center gap-1 font-mono text-zinc-800 dark:text-zinc-200">
                    <GitBranch className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                    {snapshot.git.branch ?? 'detached'}
                  </span>
                  {snapshot.git.headSha && (
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {snapshot.git.headSha.slice(0, 10)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                Database &amp; Operator Config
              </span>
              {snapshot.database && (
                <span
                  className={cx(
                    'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                    snapshot.database.connected
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                  )}
                >
                  {snapshot.database.connected ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3 w-3" aria-hidden="true" />
                  )}
                  {snapshot.database.connected ? 'connected' : 'disconnected'}
                </span>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <div>
                <dt className="text-[11px] text-zinc-500">Database</dt>
                <dd className="truncate font-mono font-medium text-zinc-800 dark:text-zinc-200">
                  {snapshot.database?.databaseName ?? 'PostgreSQL'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-zinc-500">Active Jobs</dt>
                <dd className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                  {snapshot.activeJobsCount ?? runningJobsCount}
                </dd>
              </div>
              {capabilities && (
                <>
                  <div>
                    <dt className="text-[11px] text-zinc-500">Max Steps / Timeout</dt>
                    <dd className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                      {capabilities.maxSteps} steps · {(capabilities.commandTimeoutMs / 1000).toFixed(0)}s
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-zinc-500">Defaults</dt>
                    <dd className="font-medium text-zinc-800 dark:text-zinc-200">
                      {capabilities.defaultMode} · {policyLabel(capabilities.defaultPolicy)}
                    </dd>
                  </div>
                </>
              )}
            </dl>
          </div>
        </div>
      )}

      {tab === 'tools' && capabilities && (
        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <Plug className="h-3.5 w-3.5" aria-hidden="true" />
              MCP Servers ({capabilities.mcpServers.length})
            </h3>
            {capabilities.mcpServers.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-200 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800">
                No external MCP servers configured. Built-in workspace and server operator tools are active.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {capabilities.mcpServers.map((srv) => (
                  <div
                    key={srv.name}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">{srv.name}</span>
                      <span
                        className={cx(
                          'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                          srv.connected
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                        )}
                      >
                        {srv.connected ? 'connected' : 'disconnected'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Transport: {srv.transport} · {srv.toolCount} tools
                    </p>
                    {srv.error && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{srv.error}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Available Tools ({filteredTools.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative block">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <Input
                    aria-label="Filter tools"
                    placeholder="Filter tools…"
                    value={toolFilter}
                    onChange={(e) => setToolFilter(e.target.value)}
                    className="h-8 w-44 py-1 pl-8 text-xs"
                  />
                </label>
                <select
                  aria-label="Filter tools by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as ToolCategory | 'all')}
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="all">All categories</option>
                  {capabilities.categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {filteredTools.map((tool) => (
                <div
                  key={`${tool.source}:${tool.serverName ?? ''}:${tool.name}`}
                  className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{tool.name}</span>
                      <CategoryBadge category={tool.category} />
                      <RiskBadge riskLevel={tool.riskLevel} />
                      {tool.scope && (
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                          {tool.scope}
                        </span>
                      )}
                    </div>
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                      {tool.serverName ? `mcp:${tool.serverName}` : tool.source}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-zinc-600 dark:text-zinc-400">
                    {tool.description}
                    {tool.friendlyLabel ? <span className="ml-1.5 text-zinc-400">({tool.friendlyLabel})</span> : null}
                  </p>
                </div>
              ))}
              {filteredTools.length === 0 && (
                <p className="py-4 text-center text-xs text-zinc-500">No tools match that filter.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'jobs' && (
        <div className="space-y-2.5">
          {jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 p-6 text-center text-xs text-zinc-500 dark:border-zinc-800">
              No background jobs recorded in this server session.
            </div>
          ) : (
            jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-xl border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/70"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <JobStatusBadge status={job.status} />
                      <span className="font-mono text-[11px] text-zinc-500">id: {job.id}</span>
                      {job.pid != null && <span className="font-mono text-[11px] text-zinc-500">pid: {job.pid}</span>}
                      {job.exitCode != null && (
                        <span className="font-mono text-[11px] text-zinc-500">exit: {job.exitCode}</span>
                      )}
                    </div>
                    <p className="break-all font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      $ {job.command}
                    </p>
                    <p className="break-all text-[11px] text-zinc-500">
                      cwd: <span className="font-mono">{job.cwd}</span> · started {new Date(job.startedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => setViewingJobId(job.id)}
                    >
                      View Logs
                    </Button>
                    {job.status === 'running' && (
                      <Button
                        size="sm"
                        variant="danger"
                        loading={stopJob.isPending && stopJob.variables === job.id}
                        icon={<Square className="h-3 w-3 fill-current" aria-hidden="true" />}
                        onClick={() => stopJob.mutate(job.id)}
                      >
                        Stop
                      </Button>
                    )}
                  </div>
                </div>
                {job.outputTail && (
                  <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-200 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200 dark:border-zinc-800">
                    {job.outputTail}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-4">
          {auditQuery.isLoading ? (
            <Spinner label="Loading operator audit trail" />
          ) : auditQuery.isError ? (
            <p role="alert" className="text-xs text-rose-700 dark:text-rose-400">
              Could not load audit trail: {(auditQuery.error as Error).message}
            </p>
          ) : (
            <>
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  Recent Operator Runs ({auditQuery.data?.runs.length ?? 0})
                </h3>
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {auditQuery.data?.runs.map((run) => (
                    <div
                      key={run.id}
                      className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/70"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <RunStatusBadge status={run.status} />
                          <span className="rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium dark:border-zinc-700">
                            {run.mode} · {policyLabel(run.policy)}
                          </span>
                          <span className="tabular-nums text-[11px] text-zinc-500">
                            {run.stepCount}/{run.maxSteps} steps
                          </span>
                        </div>
                        <span className="text-[11px] text-zinc-500">{new Date(run.createdAt).toLocaleString()}</span>
                      </div>
                      {(run.summary || run.error) && (
                        <p className={cx('mt-1 line-clamp-2 text-[11px]', run.error ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-600 dark:text-zinc-400')}>
                          {run.error ?? run.summary}
                        </p>
                      )}
                    </div>
                  ))}
                  {(auditQuery.data?.runs.length ?? 0) === 0 && (
                    <p className="text-xs text-zinc-500">No operator runs recorded yet.</p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  Recent Tool Calls ({auditQuery.data?.toolCalls.length ?? 0})
                </h3>
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {auditQuery.data?.toolCalls.map((tc) => {
                    const duration = formatDurationMs(tc.durationMs);
                    return (
                      <details
                        key={tc.id}
                        className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/70"
                      >
                        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{tc.toolName}</span>
                            <ToolStatusBadge status={tc.status} />
                            <CategoryBadge category={tc.category} />
                            <RiskBadge riskLevel={tc.riskLevel} />
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                            {tc.backupPath && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                <Archive className="h-3 w-3" aria-hidden="true" />
                                {tc.backupPath}
                              </span>
                            )}
                            {duration && <span className="tabular-nums font-mono">{duration}</span>}
                            <span>{new Date(tc.createdAt).toLocaleString()}</span>
                          </div>
                        </summary>
                        <div className="mt-2 space-y-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
                          {Object.keys(tc.arguments ?? {}).length > 0 && (
                            <pre className="max-h-40 overflow-auto rounded bg-zinc-50 p-2 font-mono text-[11px] dark:bg-zinc-950">
                              {formatJsonSafe(tc.arguments)}
                            </pre>
                          )}
                          {tc.errorText && (
                            <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded bg-rose-50 p-2 font-mono text-[11px] text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              {tc.errorText}
                            </pre>
                          )}
                          {tc.result !== null && tc.result !== undefined && (
                            <pre className="max-h-40 overflow-auto rounded bg-zinc-50 p-2 font-mono text-[11px] dark:bg-zinc-950">
                              {formatJsonSafe(tc.result)}
                            </pre>
                          )}
                        </div>
                      </details>
                    );
                  })}
                  {(auditQuery.data?.toolCalls.length ?? 0) === 0 && (
                    <p className="text-xs text-zinc-500">No operator tool calls recorded yet.</p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {viewingJobId && (
        <Modal
          title={
            <span className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-zinc-500" aria-hidden="true" />
              Job Logs
            </span>
          }
          subtitle={jobLogsQuery.data?.job.command ?? viewingJobId}
          size="lg"
          onClose={() => setViewingJobId(null)}
          footer={
            <>
              {jobLogsQuery.data?.job.status === 'running' && (
                <Button
                  size="sm"
                  variant="danger"
                  loading={stopJob.isPending && stopJob.variables === viewingJobId}
                  onClick={() => stopJob.mutate(viewingJobId)}
                >
                  Stop Job
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => jobLogsQuery.refetch()}>
                Refresh Logs
              </Button>
              <Button size="sm" onClick={() => setViewingJobId(null)}>
                Close
              </Button>
            </>
          }
        >
          {jobLogsQuery.isLoading ? (
            <Spinner label="Loading job logs" />
          ) : jobLogsQuery.isError ? (
            <p role="alert" className="text-xs text-rose-700 dark:text-rose-400">
              Could not load job logs: {(jobLogsQuery.error as Error).message}
            </p>
          ) : (
            <div className="space-y-3">
              {jobLogsQuery.data?.job && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <JobStatusBadge status={jobLogsQuery.data.job.status} />
                  {jobLogsQuery.data.job.pid != null && (
                    <span className="font-mono">PID {jobLogsQuery.data.job.pid}</span>
                  )}
                  {jobLogsQuery.data.job.exitCode != null && (
                    <span className="font-mono">Exit {jobLogsQuery.data.job.exitCode}</span>
                  )}
                </div>
              )}
              <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-100">
                {normalizedLogs || '(No output recorded yet)'}
              </pre>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
