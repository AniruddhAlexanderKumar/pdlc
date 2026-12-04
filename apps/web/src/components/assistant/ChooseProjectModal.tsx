import { useMemo, useState } from 'react';
import { Check, FolderKanban, Globe, Plus, Search, Sparkles } from 'lucide-react';
import type { Project } from '@sv/shared';
import { Button, Input, Modal, Spinner, cx } from '../ui';

export interface ChooseProjectModalProps {
  projects: Project[];
  selectedProjectId: string | null;
  workspaceRole: 'owner' | 'admin' | 'member';
  isLoadingProjects?: boolean;
  projectsError?: boolean;
  isSubmitting?: boolean;
  error?: string;
  onRetryProjects?: () => void;
  onSelectProject: (project: Project | null) => void;
  onStartCreateProject?: () => void;
  onClose: () => void;
}

export function ChooseProjectModal({
  projects,
  selectedProjectId,
  workspaceRole,
  isLoadingProjects = false,
  projectsError = false,
  isSubmitting = false,
  error,
  onRetryProjects,
  onSelectProject,
  onStartCreateProject,
  onClose
}: ChooseProjectModalProps) {
  const [search, setSearch] = useState('');
  const canCreate = workspaceRole === 'owner' || workspaceRole === 'admin';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.key.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q)
    );
  }, [projects, search]);

  return (
    <Modal
      title="Choose Project"
      subtitle="Bind Orbit to a project workspace, create a new project, or continue without a project."
      size="md"
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      footer={
        <Button variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
          Close
        </Button>
      }
    >
      <div className="space-y-5">
        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
            {error}
          </p>
        )}

        {/* Option 1: Existing Project */}
        <section aria-label="Existing projects" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <FolderKanban className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Existing Project
            </h3>
            <span className="text-xs text-zinc-500">{projects.length} available</span>
          </div>

          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" aria-hidden="true" />
            <Input
              aria-label="Search projects"
              placeholder="Search projects by name or key…"
              className="pl-9"
              value={search}
              disabled={isSubmitting}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>

          {isLoadingProjects ? (
            <div className="py-4">
              <Spinner label="Loading projects" />
            </div>
          ) : projectsError ? (
            <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
              <span>Could not load workspace projects.</span>
              {onRetryProjects && (
                <Button size="sm" variant="secondary" onClick={onRetryProjects}>
                  Retry
                </Button>
              )}
            </div>
          ) : filtered.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-200 px-3 py-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
              {projects.length === 0
                ? 'No projects in this workspace yet.'
                : 'No projects match your search.'}
            </p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1" role="listbox" aria-label="Workspace projects">
              {filtered.map((project) => {
                const isSelected = project.id === selectedProjectId;
                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={isSubmitting}
                      onClick={() => onSelectProject(project)}
                      className={cx(
                        'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                        isSelected
                          ? 'border-blue-400 bg-blue-50/80 text-blue-950 dark:border-blue-700 dark:bg-blue-950/50 dark:text-blue-100'
                          : 'border-zinc-200 bg-white hover:border-blue-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-800 dark:hover:bg-zinc-800/70'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[11px] font-bold text-blue-800 dark:bg-blue-900/70 dark:text-blue-200">
                            {project.key}
                          </span>
                          <span className="truncate text-sm font-semibold">{project.name}</span>
                        </div>
                        {project.description && (
                          <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">{project.description}</p>
                        )}
                      </div>
                      {isSelected && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Active
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Option 2: New Project */}
        <section
          aria-label="Create a new project"
          className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                New Project
              </h3>
              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                {canCreate
                  ? 'Start a new project right here. Orbit will bind to it automatically once created.'
                  : 'Workspace owners and admins create new projects. Ask an owner or admin to create one, or select an existing project above.'}
              </p>
            </div>
            {canCreate && (
              <Button
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                disabled={isSubmitting || !onStartCreateProject}
                onClick={() => onStartCreateProject?.()}
              >
                Create new project
              </Button>
            )}
          </div>
        </section>

        {/* Option 3: No Project (General mode) */}
        <section
          aria-label="General mode without a project"
          className={cx(
            'rounded-xl border p-3.5 transition-colors',
            selectedProjectId === null
              ? 'border-blue-300 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/30'
              : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Globe className="h-4 w-4 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
                No Project (General mode)
              </h3>
              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                Use Orbit for general questions and Help Centre guidance only, with project tools and file edits disabled.
              </p>
            </div>
            <Button
              size="sm"
              variant={selectedProjectId === null ? 'secondary' : 'secondary'}
              disabled={isSubmitting}
              onClick={() => onSelectProject(null)}
            >
              {selectedProjectId === null ? 'Active · Continue without a project' : 'Continue without a project'}
            </Button>
          </div>
        </section>
      </div>
    </Modal>
  );
}
