import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Sparkles } from 'lucide-react';
import { formatMoney, materialLineCost, type JourneyActivity, type JourneyPartQuote } from '@sv/shared';
import { get, post } from '../../api/client';
import { recordsKey, recordsPath, uploadJourneyFile, useJourneyRecords, type ReleaseContents, type WorkRecord } from '../../api/journeyRecords';
import { journeyKeys, useActivityReview, useJourneyMembers, useUpdateActivity } from '../../api/projectJourney';
import { useSession, useWorkspaceData } from '../../api/hooks';
import { useProjectHref } from '../../personal-workspace/context';
import { useMoney } from '../../lib/money';
import { Button, Input, Select, Textarea } from '../ui';
import { stepLabel } from './stepLabels';

const linkStyle = 'font-medium text-blue-700 underline dark:text-blue-300';
const listStyle = 'space-y-2 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-700';

const writtenTools = ['note', 'research', 'requirement', 'budget', 'part', 'test', 'change', 'decision'];
const reviewStatusText = {
  none: 'Send your work to a reviewer when it is ready.',
  pending: 'Waiting for approval.',
  approved: 'Approved.',
  changes_requested: 'Changes requested.'
};

export function StepWork({ projectId, activity, locked = false, onContinue, defaultGuidance }: { projectId: string; activity: JourneyActivity; defaultGuidance?: 'guided' | 'concise'; locked?: boolean; onContinue?: () => void }) {
  const me = useSession();
  const projectHref = useProjectHref();
  const step = stepLabel(activity);
  const policy = activity.completionPolicy;
  const data = useJourneyRecords(projectId);
  const records = data.data?.records.filter(record => record.activityId === activity.id) ?? [];
  const qc = useQueryClient();
  const refreshJourney = () => qc.invalidateQueries({ queryKey: journeyKeys.project(projectId) });
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => post(recordsPath(projectId), { activityId: activity.id, ...body }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: recordsKey(projectId) }), refreshJourney()])
  });
  const skip = useMutation({
    mutationFn: (reason?: string) => post(`/journeys/activities/${activity.id}/skip`, reason ? { reason } : undefined),
    onSuccess: refreshJourney
  });
  const status = useUpdateActivity(projectId);
  const review = useActivityReview(projectId);
  const [reviewNote, setReviewNote] = useState('');
  const [skipReason, setSkipReason] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const completed = activity.state ? activity.state === 'completed' : activity.status === 'completed';
  const team = me.workspace.mode === 'team';
  const canAssign = team && me.workspace.role !== 'member';
  const members = useJourneyMembers(canAssign ? projectId : null);
  const assignment = useUpdateActivity(projectId);
  const denied = team && activity.assigneeId !== me.user.id;
  const hold = locked || (!completed && (activity.waitingOn.length > 0 || activity.status === 'blocked'));
  const pendingReview = activity.reviewState === 'pending';
  const canWrite = !hold && !denied && (!policy || !pendingReview);
  const reviewRequired = policy?.reviewRequired || activity.kind === 'approval' || step.tool === 'review';
  const canSaveAndComplete = Boolean(policy && !completed && !reviewRequired && ['note', 'research', 'budget', 'decision'].includes(policy.evidence));
  const canReview = (!team && !policy) || me.workspace.role !== 'member';
  const missingEvidence = activity.missingEvidence ?? [];
  const canFinish = policy ? missingEvidence.length === 0
    : step.tool === 'release' ? records.some(record => record.kind === 'release')
    : step.tool === 'design' ? activity.artifacts.length > 0 || records.some(record => ['file', 'diagram', 'sketch', 'model'].includes(record.kind))
    : records.some(record => record.kind === step.tool);
  const needDesign = step.tool === 'design' || step.tool === 'prototype';
  const filesOpen = needDesign || step.tool === 'file' || step.tool === 'research';
  const changes = records.filter(record => record.kind === 'change');
  const failedTest = records.find(record => record.kind === 'test' && record.data.outcome === 'failed');
  const changeDraft = failedTest
    ? { kind: 'test_failure', recordId: failedTest.id, content: `Review the failed test: ${failedTest.label}` }
    : activity.status === 'blocked' ? { kind: 'technical_problem', content: activity.blockedReason || 'A prerequisite for this step is unavailable.' }
    : null;
  const error = save.error ?? assignment.error ?? status.error ?? review.error ?? skip.error;

  function handleReview(action: 'request' | 'approve' | 'changes') {
    review.mutate({ activityId: activity.id, action, note: reviewNote }, { onSuccess: () => setReviewNote('') });
  }

  return <div className="min-w-0 space-y-5 p-4 text-sm sm:p-5">
    {policy && completed && <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-medium text-emerald-700 dark:text-emerald-300">{activity.skipped ? 'Step marked not applicable' : 'Step complete'}</p>
      {onContinue && <Button size="sm" onClick={onContinue}>Go to next step</Button>}
    </div>}
    <StepGuidance activity={activity} defaultGuidance={defaultGuidance} />
    {!me.demo && <Link className="inline-flex min-h-8 items-center gap-1.5 font-medium text-blue-700 underline underline-offset-4 dark:text-blue-300" to={projectHref(`/assistant?project=${projectId}&step=${activity.id}`)}>
      <Sparkles className="size-4" aria-hidden="true" /> Help me with this
    </Link>}
    {changeDraft && <Link className="ml-2 inline-flex min-h-8 items-center font-medium text-blue-700 underline dark:text-blue-300"
      to={projectHref(`/?project=${projectId}&step=${activity.id}`)}
      state={{ journeyDraft: { projectId, activityId: activity.id, ...changeDraft } }}>
      See how this affects the plan
    </Link>}
    {activity.waitingOn.length > 0 && <p className="break-words rounded-md bg-zinc-100 p-3 dark:bg-zinc-800">Finish {activity.waitingOn.map(item => item.title).join(', ')} first.</p>}
    {activity.status === 'blocked' && <p className="break-words rounded-md bg-zinc-100 p-3 dark:bg-zinc-800">{activity.blockedReason || 'Clear the blocker in Project history to continue.'}</p>}
    {hold && !activity.waitingOn.length && activity.status !== 'blocked' && <p>Finish the current stage to open this step.</p>}
    {canAssign && <label className="block max-w-xs font-medium">
      Assign this step
      <Select className="mt-1" value={activity.assigneeId ?? ''} disabled={members.isLoading || assignment.isPending}
        onChange={event => assignment.mutate({ activityId: activity.id, assigneeId: event.target.value || null })}>
        <option value="">Unassigned</option>
        {members.data?.map(member => <option key={member.id} value={member.id}>{member.name}{member.id === me.user.id ? ' (you)' : ''}</option>)}
      </Select>
      {members.isError && <span role="alert" className="text-sm font-normal">Could not load team members.</span>}
    </label>}
    {denied && !completed && <p>{activity.assigneeId
      ? `Only ${activity.assigneeName ?? 'the assigned team member'} can finish this step.`
      : 'A workspace owner or admin must assign this step before work can be submitted.'}</p>}
    {activity.skipped && activity.skipReason && <p className="break-words"><strong>Marked not applicable</strong> · {activity.skipReason}</p>}
    {policy && activity.state === 'available' && canWrite && <Button size="sm" variant="secondary" loading={status.isPending} onClick={() => status.mutate({ activityId: activity.id, status: 'in_progress' })}>Start work</Button>}
    {needDesign && canWrite && !me.demo && <Link className="inline-flex min-h-10 items-center rounded-md bg-[#16598d] px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500" to={projectHref(`/designs?project=${projectId}&step=${activity.id}`)}>Open Design Studio</Link>}
    {needDesign && canWrite && !me.demo && <p className="text-sm">Design in SV or use an external design tool. In Studio, name the artifact and choose the editor or attach a documented revision.</p>}
    {data.isError ? <div role="alert">
      <p>{data.error.message}</p>
      <Button className="mt-2" variant="secondary" size="sm" onClick={() => void data.refetch()}>Retry loading work</Button>
    </div> : !data.data ? <p role="status">Loading saved work…</p> : <>
      {step.tool === 'release' && <ReleasePanel projectId={projectId} activityId={activity.id} releases={records.filter(record => record.kind === 'release')} disabled={!canWrite} />}
      {writtenTools.includes(step.tool) && <div className="space-y-2">
        {records.filter(record => record.kind === step.tool && (step.tool !== 'note' || !canWrite)).map(record => <div key={record.id} className={listStyle}>
          <p className="break-words font-semibold">{record.label}</p>
          {record.kind === 'part' && <PartCost record={record} />}
          {typeof record.data.text === 'string' && <p className="whitespace-pre-wrap break-words">{record.data.text}</p>}
          {record.kind === 'requirement' && <Select aria-label={`Status for ${record.label}`} disabled={!canWrite || save.isPending} value={String(record.data.state)} onChange={event => save.mutate({ ...record.data, recordId: record.id, state: event.target.value })}>
            <option>To do</option><option>In progress</option><option>Done</option>
          </Select>}
          {record.kind === 'test' && typeof record.data.outcome === 'string' && <p>Outcome · {testOutcomes[record.data.outcome] ?? record.data.outcome}</p>}
          {record.kind === 'test' && Boolean(record.data.fix) && <label className="flex items-start gap-2">
            <input type="checkbox" disabled={!canWrite || save.isPending} checked={Boolean(record.data.fixed)} onChange={event => save.mutate({ ...record.data, recordId: record.id, fixed: event.target.checked })} />
            <span>{record.data.fixed ? 'Fixed' : 'Open fix'} · {String(record.data.fix)}</span>
          </label>}
          {record.kind === 'part' && canWrite && <Button variant="secondary" size="sm" onClick={() => setEditing(editing === record.id ? null : record.id)}>{editing === record.id ? 'Cancel edit' : 'Edit part'}</Button>}
          {record.kind === 'test' && policy && canWrite && <Button variant="secondary" size="sm" onClick={() => setEditing(editing === record.id ? null : record.id)}>{editing === record.id ? 'Cancel retest' : 'Record a retest'}</Button>}
          {editing === record.id && canWrite && <RecordForm key={record.id} kind={record.kind} record={record} adaptive={Boolean(policy)} pending={save.isPending} onSave={body => save.mutate(body, { onSuccess: () => setEditing(null) })} />}
        </div>)}
        {step.tool === 'part' && <QuotedPartsTotal records={data.data.records} />}
        {editing === null && canWrite && <RecordForm kind={step.tool} adaptive={Boolean(policy)} record={records.find(record => record.kind === 'note' && step.tool === 'note')} pending={save.isPending} canComplete={canSaveAndComplete} onSave={(body, done) => save.mutate(body, { onSuccess: done })} />}
      </div>}
      <details open={filesOpen || undefined} className={listStyle}>
        <summary className="cursor-pointer font-semibold">Files and designs</summary>
        <StepFiles projectId={projectId} activity={activity} disabled={!canWrite} />
      </details>
      {step.tool !== 'change' && (changes.length > 0 || (canWrite && !policy)) && <details className={listStyle}>
        <summary className="cursor-pointer font-semibold">Reviews and changes</summary>
        {changes.map(record => <p key={record.id} className="break-words"><strong>{record.label}</strong> · {String(record.data.text)}</p>)}
        {canWrite && !policy && <RecordForm kind="change" pending={save.isPending} onSave={(body, done) => save.mutate(body, { onSuccess: done })} />}
      </details>}
      {reviewRequired && <div className="space-y-2">
        <p className="font-medium" role="status">{reviewStatusText[activity.reviewState]}</p>
        {activity.reviewNote && <p className="whitespace-pre-wrap break-words border-l-2 border-blue-500 pl-3"><strong>Review feedback</strong><br />{activity.reviewNote}</p>}
        {!completed && !hold && activity.reviewState !== 'approved' && (pendingReview ? canReview && (!team || Boolean(activity.assigneeId)) : !denied) && <>
          <label className="block">Review notes {pendingReview && <span className="text-xs">(required to request changes)</span>} <Textarea maxLength={1000} value={reviewNote} onChange={event => setReviewNote(event.target.value)} /></label>
          <div className="flex flex-wrap gap-2">
            {pendingReview ? <>
              <Button loading={review.isPending} onClick={() => handleReview('approve')}>Approve</Button>
              <Button variant="secondary" disabled={!reviewNote.trim() || review.isPending} onClick={() => handleReview('changes')}>Request changes</Button>
            </> : <Button loading={review.isPending} disabled={Boolean(policy && !canFinish) || save.isPending} onClick={() => handleReview('request')}>Ask for approval</Button>}
          </div>
        </>}
      </div>}
      {!completed && !hold && !denied && <>
        {missingEvidence.length > 0 && <div className="text-zinc-700 dark:text-zinc-300">
          <p className="font-medium">Still needed</p>
          <ul className="list-disc space-y-1 pl-5">
            {missingEvidence.map(message => <li key={message}>{message}</li>)}
          </ul>
        </div>}
        {reviewRequired && activity.reviewState === 'approved' && <Button loading={status.isPending} onClick={() => status.mutate({ activityId: activity.id, status: 'completed' })}>Finish approved step</Button>}
        {!reviewRequired && (!canSaveAndComplete || canFinish) && <div className="flex flex-wrap items-start gap-2">
          {!canFinish && !policy && !step.optional && <p className="w-full text-xs text-zinc-500">Save your work on this step to mark it done.</p>}
          <Button disabled={!canFinish || save.isPending || skip.isPending} loading={status.isPending} onClick={() => status.mutate({ activityId: activity.id, status: 'completed' })}>Mark step done</Button>
        </div>}
        {step.optional && !pendingReview && (policy ? <details className={listStyle}>
          <summary className="cursor-pointer font-semibold">Mark as not applicable</summary>
          <form className="space-y-2" onSubmit={event => { event.preventDefault(); skip.mutate(skipReason.trim()); }}>
            <label className="block">Why does this step not apply?<Textarea required maxLength={1000} value={skipReason} onChange={event => setSkipReason(event.target.value)} /></label>
            <Button type="submit" variant="secondary" disabled={!skipReason.trim() || status.isPending || save.isPending} loading={skip.isPending}>Save reason and skip</Button>
          </form>
        </details> : <Button variant="secondary" loading={skip.isPending} disabled={status.isPending || save.isPending} onClick={() => skip.mutate(undefined)}>Skip optional step</Button>)}
      </>}
    </>}
    {activity.comments && <TaskDiscussion projectId={projectId} activity={activity} />}
    {(activity.dependencies?.length || activity.history?.length) ? <details className={listStyle}>
      <summary className="cursor-pointer font-semibold">Dependencies and revision history</summary>
      {Boolean(activity.dependencies?.length) && <ul className="space-y-1">
        {activity.dependencies?.map(dependency => <li key={dependency.id} className="break-words">{dependency.title} · {dependency.status === 'completed' ? 'Done' : 'Still open'}</li>)}
      </ul>}
      {Boolean(activity.history?.length) && <ol className="space-y-2">
        {activity.history?.map((entry, index) => <li key={`${entry.createdAt}-${index}`} className="break-words">
          <p>{entry.detail}</p>
          <p className="text-xs text-zinc-500">{entry.actorName ?? 'System'} · <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time></p>
        </li>)}
      </ol>}
    </details> : null}
    {error && <p role="alert" className="break-words text-rose-700 dark:text-rose-300">{error.message}</p>}
  </div>;
}

