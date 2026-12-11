import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Search } from 'lucide-react';
import type { Project } from '@sv/shared';
import { get } from '../api/client';
import { useSession, useWorkspaceData } from '../api/hooks';
import { IconButton, Input, Modal } from './ui';

type Result = { label: string; run: () => void };

export function QuickActions({ onNew }: { onNew: () => void }) {
  const me = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);
  const term = query.trim().toLowerCase();
  const searchRecords = open && term.length > 0;
  const products = useWorkspaceData(searchRecords);
  const projects = useQuery({
    queryKey: ['projects'], queryFn: () => get<Project[]>('/projects'), enabled: searchRecords
  });

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || event.repeat) return;
      if (!open && (event.defaultPrevented || document.querySelector('[aria-modal="true"]'))) return;
      event.preventDefault();
      if (open) close();
      else setOpen(true);
    }
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [close, open]);

  const actions: Result[] = [
    { label: 'Open Journey', run: () => navigate('/') },
    ...(!me.demo ? [
      { label: 'Open Design Studio', run: () => navigate('/designs') },
      { label: 'Open Orbit', run: () => navigate('/assistant') }
    ] : []),
    { label: 'Open Help Centre', run: () => navigate('/help') },
    { label: 'Open Projects', run: () => navigate('/projects') },
    { label: 'Open Teamwork Graph', run: () => navigate('/teamwork-graph') },
    { label: 'Create product', run: onNew }
  ];
  if (me.workspace.role !== 'member') {
    actions.push({ label: 'Create project', run: () => navigate('/projects?create=1') });
    if (!me.demo) actions.push({ label: 'External review access', run: () => navigate('/external-reviews') });
  }
  const groups = [
    { label: 'Actions', items: actions.filter(action => action.label.toLowerCase().includes(term)) },
    { label: 'Projects', items: searchRecords ? (projects.data ?? [])
      .filter(project => `${project.name} ${project.key}`.toLowerCase().includes(term)).slice(0, 8)
      .map(project => ({ label: `${project.key} · ${project.name}`, run: () => navigate(`/projects/${project.id}/issues`) })) : [] },
    { label: 'Products', items: searchRecords ? (products.data?.products ?? [])
      .filter(product => product.name.toLowerCase().includes(term)).slice(0, 8)
      .map(product => ({ label: product.name, run: () => navigate(`/products/${product.id}`) })) : [] }
  ];
  const loading = searchRecords && (projects.isPending || products.isPending);
  const hasError = searchRecords && (projects.isError || products.isError);
  const firstResult = groups.find(group => group.items.length > 0)?.items[0];

  function run(result: Result) {
    close();
    result.run();
  }

  return <>
    <IconButton className="grid size-9 shrink-0 place-items-center" label="Search workspace" title="Search workspace (Ctrl/⌘ K)" onClick={() => setOpen(true)}>
      <Search aria-hidden="true" className="size-[18px]" />
    </IconButton>
    {open && <Modal title="Search workspace" onClose={close}>
      <Input aria-label="Search actions, projects and products" placeholder="Search actions, projects and products"
        value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && firstResult) {
            event.preventDefault();
            run(firstResult);
          }
        }} />
      <div className="mt-4 space-y-4">
        {groups.map(({ label, items }) => items.length > 0 && (
          <section key={label} aria-label={label}>
            <h3 className="mb-1 px-3 text-xs font-semibold text-zinc-600 dark:text-zinc-400">{label}</h3>
            <ul>{items.map((item, index) => <li key={`${item.label}-${index}`}>
              <button type="button" className="min-h-10 w-full rounded-lg px-3 py-2 text-left text-sm [overflow-wrap:anywhere] hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-zinc-800" onClick={() => run(item)}>
                {item.label}
              </button>
            </li>)}</ul>
          </section>
        ))}
        {loading && <p role="status" className="px-3 text-sm text-zinc-600 dark:text-zinc-400">Searching records…</p>}
        {!loading && !firstResult && !hasError && <p role="status" className="px-3 text-sm text-zinc-600 dark:text-zinc-400">No matching actions or records.</p>}
        {hasError && <p role="alert" className="px-3 text-sm text-rose-700 dark:text-rose-400">Some records couldn’t be searched.</p>}
      </div>
    </Modal>}
  </>;
}
