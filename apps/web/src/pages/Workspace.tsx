import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderKanban, PenTool, Plus, Route, Sparkles } from 'lucide-react';
import type { Project, ProjectJourneyView } from '@sv/shared';
import { get, post } from '../api/client';
import { useSession } from '../api/hooks';
import { NewProjectModal } from '../components/journey/NewProjectModal';
import { Button, Card, EmptyState, PageHeader, ProgressBar, Spinner } from '../components/ui';

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  return `${Math.round(months / 12)} year${months / 12 === 1 ? '' : 's'} ago`;
}

function currentStageName(view?: ProjectJourneyView): string | null {
  const stage = view?.stages.find((s) => s.state !== 'completed' && s.state !== 'not_applicable');
  return stage?.name ?? (view && view.stages.length > 0 ? 'Completed' : null);
}

function ProjectFolder({ project }: { project: Project }) {
  const navigate = useNavigate();
  const journey = useQuery({
    queryKey: ['journey', project.id],
    queryFn: () => get<ProjectJourneyView>(`/journeys/projects/${project.id}`),
    staleTime: 30_000
  });
  const view = journey.data;
  const summary = view?.summary;
  const percent = summary?.percent ?? 0;
  const next = summary?.nextAction?.title;

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">{project.name}</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{project.key}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => navigate(`/?project=${project.id}`)}>Open</Button>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
          <span>{currentStageName(view) ?? 'Not started'}</span>
          <span>{percent}%</span>
        </div>
        <ProgressBar value={percent} tone="indigo" />
      </div>
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-zinc-500 dark:text-zinc-400">Last activity</dt>
          <dd className="text-right">{relativeTime(project.updatedAt)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-zinc-500 dark:text-zinc-400">Next</dt>
          <dd className="text-right font-medium">{next ?? 'Open your Journey'}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        <Button variant="ghost" size="sm" icon={<Route className="h-4 w-4" />} onClick={() => navigate(`/?project=${project.id}`)}>Journey</Button>
        <Button variant="ghost" size="sm" icon={<PenTool className="h-4 w-4" />} onClick={() => navigate(`/designs?project=${project.id}`)}>Design</Button>
        <Button variant="ghost" size="sm" icon={<Sparkles className="h-4 w-4" />} onClick={() => navigate(`/assistant?project=${project.id}`)}>Orbit</Button>
      </div>
    </Card>
  );
}

/**
 * Personal workspace entry point. The product is the project: a single place to
 * start a new product or continue an existing one, with each project shown as a
 * real, data-backed folder (stage, progress, last activity, next action).
 */
export function WorkspacePage() {
  const me = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);

  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const projects = (projectsQuery.data ?? []).filter((p) => !p.archived);
  const archived = (projectsQuery.data ?? []).filter((p) => p.archived);

  const restore = useMutation({
    mutationFn: (id: string) => post(`/projects/${id}/restore`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] })
  });

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6">
      <PageHeader title="My Workspace" subtitle="Describe a product and we'll organize the journey, design and AI assistant around it." />

      <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold">Create new product</h2>
        <p className="mt-1 max-w-prose text-sm text-zinc-600 dark:text-zinc-300">
          Describe your product idea in a few lines. We'll organize your development journey for you.
        </p>
        <Button className="mt-4" icon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
          Create new product
        </Button>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Continue project</h2>
        {projectsQuery.isLoading ? (
          <div className="mt-4"><Spinner label="Loading projects" /></div>
        ) : projects.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-6 w-6" />}
            title="No projects yet"
            body="Your products become projects here. Create your first one to get a personalized Journey, Design space and Orbit assistant."
            action={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>Create new product</Button>}
          />
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => <ProjectFolder key={p.id} project={p} />)}
          </div>
        )}
      </section>

      {archived.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-medium uppercase tracking-wider text-zinc-400">Archived</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {archived.map((p) => (
              <Card key={p.id} className="flex items-center justify-between p-4">
                <div className="min-w-0">
                  <h3 className="truncate font-medium">{p.name}</h3>
                  <p className="text-xs text-zinc-500">{p.key}</p>
                </div>
                <Button variant="ghost" size="sm" loading={restore.isPending} onClick={() => restore.mutate(p.id)}>Restore</Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      {createOpen && (
        <NewProjectModal
          onClose={() => setCreateOpen(false)}
          onCreated={(project) => { setCreateOpen(false); navigate(`/?project=${project.id}`); }}
        />
      )}
    </div>
  );
}
