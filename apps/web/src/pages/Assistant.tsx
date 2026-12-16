import { ProjectTrace } from '../components/journey/ProjectTrace';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import {
  Bot,
  ChevronDown,
  FolderKanban,
  Globe,
  History,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Search,
  Send,
  Server,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ASSISTANT_PRODUCT_NAME,
  ASSISTANT_TAGLINE,
  type AssistantMode,
  type AssistantRunRecord,
  type AssistantStreamEvent,
  type AssistantToolCallRecord,
  type OperatorCapabilitySummary,
  type OperatorPolicy,
  type Project
} from '@sv/shared';
import { del, get, patch, post } from '../api/client';
import { useSession } from '../api/hooks';
import { WorkspaceWalkthrough, useWalkthrough } from '../components/journey/WorkspaceWalkthrough';
import { designUrl } from '../components/journey/StepWork';
import { NewProjectModal } from '../components/journey/NewProjectModal';
import { recordsPath, useJourneyRecords } from '../api/journeyRecords';
import { useProjectJourney } from '../api/projectJourney';
import { getSelectedProjectId, setSelectedProjectId } from '../lib/projectContext';
import { ChooseProjectModal } from '../components/assistant/ChooseProjectModal';
import { OperatorApprovalCard } from '../components/assistant/OperatorApprovalCard';
import { OperatorRunTrace, policyLabel } from '../components/assistant/OperatorRunTrace';
import { OperatorStatusPanel } from '../components/assistant/OperatorStatusPanel';
import { Button, Input, Modal, Spinner, Textarea, cx, useConfirm } from '../components/ui';

import { useActiveProject, useProjectHref } from '../personal-workspace/context';

type Conversation = {
  id: string;
  title: string;
  project_id: string | null;
  project_name: string | null;
  project_key: string | null;
  mode?: AssistantMode;
  operatorPolicy?: OperatorPolicy;
};
type Source = { type: 'project' | 'issue' | 'help'; title: string; url: string };
type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: Source[];
  created_at: string;
  runId?: string | null;
};
type Action = {
  id: string;
  kind: 'create_project' | 'create_issue' | 'update_issue_status' | 'update_issue_priority' | 'workspace_batch';
  payload: {
    changes?: string[];
    name?: string;
    key?: string;
    projectName?: string;
    summary?: string;
    issueKey?: string;
    previousStatus?: string;
    nextStatus?: string;
    previousPriority?: string;
    nextPriority?: string;
  };
  status: string;
  result: { url: string; label: string; applied?: boolean; history?: { action: string; at: string }[] } | null;
};
type ConversationData = {
  conversation: Conversation;
  messages: Message[];
  actions: Action[];
  runs?: AssistantRunRecord[];
  capabilities?: OperatorCapabilitySummary;
};
type Usage = {
  enabled: boolean;
  providers?: string[];
  remainingTokens: number;
  unit: string;
  isAdmin?: boolean;
  dailyMessagesUsed?: number;
  dailyMessageLimit?: number | null;
  rateLimitRpm?: number;
  remainingRpm?: number;
  activeRuns?: number;
  maxConcurrentRuns?: number;
  history: { provider: string; model: string; charged_tokens: number | null; status: string; created_at: string }[];
};

type StartRunResponse = {
  userMessage: Omit<Message, 'created_at' | 'sources'> & {
    created_at?: string;
    createdAt?: string;
    sources?: Source[];
  };
  run: AssistantRunRecord;
};

function upsertToolCall(list: AssistantToolCallRecord[] | undefined, next: AssistantToolCallRecord): AssistantToolCallRecord[] {
  const existing = list ?? [];
  const idx = existing.findIndex((tc) => tc.id === next.id);
  if (idx === -1) return [...existing, next];
  const copy = [...existing];
  copy[idx] = next;
  return copy;
}

function applyStreamEventToRun(prev: AssistantRunRecord, ev: AssistantStreamEvent): AssistantRunRecord {
  switch (ev.type) {
    case 'run_started':
      return {
        ...prev,
        mode: ev.mode,
        policy: ev.policy,
        maxSteps: ev.maxSteps,
        status: 'running'
      };
    case 'run_step':
      return {
        ...prev,
        status: 'running',
        stepCount: ev.stepIndex,
        maxSteps: ev.maxSteps
      };
    case 'tool_call_started':
      return {
        ...prev,
        status: 'running',
        stepCount: Math.max(prev.stepCount, ev.stepIndex),
        toolCalls: upsertToolCall(prev.toolCalls, ev.toolCall)
      };
    case 'tool_call_completed':
      return {
        ...prev,
        toolCalls: upsertToolCall(prev.toolCalls, ev.toolCall),
        pendingApproval:
          prev.pendingApproval?.toolCallRecordId === ev.toolCall.id ? null : prev.pendingApproval
      };
    case 'approval_required':
      return {
        ...prev,
        status: 'awaiting_approval',
        stepCount: Math.max(prev.stepCount, ev.stepIndex),
        pendingApproval: ev.approval
      };
    case 'run_completed':
      return {
        ...prev,
        status: 'completed',
        stepCount: ev.stepCount,
        assistantMessageId: ev.assistantMessageId,
        summary: ev.summary,
        pendingApproval: null,
        completedAt: ev.timestamp
      };
    case 'run_failed':
      return {
        ...prev,
        status: 'failed',
        stepCount: ev.stepCount,
        error: ev.error,
        pendingApproval: null,
        completedAt: ev.timestamp
      };
    case 'run_aborted':
      return {
        ...prev,
        status: 'aborted',
        stepCount: ev.stepCount,
        error: ev.reason ?? prev.error,
        pendingApproval: null,
        completedAt: ev.timestamp
      };
    default:
      return prev;
  }
}

export function AssistantPage() {
  const me = useSession();
  // Changing workspace remounts the stateful component so no conversation or draft follows the user.
  const project = useActiveProject();
  return <AssistantWorkspace key={`${me.user.id}:${me.workspace.id}:${project?.id ?? 'legacy'}`} />;
}