function StepGuidance({ activity, defaultGuidance }: { activity: JourneyActivity; defaultGuidance?: 'guided' | 'concise' }) {
  const policy = activity.completionPolicy;
  if (!policy) return <p className="break-words">{stepLabel(activity).description}</p>;
  return <AdaptiveGuidance key={activity.id} activity={activity} policy={policy} defaultGuidance={defaultGuidance} />;
}

function AdaptiveGuidance({ activity, policy, defaultGuidance = 'guided' }: { activity: JourneyActivity; defaultGuidance?: 'guided' | 'concise'; policy: NonNullable<JourneyActivity['completionPolicy']> }) {
  const [guidance, setGuidance] = useState(() => {
    try {
      const stored = localStorage.getItem('sv-step-guidance');
      return stored === 'concise' || stored === 'guided' ? stored : defaultGuidance;
    } catch { return defaultGuidance; }
  });
  return <div className="min-w-0 space-y-3 break-words">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-300">
      <span>About {policy.effortMinutes} min</span>
      <label className="inline-flex items-center gap-1">
        Guidance
        <select className="rounded border bg-white p-1 dark:bg-zinc-900" value={guidance} onChange={event => {
          const next = event.target.value === 'concise' ? 'concise' : 'guided';
          setGuidance(next);
          try { localStorage.setItem('sv-step-guidance', next); } catch { /* The current step can still switch modes. */ }
        }}><option value="guided">Walk me through it</option><option value="concise">Essentials</option></select>
      </label>
      {activity.assigneeName && <span className="break-words">Assigned to {activity.assigneeName}</span>}
      {(activity.priority === 'High' || activity.priority === 'Critical') && <span>{activity.priority} priority</span>}
    </div>
    <div>
      <h3 className="font-semibold">What to do</h3>
      <ol className="mt-1 list-decimal space-y-1 break-words pl-5 text-zinc-700 dark:text-zinc-300">
        {(guidance === 'concise' ? policy.instructions.slice(0, 1) : policy.instructions).map((instruction, index) => <li key={index}>{instruction}</li>)}
      </ol>
    </div>
    <div>
      <h3 className="font-semibold">To finish this step</h3>
      <p className="mt-1 break-words text-zinc-700 dark:text-zinc-300">{policy.criteria}</p>
    </div>
    <details className={listStyle}>
      <summary className="cursor-pointer font-semibold">Why it matters and an example</summary>
      <p className="break-words">{policy.why}</p>
      {guidance === 'concise' && policy.instructions.length > 1 && <ol className="list-decimal pl-5">{policy.instructions.map(instruction => <li key={instruction}>{instruction}</li>)}</ol>}
      <p className="break-words"><strong>Example</strong> · {policy.example}</p>
    </details>
  </div>;
}

