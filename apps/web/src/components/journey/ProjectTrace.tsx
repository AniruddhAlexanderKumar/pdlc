import { ADAPTIVE_CATEGORY_LABELS, type AdaptiveCategory } from '@sv/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from '../../api/client';
import { useSession } from '../../api/hooks';
import { recordsPath, type ProjectDesign } from '../../api/journeyRecords';
import { journeyKeys } from '../../api/projectJourney';
import { useProjectHref } from '../../personal-workspace/context';
import { Button, Select, Textarea } from '../ui';
import { designUrl } from './StepWork';

type Trace = {
  category?: AdaptiveCategory; subsystems?: string[]; source?: string;
  pending: number;
  requirements: { id: string; label: string; version: number; activityId: string | null; text: string | null }[];
  designs: ProjectDesign[];
  links: { id: string; requirementId: string; designId: string; requirement: string; design: string;
    requirementVersion: number; designRevision: number; decision: string; needsReview: boolean }[];
};
const linkStyle = 'font-medium text-blue-700 underline dark:text-blue-300';

export function ProjectTrace({ projectId, designId, inJourney }: { projectId: string; designId?: string; inJourney?: boolean }) {
  const href = useProjectHref();
  const me = useSession();
  const client = useQueryClient();
  const path = recordsPath(projectId) + '/trace';
  const trace = useQuery({ queryKey: ['project-trace', projectId], queryFn: () => get<Trace>(path),
    staleTime: 0, refetchOnMount: 'always', refetchInterval: 60000 });
  const [requirement, chooseRequirement] = useState('');
  const [design, chooseDesign] = useState(designId ?? '');
  const [decision, setDecision] = useState('');
  const [preview, setPreview] = useState<null | { requirementId: string; designId: string; decision: string;
    requirementVersion: number; designRevision: number; previous: string | null; label: string }>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!preview) throw new Error('Review the decision first.');
      const { label: _, ...body } = preview;
      return post(path, body);
    },
    onSuccess: async () => {
      setPreview(null);
      setDecision('');
      await Promise.all([trace.refetch(), client.invalidateQueries({ queryKey: journeyKeys.project(projectId) })]);
    },
    onError: () => { void trace.refetch(); setPreview(null); }
  });
  const data = trace.data;
  if (trace.isError) return <button className={linkStyle} onClick={() => void trace.refetch()}>Retry loading design decisions</button>;
  if (!data) return null;
  const product = data.category && <p className="text-sm">
    {data.source === 'inferred' ? 'Suggested type' : 'Product type'} · {data.category === 'hybrid' && !data.subsystems ? 'Other or hybrid project' : ADAPTIVE_CATEGORY_LABELS[data.category]}
    {data.subsystems?.length ? ' · ' + data.subsystems.join(' / ') : ''}
  </p>;
  const pending = !inJourney && data.pending > 0
    ? <Link className={linkStyle} to={href('/?project=' + projectId) + '#journey-updates'}>Journey updates to review · {data.pending}</Link> : null;
  if (!data.requirements.length) return <>{product}{pending}
    {data.designs.length > 0 && !inJourney && <p className="text-sm">No requirements recorded yet. <Link className={linkStyle} to={href('/?project=' + projectId)}>Open Journey</Link></p>}
  </>;
  const req = data.requirements.find(r => r.id === requirement);
  const doc = data.designs.find(d => d.id === design);
  const current = data.links.find(l => l.requirementId === requirement && l.designId === design);
  const stale = data.links.filter(l => l.needsReview).length;
  const missing = data.requirements.filter(r => !data.links.some(l => l.requirementId === r.id));
  return <>{product}{pending}<details className="min-w-0 rounded-xl border border-zinc-200 p-3 text-sm dark:border-zinc-700">
    <summary className="cursor-pointer font-semibold">Requirements and designs · {data.links.length} linked
      {stale > 0 && <span className="text-amber-700 dark:text-amber-300"> · {stale} to revisit</span>}</summary>
    <div className="mt-3 space-y-3 break-words">
      <p>Links record a design choice. They do not verify compliance or complete a step.</p>
      {missing.length > 0 && <p>No decision linked · {missing.map(r => r.label).join(', ')}</p>}
      {data.links.map(l => {
        const item = data.designs.find(d => d.id === l.designId);
        const step = data.requirements.find(r => r.id === l.requirementId)?.activityId;
        return <div className="border-l-2 border-blue-400 pl-3" key={l.id}>
          <Link className={linkStyle} to={href('/?project=' + projectId + (step ? '&step=' + step : ''))}>{l.requirement} v{l.requirementVersion}</Link>
          {' → '}{l.design} v{l.designRevision}
          <p>{l.decision}</p>
          {l.needsReview && <>
            <p className="font-medium">Revisit this decision against the latest versions.</p>
            <Link className={linkStyle} to={href('/?project=' + projectId) + '#journey-updates'}
              state={{ journeyDraft: { projectId, kind: 'requirement', activityId: step, recordId: l.requirementId,
                content: 'Review ' + l.design + ' against the latest requirement. Earlier decision: ' + l.decision } }}>
              Draft a Journey follow-up
            </Link>
          </>}
          {item && <div className="flex flex-wrap gap-3">
            <Link className={linkStyle} to={href(designUrl(item.kind, item.id, projectId, item.activityId ?? undefined))}>Open current design v{item.revision}</Link>
            <Link className={linkStyle} to={href('/assistant?project=' + projectId + '&design=' + item.id)}>Ask Orbit about this design</Link>
          </div>}
        </div>;
      })}
      {me.workspace.role !== 'member' && data.designs.length > 0 && <fieldset disabled={save.isPending} className="min-w-0 space-y-2">
        {preview ? <>
          <p>{preview.label}</p><p>{preview.decision}</p>
          <Button size="sm" onClick={() => save.mutate()}>Confirm design decision</Button>{' '}
          <Button size="sm" variant="secondary" onClick={() => setPreview(null)}>Back</Button>
        </> : <>
          <label className="block">Product requirement<Select value={requirement} onChange={e => chooseRequirement(e.target.value)}>
            <option value="">Choose a requirement</option>
            {data.requirements.filter(r => r.activityId).map(r => <option key={r.id} value={r.id}>{r.label} v{r.version}</option>)}
          </Select></label>
          {req?.text && <p>{req.text}</p>}
          <label className="block">Saved design<Select value={design} onChange={e => chooseDesign(e.target.value)}>
            <option value="">Choose a design</option>
            {data.designs.map(d => <option key={d.id} value={d.id}>{d.label} v{d.revision}</option>)}
          </Select></label>
          <label className="block">Design decision<Textarea rows={2} maxLength={800} value={decision} onChange={e => setDecision(e.target.value)} /></label>
          <Button size="sm" disabled={!req || !doc || !decision.trim()} onClick={() => {
            if (req && doc) setPreview({ requirementId: req.id, requirementVersion: req.version, designId: doc.id,
              designRevision: doc.revision, decision: decision.trim(), previous: current?.id ?? null,
              label: req.label + ' v' + req.version + ' → ' + doc.label + ' v' + doc.revision });
          }}>Review design decision</Button>
        </>}
      </fieldset>}
      {save.isError && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && !preview && !decision && <p role="status">Design decision recorded.</p>}
    </div>
  </details></>;
}
