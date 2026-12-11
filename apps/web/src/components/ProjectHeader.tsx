import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router';
import { PenTool, Route, Sparkles } from 'lucide-react';
import type { Project } from '@sv/shared';
import { get } from '../api/client';
import { useSession } from '../api/hooks';
import { useProjectParam } from '../lib/useProjectParam';
import { cx } from './ui';

/**
 * Persistent project header shown on Journey, Design and Orbit. It keeps the
 * active project name and its three capabilities in view so the user never has
 * to re-select the project while moving between them.
 */
export function ProjectHeader() {
  const me = useSession();
  const [selected] = useProjectParam(me.workspace.id);
  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const project = projects?.find((p) => p.id === selected);
  if (!project) return null;

  const tabs = [
    { to: `/?project=${project.id}`, label: 'Journey', icon: Route, end: true },
    { to: `/designs?project=${project.id}`, label: 'Design', icon: PenTool },
    { to: `/assistant?project=${project.id}`, label: `Orbit ${project.name}`, icon: Sparkles }
  ];

  return (
    <div className="shrink-0 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 sm:px-5">
        <span className="min-w-0 truncate text-sm font-semibold text-zinc-800 dark:text-zinc-100">{project.name}</span>
        <nav className="flex flex-wrap items-center gap-1" aria-label="Project sections">
          {tabs.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium',
                isActive
                  ? 'bg-blue-50 text-[#16598d] dark:bg-blue-950 dark:text-blue-200'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
              )}
            >
              <Icon className="h-4 w-4" /> {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
