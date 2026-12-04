import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe, it } from 'node:test';
import type {
  AssistantMode,
  AssistantStreamEvent,
  OperatorPolicy,
  OperatorSystemSnapshot
} from '@sv/shared';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@127.0.0.1:1/disposable';
process.env.AI_BASE_URL = process.env.AI_BASE_URL || 'http://127.0.0.1:1/v1';

const { createAssistantRunner } = await import('./assistant-runner.js');
const { executeAssistantModelTurn } = await import('./assistant-ai.js');
const { db } = await import('../db/index.js');
const { HttpError } = await import('../lib/http.js');

import type {
  ConversationRow,
  RunRow,
  RunnerStore,
  StoredPendingApproval,
  ToolCallRow
} from './assistant-runner.js';
import type { AssistantActor } from './assistant-ai.js';

const adminActor: AssistantActor = {
  workspaceId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'owner',
  isAdmin: true
};

const memberActor: AssistantActor = {
  workspaceId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
  role: 'member',
  isAdmin: false
};

const convId = '44444444-4444-4444-8444-444444444444';

function makeSnapshot(): OperatorSystemSnapshot {
  return {
    capturedAt: '2026-12-04T10:00:00.000Z',
    hostname: 'test-host',
    platform: 'linux',
    arch: 'x64',
    nodeVersion: 'v22.0.0',
    pid: 1234,
    uptimeSeconds: 100,
    projectRoot: '/tmp/pdlc-test',
    allowedRoots: ['/tmp/pdlc-test'],
    cwd: '/tmp/pdlc-test',
    cpuCount: 4,
    loadAverage: [0.1, 0.2, 0.3],
    memory: {
      totalBytes: 8_000_000_000,
      freeBytes: 4_000_000_000,
      rssBytes: 50_000_000,
      heapUsedBytes: 25_000_000
    },
    git: { branch: 'main', headSha: 'abc1234', dirty: false },
    database: { connected: true, databaseName: 'pdlc_test' },
    activeJobsCount: 0
  };
}

