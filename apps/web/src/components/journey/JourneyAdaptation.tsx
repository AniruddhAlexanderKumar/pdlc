import { useProjectHref } from '../../personal-workspace/context';
import { useState, type FormEvent } from 'react';
import { useLocation, Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitBranch } from 'lucide-react';
import { get, patch, post } from '../../api/client';
import { recordsKey, recordsPath, useJourneyRecords } from '../../api/journeyRecords';
import { journeyKeys } from '../../api/projectJourney';
import { Button, Card, Input, Select, Spinner, Textarea } from '../ui';

const changeLabels = {
  budget: 'Budget, schedule or available resources',
  requirement: 'Product requirement',
  feature: 'New feature',
  technical_problem: 'Technical problem',
  customer_feedback: 'Customer feedback',
  market: 'Audience or market',
  test_failure: 'Failed test',
  objective: 'Development goal'
};

type ChangeKind = keyof typeof changeLabels;
interface Proposal {
  id: string;
  kind: ChangeKind;
  description: string;
  explanation: string;
  status: 'pending' | 'approved' | 'rejected';
  source: 'rules' | 'ai';
  baseVersion: number;
  appliedVersion: number | null;
  affectedActivities: { id: string; title: string; requiresReview: boolean }[];
  relatedRecords: { id: string; kind: string; title: string; revision: number | null }[];
  suggestedActivity: { title: string; description: string; stageId: string };
  addedActivityId: string | null;
  contextChange?: { field: string; previous: string | null; value: string };
  budgetChange?: { previous: string | null; proposed: string };
  requirementChange: { previousLabel: string; previousText: string; label: string; text: string } | null;
}

interface Adaptations {
  version: number;
  canApprove: boolean;
  currentBudget: string | null;
  proposals: Proposal[];
}

interface RequirementRevision {
  version: number;
  label: string;
  text: string;
}

export function JourneyAdaptation({ projectId, adaptive = false }: { projectId: string; adaptive?: boolean }) {
  const location = useLocation();
  const draft = location.state?.journeyDraft;
  const imported = draft?.projectId === projectId && typeof draft.content === 'string' ? draft : null;
  return <AdaptationPanel key={imported ? location.key : projectId} projectId={projectId} adaptive={adaptive}
    initialNote={imported?.content?.slice(0, 2000) ?? ''}
    activityId={imported && typeof imported.activityId === 'string' ? imported.activityId : undefined}
    recordId={imported && typeof imported.recordId === 'string' ? imported.recordId : undefined}
    initialKind={imported?.kind === 'requirement' || imported?.kind === 'test_failure' || imported?.kind === 'technical_problem' ? imported.kind : undefined} />;
}

