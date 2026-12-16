import { createContext, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PersonalProject, ProjectDestination } from '@sv/shared';
import { get } from '../api/client';
import { useSession } from '../api/hooks';

export const personalProjectsPath = '/projects/personal';
export const personalProjectsKey = (workspaceId: string, userId: string) => ['personal-projects', workspaceId, userId];
export const personalProjectKey = (workspaceId: string, userId: string, id: string) => ['personal-project', workspaceId, userId, id];

export function usePersonalProjects() {
  const { workspace, demo, user } = useSession();
  return useQuery({
    queryKey: personalProjectsKey(workspace.id, user.id),
    queryFn: () => get<PersonalProject[]>(personalProjectsPath),
    enabled: workspace.mode === 'solo' && !demo
  });
}

export const ActiveProject = createContext<PersonalProject | null>(null);
export const useActiveProject = () => useContext(ActiveProject);

export function projectPath(projectId: string, destination: ProjectDestination, stepId?: string | null) {
  return `/projects/${encodeURIComponent(projectId)}/${destination}${stepId ? `?step=${encodeURIComponent(stepId)}` : ''}`;
}

export function resumePath(project: PersonalProject) {
  return projectPath(project.id, project.resume?.destination ?? 'journey', project.resume?.stepId);
}

export function useProjectHref() {
  const project = useActiveProject();
  return (href: string) => {
    if (!project || !href.startsWith('/')) return href;
    const url = new URL(href, 'https://local.invalid');
    const id = url.searchParams.get('project');
    if (id && id !== project.id) return href;
    const destination = url.pathname === '/' ? 'journey' : url.pathname === '/assistant' ? 'orbit' : 'design';
    const base = projectPath(project.id, destination);
    let path: string;
    if (url.pathname === '/' || url.pathname === '/assistant' || url.pathname === '/designs') {
      if (!id) return href;
      path = base;
    } else if (url.pathname.startsWith('/designs/') && !['/designs/diagrams', '/designs/cad'].includes(url.pathname)) {
      path = base + url.pathname.slice('/designs'.length);
    } else return href;
    url.searchParams.delete('project');
    return path + url.search + url.hash;
  };
}
