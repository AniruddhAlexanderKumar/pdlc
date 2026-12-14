import { Link, useNavigate } from 'react-router';
import { useActiveProject, useProjectHref } from '../../personal-workspace/context';
import { Route } from 'lucide-react';
import { useSession } from '../../api/hooks';
import { useProjectJourney } from '../../api/projectJourney';
import { useProjectParam } from '../../lib/useProjectParam';
import { ProjectSelector } from './ProjectSelector';
import {ProjectTrace} from './ProjectTrace';
import { StudioJourneyPlan, StudioTask } from './StudioTask';

export function ProjectContextBar({ note }: { note?: string }) {
  const me = useSession();
  const active = useActiveProject();
  const [selectedId, select] = useProjectParam(me.workspace.id);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      {!active && <ProjectSelector selectedId={selectedId} onSelect={select} compact />}
      {selectedId && (
        <Link
          to={`/?project=${selectedId}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
        >
          <Route className="h-3.5 w-3.5" aria-hidden="true" /> Open Journey
        </Link>
      )}
      {note && <span className="text-xs text-zinc-500">{note}</span>}
      {!selectedId && <span className="text-xs text-zinc-500">Select a project so designs stay attached to its Journey.</span>}
    </div>
  );
}

export function DesignProjectBar({ projectId, stepId, designId }: { projectId: string | null; stepId?: string | null; designId: string }) {
  const navigate = useNavigate();
  const active = useActiveProject();
  const projectHref = useProjectHref();
  const journey = useProjectJourney(projectId);
  const activities = journey.data?.stages.flatMap(stage => stage.activities);
  const step = activities?.find(activity => activity.id === stepId)
    ?? activities?.find(activity => activity.completionPolicy?.studioRequired);
  const params = new URLSearchParams();
  if (projectId) params.set('project', projectId);
  if (projectId && stepId) params.set('step', stepId);
  return <div className="space-y-2 px-4 pt-4 md:px-6">
    <div className="flex flex-wrap items-center gap-3">
      {!active && <ProjectSelector compact selectedId={projectId} onSelect={id => navigate(`/designs?project=${id}`)} />}
      <Link className="text-sm font-medium text-blue-700 underline dark:text-blue-300" to={projectHref(projectId ? `/?${params}` : '/')}>Back to Journey</Link>
      {projectId && <Link className="text-sm font-medium text-blue-700 underline dark:text-blue-300"
        to={projectHref(`/assistant?${params}&design=${designId}`)}>Ask about this design</Link>}
      {!step && <Link to="/materials" className="text-sm font-medium text-blue-700 underline dark:text-blue-300">Add materials to the workspace library</Link>}
    </div>
    {projectId && designId && <ProjectTrace key={projectId+designId} projectId={projectId} designId={designId}/>}
    {projectId && step && <StudioTask key={step.id} projectId={projectId} activity={step} />}
    {projectId && journey.data && <StudioJourneyPlan projectId={projectId} stages={journey.data.stages} />}
  </div>;
}