function TaskDiscussion({ projectId, activity }: { projectId: string; activity: JourneyActivity }) {
  const [text, setText] = useState('');
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: () => post(`/journeys/activities/${activity.id}/comments`, { text: text.trim() }),
    onSuccess: () => {
      setText('');
      return qc.invalidateQueries({ queryKey: journeyKeys.project(projectId) });
    }
  });
  return <details className={listStyle}>
    <summary className="cursor-pointer font-semibold">Team comments{activity.comments?.length ? ` (${activity.comments.length})` : ''}</summary>
    {activity.comments?.map(comment => <div key={comment.id} className="space-y-1 break-words border-b border-zinc-200 pb-2 dark:border-zinc-800">
      <p className="whitespace-pre-wrap">{comment.text}</p>
      <p className="text-xs text-zinc-500">{comment.authorName ?? 'Team member'} · <time dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString()}</time></p>
    </div>)}
    <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (text.trim()) add.mutate(); }}>
      <label className="block">Comment<Textarea maxLength={1000} required value={text} onChange={event => setText(event.target.value)} /></label>
      <Button type="submit" size="sm" variant="secondary" disabled={!text.trim()} loading={add.isPending}>Post comment</Button>
      {add.error && <p role="alert">{add.error.message}</p>}
    </form>
  </details>;
}

