import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Activity, AlertTriangle, Gauge, RefreshCw, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { ASSISTANT_PRODUCT_NAME, type OrbitUsageStats } from '@sv/shared';
import { get, post } from '../../api/client';
import { OperatorStatusPanel } from '../../components/assistant/OperatorStatusPanel';
import { Button, Input, ProgressBar, Select, Spinner, cx } from '../../components/ui';

type Workspace = { id: string; name: string; remaining_tokens: number };
type Usage = {
  user_name: string;
  provider: string;
  model: string;
  reserved_tokens: number;
  charged_tokens: number | null;
  status: string;
  created_at: string;
};

export function AssistantAdminPage() {
  const qc = useQueryClient();
  const [workspace, setWorkspace] = useState('');
  const [amount, setAmount] = useState('');
  const [notice, setNotice] = useState('');

  const statsQuery = useQuery({
    queryKey: ['assistant-admin-usage-stats'],
    queryFn: () => get<OrbitUsageStats>('/assistant-admin/usage/stats'),
    refetchInterval: 10_000
  });

  const list = useQuery({
    queryKey: ['assistant-admin-allowances'],
    queryFn: () => get<Workspace[]>('/assistant-admin/allowances')
  });
  const history = useQuery({
    queryKey: ['assistant-admin-usage', workspace],
    queryFn: () => get<Usage[]>(`/assistant-admin/allowances/${workspace}/usage`),
    enabled: !!workspace
  });
  const grant = useMutation({
    mutationFn: () => post(`/assistant-admin/allowances/${workspace}/grant`, { tokens: Number(amount) }),
    onSuccess: () => {
      setNotice('Token credits granted.');
      setAmount('');
      qc.invalidateQueries({ queryKey: ['assistant-admin-allowances'] });
    },
    onError: (e: Error) => setNotice(e.message)
  });

  const stats = statsQuery.data;
  const rpmPct = stats && stats.effectiveRpmLimit > 0
    ? Math.min(100, (stats.globalRpmUsed1m / stats.effectiveRpmLimit) * 100)
    : 0;
  const rpmTone: 'emerald' | 'amber' | 'rose' = rpmPct >= 90 ? 'rose' : rpmPct >= 70 ? 'amber' : 'emerald';

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/admin" className="text-sm font-semibold text-blue-700 dark:text-blue-400">
          ← Admin console
        </Link>
        <Link
          to="/assistant"
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          Open {ASSISTANT_PRODUCT_NAME}
        </Link>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{ASSISTANT_PRODUCT_NAME} Administration &amp; Capacity</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Real-time provider RPM headroom, concurrent run load, token consumption, capacity estimates, and server operator controls.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          icon={<RefreshCw className={cx('h-3.5 w-3.5', statsQuery.isFetching && 'animate-spin')} aria-hidden="true" />}
          onClick={() => void statsQuery.refetch()}
        >
          Refresh stats
        </Button>
      </header>

      {/* Capacity & Usage Dashboard */}
      <section
        aria-label="Orbit capacity and rate-limit telemetry"
        className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">Global RPM &amp; Capacity Telemetry</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Distributed PostgreSQL token-bucket tracking against the 1,000 RPM upstream ceiling (default 900 RPM safe operating budget).
            </p>
          </div>
        </div>

        {statsQuery.isLoading ? (
          <Spinner label="Loading Orbit usage statistics" />
        ) : statsQuery.isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
            <span>Could not load {ASSISTANT_PRODUCT_NAME} usage stats: {(statsQuery.error as Error).message}</span>
            <Button size="sm" variant="secondary" onClick={() => void statsQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : stats ? (
          <div className="space-y-5">
            {/* Global RPM Meter + Key Metrics */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/50 sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Global RPM Budget ({stats.effectiveRpmLimit.toLocaleString()} / {stats.globalRpmLimit.toLocaleString()} ceiling)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {stats.globalRpmUsed1m.toLocaleString()} used · {stats.globalRpmRemaining.toLocaleString()} left
                  </span>
                </div>
                <ProgressBar value={rpmPct} tone={rpmTone} className="h-2.5" />
                <p className="mt-2 text-[11px] text-zinc-500">
                  Per-user limit: {stats.userRpmLimit} RPM · Requests (1m / 5m / 1h):{' '}
                  <span className="font-mono">
                    {stats.requestsLast1m} / {stats.requestsLast5m} / {stats.requestsLast1h}
                  </span>
                </p>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/50">
                <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-500">
                  <Activity className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  Active Concurrent Runs
                </p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {stats.activeRunsGlobal} <span className="text-xs font-normal text-zinc-500">/ {stats.maxConcurrentRunsGlobal}</span>
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Avg model calls / run: <span className="font-mono font-medium">{stats.avgModelCallsPerRun.toFixed(1)}</span>
                </p>
              </div>

              <div
                className={cx(
                  'rounded-xl border p-3.5',
                  stats.rateLimited429Last1h > 0
                    ? 'border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/40'
                    : 'border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-950/50'
                )}
              >
                <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-500">
                  <AlertTriangle
                    className={cx('h-3.5 w-3.5', stats.rateLimited429Last1h > 0 ? 'text-amber-600' : 'text-zinc-400')}
                    aria-hidden="true"
                  />
                  429 Rate Limits (1h)
                </p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {stats.rateLimited429Last1h.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Tokens (1h / 24h):{' '}
                  <span className="font-mono">
                    {stats.tokensLast1h.toLocaleString()} / {stats.tokensLast24h.toLocaleString()}
                  </span>
                </p>
              </div>
            </div>

            {/* Capacity Estimates Table */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Throughput &amp; Concurrent User Estimates (at {stats.effectiveRpmLimit.toLocaleString()} RPM)
              </h3>
              <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Avg Model Calls / Message</th>
                      <th className="px-3 py-2 font-semibold">Max Messages / Min</th>
                      <th className="px-3 py-2 font-semibold">Est. Concurrent Users</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950/40">
                    {stats.capacityEstimates.map((row) => (
                      <tr key={row.avgCallsPerMessage}>
                        <td className="px-3 py-2 font-mono font-medium">{row.avgCallsPerMessage}</td>
                        <td className="px-3 py-2 font-mono">{row.maxMessagesPerMinute.toLocaleString()}</td>
                        <td className="px-3 py-2 font-mono">{row.estimatedConcurrentUsers.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Top Workspaces & Users */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="min-w-0 space-y-2 rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  Top Workspaces (24h)
                </h3>
                {stats.topWorkspaces.length === 0 ? (
                  <p className="text-xs text-zinc-500">No workspace activity recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
                    {stats.topWorkspaces.map((w) => (
                      <li key={w.workspaceId} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">{w.name}</span>
                        <span className="shrink-0 font-mono text-zinc-500">
                          {w.requests} req · {w.tokens.toLocaleString()} tok
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="min-w-0 space-y-2 rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  Top Users (24h)
                </h3>
                {stats.topUsers.length === 0 ? (
                  <p className="text-xs text-zinc-500">No user activity recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
                    {stats.topUsers.map((u) => (
                      <li key={u.userId} className="flex items-center justify-between gap-2 py-1.5">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-800 dark:text-zinc-200">{u.name}</p>
                          <p className="truncate text-[11px] text-zinc-500">{u.email}</p>
                        </div>
                        <span className="shrink-0 font-mono text-zinc-500">
                          {u.requests} req · {u.tokens.toLocaleString()} tok
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">Autonomous Server Operator</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Live server environment snapshot, registered tools &amp; MCP servers, active background jobs, and recent operator execution audit trail.
            </p>
          </div>
        </div>
        <OperatorStatusPanel mode="page" />
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold">{ASSISTANT_PRODUCT_NAME} token allowances</h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Explicitly grant provider-token credits to a workspace. This is an administrative allowance, not a subscription or purchase. AI generation must also be configured on the server. Uncertain provider attempts retain their reservation for review.
          </p>
        </div>

        {list.isError && <p role="alert">Could not load workspaces.</p>}

        <form
          className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
          onSubmit={(e) => {
            e.preventDefault();
            grant.mutate();
          }}
        >
          <label className="block text-sm font-medium">
            Workspace
            <Select required className="mt-1" value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
              <option value="">Select a workspace</option>
              {list.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · {Number(w.remaining_tokens).toLocaleString()} tokens remaining
                </option>
              ))}
            </Select>
          </label>
          <label className="block text-sm font-medium">
            Tokens to grant
            <Input
              required
              className="mt-1"
              type="number"
              min={1}
              max={10000000}
              step={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <Button type="submit" loading={grant.isPending}>
            Grant token credits
          </Button>
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
        </form>

        {workspace && (
          <section className="space-y-2">
            <h3 className="text-lg font-semibold">Recent provider attempts</h3>
            {history.isError && <p role="alert">Could not load usage.</p>}
            {history.data?.length === 0 && <p className="text-sm text-zinc-500">No provider attempts yet.</p>}
            <ul className="space-y-2">
              {history.data?.map((u, i) => (
                <li key={i} className="rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                  {u.user_name} · {u.provider} / {u.model} · {u.status} · {u.charged_tokens ?? u.reserved_tokens} tokens ·{' '}
                  {new Date(u.created_at).toLocaleString()}
                </li>
              ))}
            </ul>
          </section>
        )}
      </section>
    </main>
  );
}