function AssistantWorkspace() {
  const me = useSession();
  const scope = useActiveProject();
  const projectHref = useProjectHref();
  const isAdmin = Boolean(me.user.isAdmin);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const [showHistory, setShowHistory] = useState(false);
  const [showOperatorPanel, setShowOperatorPanel] = useState(false);
  const [showChooseProject, setShowChooseProject] = useState(false);
  const [showNewProject, setShowNewProject] = useState(false);
  const [projectSwitchError, setProjectSwitchError] = useState('');
  const guide = useWalkthrough();
  const thread = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [designId, setDesignId] = useState(() => params.get('design'));
  const [activityId, setActivityId] = useState(() => params.get('step'));
  const [downloadError, setDownloadError] = useState('');
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { followLatest.current = true; setShowLatest(false); }, [id]);
  const [projectId, setProjectId] = useState(() => {
    const paramProject = scope?.id ?? params.get('project');
    if (paramProject) {
      setSelectedProjectId(me.workspace.id, paramProject);
      return paramProject;
    }
    return getSelectedProjectId(me.workspace.id) ?? '';
  });
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState(() => params.get('prompt') ?? '');
  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const restoreChat = useRef(Boolean(scope && !params.has('step') && !params.has('design') && !params.has('prompt')));
  const conversationKey = (cid: string | null) => ['assistant-conversation', me.workspace.id, cid, scope?.id];
  const projectQuery = scope ? `projectId=${encodeURIComponent(scope.id)}` : '';

  // Admin operator mode/policy state + live run streaming state
  const [draftMode, setDraftMode] = useState<AssistantMode>('workspace');
  const [draftPolicy, setDraftPolicy] = useState<OperatorPolicy>('autonomous');
  const userTouchedModeRef = useRef(false);
  const [activeRun, setActiveRun] = useState<AssistantRunRecord | null>(null);
  const [streamingDelta, setStreamingDelta] = useState('');
  const [runActionError, setRunActionError] = useState('');
  const [streamNonce, setStreamNonce] = useState(0);

  // Keep project and evidence references in the URL. A suggested draft is consumed once.
  useEffect(() => {
    if (!params.has('prompt')) return;
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete('prompt');
      return next;
    }, { replace: true });
  }, [params, setParams]);

  const conversations = useQuery({
    queryKey: ['assistant-conversations', me.workspace.id, scope?.id, search],
    queryFn: () => get<Conversation[]>(`/assistant/conversations?q=${encodeURIComponent(search)}&${projectQuery}`),
    enabled: !me.demo
  });
  useEffect(() => {
    if (!restoreChat.current || !conversations.isSuccess || search) return;
    restoreChat.current = false;
    const chat = conversations.data.find(item => item.project_id === scope?.id);
    if (chat) setId(chat.id);
  }, [conversations.data, conversations.isSuccess, scope?.id, search]);
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () => get<Project[]>('/projects'),
    enabled: !me.demo
  });
  const selected = useQuery({
    queryKey: conversationKey(id),
    queryFn: () => get<ConversationData>(`/assistant/conversations/${id}?${projectQuery}`),
    enabled: !!id && !me.demo
  });
  const usage = useQuery({
    queryKey: ['assistant-usage', me.workspace.id],
    queryFn: () => get<Usage>('/assistant/usage'),
    enabled: !me.demo
  });
  const operatorCapabilities = useQuery({
    queryKey: ['assistant-operator-capabilities', me.workspace.id],
    queryFn: () => get<OperatorCapabilitySummary>('/assistant/operator/capabilities'),
    enabled: !me.demo && isAdmin,
    retry: false
  });

  const capabilities = selected.data?.capabilities ?? operatorCapabilities.data;
  const operatorAvailable = isAdmin && Boolean(capabilities?.availableToUser);

  // Initialize default mode/policy for new conversations once server capabilities load (admin only).
  useEffect(() => {
    if (!operatorAvailable || userTouchedModeRef.current || id) return;
    setDraftMode(capabilities!.defaultMode);
    setDraftPolicy(capabilities!.defaultPolicy);
  }, [capabilities, operatorAvailable, id]);

  const active = selected.data?.conversation;
  const activeMode: AssistantMode = operatorAvailable ? (id ? (active?.mode ?? 'workspace') : draftMode) : 'workspace';
  const activePolicy: OperatorPolicy = id ? (active?.operatorPolicy ?? 'autonomous') : draftPolicy;

  const refresh = (cid?: string) => {
    qc.invalidateQueries({ queryKey: ['assistant-conversations', me.workspace.id] });
    qc.invalidateQueries({ queryKey: ['assistant-usage', me.workspace.id] });
    if (cid) qc.invalidateQueries({ queryKey: conversationKey(cid) });
  };

  const refreshWorkspace = () => {
    for (const key of ['projects', 'project-issues', 'project-journey', 'journey-records', 'app-layout', 'design', 'design-revisions']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };

  // Clear stale localStorage projectId if project no longer exists in this workspace.
  useEffect(() => {
    if (scope || id || !projects.isSuccess || !projectId) return;
    if (!projects.data.some((p) => p.id === projectId)) {
      setProjectId('');
      setSelectedProjectId(me.workspace.id, null);
    }
  }, [scope, id, projects.isSuccess, projects.data, projectId, me.workspace.id]);

  const switchProject = useMutation({
    mutationFn: async (nextProject: Project | null) => nextProject,
    onSuccess: nextProject => {
      const nextId = nextProject?.id ?? null;
      if (nextId !== projectId) {
        setId(null);
        setActivityId(null);
        setDesignId(null);
        setActiveRun(null);
        setStreamingDelta('');
        setError('');
        setLastFailedPrompt(null);
      }
      setProjectSwitchError('');
      setProjectId(nextId ?? '');
      setParams(current => {
        const next = new URLSearchParams(current);
        next.delete('step');
        next.delete('design');
        if (nextId) next.set('project', nextId);
        else next.delete('project');
        return next;
      }, { replace: true });
      setSelectedProjectId(me.workspace.id, nextId);
      setShowChooseProject(false);
    }
  });

  // Keep local projectId + shared localStorage in sync with the active conversation's server project_id.
  useEffect(() => {
    if (scope || !active || active.id !== id || switchProject.isPending) return;
    const serverProjectId = active.project_id ?? '';
    if (serverProjectId !== projectId) {
      setProjectId(serverProjectId);
      setSelectedProjectId(me.workspace.id, active.project_id ?? null);
    }
  }, [scope, active, id, projectId, me.workspace.id, switchProject.isPending]);

  // Re-attach live streaming/polling if the selected conversation already has an active run (e.g. after reload).
  useEffect(() => {
    if (!id || !selected.data?.runs?.length) return;
    const running = [...selected.data.runs]
      .reverse()
      .find((r) => r.status === 'running' || r.status === 'awaiting_approval');
    if (running) {
      setActiveRun((prev) => {
        if (prev && prev.id === running.id) {
          if ((prev.toolCalls?.length ?? 0) > (running.toolCalls?.length ?? 0) || prev.stepCount > running.stepCount) {
            return prev;
          }
        }
        return running;
      });
    }
  }, [id, selected.data?.runs]);

  // Subscribe to SSE stream for active run, with automatic polling fallback if SSE disconnects.
  useEffect(() => {
    const runId = activeRun?.id;
    const convId = activeRun?.conversationId;
    const status = activeRun?.status;
    if (!runId || !convId || (status !== 'running' && status !== 'awaiting_approval')) {
      return;
    }

    let closed = false;
    let pollTimer: number | null = null;
    let es: EventSource | null = null;

    const finishRun = async () => {
      if (closed) return;
      closed = true;
      es?.close();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: conversationKey(convId) }),
        qc.invalidateQueries({ queryKey: ['assistant-conversations', me.workspace.id] }),
        qc.invalidateQueries({ queryKey: ['assistant-usage', me.workspace.id] })
      ]);
      refreshWorkspace();
      setStreamingDelta('');
    };

    const startPolling = () => {
      if (closed || pollTimer !== null) return;
      const pollOnce = async () => {
        if (closed) return;
        try {
          const { run } = await get<{ run: AssistantRunRecord }>(`/assistant/runs/${runId}`);
          if (closed) return;
          setActiveRun(run);
          if (run.status === 'completed' || run.status === 'failed' || run.status === 'aborted') {
            await finishRun();
          }
        } catch {
          // Keep polling on transient network blips until user aborts or navigates away.
        }
      };
      void pollOnce();
      pollTimer = window.setInterval(() => void pollOnce(), 1500);
    };

    if (typeof EventSource === 'undefined') {
      startPolling();
    } else {
      es = new EventSource(`/api/assistant/runs/${runId}/stream`, { withCredentials: true });
      const handleEvent = (raw: MessageEvent) => {
        if (closed || !raw.data) return;
        try {
          const ev = JSON.parse(raw.data) as AssistantStreamEvent;
          if (ev.runId !== runId) return;
          if (ev.type === 'assistant_delta') {
            setStreamingDelta((prev) => prev + ev.delta);
            return;
          }
          if (ev.type === 'run_step') {
            setStreamingDelta('');
          }
          setActiveRun((prev) => (prev && prev.id === runId ? applyStreamEventToRun(prev, ev) : prev));
          if (ev.type === 'run_completed' || ev.type === 'run_failed' || ev.type === 'run_aborted') {
            void finishRun();
          }
        } catch {
          // Ignore malformed SSE payload
        }
      };

      const eventTypes = [
        'run_started',
        'run_step',
        'assistant_delta',
        'tool_call_started',
        'tool_call_completed',
        'approval_required',
        'run_completed',
        'run_failed',
        'run_aborted'
      ] as const;
      for (const evt of eventTypes) {
        es.addEventListener(evt, handleEvent as EventListener);
      }
      es.onmessage = handleEvent;
      es.onerror = () => {
        if (closed) return;
        es?.close();
        es = null;
        startPolling();
      };
    }

    return () => {
      closed = true;
      es?.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [activeRun?.id, activeRun?.status, activeRun?.conversationId, streamNonce, me.workspace.id, qc]);

  const updateSettings = useMutation({
    mutationFn: async (body: { mode?: AssistantMode; operatorPolicy?: OperatorPolicy }) => {
      if (!id) return null;
      return patch(`/assistant/conversations/${id}`, body);
    },
    onSuccess: (_res, body) => {
      setError('');
      if (id) {
        qc.setQueryData<ConversationData>(conversationKey(id), (prev) =>
          prev ? { ...prev, conversation: { ...prev.conversation, ...body } } : prev
        );
        qc.invalidateQueries({ queryKey: ['assistant-conversations', me.workspace.id] });
      }
    },
    onError: (err: Error) => setError(err.message)
  });

  const handleModeChange = (nextMode: AssistantMode) => {
    if (nextMode === 'operator' && !operatorAvailable) return;
    setError('');
    if (!id) {
      userTouchedModeRef.current = true;
      setDraftMode(nextMode);
      return;
    }
    if (nextMode !== activeMode) {
      updateSettings.mutate({ mode: nextMode });
    }
  };

  const handlePolicyChange = (nextPolicy: OperatorPolicy) => {
    setError('');
    if (!id) {
      userTouchedModeRef.current = true;
      setDraftPolicy(nextPolicy);
      return;
    }
    if (nextPolicy !== activePolicy) {
      updateSettings.mutate({ operatorPolicy: nextPolicy });
    }
  };

  const send = useMutation({
    mutationFn: async (text: string) => {
      const isNew = !id;
      const target = id ?? (await post<Conversation>('/assistant/conversations', { projectId: projectId || null })).id;
      if (isNew) {
        setSelectedProjectId(me.workspace.id, projectId || null);
      }
      const runMode = operatorAvailable ? activeMode : 'workspace';
      const runPolicy = activePolicy;

      try {
        if (isNew && runMode === 'operator' && operatorAvailable) {
          await patch(`/assistant/conversations/${target}`, {
            mode: runMode,
            operatorPolicy: runPolicy
          });
        }
        const result = await post<StartRunResponse>(`/assistant/conversations/${target}/runs`, {
          content: text,
          expectedProjectId: scope?.id,
          activityId: activityId ?? undefined,
          designId: designId ?? undefined,
          mode: runMode,
          policy: runPolicy
        });
        return { target, result };
      } finally {
        setId(target);
      }
    },
    onSuccess: async (outcome, text) => {
      setDraft((current) => (current.trim() === text ? '' : current));
      setError('');
      setLastFailedPrompt(null);
      setRunActionError('');
      const queryKey = conversationKey(outcome.target);
      const { userMessage, run } = outcome.result;
      setActiveRun(run);
      qc.setQueryData<ConversationData>(queryKey, (prev) => {
        if (!prev) return prev;
        const normalizedUserMsg: Message = {
          id: userMessage.id,
          role: userMessage.role,
          content: userMessage.content,
          runId: userMessage.runId ?? run.id,
          created_at: userMessage.created_at ?? userMessage.createdAt ?? new Date().toISOString(),
          sources: Array.isArray(userMessage.sources) ? userMessage.sources : []
        };
        const hasMessage = prev.messages.some((m) => m.id === normalizedUserMsg.id);
        const hasRun = (prev.runs ?? []).some((r) => r.id === run.id);
        return {
          ...prev,
          messages: hasMessage ? prev.messages : [...prev.messages, normalizedUserMsg],
          runs: hasRun ? prev.runs : [...(prev.runs ?? []), run]
        };
      });

      if (run.status === 'running' || run.status === 'awaiting_approval') {
        setStreamingDelta('');
        setStreamNonce((n) => n + 1);
      } else {
        await qc.invalidateQueries({ queryKey });
        setStreamingDelta('');
        refreshWorkspace();
      }
      refresh();
      guide.advance(2);
    },
    onError: (err: Error, text) => {
      setError(err.message);
      setLastFailedPrompt(text);
      refresh(id ?? undefined);
    }
  });

  const approveRun = useMutation({
    mutationFn: ({ runId, reason }: { runId: string; reason?: string }) =>
      post<{ run: AssistantRunRecord }>(`/assistant/runs/${runId}/approve`, reason ? { reason } : {}),
    onSuccess: ({ run }) => {
      setRunActionError('');
      setActiveRun((prev) => ({ ...run, toolCalls: run.toolCalls ?? prev?.toolCalls }));
      setStreamNonce((n) => n + 1);
      refresh(run.conversationId);
    },
    onError: (err: Error) => setRunActionError(err.message)
  });

  const denyRun = useMutation({
    mutationFn: ({ runId, reason }: { runId: string; reason?: string }) =>
      post<{ run: AssistantRunRecord }>(`/assistant/runs/${runId}/deny`, reason ? { reason } : {}),
    onSuccess: ({ run }) => {
      setRunActionError('');
      setActiveRun((prev) => ({ ...run, toolCalls: run.toolCalls ?? prev?.toolCalls }));
      setStreamNonce((n) => n + 1);
      refresh(run.conversationId);
    },
    onError: (err: Error) => setRunActionError(err.message)
  });

  const abortRun = useMutation({
    mutationFn: (runId: string) => post<{ run: AssistantRunRecord }>(`/assistant/runs/${runId}/abort`),
    onSuccess: async ({ run }) => {
      setRunActionError('');
      setActiveRun((prev) => ({ ...run, toolCalls: run.toolCalls ?? prev?.toolCalls }));
      await qc.invalidateQueries({ queryKey: conversationKey(run.conversationId) });
      setStreamingDelta('');
      refresh(run.conversationId);
    },
    onError: (err: Error) => setRunActionError(err.message)
  });

  const action = useMutation({
    mutationFn: ({ actionId, kind }: { actionId: string; kind: 'confirm' | 'cancel' | 'undo' | 'redo' }) =>
      post(`/assistant/actions/${actionId}/${kind === 'undo' || kind === 'redo' ? 'history/' : ''}${kind}`),
    onSuccess: () => {
      setError('');
      refresh(id ?? undefined);
      refreshWorkspace();
    },
    onError: (failure: Error) => setError(failure.message)
  });

  const rename = async (c: Conversation) => {
    const title = window.prompt('Rename conversation', c.title)?.trim();
    if (!title || title === c.title) return;
    try {
      await patch(`/assistant/conversations/${c.id}`, { title });
      refresh(c.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async (c: Conversation) => {
    if (
      !(await confirm({
        title: 'Delete conversation?',
        body: 'Its messages will be deleted. Completed action audit records remain.',
        confirmLabel: 'Delete',
        danger: true
      }))
    ) {
      return;
    }
    try {
      await del(`/assistant/conversations/${c.id}`);
      if (id === c.id) {
        setId(null);
        setActiveRun(null);
        setStreamingDelta('');
      }
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const clear = async () => {
    if (
      !id ||
      !(await confirm({
        title: 'Clear this conversation?',
        body: 'Messages will be deleted and pending actions cancelled. Completed action audit records remain.',
        confirmLabel: 'Clear messages',
        danger: true
      }))
    ) {
      return;
    }
    try {
      await del(`/assistant/conversations/${id}/messages`);
      setActiveRun(null);
      setStreamingDelta('');
      refresh(id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const isRunBusy = Boolean(activeRun && activeRun.conversationId === id && activeRun.status === 'running');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text && !send.isPending && !isRunBusy) {
      setError('');
      setLastFailedPrompt(null);
      send.mutate(text);
    }
  };
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const runsById = useMemo(() => {
    const map = new Map<string, AssistantRunRecord>();
    for (const run of selected.data?.runs ?? []) {
      map.set(run.id, run);
    }
    if (activeRun && (!id || activeRun.conversationId === id)) {
      const existing = map.get(activeRun.id);
      if (
        !existing ||
        activeRun.status === 'running' ||
        activeRun.status === 'awaiting_approval' ||
        (activeRun.toolCalls?.length ?? 0) >= (existing.toolCalls?.length ?? 0)
      ) {
        map.set(activeRun.id, activeRun);
      }
    }
    return map;
  }, [selected.data?.runs, activeRun, id]);

  const renderedRunIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of selected.data?.messages ?? []) {
      if (m.role === 'assistant' && m.runId && runsById.has(m.runId)) {
        set.add(m.runId);
      }
    }
    return set;
  }, [selected.data?.messages, runsById]);

  const unlinkedRuns = useMemo(() => {
    return [...runsById.values()]
      .filter((r) => !renderedRunIds.has(r.id))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [runsById, renderedRunIds]);

  const currentActiveRun =
    activeRun && (!id || activeRun.conversationId === id) && (activeRun.status === 'running' || activeRun.status === 'awaiting_approval')
      ? activeRun
      : unlinkedRuns.find((r) => r.status === 'running' || r.status === 'awaiting_approval') ?? null;

  useEffect(() => {
    if (thread.current && followLatest.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [
    selected.data?.messages.length,
    selected.data?.runs?.length,
    activeRun?.stepCount,
    activeRun?.toolCalls?.length,
    activeRun?.status,
    streamingDelta,
    send.isPending,
    id
  ]);

  const newChat = () => {
    setId(null);
    setActivityId(null);
    setDesignId(null);
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete('step');
      next.delete('design');
      return next;
    }, { replace: true });
    setShowHistory(false);
    setProjectId(scope?.id ?? getSelectedProjectId(me.workspace.id) ?? '');
    setDraft('');
    setError('');
    setLastFailedPrompt(null);
    setRunActionError('');
    setActiveRun(null);
    setStreamingDelta('');
    userTouchedModeRef.current = false;
    if (operatorAvailable && capabilities) {
      setDraftMode(capabilities.defaultMode);
      setDraftPolicy(capabilities.defaultPolicy);
    } else {
      setDraftMode('workspace');
      setDraftPolicy('autonomous');
    }
    composer.current?.focus();
  };

  // Active project for the current chat/workspace
  const journeyProjectId = scope?.id ?? ((id ? active?.project_id : projectId) || null);
  const activeProject = useMemo(() => {
    if (scope) return scope;
    if (!journeyProjectId) return null;
    const found = projects.data?.find((p) => p.id === journeyProjectId);
    if (found) return { id: found.id, key: found.key, name: found.name };
    if (id && active?.project_id === journeyProjectId && active.project_name && active.project_key) {
      return { id: active.project_id, key: active.project_key, name: active.project_name };
    }
    return null;
  }, [scope, journeyProjectId, projects.data, id, active]);

  const journey = useProjectJourney(journeyProjectId);
  const designRecords = useJourneyRecords(designId ? journeyProjectId : null);
  const focusedDesign = designRecords.data?.designs.find((design) => design.id === designId);
  const focusedActivity = journey.data?.stages.flatMap((stage) => stage.activities).find((activity) => activity.id === activityId);

  const fillDraft = (prompt: string) => {
    setDraft(prompt);
    document.getElementById('assistant-message')?.focus();
  };

  function saveDraft(content: string) {
    setDownloadError('');
    try {
      const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'journey-draft.md';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError('Could not download the draft. You can select and copy the text.');
    }
  }

  if (me.demo) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <h1 className="text-2xl font-semibold">{ASSISTANT_PRODUCT_NAME}</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{ASSISTANT_TAGLINE}</p>
        <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
          {ASSISTANT_PRODUCT_NAME} is not available in temporary demo workspaces. Sign in to use your own workspace.
        </p>
        <Link to="/help" className="mt-4 inline-block text-sm font-semibold text-blue-700 dark:text-blue-400">
          Browse Help Centre
        </Link>
      </div>
    );
  }

  const suggestion = designId
    ? 'Summarise this design'
    : activityId
      ? 'What do I need to do for this step?'
      : journeyProjectId
        ? 'What should I work on next?'
        : 'How do I create a project?';

  return (
    <div className="mx-auto max-w-4xl space-y-3 p-3 sm:p-5">
      {!scope && <WorkspaceWalkthrough guide={guide} surface="assistant" projectId={journeyProjectId ?? undefined} />}
      <section
        className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        aria-label={`Chat with ${ASSISTANT_PRODUCT_NAME}`}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-3 py-3 sm:px-5 dark:border-zinc-800">
          <div className="contents sm:flex sm:min-w-0 sm:max-w-full sm:flex-wrap sm:items-center sm:gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                {isAdmin && activeMode === 'operator' ? <Terminal className="size-5" aria-hidden="true" /> : <Sparkles className="size-5" aria-hidden="true" />}
              </span>
              <h1 aria-label={scope ? `${ASSISTANT_PRODUCT_NAME} [${scope.name}]` : undefined} className="min-w-0 break-words text-lg font-semibold sm:text-xl">{ASSISTANT_PRODUCT_NAME}{scope && <span className="block text-sm font-medium text-zinc-600 dark:text-zinc-300">Project · {scope.name}</span>}</h1>
              {isAdmin && operatorAvailable && activeMode === 'operator' && (
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300">
                  Server Operator · {policyLabel(activePolicy)}
                </span>
              )}
            </div>
            {!scope && <Button
              size="sm"
              variant="secondary"
              className="order-3 max-w-full min-w-0 sm:order-none"
              icon={activeProject
                ? <FolderKanban className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                : <Globe className="size-4 shrink-0 text-zinc-600 dark:text-zinc-400" aria-hidden="true" />}
              onClick={() => {
                setProjectSwitchError('');
                setShowChooseProject(true);
              }}
              disabled={send.isPending || isRunBusy}
              title={activeProject ? `Switch project from ${activeProject.name}` : 'Choose a project for this chat'}
            >
              <span className="truncate">{activeProject ? `${activeProject.key} · ${activeProject.name}` : 'General chat'}</span>
              <ChevronDown className="size-3.5 shrink-0 text-zinc-600 dark:text-zinc-400" aria-hidden="true" />
            </Button>}
          </div>

          <div className="flex flex-wrap gap-1">
            {isAdmin && operatorAvailable && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Server className="size-4" aria-hidden="true" />}
                aria-expanded={showOperatorPanel}
                onClick={() => setShowOperatorPanel((open) => !open)}
              >
                Server &amp; Jobs
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<History className="size-4" aria-hidden="true" />}
              aria-expanded={showHistory}
              aria-controls="assistant-history"
              onClick={() => setShowHistory((open) => !open)}
            >
              Chats
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<MessageSquarePlus className="size-4" aria-hidden="true" />}
              onClick={newChat}
              disabled={send.isPending || action.isPending || isRunBusy}
            >
              New chat
            </Button>
          </div>
        </header>

        {isAdmin && operatorAvailable && (
          <div
            role="region"
            aria-label="Operator mode and policy controls"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs sm:px-5 dark:border-zinc-800 dark:bg-zinc-950/50"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-600 dark:text-zinc-400">Mode:</span>
              <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  disabled={updateSettings.isPending || send.isPending || isRunBusy}
                  onClick={() => handleModeChange('workspace')}
                  className={cx(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    activeMode === 'workspace'
                      ? 'bg-[#16598d] text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  )}
                >
                  <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  Workspace
                </button>
                <button
                  type="button"
                  disabled={updateSettings.isPending || send.isPending || isRunBusy}
                  onClick={() => handleModeChange('operator')}
                  className={cx(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    activeMode === 'operator'
                      ? 'bg-[#16598d] text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  )}
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  Server Operator
                </button>
              </div>

              {activeMode === 'operator' && (
                <>
                  <span className="ml-1 font-semibold text-zinc-600 dark:text-zinc-400">Policy:</span>
                  <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
                    {(
                      [
                        { id: 'autonomous', label: 'Autonomous', hint: 'Runs read & reversible writes automatically; asks approval for destructive/external actions' },
                        { id: 'supervised', label: 'Supervised', hint: 'Asks approval before every write or destructive tool call' },
                        { id: 'read_only', label: 'Read-Only', hint: 'Blocks all write, shell-mutating, and destructive tools' }
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        title={p.hint}
                        disabled={updateSettings.isPending || send.isPending || isRunBusy}
                        onClick={() => handlePolicyChange(p.id)}
                        className={cx(
                          'rounded-md px-2 py-1 text-xs font-medium transition-colors',
                          activePolicy === p.id
                            ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-400">
              {capabilities && (
                <span>
                  {capabilities.tools?.length ?? 0} tools · {capabilities.mcpServers?.filter((s) => s.connected).length ?? 0} MCP
                </span>
              )}
              <Link to="/admin/assistant" className="font-semibold text-blue-700 hover:underline dark:text-blue-400">
                Orbit Admin
              </Link>
            </div>
          </div>
        )}

        <aside className="border-b border-zinc-200 px-4 dark:border-zinc-800" hidden={!showHistory} aria-label="Conversation history">
          <div id="assistant-history" className="py-2">
            <label className="relative mt-4 block">
              <Search className="absolute left-3 top-3 h-4 w-4 text-zinc-400" />
              <Input
                aria-label="Search conversations"
                placeholder="Search conversations"
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">Recent conversations</p>
            {conversations.isError && (
              <p role="alert" className="mt-2 text-sm text-rose-700">
                Could not load conversations.
              </p>
            )}
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto md:max-h-[60vh]">
              {conversations.data?.map((c) => (
                <li
                  key={c.id}
                  className={`rounded-lg border p-2 ${id === c.id ? 'border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950' : 'border-transparent'}`}
                >
                  <button
                    disabled={send.isPending}
                    onClick={() => {
                      setId(c.id);
                      setActivityId(null);
                      setDesignId(null);
                      setProjectId(c.project_id ?? '');
                      setSelectedProjectId(me.workspace.id, c.project_id ?? null);
                      setError('');
                      setLastFailedPrompt(null);
                      setRunActionError('');
                      setActiveRun(null);
                      setStreamingDelta('');
                      setShowHistory(false);
                    }}
                    className="w-full truncate text-left text-sm font-medium"
                    title={c.title}
                  >
                    {c.title}
                  </button>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                      {c.project_name
                        ? `${c.project_key ? `${c.project_key} · ` : ''}${c.project_name}`
                        : 'General mode'}
                    </p>
                    {isAdmin && c.mode === 'operator' && (
                      <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        Operator
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex gap-3 text-xs">
                    <button
                      disabled={send.isPending || action.isPending}
                      className="text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-400"
                      onClick={() => rename(c)}
                    >
                      Rename
                    </button>
                    <button
                      disabled={send.isPending || action.isPending}
                      className="text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-400"
                      onClick={() => remove(c)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <div className="border-b border-zinc-200 px-4 py-2 text-sm dark:border-zinc-800">
          <details className="group">
            <summary className="cursor-pointer font-medium text-zinc-700 dark:text-zinc-200">
              Chat details
            </summary>
            <div className="space-y-2 py-2">
              {id && (
                <Button size="sm" variant="ghost" onClick={clear} disabled={send.isPending || action.isPending || isRunBusy}>
                  Clear conversation
                </Button>
              )}
              <p className="mt-2 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                Orbit may send your question and selected project details to the configured AI service. Keep passwords and sensitive information out of chat. Conversations are private to your account within this workspace.
              </p>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                {usage.isError
                  ? 'Usage status unavailable'
                  : usage.data
                    ? `${usage.data.enabled ? 'AI replies available' : 'Saved project answers only'}${
                        usage.data.rateLimitRpm != null
                          ? ` · ${usage.data.remainingRpm ?? usage.data.rateLimitRpm} / ${usage.data.rateLimitRpm} req/min available`
                          : ''
                      }`
                    : 'Loading status…'}{' '}
                · Quick Journey summaries use saved project data.
              </p>
              {isAdmin && usage.data?.providers?.length ? (
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  AI providers in order: {usage.data.providers.join(' → ')}. Requests may fall back if an earlier provider is unavailable.
                </p>
              ) : null}
              {isAdmin && usage.data?.history.length ? (
                <details className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
                  <summary className="cursor-pointer">Recent AI usage</summary>
                  <ul className="mt-1 space-y-1">
                    {usage.data.history.map((u, i) => (
                      <li key={i}>
                        {u.model} · {u.status} · {u.charged_tokens ?? 'reserved'} tokens · {new Date(u.created_at).toLocaleString()}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {journeyProjectId && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold">Project documents and drafts</summary>
                  <ProjectTrace key={journeyProjectId} projectId={journeyProjectId} designId={designId ?? undefined} />
                  <Button size="sm" variant="secondary" onClick={() => fillDraft('Prepare a project review with missing evidence, design decisions and pending changes.')}>Prepare project review</Button>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <a
                      href={`/api${recordsPath(journeyProjectId)}/brief`}
                      download
                      className="mr-2 inline-flex min-h-9 items-center font-semibold text-blue-700 underline dark:text-blue-300"
                    >
                      Download project brief
                    </a>
                    <Button size="sm" variant="secondary" disabled={send.isPending || isRunBusy} onClick={() => fillDraft('Suggest a Journey task for ')}>
                      Draft a task
                    </Button>
                    <Button size="sm" variant="secondary" disabled={send.isPending || isRunBusy} onClick={() => fillDraft('Draft a checkable requirement for ')}>
                      Draft a requirement
                    </Button>
                    <Button size="sm" variant="secondary" disabled={send.isPending || isRunBusy} onClick={() => fillDraft('Draft a document about ')}>
                      Draft a document
                    </Button>
                    <Button size="sm" variant="secondary" disabled={send.isPending || isRunBusy} onClick={() => fillDraft('What would change in my Journey if ')}>
                      Explore a change
                    </Button>
                  </div>
                </details>
              )}
            </div>
          </details>
          {focusedActivity && journeyProjectId && (
            <Link
              className="mt-3 inline-block text-sm font-medium text-blue-700 underline dark:text-blue-300"
              to={projectHref(`/?project=${journeyProjectId}&step=${focusedActivity.id}`)}
            >
              Back to {focusedActivity.title}
            </Link>
          )}
          {focusedDesign && journeyProjectId && (
            <Link
              className="mt-3 block w-fit text-sm font-medium text-blue-700 underline dark:text-blue-300"
              to={projectHref(designUrl(focusedDesign.kind, focusedDesign.id, journeyProjectId, focusedActivity?.id ?? focusedDesign.activityId ?? undefined))}
            >
              Back to {focusedDesign.label} · version {focusedDesign.revision}
            </Link>
          )}
          {journeyProjectId && !focusedDesign && (
            <Link
              className="mt-3 block w-fit text-sm font-medium text-blue-700 underline dark:text-blue-300"
              to={projectHref(`/designs?project=${journeyProjectId}${focusedActivity ? `&step=${focusedActivity.id}` : ''}`)}
            >
              Open project designs
            </Link>
          )}
        </div>

        <div ref={thread} onScroll={({ currentTarget: el }) => {
          followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          setShowLatest(!followLatest.current);
        }} tabIndex={0} className="flex h-[clamp(16rem,46dvh,34rem)] flex-col gap-4 overflow-y-auto sm:h-[47dvh] sm:min-h-52 bg-zinc-50/80 p-4 sm:p-5 dark:bg-zinc-950/50" role="log" aria-label="Messages">
          {!id && (
            <div className="max-w-[88%] self-start rounded-2xl rounded-tl-sm border border-zinc-200 bg-white p-4 text-sm leading-6 dark:border-zinc-800 dark:bg-zinc-900">
              {isAdmin && activeMode === 'operator' ? (
                <>
                  <p>
                    Server Operator mode is active ({policyLabel(activePolicy)}). Ask Orbit to inspect the server environment, run builds/tests, query the database, manage files, or execute multi-step engineering workflows.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {[
                      'Inspect server environment, git status, and database connection health',
                      'Run workspace typecheck and unit tests and summarize results',
                      'List running background jobs and recent workspace activity'
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={send.isPending || isRunBusy}
                        onClick={() => fillDraft(prompt)}
                        className="rounded-full border border-blue-200 px-3 py-1 text-left text-xs text-blue-700 hover:bg-blue-50 dark:border-blue-900 dark:text-blue-300 dark:hover:bg-blue-950"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p>
                    {activeProject
                      ? `Hi! I’m ${ASSISTANT_PRODUCT_NAME}, your AI project companion. Ask about ${activeProject.name}, check next steps, or tell me what to update.`
                      : `Hi! I’m ${ASSISTANT_PRODUCT_NAME}, your AI project companion. Ask general product questions, or select a project from the chat header.`}
                  </p>
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer font-medium text-blue-700 dark:text-blue-300">See examples of what to ask</summary>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(journeyProjectId
                        ? ['Rename this project to "Pilot build"', 'Create a task called "Check dimensions"', 'Set Journey guidance to concise']
                        : ['How do I create a project?', 'Create a project called "Pilot build" with key PILOT']
                      ).map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => fillDraft(prompt)}
                          className="rounded-full border border-blue-200 px-3 py-1 text-left text-blue-700 dark:border-blue-900 dark:text-blue-300"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </details>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="rounded-full border border-blue-200 px-3 py-1 text-left font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-900 dark:text-blue-300 dark:hover:bg-blue-950"
                      onClick={() => send.mutate(suggestion)}
                      disabled={send.isPending}
                    >
                      {suggestion}
                    </button>
                    {!activeProject && (
                      <button
                        type="button"
                        className="rounded-full border border-zinc-200 px-3 py-1 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        onClick={() => setShowChooseProject(true)}
                      >
                        Choose a project
                      </button>
                    )}
                  </div>
                  {activityId && journeyProjectId && (
                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer text-blue-700 dark:text-blue-300">More ways to get help with this step</summary>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {['Show me an example', 'Review my saved work', 'Simplify this step', 'Suggest an alternative', 'I am stuck'].map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            disabled={send.isPending}
                            onClick={() => fillDraft(prompt)}
                            className="rounded-full border border-blue-200 px-3 py-1 text-blue-700 dark:border-blue-900 dark:text-blue-300"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
            </div>
          )}

          {selected.isLoading && id && <Spinner label="Loading conversation" />}
          {selected.isError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
              <span>Could not load this conversation.</span>
              <Button size="sm" variant="secondary" icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />} onClick={() => void selected.refetch()}>
                Retry
              </Button>
            </div>
          )}

          {selected.data?.messages.map((m) => {
            const linkedRun = m.role === 'assistant' && m.runId ? runsById.get(m.runId) : undefined;
            const runSources = linkedRun?.sources?.length
              ? linkedRun.sources.map((s) => ({ title: s.title, url: s.path }))
              : [];
            const displaySources = (m.sources?.length ?? 0) > 0 ? m.sources : runSources;
            return (
              <div key={m.id} className="flex flex-col gap-2">
                {linkedRun && <OperatorRunTrace run={linkedRun} isAdmin={isAdmin} />}
                <article className={`min-w-0 max-w-[90%] sm:max-w-[82%] ${m.role === 'user' ? 'self-end' : 'self-start'}`}>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-400">
                    {m.role === 'user' ? 'You' : ASSISTANT_PRODUCT_NAME}
                  </p>
                  <div
                    className={`min-w-0 overflow-x-auto whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-sm leading-6 ${
                      m.role === 'user'
                        ? 'rounded-br-sm bg-blue-100 text-blue-950 dark:bg-blue-900 dark:text-blue-50'
                        : 'rounded-bl-sm border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
                    }`}
                  >
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      skipHtml
                      components={{
                        a: ({ children }) => <span>{children}</span>,
                        img: () => null,
                        pre: ({ children }) => <pre tabIndex={0} aria-label="Code" className="overflow-x-auto rounded bg-zinc-200 p-3 text-xs leading-5 dark:bg-zinc-950">{children}</pre>,
                        table: ({ children }) => <div role="region" aria-label="Response table" tabIndex={0} className="my-2 overflow-x-auto"><table className="border-collapse text-left">{children}</table></div>,
                        td: ({ children }) => <td className="border px-2 py-1">{children}</td>,
                        th: ({ children }) => <th scope="col" className="border bg-zinc-100 px-2 py-2 dark:bg-zinc-800">{children}</th>
                      }}
                    >
                      {m.content}
                    </ReactMarkdown>
                  </div>
                  {displaySources.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      <span className="text-zinc-500">Sources:</span>
                      {displaySources.map((s, i) => (
                        <Link key={i} to={projectHref(s.url)} className="inline-flex min-h-9 min-w-9 items-center text-blue-700 underline dark:text-blue-400">
                          {s.title}
                        </Link>
                      ))}
                    </div>
                  )}
                  {m.role === 'assistant' && (m.content.includes('*AI-generated guidance.') || m.content.startsWith('### Recorded project review')) && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <Button size="sm" variant="secondary" onClick={() => saveDraft(m.content)}>
                        Download draft
                      </Button>
                      {journeyProjectId && (
                        <Link
                          className="text-sm font-medium text-blue-700 underline dark:text-blue-300"
                          to={projectHref(`/?project=${journeyProjectId}${activityId ? `&step=${activityId}` : ''}`) + '#journey-updates'}
                          state={{
                            journeyDraft: {
                              projectId: journeyProjectId,
                              activityId,
                              content: m.content.split('\n\n---\n*AI-generated guidance.')[0]
                            }
                          }}
                        >
                          Review as Journey update
                        </Link>
                      )}
                    </div>
                  )}
                </article>
              </div>
            );
          })}

          {unlinkedRuns.map((run) => (
            <div key={run.id} className="flex flex-col gap-2">
              <OperatorRunTrace
                run={run}
                isAdmin={isAdmin}
                streamingDelta={run.id === activeRun?.id ? streamingDelta : undefined}
              />
              {run.status === 'awaiting_approval' && run.pendingApproval && (
                <OperatorApprovalCard
                  run={run}
                  isAdmin={isAdmin}
                  onApprove={(runId, reason) => approveRun.mutate({ runId, reason })}
                  onDeny={(runId, reason) => denyRun.mutate({ runId, reason })}
                  isApproving={approveRun.isPending && approveRun.variables?.runId === run.id}
                  isDenying={denyRun.isPending && denyRun.variables?.runId === run.id}
                  error={runActionError}
                />
              )}
            </div>
          ))}

          {downloadError && (
            <p role="alert" className="text-sm text-rose-700">
              {downloadError}
            </p>
          )}

          {selected.data?.actions.map((a) =>
            a.kind === 'workspace_batch' ? (
              <section key={a.id} className="rounded-xl border border-blue-200 bg-white p-4 text-sm dark:border-blue-800 dark:bg-zinc-900">
                <h2 className="font-semibold">{a.result?.label ?? (a.status === 'cancelled' ? 'Changes cancelled' : 'Review workspace changes')}</h2>
                <ul className="mt-2 list-disc space-y-1 break-words pl-5">
                  {a.payload.changes?.map((change, index) => (
                    <li key={index}>{change}</li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  {a.status === 'pending' && (
                    <>
                      <Button size="sm" disabled={action.isPending} onClick={() => action.mutate({ actionId: a.id, kind: 'confirm' })}>
                        Apply changes
                      </Button>
                      <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => action.mutate({ actionId: a.id, kind: 'cancel' })}>
                        Cancel
                      </Button>
                    </>
                  )}
                  {a.result && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={action.isPending}
                        onClick={() => action.mutate({ actionId: a.id, kind: a.result?.applied ? 'undo' : 'redo' })}
                      >
                        {a.result.applied ? 'Undo batch' : 'Redo batch'}
                      </Button>
                      <Link to={a.result.url} className="self-center font-medium text-blue-700 underline dark:text-blue-300">
                        View workspace
                      </Link>
                    </>
                  )}
                </div>
              </section>
            ) : (
              <div key={a.id} className="max-w-3xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950">
                <p className="font-semibold">
                  {a.kind === 'create_project'
                    ? 'Create project'
                    : a.kind === 'create_issue'
                      ? 'Create task'
                      : a.kind === 'update_issue_status'
                        ? 'Change task status'
                        : 'Change task priority'}{' '}
                  · {a.status}
                </p>
                <p className="mt-1">
                  {a.kind === 'create_project'
                    ? `${a.payload.name} · Key: ${a.payload.key}`
                    : a.kind === 'create_issue'
                      ? `${a.payload.summary} · ${a.payload.projectName}`
                      : `${a.payload.issueKey} · ${a.payload.summary} · ${a.kind === 'update_issue_status' ? a.payload.previousStatus : a.payload.previousPriority} → ${a.kind === 'update_issue_status' ? a.payload.nextStatus : a.payload.nextPriority}`}
                </p>
                {a.status === 'pending' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" disabled={action.isPending} onClick={() => action.mutate({ actionId: a.id, kind: 'confirm' })}>
                      {a.kind === 'update_issue_status' || a.kind === 'update_issue_priority' ? 'Confirm change' : 'Confirm and create'}
                    </Button>
                    <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => action.mutate({ actionId: a.id, kind: 'cancel' })}>
                      Cancel
                    </Button>
                  </div>
                )}
                {a.result && (
                  <Link to={a.result.url} className="mt-2 inline-block font-semibold text-blue-700 underline dark:text-blue-400">
                    {a.result.label}
                  </Link>
                )}
              </div>
            )
          )}

          {send.isPending && (
            <>
              {send.variables && selected.data?.messages.at(-1)?.content !== send.variables && (
                <p className="max-w-[90%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-blue-100 px-4 py-3 text-sm text-blue-950 dark:bg-blue-900 dark:text-blue-50">
                  {send.variables}
                </p>
              )}
              <p role="status" className="self-start rounded-full bg-white px-3 py-1 text-sm text-zinc-500 dark:bg-zinc-900">
                {ASSISTANT_PRODUCT_NAME} is thinking…
              </p>
            </>
          )}

          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950 dark:text-rose-300">
              <span>{error}</span>
              {lastFailedPrompt && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                  disabled={send.isPending || isRunBusy}
                  onClick={() => {
                    const retryPrompt = lastFailedPrompt;
                    setError('');
                    send.mutate(retryPrompt);
                  }}
                >
                  Retry
                </Button>
              )}
            </div>
          )}
        </div>

        {currentActiveRun && (
          <div
            role="status"
            className={cx(
              'flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs',
              currentActiveRun.status === 'awaiting_approval'
                ? 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200'
                : 'border-blue-200 bg-blue-50/80 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200'
            )}
          >
            <div className="flex items-center gap-2">
              {currentActiveRun.status === 'awaiting_approval' ? (
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600 dark:text-blue-400" aria-hidden="true" />
              )}
              <span className="font-medium">
                {isAdmin
                  ? currentActiveRun.status === 'awaiting_approval'
                    ? `Paused at Step ${currentActiveRun.stepCount} / ${currentActiveRun.maxSteps} · Waiting for approval on ${currentActiveRun.pendingApproval?.toolName ?? 'action'}`
                    : `${activeMode === 'operator' ? 'Operator' : ASSISTANT_PRODUCT_NAME} running · Step ${currentActiveRun.stepCount} / ${currentActiveRun.maxSteps}`
                  : currentActiveRun.status === 'awaiting_approval'
                    ? 'Waiting for your confirmation to continue'
                    : `${ASSISTANT_PRODUCT_NAME} is working on your request…`}
              </span>
            </div>
            <Button
              size="sm"
              variant="danger"
              loading={abortRun.isPending && abortRun.variables === currentActiveRun.id}
              icon={<Square className="h-3 w-3 fill-current" aria-hidden="true" />}
              onClick={() => abortRun.mutate(currentActiveRun.id)}
            >
              Stop
            </Button>
          </div>
        )}

        {showLatest && <div className="flex justify-center py-1">
          <Button size="sm" variant="secondary" onClick={() => {
            const log = thread.current;
            if (!log) return;
            followLatest.current = true;
            log.scrollTop = log.scrollHeight;
            log.focus({ preventScroll: true });
            setShowLatest(false);
          }}>Latest messages</Button>
        </div>}
        <form onSubmit={submit} className="border-t border-zinc-200 p-3 sm:p-4 dark:border-zinc-800">
          <div className="flex items-end gap-2">
            <label htmlFor="assistant-message" className="sr-only">
              Message {ASSISTANT_PRODUCT_NAME}
            </label>
            <Textarea
              ref={composer}
              id="assistant-message"
              rows={1}
              maxLength={200000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={keyDown}
              className="max-h-40 min-h-11 min-w-0 flex-1 rounded-xl [field-sizing:content]"
              placeholder={
                isAdmin && activeMode === 'operator'
                  ? `Give ${ASSISTANT_PRODUCT_NAME} an operator task…`
                  : `Message ${ASSISTANT_PRODUCT_NAME}`
              }
            />
            <Button
              type="submit"
              className="min-h-11 shrink-0"
              icon={<Send className="size-4" aria-hidden="true" />}
              disabled={!draft.trim() || send.isPending || isRunBusy}
            >
              Send
            </Button>
          </div>
          <p className="mt-2 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
            <span className="hidden sm:inline">Enter sends. Shift + Enter adds a line. </span>Check replies before using them. Avoid sharing passwords or sensitive information.
          </p>
        </form>
      </section>

      {showChooseProject && (
        <ChooseProjectModal
          projects={projects.data ?? []}
          selectedProjectId={journeyProjectId}
          workspaceRole={me.workspace.role}
          isLoadingProjects={projects.isLoading}
          projectsError={projects.isError}
          isSubmitting={switchProject.isPending}
          error={projectSwitchError}
          onRetryProjects={() => void projects.refetch()}
          onSelectProject={(project) => void switchProject.mutateAsync(project)}
          onStartCreateProject={() => {
            setShowChooseProject(false);
            setShowNewProject(true);
          }}
          onClose={() => setShowChooseProject(false)}
        />
      )}

      {showNewProject && (
        <NewProjectModal
          onClose={() => setShowNewProject(false)}
          onCreated={async (created) => {
            setShowNewProject(false);
            await switchProject.mutateAsync(created);
          }}
        />
      )}

      {showOperatorPanel && isAdmin && operatorAvailable && (
        <Modal
          title={
            <span className="flex items-center gap-2">
              <Server className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Server Environment &amp; Jobs
            </span>
          }
          subtitle="Live host metrics, registered tools & MCP servers, active background jobs, and operator audit log"
          size="lg"
          onClose={() => setShowOperatorPanel(false)}
          footer={
            <div className="flex w-full items-center justify-between gap-2">
              <Link
                to="/admin/assistant"
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                onClick={() => setShowOperatorPanel(false)}
              >
                Open full {ASSISTANT_PRODUCT_NAME} Admin →
              </Link>
              <Button size="sm" onClick={() => setShowOperatorPanel(false)}>
                Close
              </Button>
            </div>
          }
        >
          <OperatorStatusPanel mode="drawer" />
        </Modal>
      )}
    </div>
  );
}