function makeMemoryStore(initialConversations?: ConversationRow[]): {
  store: RunnerStore;
  runs: Map<string, RunRow>;
  toolCalls: Map<string, ToolCallRow>;
  messages: Array<{ id: string; conversation_id: string; role: 'user' | 'assistant'; content: string; run_id: string | null; created_at: Date }>;
} {
  const conversations = new Map<string, ConversationRow>();
  for (const c of initialConversations ?? [
    {
      id: convId,
      workspace_id: adminActor.workspaceId,
      user_id: adminActor.userId,
      project_id: null,
      title: 'New conversation',
      mode: 'operator',
      operator_policy: 'autonomous',
      project_name: null,
      project_key: null
    }
  ]) {
    conversations.set(c.id, c);
  }

  const runs = new Map<string, RunRow>();
  const toolCalls = new Map<string, ToolCallRow>();
  const messages: Array<{ id: string; conversation_id: string; role: 'user' | 'assistant'; content: string; run_id: string | null; created_at: Date }> = [];

  const store: RunnerStore = {
    async getConversation(id, actor) {
      const c = conversations.get(id);
      if (!c || c.workspace_id !== actor.workspaceId || c.user_id !== actor.userId) return null;
      return { ...c };
    },
    async listRecentMessages(conversationId, limit) {
      return messages
        .filter((m) => m.conversation_id === conversationId)
        .slice(-limit)
        .map((m) => ({ id: m.id, role: m.role, content: m.content, created_at: m.created_at }));
    },
    async insertUserMessage(conversationId, content) {
      const msg = {
        id: randomUUID(),
        conversation_id: conversationId,
        role: 'user' as const,
        content,
        sources: [] as unknown[],
        created_at: new Date(),
        run_id: null as string | null
      };
      messages.push(msg);
      return msg;
    },
    async touchConversationOnUserMessage(conversationId, firstTitleCandidate) {
      const c = conversations.get(conversationId);
      if (c && c.title === 'New conversation') {
        c.title = firstTitleCandidate;
      }
    },
    async insertRun(input) {
      const now = new Date();
      const row: RunRow = {
        id: randomUUID(),
        conversation_id: input.conversationId,
        workspace_id: input.workspaceId,
        user_id: input.userId,
        user_message_id: input.userMessageId,
        assistant_message_id: null,
        mode: input.mode,
        policy: input.policy,
        status: 'running',
        step_count: 0,
        max_steps: input.maxSteps,
        model_messages_json: structuredClone(input.modelMessages),
        pending_approval_json: null,
        environment_snapshot_json: input.environmentSnapshot,
        summary: null,
        error: null,
        created_at: now,
        updated_at: now,
        completed_at: null
      };
      runs.set(row.id, row);
      return structuredClone(row);
    },
    async linkMessageToRun(messageId, runId) {
      const msg = messages.find((m) => m.id === messageId);
      if (msg) msg.run_id = runId;
    },
    async getRun(runId, actor) {
      const row = runs.get(runId);
      if (!row) return null;
      if (actor && (row.workspace_id !== actor.workspaceId || row.user_id !== actor.userId)) return null;
      return structuredClone(row);
    },
    async listRunsByConversation(conversationId, actor) {
      return [...runs.values()]
        .filter((r) => r.conversation_id === conversationId && r.workspace_id === actor.workspaceId && r.user_id === actor.userId)
        .map((r) => structuredClone(r));
    },
    async listToolCallsByRunIds(runIds) {
      const set = new Set(runIds);
      return [...toolCalls.values()]
        .filter((tc) => set.has(tc.run_id))
        .sort((a, b) => a.step_index - b.step_index)
        .map((tc) => structuredClone(tc));
    },
    async updateRunStep(runId, stepCount) {
      const row = runs.get(runId);
      if (!row || row.status !== 'running') return false;
      row.step_count = stepCount;
      row.updated_at = new Date();
      return true;
    },
    async updateRunModelMessages(runId, modelMessages) {
      const row = runs.get(runId);
      if (row) {
        row.model_messages_json = structuredClone(modelMessages);
        row.updated_at = new Date();
      }
    },
    async pauseRunForApproval(runId, pendingApproval, modelMessages) {
      const row = runs.get(runId);
      if (!row || row.status !== 'running') return;
      row.status = 'awaiting_approval';
      row.pending_approval_json = structuredClone(pendingApproval);
      row.model_messages_json = structuredClone(modelMessages);
      row.updated_at = new Date();
    },
    async completeRun(runId, assistantMessageContent, modelMessages, summary) {
      const row = runs.get(runId);
      if (!row) throw new HttpError(404, 'Assistant run not found', 'not_found');
      const assistantMessageId = randomUUID();
      messages.push({
        id: assistantMessageId,
        conversation_id: row.conversation_id,
        role: 'assistant',
        content: assistantMessageContent,
        run_id: runId,
        created_at: new Date()
      });
      row.status = 'completed';
      row.assistant_message_id = assistantMessageId;
      row.model_messages_json = structuredClone(modelMessages);
      row.pending_approval_json = null;
      row.summary = summary;
      row.updated_at = new Date();
      row.completed_at = new Date();
      return { assistantMessageId, run: structuredClone(row) };
    },
    async failRun(runId, error) {
      const row = runs.get(runId);
      if (!row || (row.status !== 'running' && row.status !== 'awaiting_approval')) return null;
      row.status = 'failed';
      row.error = error;
      row.pending_approval_json = null;
      row.updated_at = new Date();
      row.completed_at = new Date();
      return structuredClone(row);
    },
    async abortRun(runId, actor, reason) {
      const row = runs.get(runId);
      if (!row || row.workspace_id !== actor.workspaceId || row.user_id !== actor.userId) {
        throw new HttpError(404, 'Assistant run not found', 'not_found');
      }
      if (row.status !== 'running' && row.status !== 'awaiting_approval') return structuredClone(row);
      for (const tc of toolCalls.values()) {
        if (tc.run_id === runId && (tc.status === 'running' || tc.status === 'awaiting_approval')) {
          tc.status = 'failed';
          tc.error_text = tc.error_text ?? 'Run aborted';
          tc.completed_at = new Date();
        }
      }
      row.status = 'aborted';
      row.error = reason;
      row.pending_approval_json = null;
      row.updated_at = new Date();
      row.completed_at = new Date();
      return structuredClone(row);
    },
    async insertToolCall(input) {
      const row: ToolCallRow = {
        id: randomUUID(),
        run_id: input.runId,
        conversation_id: input.conversationId,
        workspace_id: input.workspaceId,
        user_id: input.userId,
        step_index: input.stepIndex,
        tool_call_id: input.toolCallId,
        tool_name: input.toolName,
        category: input.category,
        risk_level: input.riskLevel,
        arguments_json: structuredClone(input.argumentsJson),
        status: input.status,
        result_json: null,
        error_text: input.errorText ?? null,
        backup_path: null,
        duration_ms: null,
        created_at: new Date(),
        completed_at: input.completed ? new Date() : null
      };
      toolCalls.set(row.id, row);
      return structuredClone(row);
    },
    async updateToolCall(id, patch) {
      const row = toolCalls.get(id)!;
      row.status = patch.status;
      if (patch.resultJson !== undefined) row.result_json = structuredClone(patch.resultJson);
      if (patch.errorText !== undefined) row.error_text = patch.errorText;
      if (patch.backupPath !== undefined) row.backup_path = patch.backupPath;
      if (patch.durationMs !== undefined) row.duration_ms = patch.durationMs;
      if (patch.completed) row.completed_at = new Date();
      return structuredClone(row);
    },
    async claimPendingApproval(runId, actor, decision, reason) {
      const row = runs.get(runId);
      if (!row || row.workspace_id !== actor.workspaceId || row.user_id !== actor.userId) {
        throw new HttpError(404, 'Assistant run not found', 'not_found');
      }
      if (row.status !== 'awaiting_approval' || !row.pending_approval_json) {
        throw new HttpError(409, 'This run is not awaiting approval.', 'conflict');
      }
      const pending = structuredClone(row.pending_approval_json) as StoredPendingApproval;
      const tc = toolCalls.get(pending.toolCallRecordId)!;
      if (decision === 'approve') {
        tc.status = 'approved';
      } else {
        const denialReason = reason?.trim() || 'Denied by user';
        tc.status = 'denied';
        tc.error_text = denialReason;
        tc.completed_at = new Date();
        row.model_messages_json.push({
          role: 'tool',
          tool_call_id: pending.toolCallId,
          content: JSON.stringify({ ok: false, denied: true, reason: denialReason })
        });
      }
      row.status = 'running';
      row.pending_approval_json = null;
      row.updated_at = new Date();
      return { run: structuredClone(row), pending, toolCall: structuredClone(tc) };
    },
    async listAudit(workspaceId, limit) {
      const allRuns = [...runs.values()]
        .filter((r) => !workspaceId || r.workspace_id === workspaceId)
        .slice(-limit)
        .reverse();
      const allCalls = [...toolCalls.values()]
        .filter((c) => !workspaceId || c.workspace_id === workspaceId)
        .slice(-limit * 2)
        .reverse();
      return { runs: allRuns.map((r) => structuredClone(r)), toolCalls: allCalls.map((c) => structuredClone(c)) };
    }
  };

  return { store, runs, toolCalls, messages };
}

