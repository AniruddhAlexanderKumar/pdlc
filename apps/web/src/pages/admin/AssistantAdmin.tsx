import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Bot, ShieldCheck } from 'lucide-react';
import { get, post } from '../../api/client';
import { OperatorStatusPanel } from '../../components/assistant/OperatorStatusPanel';
import { Button, Input, Select } from '../../components/ui';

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
          <Bot className="h-3.5 w-3.5" aria-hidden="true" />
          Open AI Assistant
        </Link>
      </div>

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
          <h1 className="text-2xl font-semibold">Assistant token allowances</h1>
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
            <h2 className="text-lg font-semibold">Recent provider attempts</h2>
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
