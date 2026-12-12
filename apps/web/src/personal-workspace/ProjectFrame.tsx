import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, FolderClosed, PenTool, Plus, Route, Settings, Sparkles } from 'lucide-react';
import { PROJECT_DESTINATIONS, type PersonalProject, type ProjectResume } from '@sv/shared';
import { get, put } from '../api/client';
import { useSession } from '../api/hooks';
import { Button, Spinner, cx } from '../components/ui';
import { ActiveProject, personalProjectKey, personalProjectsKey, personalProjectsPath, projectPath, usePersonalProjects } from './context';

export const projectDestinations = [
  { id: 'journey', label: 'Journey', icon: Route },
  { id: 'design', label: 'Design', icon: PenTool },
  { id: 'orbit', label: 'Orbit', icon: Sparkles }
] as const;

const destinationStyle = 'flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100 aria-[current=page]:bg-blue-50 aria-[current=page]:font-semibold aria-[current=page]:text-blue-800 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:aria-[current=page]:bg-blue-950 dark:aria-[current=page]:text-blue-200';

export function PersonalSidebar({ onNavigate }: { onNavigate: () => void }) {
  const query = usePersonalProjects();
  const { pathname, search } = useLocation();
  const activeId = /^\/projects\/([^/]+)\/(journey|design|orbit)(\/|$)/.exec(pathname)?.[1]
    ?? new URLSearchParams(search).get('project');
  const projects = Array.isArray(query.data) ? query.data : [];
  const [expanded, setExpanded] = useState<string[]>([]);
  const [collapsedProject, setCollapsedProject] = useState<string | null>(null);
  useEffect(() => setCollapsedProject(null), [activeId]);
  return <nav aria-label="My workspace" className="space-y-4 px-3 py-4">
    <NavLink to="/workspace" end onClick={onNavigate} className={destinationStyle}>My Workspace</NavLink>
    <NavLink to="/projects/new" onClick={onNavigate} className={cx(destinationStyle, 'border border-zinc-200 font-semibold dark:border-zinc-700')}>
      <Plus className="size-4 shrink-0" aria-hidden="true" /> Create new product
    </NavLink>
    <div className="space-y-1">
      <h2 className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-zinc-500">My Projects</h2>
      {projects.filter(project => !project.archivedAt).map(project => {
        const open = expanded.includes(project.id) || (activeId === project.id && collapsedProject !== project.id);
        return <div key={project.id}>
          <button type="button" aria-expanded={open} aria-controls={`folder-${project.id}`} className={cx(destinationStyle, 'w-full text-left',
            activeId === project.id && 'font-semibold text-blue-800 dark:text-blue-200')} onClick={() => {
              setExpanded(current => open ? current.filter(id => id !== project.id) : [...current, project.id]);
              if (activeId === project.id) setCollapsedProject(open ? project.id : null);
            }}>
            <FolderClosed className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
            <ChevronDown className={cx('size-4 shrink-0', open && 'rotate-180')} aria-hidden="true" />
          </button>
          <div id={`folder-${project.id}`} hidden={!open} className="ml-4 border-l border-zinc-200 pl-1 dark:border-zinc-700">
            {projectDestinations.map(({ id, label, icon: Icon }) => <NavLink key={id} to={projectPath(project.id, id)} onClick={onNavigate} className={destinationStyle}>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{label}{id === 'orbit' ? ` [${project.name}]` : ''}</span>
            </NavLink>)}
          </div>
        </div>;
      })}
      {query.isLoading && <p className="px-3 text-sm text-zinc-500">Loading projects…</p>}
      {query.isError && <button className="px-3 text-sm text-blue-700 underline dark:text-blue-300" type="button" onClick={() => void query.refetch()}>Retry loading projects</button>}
    </div>
    <NavLink to="/settings" onClick={onNavigate} className={destinationStyle}><Settings className="size-4" aria-hidden="true" /> Settings</NavLink>
  </nav>;
}

export function ProjectFrame() {
  const { projectId = '' } = useParams();
  const { workspace, demo, user } = useSession();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const destination = pathname.split('/')[3];
  const stepId = params.get('step') || null;
  const cache = useQueryClient();
  const personal = workspace.mode === 'solo' && !demo;
  const query = useQuery({
    queryKey: personalProjectKey(workspace.id, user.id, projectId),
    queryFn: () => get<PersonalProject>(`${personalProjectsPath}/${encodeURIComponent(projectId)}`),
    enabled: personal && /^[0-9a-f-]{36}$/i.test(projectId),
    retry: false
  });
  const project = query.data;
  useEffect(() => {
    if (!project || project.archivedAt || !PROJECT_DESTINATIONS.some(id => id === destination)) return;
    const area = destination as ProjectResume['destination'];
    const remember = async (step: string | null) => {
      await put(`${personalProjectsPath}/${projectId}/resume`, { destination: area, stepId: step });
      void cache.invalidateQueries({ queryKey: personalProjectsKey(workspace.id, user.id) });
    };
    void remember(stepId).catch(error => {
      if (stepId && error?.status === 400) void remember(null).catch(() => {});
    });
  }, [project?.id, project?.archivedAt, projectId, destination, stepId, workspace.id, user.id, cache]);

  if (!personal) return <Navigate to="/" replace />;
  if (query.isLoading) return <Spinner label="Opening project" />;
  if (!project) return <div className="space-y-3 p-6">
    <p role="alert">We couldn’t open this project in your workspace.</p>
    <Button variant="secondary" onClick={() => void query.refetch()}>Try again</Button>
    <Link className="block text-blue-700 underline dark:text-blue-300" to="/workspace">My Workspace</Link>
  </div>;
  if (project.archivedAt) return <div className="space-y-3 p-6">
    <h1 className="text-2xl font-semibold">{project.name}</h1>
    <p>This project is archived. Restore it from My Workspace to resume work.</p>
    <Link className="text-blue-700 underline dark:text-blue-300" to="/workspace#archived">View archived projects</Link>
  </div>;
  return <ActiveProject.Provider value={project}>
    <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mx-auto max-w-7xl space-y-3 px-4 py-4 sm:px-7">
        <p className="break-words text-sm text-zinc-600 dark:text-zinc-400">
          <Link className="hover:underline" to="/workspace">My Workspace</Link>
          <span aria-hidden="true"> / </span><strong className="text-zinc-900 dark:text-white">{project.name}</strong>
        </p>
        <nav aria-label="Project destinations" className="flex flex-wrap gap-1">
          {projectDestinations.map(({ id, label }) => <NavLink className={destinationStyle} to={projectPath(project.id, id)} key={id}>
            {label}
          </NavLink>)}
        </nav>
      </div>
    </header>
    <Outlet key={project.id} />
  </ActiveProject.Provider>;
}
