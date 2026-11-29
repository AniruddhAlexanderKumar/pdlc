import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { Project } from '@sv/shared';
import { get } from '../api/client';
import { useSession } from '../api/hooks';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { NewProjectModal } from '../components/journey/NewProjectModal';

export function ProjectsPage() {
  const me = useSession();
  const [params, setParams] = useSearchParams();
  const canCreate = me.workspace.role !== 'member';
  const creating = canCreate && params.get('create') === '1';
  const guided = params.get('guide') === 'first-project';
  const [showCreate, setShowCreate] = useState(false);
  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => get<Project[]>('/projects')
  });

  function closeCreate() {
    setShowCreate(false);
    if (creating) setParams(current => {
      const next = new URLSearchParams(current);
      next.delete('create');
      return next;
    }, { replace: true });
  }

  if (projectsQuery.isLoading) return <Spinner label="Loading projects" />;

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Open a project to review its work, issues and linked diagrams."
        actions={
          canCreate ? (
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setShowCreate(true)}>
              New project
            </Button>
          ) : undefined
        }
      />
      <div className="space-y-4 px-4 py-5 md:px-6">
        <Link to="/help/first-project" className="text-sm font-medium text-blue-700 hover:underline">How do projects work?</Link>
        {projectsQuery.isError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            {projectsQuery.error instanceof Error ? projectsQuery.error.message : 'Could not load projects.'}
          </p>
        )}

        {canCreate && (creating || showCreate) && <NewProjectModal onClose={closeCreate} guided={guided} />}

        {projectsQuery.data?.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {projectsQuery.data.map((project) => (
              <Link key={project.id} to={`/projects/${project.id}`} className="rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">
                <Card className="h-full p-5 transition-colors hover:border-blue-300 dark:hover:border-blue-500/50">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      <FolderKanban className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold tracking-wide text-blue-600 dark:text-blue-400">{project.key}</p>
                      <h2 className="mt-1 truncate font-semibold">{project.name}</h2>
                    </div>
                    <span className="text-xs text-zinc-500">{project.issueCount} issues</span>
                  </div>
                  <p className="mt-4 line-clamp-2 min-h-10 text-sm text-zinc-500">{project.description || 'No description provided.'}</p>
                </Card>
              </Link>
            ))}
          </div>
        ) : !projectsQuery.isError ? (
          <EmptyState
            icon={<FolderKanban className="h-6 w-6" />}
            title="No projects yet"
            body={canCreate ? 'Create a project to organize issues alongside your existing PDLC products.' : 'A workspace admin can create a project for your team.'}
            action={canCreate ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setShowCreate(true)}>New project</Button> : undefined}
          />
        ) : null}
      </div>
    </>
  );
}
