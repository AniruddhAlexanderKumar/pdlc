import { useProjectHref } from '../../personal-workspace/context';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { JourneyActivity, JourneyStageView } from '@sv/shared';
import { post } from '../../api/client';
import { useSession } from '../../api/hooks';
import { recordsKey, recordsPath, useJourneyRecords } from '../../api/journeyRecords';
import { useUpdateActivity } from '../../api/projectJourney';
import { Button } from '../ui';
import { RecordForm } from './StepWork';

export function StudioJourneyPlan({ projectId, stages }: { projectId: string; stages: JourneyStageView[] }) {
  const projectHref = useProjectHref();
  return <details className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-700">
    <summary className="cursor-pointer font-semibold">View the full Journey plan</summary>
    <ol className="mt-3 space-y-3">
      {stages.map(stage => <li key={stage.id}>
        <p className="font-semibold">{stage.name}</p>
        {stage.description && <p className="text-zinc-600 dark:text-zinc-300">{stage.description}</p>}
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {stage.activities.map(activity => <li key={activity.id}>
            <Link className="underline" to={projectHref(`/?project=${projectId}&step=${activity.id}`)}>{activity.title}</Link>
            {activity.completionPolicy?.studioRequired ? ' · Design Studio required' : activity.completionPolicy?.optional ? ' · Optional' : ''}
            {activity.description && <p className="text-zinc-600 dark:text-zinc-300">{activity.description}</p>}
          </li>)}
        </ul>
      </li>)}
    </ol>
  </details>;
}

export function StudioTask({ projectId, activity }: { projectId: string; activity: JourneyActivity }) {
  const projectHref = useProjectHref();
  const me = useSession();
  const qc = useQueryClient();
  const records = useJourneyRecords(projectId);
  const finish = useUpdateActivity(projectId);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => post(recordsPath(projectId), { activityId: activity.id, ...body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: recordsKey(projectId) })
  });
  const assigned = me.workspace.mode !== 'team' || activity.assigneeId === me.user.id;
  const available = activity.state !== 'locked' && activity.status !== 'blocked' && !activity.waitingOn.length;
  const complete = activity.state === 'completed';
  const materials = records.data?.records.filter(record => record.kind === 'part' && record.activityId === activity.id) ?? [];
  const required = activity.completionPolicy?.studioRequired;
  const error = finish.error ?? save.error ?? records.error;
  return <div className="space-y-2 text-sm">
    {required && <div className="space-y-2">
      <p className="font-semibold">{complete ? 'Design task complete' : 'Finish the design task before prototyping or testing'}</p>
      {!complete && <p>{activity.missingEvidence?.[0] ?? 'Your saved design is ready to mark complete.'}</p>}
      {!complete && assigned && available && <Button size="sm" loading={finish.isPending}
        disabled={Boolean(activity.missingEvidence?.length) || save.isPending}
        onClick={() => finish.mutate({ activityId: activity.id, status: 'completed' })}>Complete design task</Button>}
      {!assigned && <p><Link className="underline" to={projectHref(`/?project=${projectId}&step=${activity.id}`)}>Open the Journey step</Link> to view or manage the assignment.</p>}
    </div>}
    <details className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
      <summary className="cursor-pointer font-semibold">Add materials (optional)</summary>
      <div className="mt-2 space-y-2">
        <p>List any parts or materials you expect to use. You can add them later.</p>
        {materials.length > 0 && <ul className="list-disc pl-5">
          {materials.map(material => <li key={material.id} className="break-words">{material.label} × {String(material.data.quantity)}
            {material.data.text ? ` · ${String(material.data.text)}` : ''}</li>)}
        </ul>}
        {assigned && available && records.isSuccess
          ? <RecordForm kind="part" pending={save.isPending} onSave={(body, done) => save.mutate(body, { onSuccess: done })} />
          : <p>{!assigned ? 'The assigned teammate can add materials.' : !available ? 'Finish the prerequisites to add materials to this step.' : 'Loading saved materials…'}</p>}
      </div>
    </details>
    {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error.message}</p>}
  </div>;
}