const recordLabels: Record<string, { name?: string; details?: string; action: string }> = {
  note: { details: 'Step notes', action: 'Save notes' },
  research: { name: 'Source or interview', details: 'What did you learn?', action: 'Save research' },
  requirement: { name: 'Requirement', action: 'Add requirement' },
  budget: { name: 'Budget item', details: 'Amount, currency, and what it covers', action: 'Save budget item' },
  part: { name: 'Part or material name', details: 'Notes (optional)', action: 'Add part' },
  test: { name: 'What did you test?', details: 'What happened?', action: 'Record test' },
  change: { name: 'What changed?', details: 'Why did it change?', action: 'Record change' },
  decision: { name: 'What did you decide?', details: 'Why did you decide this?', action: 'Save decision' }
};
const testOutcomes: Record<string, string> = { passed: 'Passed', failed: 'Failed', inconclusive: 'Inconclusive' };

function PartCost({ record }: { record: Pick<WorkRecord, 'data'> }) {
  const quote = record.data.quote as JourneyPartQuote | undefined;
  const quantity = Number(record.data.quantity);
  return <>
    <p>Quantity {quantity}{quote ? ` ${quote.unit}` : ''}</p>
    {quote && <>
      <p>{quote.supplierName} · {formatMoney(quote.unitPrice, quote.currency)} per {quote.unit}</p>
      <p>Estimated part cost <strong>{formatMoney(materialLineCost(quantity, quote.unitPrice), quote.currency)}</strong></p>
      {quote.minimumOrder !== null && quantity < quote.minimumOrder &&
        <p>Minimum order {quote.minimumOrder} {quote.unit} · {formatMoney(materialLineCost(quote.minimumOrder, quote.unitPrice), quote.currency)} to order</p>}
    </>}
  </>;
}

