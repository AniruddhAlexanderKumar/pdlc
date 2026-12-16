import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Sparkles } from 'lucide-react';
import {
  ADAPTIVE_CATEGORIES,
  ADAPTIVE_CATEGORY_LABELS,
  ADAPTIVE_LIFECYCLE,
  type AdaptiveJourneyProposal,
  type AdaptiveLifecycle,
  type AdaptiveProfile,
  type JourneyIntakeReply,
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
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const assistantMessage = useRef<HTMLParagraphElement>(null);
  const [step, setStep] = useState<Step>('idea');
  const [idea, setIdea] = useState('');
  const [answer, setAnswer] = useState('');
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
  const studioRecommended = proposal?.plan.stages.some(stage => stage.activities.some(activity => activity.completionPolicy.studioRequired));

  const existing = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const key = customKey ?? suggestKey(name, existing.data ?? []);
  const validKey = /^[A-Z][A-Z0-9]{1,9}$/.test(key);

  const intake = useMutation({
    mutationFn: (profile: AdaptiveProfile) => post<JourneyIntakeReply>('/projects/journey-intake', profile)
  });
  const reply = intake.data;
  const followUp = reply?.followUp;
  const answerLimit = followUp?.topic === 'budget' ? 120 : 400;

  const preview = useMutation({
    mutationFn: ({ profile }: PreviewRequest) => post<AdaptiveJourneyProposal>('/projects/journey-preview', {
      ...profile,
      idea: idea.trim()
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
    mutationFn: ({ proposalId }: { proposalId: string; openStudio: boolean }) =>
      post<Project>('/projects', { proposalId, name: name.trim(), key }),
    onSuccess: (project, { openStudio }) => {
      qc.setQueryData<Project[]>(['projects'], (cached) => [
        project,
        ...(cached ?? []).filter((item) => item.id !== project.id)
      ]);
      void qc.invalidateQueries({ queryKey: ['projects'] });
      setSelectedProjectId(me.workspace.id, project.id);
      toast.success(`Project ${project.key} created. Your Journey is ready.`);
      if (openStudio) {
        onClose();
        navigate(`/designs?project=${project.id}&start=1`);
      } else if (onCreated) onCreated(project);
      else {
        onClose();
        navigate(`/?project=${project.id}`);
      }
    }
  });

  const busy = intake.isPending || preview.isPending || create.isPending;
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);

  useEffect(() => {
    if (step === 'idea') {
      if (followUp) replyInput.current?.focus();
      else if (reply) assistantMessage.current?.focus();
      else ideaInput.current?.focus();
    }
    if (step === 'context') contextHeading.current?.focus();
    if (step === 'review') reviewHeading.current?.focus();
  }, [step, questionIndex, reply, followUp]);

  function updateContext<K extends keyof ProfileContext>(field: K, value: ProfileContext[K]) {
    setContext((previous) => ({ ...previous, [field]: value }));
  }

  function currentProfile(includeAnswer = true): ProfileContext {
    const profile = { ...context, category: categoryEdited ? context.category : undefined };
    for (const field of ['audience', 'objective', 'experience', 'resources', 'budget'] as const) {
      profile[field] = profile[field]?.trim() || undefined;
    }
    const { teamSize } = profile;
    if (teamSize !== undefined && (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 500)) {
      profile.teamSize = undefined;
    }
    if (includeAnswer && followUp && answer.trim() && !profile[followUp.topic]) {
      profile[followUp.topic] = answer.trim();
    }
    return profile;
  }

  function showPlan(includeAnswer = true) {
    if (intake.isError) intake.reset();
    preview.mutate({ profile: currentProfile(includeAnswer) });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === 'idea' && idea.trim()) {
      if (reply) showPlan();
      else {
        preview.reset();
        intake.mutate({ ...currentProfile(), idea: idea.trim() });
      }
    }
    if (step === 'context') showPlan();
    if (step === 'review' && proposal && name.trim() && validKey && !proposalUnavailable) {
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      create.mutate({
        proposalId: proposal.proposalId,
        openStudio: Boolean(studioRecommended && !(submitter instanceof HTMLButtonElement && submitter.value === 'journey'))
      });
    }
  }

  function goBack() {
    create.reset();
    preview.reset();
    if (step === 'context' && questionIndex > 0) setQuestionIndex(index => index - 1);
    else setStep('idea');
  }

  const proposalUnavailable = create.error instanceof ApiError && create.error.code === 'journey_proposal_unavailable';
  const error = preview.error ?? create.error ?? intake.error;
  const canSubmit = step === 'idea' ? Boolean(idea.trim()) : step === 'review' ? Boolean(name.trim() && validKey && !proposalUnavailable) : true;
  const label = step === 'review' ? studioRecommended ? 'Create project and open Design Studio' : 'Create project'
    : step === 'idea' && !reply ? 'Send idea' : 'See my plan';

  return (
    <Modal
      title={titles[step]}
      onClose={close}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={step === 'idea' ? close : goBack} disabled={busy}>
            {step === 'idea' ? 'Cancel' : 'Back'}
          </Button>
          {proposalUnavailable
            ? <Button onClick={() => {
              if (preview.variables) preview.mutate({ ...preview.variables, keepName: true }, { onSuccess: () => create.reset() });
            }} loading={preview.isPending}>Refresh proposal</Button>
            : <>
              <Button type="submit" form={formId} loading={busy} disabled={!canSubmit}>{label}</Button>
              {step === 'review' && studioRecommended && <Button type="submit" form={formId} value="journey"
                variant="secondary" disabled={busy || !canSubmit}>Start with Journey</Button>}
            </>}
        </div>
      }
    >
      {(intake.isPending || preview.isPending) && <p role="status" className="mb-3 text-sm text-blue-700 dark:text-blue-300">
        {intake.isPending ? 'Reading your idea…' : 'Preparing your plan…'}
      </p>}
      <form id={formId} onSubmit={submit} className="space-y-4" aria-busy={busy}>
        {step === 'idea' && (
          <>
            <div className="mr-6 rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-sm dark:bg-zinc-800">
              <p className="mb-1 flex items-center gap-2 font-semibold">
                <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-300" aria-hidden="true" /> Journey guide
              </p>
              <p>Tell me what you’d like to build. A sentence is enough to start.</p>
            </div>
            {reply ? (
              <>
                <div className="ml-6 rounded-2xl rounded-tr-sm bg-blue-50 px-4 py-3 text-sm dark:bg-blue-950/50">
                  <p className="mb-1 font-semibold">You</p>
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{idea.trim()}</p>
                </div>
                <div className="mr-6 space-y-1 rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-sm dark:bg-zinc-800">
                  <p className="flex items-center gap-2 font-semibold">
                    <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-300" aria-hidden="true" /> Journey guide
                  </p>
                  <p ref={assistantMessage} tabIndex={-1} id={`${formId}-understanding`} className="[overflow-wrap:anywhere]">
                    {reply.understanding ?? (followUp ? 'One more detail can help shape your plan.' : 'We can put together a plan from what you shared.')}
                  </p>
                  {followUp && <p id={`${formId}-follow-up`} className="font-medium">{followUp.question}</p>}
                </div>
                {followUp && <Textarea
                  ref={replyInput}
                  disabled={busy}
                  aria-labelledby={`${formId}-follow-up`}
                  aria-describedby={`${formId}-understanding`}
                  maxLength={answerLimit}
                  rows={2}
                  value={answer}
                  onChange={event => setAnswer(event.target.value)}
                  placeholder="Type your answer"
                />}
              </>
            ) : (
              <Textarea
                ref={ideaInput}
                disabled={busy}
                aria-label={titles.idea}
                maxLength={2000}
                rows={3}
                value={idea}
                onChange={event => setIdea(event.target.value)}
                placeholder="For example, I’m building a reading light for students who share a room."
              />
            )}
            <div className="flex flex-wrap gap-1">
              {reply ? (
                <>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
                    intake.reset();
                    preview.reset();
                    setAnswer('');
                  }}>Edit idea</Button>
                  {followUp && <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
                    setAnswer('');
                    showPlan(false);
                  }}>Skip question</Button>}
                </>
              ) : <Button variant="ghost" size="sm" disabled={busy || !idea.trim()} onClick={() => showPlan()}>See my plan</Button>}
              <Button variant="ghost" size="sm" disabled={busy || !idea.trim()} onClick={() => {
                preview.reset();
                intake.reset();
                setContext(currentProfile());
                setAnswer('');
                setQuestionIndex(0);
                setStep('context');
              }}>Add project details</Button>
            </div>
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
            {studioRecommended && <div className="space-y-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/60 dark:text-blue-100">
              <p>We recommend starting in Design Studio. {proposal?.plan.stages.flatMap(stage => stage.activities).find(step => step.completionPolicy.studioRequired)?.description}
                Finish the design task before moving on to prototyping or testing.</p>
            </div>}
            <h3 ref={reviewHeading} tabIndex={-1} className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
              {proposal.plan.profile.category ? ADAPTIVE_CATEGORY_LABELS[proposal.plan.profile.category] : 'Your development path'}
            </h3>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
              setContext(preview.variables?.profile ?? currentProfile());
              setQuestionIndex(questions.length - 1);
              preview.reset();
              setStep('context');
            }}>{proposal.plan.profile.category === 'other' ? 'What will people use or receive?' : 'Change product type'}</Button>
            <Field label="Project name" htmlFor={`${formId}-name`}>
              <Input id={`${formId}-name`} required maxLength={120} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
              setContext(preview.variables?.profile ?? currentProfile());
              intake.reset();
              setAnswer('');
              create.reset();
              preview.reset();
              setStep('context');
            }}>Adjust the plan</Button>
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
