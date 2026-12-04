import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  ADAPTIVE_CATEGORIES,
  ADAPTIVE_CATEGORY_LABELS,
  ADAPTIVE_LIFECYCLE,
  inferAdaptiveCategory,
  type AdaptiveJourneyProposal,
  type AdaptiveLifecycle,
  type AdaptiveProfile,
  type Project
} from '@sv/shared';
import { ApiError, get, post } from '../../api/client';
import { useSession } from '../../api/hooks';
import { setSelectedProjectId } from '../../lib/projectContext';
import { Button, Field, Input, Modal, Select, Textarea } from '../ui';
import { useToast } from '../Toast';

type Step = 'idea' | 'context' | 'review';
type ProfileContext = Omit<AdaptiveProfile, 'idea'>;
type PreviewRequest = { keepName?: boolean; profile: ProfileContext };
const titles: Record<Step, string> = {
  idea: 'What are you trying to build?',
  context: 'Tell us a little about your project',
  review: 'Review your plan'
};
const developmentStages: Record<AdaptiveLifecycle, string> = {
  discover: 'I have an idea',
  validate: 'I’m checking that people need it',
  plan: 'I’m planning what to build',
  design: 'I’m working on a design',
  prototype: 'I’m building an early version',
  test: 'I’m testing an early version',
  deliver: 'I’m preparing to make or deploy it',
  launch: 'I’m getting ready to launch',
  improve: 'It’s already launched'
};