function waitForEvent(
  subscribe: (runId: string, fn: (ev: AssistantStreamEvent) => void) => () => void,
  runId: string,
  targetTypes: AssistantStreamEvent['type'][]
): Promise<{ event: AssistantStreamEvent; history: AssistantStreamEvent[] }> {
  return new Promise((resolve, reject) => {
    const history: AssistantStreamEvent[] = [];
    const timer = setTimeout(() => {
      unsub();
      reject(new Error(`Timed out waiting for [${targetTypes.join(', ')}]; saw [${history.map((h) => h.type).join(', ')}]`));
    }, 3000);
    const unsub = subscribe(runId, (ev) => {
      history.push(ev);
      if (targetTypes.includes(ev.type)) {
        clearTimeout(timer);
        unsub();
        resolve({ event: ev, history });
      }
    });
  });
}

describe('assistant-runner autonomous execution engine', () => {
  it('executes a >3 step plan-execute-verify loop to completion and emits stream events', async () => {
    const mem = makeMemoryStore();
    let turnIndex = 0;
    const executedTools: string[] = [];

    const runner = createAssistantRunner({
      store: mem.store,
      collectSystemSnapshot: async () => makeSnapshot(),
      formatSystemSnapshotForPrompt: (s) => `host=${s.hostname} branch=${s.git?.branch}`,
      getAvailableToolDefinitions: async () => ({ definitions: [] }),
      inspectToolCall: async (toolName, rawArgs) => ({
        toolName,
        category: toolName.startsWith('fs_') ? 'filesystem' : 'shell',
        riskLevel: toolName === 'fs_write' ? 'write_reversible' : 'read',
        reason: 'Allowed',
        redactedArgs: rawArgs,
        requiresApproval: false,
        blockedByPolicy: false
      }),
      executeOperatorTool: async (_ctx, toolName, rawArgs) => {
        executedTools.push(toolName);
        return {
          ok: true,
          result: { ok: true, toolName, echo: rawArgs },
          redactedArgs: rawArgs,
          redactedResult: { ok: true, toolName, echo: rawArgs },
          backupPath: toolName === 'fs_write' ? '/tmp/.operator-backups/1/file.ts' : undefined,
          durationMs: 12
        };
      },
      executeModelTurn: async (_actor, _convId, messages) => {
        turnIndex++;
        if (turnIndex === 1) {
          assert.match(String(messages[0].content), /host=test-host/);
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'fs_list', arguments: '{"path":"."}' } }]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        if (turnIndex === 2) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc2', type: 'function', function: { name: 'fs_read', arguments: '{"path":"a.ts"}' } }]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        if (turnIndex === 3) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc3', type: 'function', function: { name: 'fs_write', arguments: '{"path":"a.ts","content":"ok"}' } }]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        if (turnIndex === 4) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc4', type: 'function', function: { name: 'shell_exec', arguments: '{"command":"npm test"}' } }]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        if (turnIndex === 5) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc5', type: 'function', function: { name: 'git_inspect', arguments: '{"action":"status"}' } }]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        return {
          message: {
            content: 'Inspected files, applied fix, ran tests, and verified git status.',
            reasoning: null,
            tool_calls: []
          },
          tokensUsed: 15,
          providerName: 'mock',
          model: 'mock'
        };
      }
    });

    const { userMessage, run } = await runner.startAssistantRun({
      actor: adminActor,
      conversationId: convId,
      content: 'Fix a.ts and verify tests pass'
    });
    assert.equal(run.status, 'running');
    assert.equal(userMessage.runId, run.id);
    assert.ok(userMessage.created_at);

    const { event, history } = await waitForEvent(runner.subscribeToRun, run.id, ['run_completed', 'run_failed']);
    assert.equal(event.type, 'run_completed');
    assert.equal(event.stepCount, 6);
    assert.deepEqual(executedTools, ['fs_list', 'fs_read', 'fs_write', 'shell_exec', 'git_inspect']);
    assert.ok(history.some((e) => e.type === 'tool_call_started'));
    assert.ok(history.some((e) => e.type === 'tool_call_completed'));
    assert.ok(history.some((e) => e.type === 'assistant_delta'));

    const finalRun = await runner.getAssistantRun(run.id, adminActor);
    assert.equal(finalRun.status, 'completed');
    assert.equal(finalRun.stepCount, 6);
    assert.equal(finalRun.toolCalls?.length, 5);
    assert.equal(finalRun.toolCalls?.[2].backupPath, '/tmp/.operator-backups/1/file.ts');
    assert.ok(finalRun.assistantMessageId);
  });

  it('pauses on awaiting_approval and resumes through remaining batch calls upon approveAssistantRun', async () => {
    const mem = makeMemoryStore();
    let turnIndex = 0;
    const executed: Array<{ name: string; approved: boolean }> = [];

    const runner = createAssistantRunner({
      store: mem.store,
      collectSystemSnapshot: async () => makeSnapshot(),
      formatSystemSnapshotForPrompt: () => 'snapshot',
      getAvailableToolDefinitions: async () => ({ definitions: [] }),
      inspectToolCall: async (toolName, rawArgs) => ({
        toolName,
        category: toolName === 'shell_exec' ? 'shell' : 'filesystem',
        riskLevel: toolName === 'shell_exec' ? 'destructive_or_external' : 'read',
        reason: toolName === 'shell_exec' ? 'Destructive shell command' : 'Read only',
        redactedArgs: rawArgs,
        requiresApproval: toolName === 'shell_exec',
        blockedByPolicy: false
      }),
      executeOperatorTool: async (_ctx, toolName, rawArgs, opts) => {
        executed.push({ name: toolName, approved: Boolean(opts?.approved) });
        return {
          ok: true,
          result: { ok: true, output: `${toolName} ran` },
          redactedArgs: rawArgs,
          redactedResult: { ok: true, output: `${toolName} ran` },
          durationMs: 5
        };
      },
      executeModelTurn: async (_actor, _convId, messages) => {
        turnIndex++;
        if (turnIndex === 1) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [
                { id: 'tc_dangerous', type: 'function', function: { name: 'shell_exec', arguments: '{"command":"systemctl restart app"}' } },
                { id: 'tc_followup_read', type: 'function', function: { name: 'fs_read', arguments: '{"path":"status.log"}' } }
              ]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        const toolMsgs = messages.filter((m) => m.role === 'tool');
        assert.equal(toolMsgs.length, 2);
        const firstToolPayload = JSON.parse(String(toolMsgs[0].content));
        assert.equal(firstToolPayload.approvedByUser, true);
        assert.equal(firstToolPayload.approvalNote, 'Approved during maintenance');
        return {
          message: {
            content: 'Service restarted and status.log checked.',
            reasoning: null,
            tool_calls: []
          },
          tokensUsed: 12,
          providerName: 'mock',
          model: 'mock'
        };
      }
    });

    const { run } = await runner.startAssistantRun({
      actor: adminActor,
      conversationId: convId,
      content: 'Restart app and check status.log'
    });

    const pausedEv = await waitForEvent(runner.subscribeToRun, run.id, ['approval_required']);
    assert.equal(pausedEv.event.type, 'approval_required');
    const pausedRun = await runner.getAssistantRun(run.id, adminActor);
    assert.equal(pausedRun.status, 'awaiting_approval');
    assert.equal(pausedRun.pendingApproval?.toolName, 'shell_exec');
    assert.equal(executed.length, 0);

    const completionPromise = waitForEvent(runner.subscribeToRun, run.id, ['run_completed', 'run_failed']);
    await runner.approveAssistantRun(run.id, adminActor, 'Approved during maintenance');
    const doneEv = await completionPromise;
    assert.equal(doneEv.event.type, 'run_completed');
    assert.deepEqual(executed, [
      { name: 'shell_exec', approved: true },
      { name: 'fs_read', approved: false }
    ]);

    const finalRun = await runner.getAssistantRun(run.id, adminActor);
    assert.equal(finalRun.status, 'completed');
    assert.equal(finalRun.pendingApproval, null);
    assert.equal(finalRun.toolCalls?.every((tc) => tc.status === 'succeeded'), true);
  });

  it('feeds denial reason back to model on denyAssistantRun so it can adapt', async () => {
    const mem = makeMemoryStore();
    let turnIndex = 0;

    const runner = createAssistantRunner({
      store: mem.store,
      collectSystemSnapshot: async () => makeSnapshot(),
      formatSystemSnapshotForPrompt: () => 'snapshot',
      getAvailableToolDefinitions: async () => ({ definitions: [] }),
      inspectToolCall: async (toolName, rawArgs) => ({
        toolName,
        category: 'database',
        riskLevel: 'destructive_or_external',
        reason: 'SQL mutation requires approval',
        redactedArgs: rawArgs,
        requiresApproval: true,
        blockedByPolicy: false
      }),
      executeOperatorTool: async () => {
        throw new Error('Should not execute denied tool');
      },
      executeModelTurn: async (_actor, _convId, messages) => {
        turnIndex++;
        if (turnIndex === 1) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc_sql', type: 'function', function: { name: 'db_query', arguments: '{"sql":"DELETE FROM logs"}' } }]
            },
            tokensUsed: 10,
            providerName: 'mock',
            model: 'mock'
          };
        }
        const denialMsg = messages.find((m) => m.role === 'tool');
        const parsed = JSON.parse(String(denialMsg?.content));
        assert.equal(parsed.denied, true);
        assert.equal(parsed.reason, 'Do not delete logs');
        return {
          message: {
            content: 'Understood, skipped deleting logs as requested.',
            reasoning: null,
            tool_calls: []
          },
          tokensUsed: 8,
          providerName: 'mock',
          model: 'mock'
        };
      }
    });

    const { run } = await runner.startAssistantRun({
      actor: adminActor,
      conversationId: convId,
      content: 'Clean up logs'
    });

    await waitForEvent(runner.subscribeToRun, run.id, ['approval_required']);
    const donePromise = waitForEvent(runner.subscribeToRun, run.id, ['run_completed']);
    await runner.denyAssistantRun(run.id, adminActor, 'Do not delete logs');
    await donePromise;

    const finalRun = await runner.getAssistantRun(run.id, adminActor);
    assert.equal(finalRun.status, 'completed');
    assert.equal(finalRun.toolCalls?.[0].status, 'denied');
    assert.equal(finalRun.toolCalls?.[0].errorText, 'Do not delete logs');
  });

  it('records policy-blocked tool calls as denied in read_only mode and feeds rejection back', async () => {
    const mem = makeMemoryStore();
    let turnIndex = 0;

    const runner = createAssistantRunner({
      store: mem.store,
      collectSystemSnapshot: async () => makeSnapshot(),
      formatSystemSnapshotForPrompt: () => 'snapshot',
      getAvailableToolDefinitions: async () => ({ definitions: [] }),
      inspectToolCall: async (toolName, rawArgs, policy) => ({
        toolName,
        category: 'filesystem',
        riskLevel: 'write_reversible',
        reason: `Tool blocked under ${policy} policy`,
        redactedArgs: rawArgs,
        requiresApproval: false,
        blockedByPolicy: policy === 'read_only'
      }),
      executeOperatorTool: async () => {
        throw new Error('Blocked tool should not execute');
      },
      executeModelTurn: async (_actor, _convId, messages) => {
        turnIndex++;
        if (turnIndex === 1) {
          return {
            message: {
              content: null,
              reasoning: null,
              tool_calls: [{ id: 'tc_w', type: 'function', function: { name: 'fs_write', arguments: '{"path":"x.txt","content":"hi"}' } }]
            },
            tokensUsed: 5,
            providerName: 'mock',
            model: 'mock'
          };
        }
        const toolMsg = JSON.parse(String(messages.find((m) => m.role === 'tool')?.content));
        assert.equal(toolMsg.blockedByPolicy, true);
        return {
          message: { content: 'Cannot write in read_only policy mode.', reasoning: null, tool_calls: [] },
          tokensUsed: 5,
          providerName: 'mock',
          model: 'mock'
        };
      }
    });

    const { run } = await runner.startAssistantRun({
      actor: adminActor,
      conversationId: convId,
      content: 'Write x.txt',
      policy: 'read_only'
    });
    await waitForEvent(runner.subscribeToRun, run.id, ['run_completed']);
    const finalRun = await runner.getAssistantRun(run.id, adminActor);
    assert.equal(finalRun.status, 'completed');
    assert.equal(finalRun.toolCalls?.[0].status, 'denied');
  });

  it('aborts an in-flight run via AbortController and emits run_aborted', async () => {
    const mem = makeMemoryStore();
    let modelStartedResolve!: () => void;
    const modelStarted = new Promise<void>((r) => {
      modelStartedResolve = r;
    });

    const runner = createAssistantRunner({
      store: mem.store,
      collectSystemSnapshot: async () => makeSnapshot(),
      formatSystemSnapshotForPrompt: () => 'snapshot',
      getAvailableToolDefinitions: async () => ({ definitions: [] }),
      executeModelTurn: async (_actor, _convId, _messages, opts) => {
        modelStartedResolve();
        await new Promise((_resolve, reject) => {
          opts?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
        throw new Error('Unreachable');
      }
    });

    const { run } = await runner.startAssistantRun({
      actor: adminActor,
      conversationId: convId,
      content: 'Long running task'
    });

    await modelStarted;
    const abortEventPromise = waitForEvent(runner.subscribeToRun, run.id, ['run_aborted']);
    const aborted = await runner.abortAssistantRun(run.id, adminActor, 'Stopped by operator');
    assert.equal(aborted.status, 'aborted');
    const ev = await abortEventPromise;
    assert.equal(ev.event.type, 'run_aborted');
  });

  it('enforces admin-only operator mode and maxSteps limit', async () => {
    const mem = makeMemoryStore([
      {
        id: convId,
        workspace_id: memberActor.workspaceId,
        user_id: memberActor.userId,
        project_id: null,
        title: 'Member chat',
        mode: 'workspace' as AssistantMode,
        operator_policy: 'autonomous' as OperatorPolicy,
        project_name: null,
        project_key: null
      }
    ]);

    const runner = createAssistantRunner({
      store: mem.store,
      maxSteps: () => 2,
      collectSystemSnapshot: async () => makeSnapshot(),
      formatSystemSnapshotForPrompt: () => 'snapshot',
      getAvailableToolDefinitions: async () => ({ definitions: [] }),
      inspectToolCall: async (toolName, rawArgs) => ({
        toolName,
        category: 'workspace',
        riskLevel: 'read',
        reason: 'Allowed',
        redactedArgs: rawArgs,
        requiresApproval: false,
        blockedByPolicy: false
      }),
      executeOperatorTool: async () => ({
        ok: true,
        result: { ok: true },
        redactedArgs: {},
        redactedResult: { ok: true },
        durationMs: 1
      }),
      executeModelTurn: async () => ({
        message: {
          content: null,
          reasoning: null,
          tool_calls: [{ id: randomUUID(), type: 'function', function: { name: 'list_workspace_projects', arguments: '{}' } }]
        },
        tokensUsed: 5,
        providerName: 'mock',
        model: 'mock'
      })
    });

    await assert.rejects(
      runner.startAssistantRun({
        actor: memberActor,
        conversationId: convId,
        content: 'Run shell',
        mode: 'operator'
      }),
      (err: unknown) => err instanceof HttpError && err.status === 403
    );

    const { run } = await runner.startAssistantRun({
      actor: memberActor,
      conversationId: convId,
      content: 'Loop forever',
      mode: 'workspace'
    });
    const failed = await waitForEvent(runner.subscribeToRun, run.id, ['run_failed']);
    assert.equal(failed.event.type, 'run_failed');
    assert.equal(failed.event.stepCount, 2);
  });

  it('executeAssistantModelTurn handles provider tool_calls and token reserve/settle via fetch mock', async (t) => {
    const prevEnabled = process.env.ASSISTANT_AI_ENABLED;
    const prevProviders = process.env.ASSISTANT_PROVIDERS;
    process.env.ASSISTANT_AI_ENABLED = 'true';
    process.env.ASSISTANT_PROVIDERS = JSON.stringify([
      { name: 'fixture', baseUrl: 'http://127.0.0.1:18099/v1', model: 'fixture-model', apiKey: '' }
    ]);

    const settled: Array<{ status: string; charged: number }> = [];
    const realExecutor = db.getExecutor();
    t.mock.method(db, 'transaction', () => ({
      execute: async (fn: (trx: any) => Promise<any>) => {
        const fakeExecutor = {
          compileQuery: (node: any, queryId: any) => realExecutor.compileQuery(node, queryId),
          transformQuery: (node: any, queryId: any) => realExecutor.transformQuery(node, queryId),
          withPlugin: () => fakeExecutor,
          withPlugins: () => fakeExecutor,
          withoutPlugins: () => fakeExecutor,
          executeQuery: async (compiled: { sql: string; parameters: readonly unknown[] }) => {
            if (compiled.sql.includes('SELECT remaining_tokens')) {
              return { rows: [{ remaining_tokens: 100_000 }] };
            }
            if (compiled.sql.includes('INSERT INTO assistant_usage')) {
              return { rows: [{ id: '55555555-5555-4555-8555-555555555555' }] };
            }
            if (compiled.sql.includes('UPDATE assistant_usage')) {
              settled.push({ status: String(compiled.parameters[0]), charged: Number(compiled.parameters[1]) });
              return { rows: [{ id: '55555555-5555-4555-8555-555555555555' }] };
            }
            return { rows: [] };
          }
        };
        return fn({ getExecutor: () => fakeExecutor });
      }
    }));

    t.mock.method(globalThis, 'fetch', async () =>
      Response.json({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'fs_read', arguments: '{"path":"README.md"}' } }]
            }
          }
        ],
        usage: { total_tokens: 42 }
      })
    );

    try {
      const turn = await executeAssistantModelTurn(adminActor, convId, [{ role: 'user', content: 'Inspect README' }]);
      assert.equal(turn.tokensUsed, 42);
      assert.equal(turn.providerName, 'fixture');
      assert.equal(turn.message.tool_calls.length, 1);
      assert.equal(turn.message.tool_calls[0].function.name, 'fs_read');
      assert.deepEqual(settled, [{ status: 'success', charged: 42 }]);
    } finally {
      if (prevEnabled === undefined) delete process.env.ASSISTANT_AI_ENABLED;
      else process.env.ASSISTANT_AI_ENABLED = prevEnabled;
      if (prevProviders === undefined) delete process.env.ASSISTANT_PROVIDERS;
      else process.env.ASSISTANT_PROVIDERS = prevProviders;
    }
  });
});