function QuotedPartsTotal({ records }: { records: WorkRecord[] }) {
  const totals = new Map<JourneyPartQuote['currency'], number>();
  const parts = records.filter(record => record.kind === 'part');
  let unpriced = 0;
  for (const part of parts) {
    const quote = part.data.quote as JourneyPartQuote | undefined;
    if (quote) totals.set(quote.currency, (totals.get(quote.currency) ?? 0) + materialLineCost(Number(part.data.quantity), quote.unitPrice));
    else unpriced++;
  }
  if (!totals.size) return null;
  return <p className="rounded-lg bg-zinc-100 p-3 dark:bg-zinc-800">
    Project quoted parts total <strong>{Array.from(totals, ([currency, total]) => formatMoney(total, currency)).join(' + ')}</strong>
    {unpriced > 0 && ` · ${unpriced} unpriced ${unpriced === 1 ? 'part' : 'parts'}`}
  </p>;
}

function PartQuotePicker({ choice, saved, quantity, onChange, onMaterialSelected }: {
  choice?: { materialId: string; supplierId: string } | null;
  saved: JourneyPartQuote | null;
  quantity: number;
  onChange: (choice: { materialId: string; supplierId: string } | null | undefined) => void;
  onMaterialSelected: (name: string) => void;
}) {
  const catalog = useWorkspaceData();
  const { fmt } = useMoney();
  const [materialId, setMaterialId] = useState(saved?.materialId ?? '');
  const material = catalog.data?.materials.find(item => item.id === materialId);
  const suppliers = new Map(catalog.data?.suppliers.map(supplier => [supplier.id, supplier.name]));
  const quotes = [...(material?.suppliers ?? [])].sort((a, b) => a.quotedPrice - b.quotedPrice);
  const selected = quotes.find(quote => quote.supplierId === choice?.supplierId);
  return <details open={saved || choice ? true : undefined} className={listStyle}>
    <summary className="cursor-pointer font-semibold">Compare supplier quotes</summary>
    <p className="text-zinc-600 dark:text-zinc-400">Choose a catalog quote to save its price and unit on this project part. <Link className={linkStyle} to="/materials">Open materials library</Link></p>
    {catalog.isLoading && <p role="status">Loading supplier quotes…</p>}
    {catalog.isError && <p role="alert">Supplier quotes couldn’t be loaded. <button type="button" className={linkStyle} onClick={() => void catalog.refetch()}>Try again</button></p>}
    {catalog.isSuccess && <>
      <label className="block">Catalog material<Select value={materialId} onChange={event => {
        setMaterialId(event.target.value);
        onChange(saved ? undefined : null);
        const next = catalog.data.materials.find(item => item.id === event.target.value);
        if (next) onMaterialSelected(next.name);
      }}>
        <option value="">Select a material</option>
        {saved && !catalog.data.materials.some(item => item.id === saved.materialId) && <option value={saved.materialId}>Original material unavailable</option>}
        {catalog.data.materials.map(item => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}
      </Select></label>
      <label className="block">Supplier quote<Select value={choice?.supplierId ?? (saved && choice === undefined ? 'saved' : '')} onChange={event => {
        const supplierId = event.target.value;
        onChange(supplierId === 'saved' ? undefined : supplierId && material ? { materialId: material.id, supplierId } : null);
      }}>
        <option value="">No quote selected</option>
        {saved && <option value="saved">Keep saved quote from {saved.supplierName}</option>}
        {quotes.map(quote => <option key={quote.supplierId} value={quote.supplierId}>
          {suppliers.get(quote.supplierId)} · {fmt(quote.quotedPrice)} per {material?.unit}{quote.moq ? ` · minimum ${quote.moq}` : ''}
        </option>)}
      </Select></label>
      {material && !quotes.length && <p>No supplier quotes for this material.</p>}
      {selected && material && <p>Estimated part cost {fmt(materialLineCost(quantity, selected.quotedPrice))} for {quantity} {material.unit}</p>}
    </>}
  </details>;
}

export function RecordForm({ kind, record, pending, adaptive, canComplete, onSave }: {
  kind: string; record?: WorkRecord; pending: boolean; adaptive?: boolean; canComplete?: boolean;
  onSave: (body: Record<string, unknown>, done: () => void) => void;
}) {
  const [label, setLabel] = useState(record?.label ?? '');
  const [text, setText] = useState(kind === 'test' ? '' : String(record?.data.text ?? ''));
  const [quantity, setQuantity] = useState(String(record?.data.quantity ?? 1));
  const [fix, setFix] = useState('');
  const [outcome, setOutcome] = useState('');
  const [quoteChoice, setQuoteChoice] = useState<{ materialId: string; supplierId: string } | null>();
  const savedQuote = (record?.data.quote ?? null) as JourneyPartQuote | null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const complete = canComplete && submitter instanceof HTMLButtonElement && submitter.value === 'complete';
    onSave({ ...(complete ? { complete } : {}), kind, recordId: record?.id, label, text, quantity: Number(quantity), ...(kind === 'part' ? { quote: quoteChoice } : {}), fix, fixed: false, state: 'To do', ...(outcome ? { outcome } : {}) }, () => {
      if (kind !== 'note' && !record) {
        setLabel('');
        setText('');
        setQuantity('1');
        setFix('');
        setOutcome('');
        setQuoteChoice(undefined);
      }
    });
  };
  const labels = kind === 'requirement' && adaptive ? { ...recordLabels[kind], details: 'How will you check it? (optional)' } : recordLabels[kind];
  return <form onSubmit={submit} className="space-y-2">
    {labels.name && <label className="block">{labels.name}<Input required maxLength={200} value={label} onChange={event => setLabel(event.target.value)} /></label>}
    {kind === 'part' && <label className="block max-w-32">Quantity<Input required type="number" min="0.000001" max={1e9} step="any" value={quantity} onChange={event => setQuantity(event.target.value)} /></label>}
    {kind === 'part' && <PartQuotePicker choice={quoteChoice} saved={savedQuote} quantity={Number(quantity)}
      onChange={setQuoteChoice} onMaterialSelected={name => { if (!label.trim()) setLabel(name); }} />}
    {labels.details && <label className="block">{labels.details}<Textarea required={kind !== 'part' && kind !== 'requirement'} maxLength={4000} value={text} onChange={event => setText(event.target.value)} /></label>}
    {kind === 'test' && adaptive && <label className="block">Outcome<Select required value={outcome} onChange={event => setOutcome(event.target.value)}>
      <option value="">Choose the outcome</option>
      {Object.entries(testOutcomes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
    </Select></label>}
    {kind === 'test' && <label className="block">What needs fixing? (optional)<Input maxLength={4000} value={fix} onChange={event => setFix(event.target.value)} /></label>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" size="sm" value="save" loading={pending} variant={canComplete ? 'secondary' : 'primary'}>{kind === 'part' && record ? 'Save part' : kind === 'test' && record ? 'Save retest' : labels.action}</Button>
      {canComplete && <Button type="submit" size="sm" value="complete" disabled={pending}>Save and finish step</Button>}
    </div>
  </form>;
}

export function StepFiles({ projectId, activity, disabled }: { projectId: string; activity: JourneyActivity; disabled?: boolean }) {
  const projectHref = useProjectHref();
  const qc = useQueryClient();
  const query = useJourneyRecords(projectId);
  const records = query.data?.records.filter(record => record.activityId === activity.id) ?? [];
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: recordsKey(projectId) }),
    qc.invalidateQueries({ queryKey: journeyKeys.project(projectId) })
  ]);
  const upload = useMutation({
    mutationFn: ({ file, recordId }: { file: File; recordId?: string }) => uploadJourneyFile(projectId, activity.id, file, recordId),
    onSuccess: refresh
  });
  const link = useMutation({
    mutationFn: (id: string) => {
      const design = query.data?.designs.find(item => item.id === id);
      if (!design) throw new Error('Choose a design from this project');
      return post(recordsPath(projectId), { activityId: activity.id, kind: design.kind, designId: id });
    },
    onSuccess: refresh
  });
  const linkedIds = new Set([...activity.artifacts.map(item => item.id), ...records.filter(record => ['diagram','sketch','model'].includes(record.kind)).map(record => record.label)]);
  const linked = query.data?.designs.filter(item => linkedIds.has(item.id)) ?? [];
  const available = query.data?.designs.filter(item => !linkedIds.has(item.id)) ?? [];
  const uploadInput = (name: string, recordId?: string) => <label className="block min-w-0">
    <span className="block font-medium">{name}</span>
    <input className="block w-full text-sm" aria-label={name} type="file" disabled={upload.isPending} onChange={event => {
      const file = event.target.files?.[0];
      if (file) upload.mutate({ file, recordId });
      event.target.value = '';
    }} />
  </label>;
  return <div className="min-w-0 space-y-3 break-words">
    {linked.map(design => <p key={design.id}><Link className={linkStyle} to={projectHref(designUrl(design.kind, design.id, projectId, activity.id))}>{design.label}</Link> · Version {design.revision}</p>)}
    {activity.artifacts.filter(item => !linked.some(design => design.id === item.id)).map(item => <p key={item.id}><Link className={linkStyle} to={projectHref(designUrl(item.type, item.id, projectId, activity.id))}>{item.title}</Link></p>)}
    {records.filter(record => record.kind === 'file').map(record => <div key={record.id} className={listStyle}>
      <a className={linkStyle} href={`/api${recordsPath(projectId)}/files/${record.versions[0]?.id}`}>{record.label}</a>
      <details><summary className="cursor-pointer">File versions ({record.versions.length})</summary>
        {record.versions.map((version, index) => <p key={version.id}><a className={linkStyle} href={`/api${recordsPath(projectId)}/files/${version.id}`}>Version {record.versions.length - index} · {version.filename}</a></p>)}
        {!disabled && uploadInput('Save a new file version', record.id)}
      </details>
    </div>)}
    {!disabled && <>{uploadInput('Attach an existing file')}
      <p className="text-xs text-zinc-500">Up to 10 MB per file.</p>
    </>}
    {!disabled && available.length > 0 && <label className="block">Link a design
      <Select value="" disabled={link.isPending} onChange={event => event.target.value && link.mutate(event.target.value)}>
        <option value="">Choose a project design</option>
        {available.map(design => <option key={design.id} value={design.id}>{design.label}</option>)}
      </Select>
    </label>}
    {upload.isPending && <p role="status">Saving file…</p>}
    {(upload.error || link.error || query.error) && <p role="alert">{(upload.error || link.error || query.error)?.message}</p>}
  </div>;
}