export function NewProjectModal({
  onClose,
  onCreated
}: {
  onClose: () => void;
  onCreated?: (project: Project) => void;
}) {
  const me = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const formId = useId();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const contextHeading = useRef<HTMLParagraphElement>(null);
  const ideaInput = useRef<HTMLTextAreaElement>(null);
  const [step, setStep] = useState<Step>('idea');
  const [idea, setIdea] = useState('');
  const [context, setContext] = useState<ProfileContext>({});
  const [categoryEdited, setCategoryEdited] = useState(false);
  const [name, setName] = useState('');
  const [customKey, setCustomKey] = useState<string | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const questions = [
    { key: 'stage', label: 'How far along are you?' },
    { key: 'audience', label: 'Who will use it?' },
    { key: 'objective', label: 'What do you want to achieve?' },
    { key: 'budget', label: 'What is your estimated budget?' },
    { key: 'resources', label: 'What resources can you use?' },
    { key: 'teamSize', label: 'How many people are working on it?' },
    { key: 'guidance', label: 'How much guidance would you like?' },
    { key: 'experience', label: 'What experience do you have with this kind of project?' },
    { key: 'category', label: 'What kind of product is it?' }
  ] as const;
  const question = questions[questionIndex];
  const [proposal, setProposal] = useState<AdaptiveJourneyProposal | null>(null);

  const existing = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const key = customKey ?? suggestKey(name, existing.data ?? []);
  const validKey = /^[A-Z][A-Z0-9]{1,9}$/.test(key);

  const preview = useMutation({
    mutationFn: ({ profile }: PreviewRequest) => post<AdaptiveJourneyProposal>('/projects/journey-preview', {
      ...profile,
      idea: idea.trim(),
      audience: profile.audience?.trim() || undefined,
      objective: profile.objective?.trim() || undefined,
      experience: profile.experience?.trim() || undefined,
      resources: profile.resources?.trim() || undefined,
      budget: profile.budget?.trim() || undefined
    }),
    onSuccess: (draft, { keepName }) => {
      setProposal(draft);
      if (!keepName) {
        setName(draft.plan.name);
        setCustomKey(null);
      }
      setStep('review');
    }
  });

  const create = useMutation({
    mutationFn: (proposalId: string) => post<Project>('/projects', { proposalId, name: name.trim(), key }),
    onSuccess: (project) => {
      qc.setQueryData<Project[]>(['projects'], (cached) => [
        project,
        ...(cached ?? []).filter((item) => item.id !== project.id)
      ]);
      void qc.invalidateQueries({ queryKey: ['projects'] });
      setSelectedProjectId(me.workspace.id, project.id);
      toast.success(`Project ${project.key} created. Your Journey is ready.`);
      if (onCreated) onCreated(project);
      else {
        onClose();
        navigate(`/?project=${project.id}`);
      }
    }
  });

  const busy = preview.isPending || create.isPending;
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);

  useEffect(() => {
    if (step === 'idea') ideaInput.current?.focus();
    if (step === 'context') contextHeading.current?.focus();
    if (step === 'review') reviewHeading.current?.focus();
  }, [step, questionIndex]);

  function updateContext<K extends keyof ProfileContext>(field: K, value: ProfileContext[K]) {
    setContext((previous) => ({ ...previous, [field]: value }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === 'idea' && idea.trim()) {
      const profile = { ...context, category: categoryEdited ? context.category : inferAdaptiveCategory(idea) };
      setContext(profile);
      preview.mutate({ profile });
    }
    if (step === 'context') preview.mutate({
      profile: { ...context, teamSize: context.teamSize && Number.isInteger(context.teamSize) && context.teamSize >= 1 && context.teamSize <= 500 ? context.teamSize : undefined }
    });
    if (step === 'review' && proposal && name.trim() && validKey && !proposalUnavailable) create.mutate(proposal.proposalId);
  }

  function goBack() {
    create.reset();
    preview.reset();
    if (step === 'context' && questionIndex > 0) setQuestionIndex(index => index - 1);
    else setStep('idea');
  }

  const proposalUnavailable = create.error instanceof ApiError && create.error.code === 'journey_proposal_unavailable';
  const error = preview.error ?? create.error;
  const canSubmit = step === 'idea' ? Boolean(idea.trim()) : step === 'review' ? Boolean(name.trim() && validKey && !proposalUnavailable) : true;
  const label = step === 'review' ? 'Create project' : 'See my plan';

  return (
    <Modal
      title={titles[step]}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={step === 'idea' ? close : goBack} disabled={busy}>
            {step === 'idea' ? 'Cancel' : 'Back'}
          </Button>
          {proposalUnavailable
            ? <Button onClick={() => preview.mutate({ keepName: true, profile: context }, { onSuccess: () => create.reset() })} loading={preview.isPending}>Refresh proposal</Button>
            : <Button type="submit" form={formId} loading={busy} disabled={!canSubmit}>{label}</Button>}
        </>
      }
    >
      {preview.isPending && <p role="status" className="mb-3 text-sm text-blue-700 dark:text-blue-300">Reading your idea and preparing your plan…</p>}
      <form id={formId} onSubmit={submit} className="space-y-4" aria-busy={busy}>
        {step === 'idea' && (
          <>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">A sentence is enough to start. Journey uses your idea and any details you share to suggest what to do next.</p>
          <Textarea
            ref={ideaInput}
            disabled={busy}
            aria-label={titles.idea}
            maxLength={2000}
            rows={4}
            value={idea}
            onChange={(event) => setIdea(event.target.value)}
            placeholder="For example, I’m building a reading light for students who share a room."
          />
          <Button variant="ghost" size="sm" disabled={busy || !idea.trim()} onClick={() => {
            preview.reset();
            if (!categoryEdited) updateContext('category', inferAdaptiveCategory(idea));
            setQuestionIndex(0);
            setStep('context');
          }}>Add project details</Button>
          </>
        )}

        {step === 'context' && (
          <div key={question.key} className="space-y-4">
            <p ref={contextHeading} tabIndex={-1} className="text-sm text-zinc-600 dark:text-zinc-300">
              Answer what you know, or choose See my plan at any time.
            </p>
            <Field label={question.label} htmlFor={`${formId}-question`}>
              {question.key === 'stage' ? <Select id={`${formId}-question`} value={context.stage ?? ''} disabled={busy}
                onChange={event => updateContext('stage', ADAPTIVE_LIFECYCLE.find(option => option === event.target.value))}>
                <option value="">I’m not sure</option>
                {ADAPTIVE_LIFECYCLE.map(option => <option key={option} value={option}>{developmentStages[option]}</option>)}
              </Select> : question.key === 'guidance' ? <Select id={`${formId}-question`} value={context.guidance ?? ''} disabled={busy}
                onChange={event => updateContext('guidance', event.target.value === 'guided' ? 'guided' : event.target.value === 'concise' ? 'concise' : undefined)}>
                <option value="">I’m not sure</option><option value="guided">Walk me through it</option><option value="concise">Give me the essentials</option>
              </Select> : question.key === 'category' ? <Select id={`${formId}-question`} value={context.category ?? ''} disabled={busy}
                onChange={event => { setCategoryEdited(true); updateContext('category', ADAPTIVE_CATEGORIES.find(option => option === event.target.value)); }}>
                <option value="">I’m not sure</option>
                {ADAPTIVE_CATEGORIES.map(option => <option key={option} value={option}>{ADAPTIVE_CATEGORY_LABELS[option]}</option>)}
              </Select> : question.key === 'teamSize' ? <Input id={`${formId}-question`} disabled={busy}
                type="number" min={1} max={500} placeholder="Leave blank if you’re not sure" value={context.teamSize ?? ''}
                onChange={event => updateContext('teamSize', event.target.value ? Number(event.target.value) : undefined)} />
                : <Input id={`${formId}-question`} disabled={busy} maxLength={question.key === 'budget' ? 120 : 400} value={context[question.key] ?? ''}
                  placeholder="Leave blank if you’re not sure" onChange={event => updateContext(question.key, event.target.value)} />}
            </Field>
            {questionIndex < questions.length - 1 && <Button variant="secondary" size="sm" disabled={busy}
              onClick={() => setQuestionIndex(index => index + 1)}>Next optional question</Button>}
          </div>
        )}

        {step === 'review' && proposal && (
          <>
            <h3 ref={reviewHeading} tabIndex={-1} className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
              {proposal.plan.profile.category ? ADAPTIVE_CATEGORY_LABELS[proposal.plan.profile.category] : 'Your development path'}
            </h3>
            <Field label="Project name" htmlFor={`${formId}-name`}>
              <Input id={`${formId}-name`} required maxLength={120} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => { create.reset(); preview.reset(); setStep('context'); }}>Adjust the plan</Button>
            <details className="text-sm text-zinc-600 dark:text-zinc-300">
              <summary className="w-fit cursor-pointer">Project short code · {key || 'Choose a code'}</summary>
              <div className="mt-2">
                <Field label="Project short code" htmlFor={`${formId}-key`} hint="A short label for work in this project, for example LIGHT1.">
                  <Input
                    id={`${formId}-key`}
                    required
                    minLength={2}
                    maxLength={10}
                    pattern="[A-Z][A-Z0-9]{1,9}"
                    value={key}
                    disabled={busy}
                    onChange={(event) => setCustomKey(event.target.value.toUpperCase())}
                  />
                </Field>
              </div>
            </details>
            <ol aria-label="Proposed stages" className="space-y-2 border-l border-slate-200 pl-3 dark:border-zinc-700">
              {proposal.plan.stages.map((stage) => (
                <li key={stage.key}>
                  <details open={stage.key.startsWith('idea-checks-') ? true : undefined} className="rounded-md bg-slate-50 px-3 py-2 dark:bg-zinc-800/60">
                    <summary className="cursor-pointer text-sm font-semibold">{stage.name}</summary>
                    <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">{stage.description}</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                      {stage.activities.map(activity => <li key={activity.key}>
                        {activity.title}
                        {activity.completionPolicy.optional && <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">Optional</span>}
                        {activity.key.startsWith('idea-check-') && <p className="mt-0.5 text-zinc-600 dark:text-zinc-300">{activity.description}</p>}
                      </li>)}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">{proposal.source === 'ai'
              ? 'AI reviewed your idea and helped tailor this plan. Check that it fits before creating your project.'
              : 'This plan uses the details you shared and Journey’s built-in planning rules.'}</p>
          </>
        )}
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error.message}</p>}
      </form>
    </Modal>
  );
}

function suggestKey(name: string, projects: readonly Project[]) {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^[^A-Z]+/, '').slice(0, 8);
  const base = letters.length === 1 ? `${letters}X` : letters || 'PR';
  const used = new Set(projects.map((project) => project.key));
  let key = base;
  for (let index = 2; used.has(key); index++) {
    const suffix = String(index);
    key = `${base.slice(0, 10 - suffix.length)}${suffix}`;
  }
  return key;
}