function AdaptationPanel({ projectId, adaptive, initialNote, activityId, recordId, initialKind }: { projectId: string; adaptive: boolean; initialNote: string; activityId?: string; recordId?: string; initialKind?: ChangeKind }) {
  const location = useLocation();
  const [open, setOpen] = useState(Boolean(initialNote) || location.hash === '#journey-updates');
  const [kind, setKind] = useState<ChangeKind>(initialKind ?? (initialNote ? 'feature' : 'budget'));
  const [description, setDescription] = useState(initialNote);
  const [constraint, setConstraint] = useState('schedule');
  const [value, setValue] = useState('');
  const field = kind === 'market' ? 'audience' : kind === 'objective' ? 'objective' : kind === 'budget' ? constraint : null;
  const [proposedBudget, setProposedBudget] = useState('');
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [requirementId, setRequirementId] = useState('');
  const [label, setLabel] = useState('');
  const [requirementText, setRequirementText] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const path = `/journeys/projects/${projectId}/adaptations`;
  const changes = useQuery({
    queryKey: ['journey-adaptations', projectId],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => get<Adaptations>(path)
  });
  const records = useJourneyRecords(open && kind === 'requirement' ? projectId : null);
  const requirements = records.data?.records.filter(record => record.kind === 'requirement') ?? [];
  const isRequirementEdit = kind === 'requirement' && Boolean(requirementId);
  const revisions = useQuery({
    queryKey: ['journey-requirement-revisions', projectId, requirementId],
    queryFn: () => get<{ revisions: RequirementRevision[] }>(`${recordsPath(projectId)}/${requirementId}/revisions`),
    enabled: open && isRequirementEdit
  });
  function refresh() {
    return Promise.all([
      changes.refetch(),
      queryClient.invalidateQueries({ queryKey: ['project-trace', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['journey-requirement-revisions', projectId] }),
      queryClient.invalidateQueries({ queryKey: recordsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: journeyKeys.project(projectId) })
    ]);
  }
  const propose = useMutation({
    mutationFn: () => isRequirementEdit
      ? patch<Proposal>(`${recordsPath(projectId)}/${requirementId}`, { label: label.trim(), text: requirementText.trim(), reason: description.trim() })
      : post<Proposal>(path, { kind, description: description.trim(),
          context: adaptive && field && value.trim() ? { field, value: value.trim() } : undefined,
          proposedBudget: kind === 'budget' ? proposedBudget.trim() || undefined : undefined, activityId, recordId: kind === initialKind ? recordId : undefined, followUpTitle: followUpTitle.trim() || undefined }),
    onSuccess: async () => {
      setDescription('');
      setProposedBudget('');
      setValue('');
      setFollowUpTitle('');
      setNotice('Journey update ready for review.');
      await refresh();
    },
    onError: (failure: Error) => setError(failure.message)
  });
  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) => post<Proposal>(`${path}/${id}/${action}`, {}),
    onSuccess: async (_result, { action }) => {
      setNotice(action === 'approve' ? 'Journey update applied.' : 'Proposal dismissed.');
      await refresh();
    },
    onError: async (failure: Error) => {
      setError(failure.message);
      await changes.refetch();
    }
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (propose.isPending) return;
    setError('');
    setNotice('');
    propose.mutate();
  }
  const pending = changes.data?.proposals.filter(proposal => proposal.status === 'pending') ?? [];
  const history = changes.data?.proposals.filter(proposal => proposal.status !== 'pending') ?? [];
  return <Card className="p-4 sm:p-5">
    <button id="journey-updates" type="button" aria-expanded={open} className="min-h-8 text-left text-sm font-semibold" onClick={() => setOpen(showing => !showing)}>
        <GitBranch className="mr-2 inline h-4 w-4 text-blue-600" aria-hidden="true" />
        Journey updates {pending.length > 0 && <span className="ml-1 text-xs font-medium text-blue-700 dark:text-blue-300">· {pending.length} to review</span>}
    </button>
      {open && <div className="mt-4 space-y-4">
        {adaptive && <p className="text-sm text-zinc-600 dark:text-zinc-300">If you approve a change, affected steps that are still open wait for its follow-up. Completed work and saved records stay in your Journey.</p>}
        {changes.isError && <p role="alert" className="text-sm">
          {changes.error.message}{' '}
          <button type="button" className="font-medium underline" onClick={() => void changes.refetch()}>Retry</button>
        </p>}
        <form className="max-w-xl space-y-3" onSubmit={submit}>
          <label className="block text-sm font-semibold">What changed?
            <Select className="mt-1" value={kind} onChange={event => { setKind(event.target.value as ChangeKind); setValue(''); }}>
              {Object.entries(changeLabels).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
            </Select>
          </label>
          {kind === 'budget' && <div className="space-y-2 text-sm">
            {changes.data && <p>Current build budget <strong>{changes.data.currentBudget ?? 'Not set'}</strong></p>}
            <label className="block font-semibold">New build budget (optional)
              <Input className="mt-1" maxLength={300} value={proposedBudget} onChange={event => setProposedBudget(event.target.value)} placeholder="e.g. ₹3,000" />
            </label>
          </div>}
          {adaptive && field && <div className="space-y-2 text-sm">
            {kind === 'budget' && <label className="block">Other constraint
              <Select value={constraint} onChange={event => { setConstraint(event.target.value); setValue(''); }}>
                <option value="schedule">Schedule</option><option value="resources">Available resources</option>
              </Select>
            </label>}
            <label className="block">New {field} (optional)
              <Input maxLength={120} value={value} onChange={event => setValue(event.target.value)} />
            </label>
          </div>}
          {kind === 'requirement' && <label className="block text-sm font-semibold">Which requirement?
            <Select className="mt-1" value={requirementId} onChange={event => {
              const requirement = requirements.find(item => item.id === event.target.value);
              setRequirementId(event.target.value);
              setLabel(requirement?.label ?? '');
              setRequirementText(typeof requirement?.data.text === 'string' ? requirement.data.text : '');
            }}>
              <option value="">Describe another requirement change</option>
              {requirements.map(requirement => <option key={requirement.id} value={requirement.id}>{requirement.label}</option>)}
            </Select>
            {records.isLoading && <span className="text-xs font-normal">Loading saved requirements…</span>}
            {records.isError && <span role="alert" className="text-xs font-normal">{records.error.message}</span>}
          </label>}
          {isRequirementEdit && <>
            <label className="block text-sm font-semibold">Updated requirement
              <Input className="mt-1" required maxLength={200} value={label} onChange={event => setLabel(event.target.value)} />
            </label>
            <label className="block text-sm font-semibold">Details and how to check it
              <Textarea className="mt-1" maxLength={4000} rows={2} value={requirementText} onChange={event => setRequirementText(event.target.value)} />
            </label>
            {revisions.isError && <p role="alert" className="text-xs">{revisions.error.message}</p>}
            {revisions.data?.revisions.length ? <details className="text-sm">
              <summary className="cursor-pointer">Saved requirement versions</summary>
              <ol className="mt-2 space-y-2">
                {revisions.data.revisions.map(revision => <li key={revision.version}>
                  <strong>Version {revision.version} · {revision.label}</strong>
                  {revision.text && <p className="whitespace-pre-wrap">{revision.text}</p>}
                </li>)}
              </ol>
            </details> : null}
          </>}
          <label className="block text-sm font-semibold">{isRequirementEdit ? 'Why did it change? (optional)' : 'Describe the change'}
            <Textarea className="mt-1" required={!isRequirementEdit} maxLength={2000} rows={3} value={description} onChange={event => setDescription(event.target.value)} />
          </label>
          {!isRequirementEdit && (initialNote
            ? <label className="block text-sm font-semibold">Follow-up task title (optional)
                <Input maxLength={200} className="mt-1" value={followUpTitle} onChange={event => setFollowUpTitle(event.target.value)} />
              </label>
            : <details className="text-sm"><summary className="cursor-pointer">Name the follow-up task</summary>
                <label className="mt-2 block">Task title (optional)<Input maxLength={200} className="mt-1" value={followUpTitle} onChange={event => setFollowUpTitle(event.target.value)} /></label>
              </details>)}
          <Button type="submit" loading={propose.isPending} disabled={isRequirementEdit ? !label.trim() : !description.trim()}>Preview impact</Button>
        </form>
        {notice && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        {changes.isLoading && <Spinner label="Loading change history" />}
        {pending.map(proposal => <ProposalDetails key={proposal.id} projectId={projectId} proposal={proposal}>
          {changes.data?.canApprove && <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={resolve.isPending || proposal.baseVersion !== changes.data.version} onClick={() => {
              setError('');
              setNotice('');
              resolve.mutate({ id: proposal.id, action: 'approve' });
            }}>Approve update</Button>
            <Button size="sm" variant="secondary" disabled={resolve.isPending} onClick={() => {
              setError('');
              setNotice('');
              resolve.mutate({ id: proposal.id, action: 'reject' });
            }}>Dismiss</Button>
          </div>}
          {proposal.baseVersion !== changes.data?.version && <p className="text-sm">The Journey has changed. Preview the impact again for the current version.</p>}
          {!changes.data?.canApprove && <p className="text-sm">A workspace owner or admin can approve this update.</p>}
        </ProposalDetails>)}
        {history.length > 0 && <details>
          <summary className="cursor-pointer text-sm font-medium">Change history · version {changes.data?.version}</summary>
          <div className="mt-3 space-y-3">
            {history.map(proposal => <ProposalDetails key={proposal.id} projectId={projectId} proposal={proposal} />)}
          </div>
        </details>}
      </div>}
  </Card>;
}

function ProposalDetails({ projectId, proposal, children }: { projectId: string; proposal: Proposal; children?: React.ReactNode }) {
  const projectHref = useProjectHref();
  const status = proposal.status === 'approved' ? `Version ${proposal.appliedVersion}` : proposal.status === 'rejected' ? 'Dismissed' : 'Awaiting approval';
  return <article className="space-y-3 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">
    <header>
      <h3 className="font-semibold">{changeLabels[proposal.kind]} · {status}</h3>
      {proposal.source === 'ai' && <p className="mt-1 text-xs text-zinc-500">Includes AI-generated suggestions</p>}
    </header>
    <p className="whitespace-pre-wrap break-words">{proposal.description}</p>
    <p>{proposal.explanation}</p>
    {proposal.status !== 'rejected' && <p>Adding this step increases the work in the plan, so the percentage may fall. Completed steps and their evidence stay in your history. On adaptive plans, unfinished affected steps wait for the follow-up.</p>}
    {proposal.contextChange && <p className="break-words">Change to {proposal.contextChange.field} · {proposal.contextChange.previous ?? 'Not set'} → {proposal.contextChange.value}</p>}
    {proposal.budgetChange && <dl className="space-y-1">
      <div><dt className="inline font-semibold">Previous build budget </dt><dd className="inline">{proposal.budgetChange.previous ?? 'Not set'}</dd></div>
      <div><dt className="inline font-semibold">{proposal.status === 'approved' ? 'Approved' : 'Proposed'} build budget </dt><dd className="inline">{proposal.budgetChange.proposed}</dd></div>
    </dl>}
    {proposal.requirementChange && <div className="space-y-1">
      <p><strong>Previous:</strong> {proposal.requirementChange.previousLabel}</p>
      {proposal.requirementChange.previousText && <p className="whitespace-pre-wrap">{proposal.requirementChange.previousText}</p>}
      <p><strong>Proposed:</strong> {proposal.requirementChange.label}</p>
      {proposal.requirementChange.text && <p className="whitespace-pre-wrap">{proposal.requirementChange.text}</p>}
    </div>}
    {proposal.affectedActivities.length > 0 && <details open={proposal.status === 'pending' && Boolean(proposal.budgetChange) || undefined}>
      <summary className="cursor-pointer font-medium">Affected steps ({proposal.affectedActivities.length})</summary>
      <ul className="mt-2 list-inside list-disc space-y-1">
        {proposal.affectedActivities.map(activity => <li key={activity.id}>
          <Link className="text-blue-700 underline dark:text-blue-300" to={projectHref(`/?project=${projectId}&step=${activity.id}`)}>{activity.title}</Link>
          {activity.requiresReview && ' · review earlier work'}
        </li>)}
      </ul>
    </details>}
    {proposal.relatedRecords.length > 0 && <details>
      <summary className="cursor-pointer font-medium">Related evidence ({proposal.relatedRecords.length})</summary>
      <ul className="mt-2 list-inside list-disc space-y-1">
        {proposal.relatedRecords.map(record => <li key={record.id}>
          {record.title}{record.revision == null ? '' : ` · version ${record.revision}`}
        </li>)}
      </ul>
    </details>}
    <div>
      <p className="font-medium">{proposal.addedActivityId ? 'Added step' : 'Suggested follow-up'}</p>
      {proposal.addedActivityId ? <Link className="text-blue-700 underline dark:text-blue-300"
        to={projectHref(`/?project=${projectId}&step=${proposal.addedActivityId}`)}>{proposal.suggestedActivity.title}</Link>
        : <p>{proposal.suggestedActivity.title}</p>}
      <p className="text-zinc-600 dark:text-zinc-300">{proposal.suggestedActivity.description}</p>
    </div>
    {children}
  </article>;
}