export function designUrl(kind: string, id: string, projectId: string, activityId?: string) {
  const query = new URLSearchParams({ project: projectId });
  if (activityId) query.set('step', activityId);
  return `${kind === 'sketch' ? '/designs/cad/' : '/designs/'}${id}?${query}`;
}

function ReleasePanel({ projectId, activityId, releases, disabled }: { projectId: string; activityId: string; releases: WorkRecord[]; disabled: boolean }) {
  const path = recordsPath(projectId);
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const preview = useQuery({ queryKey: ['release-preview', projectId], queryFn: () => get<ReleaseContents>(path + '/release-preview'), enabled: reviewing });
  const save = useMutation({
    mutationFn: () => post(path + '/release', { activityId, label: name, snapshot: preview.data?.token }),
    onSuccess: async () => { setName(''); setReviewing(false); await qc.invalidateQueries({ queryKey: recordsKey(projectId) }); },
    onError: () => void preview.refetch()
  });
  return <div className="space-y-2">
    {releases.map(release => <details key={release.id} className={listStyle}>
      <summary className="cursor-pointer font-semibold">{release.label}</summary>
      <ReleaseList projectId={projectId} contents={release.data as unknown as ReleaseContents} />
      <a className={linkStyle} href={`/api${path}/release/${release.id}`}>Download saved release</a>
    </details>)}
    {!reviewing && <Button disabled={disabled} onClick={() => setReviewing(true)}>Review release</Button>}
    {reviewing && preview.data && <form className={listStyle} onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      <ReleaseList projectId={projectId} contents={preview.data} />
      <label className="block">Release name<Input required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
      <Button type="submit" disabled={preview.isFetching || disabled || !(preview.data.designs.length || preview.data.records.length)} loading={save.isPending}>Save this release</Button>
    </form>}
    {reviewing && preview.isLoading && <p>Loading release contents…</p>}
    {(save.error || preview.error) && <p role="alert">{(save.error || preview.error)?.message}</p>}
  </div>;
}

function ReleaseList({ projectId, contents }: { projectId: string; contents: ReleaseContents }) {
  return <ul className="space-y-1 py-2">
    {contents.designs.map(item => <li key={item.id}>{item.label} · Design version {item.revision}{item.kind === 'model' && <> · <a className={linkStyle} href={`/api/designs/${item.id}/revisions/${item.revision}/stl`}>Download STL</a></>}</li>)}
    {contents.records.map(item => <li key={item.id} className="break-words">{item.version
      ? <a className={linkStyle} href={`/api${recordsPath(projectId)}/files/${item.version.id}`}>{item.version.filename} · Saved file</a>
      : item.kind === 'part' ? <><strong>{item.label}</strong><PartCost record={item} />{item.data.text ? String(item.data.text) : ''}</>
      : `${item.label} · ${item.data.text}${item.data.fix ? ' · ' + (item.data.fixed ? 'Fixed: ' : 'Open fix: ') + item.data.fix : ''}`}</li>)}
    {!contents.designs.length && !contents.records.length && <li>There are no designs, files, parts, or tests in this release.</li>}
  </ul>;
}
