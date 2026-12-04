import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AssistantRunRecord } from '@sv/shared';
import { OperatorRunTrace } from './OperatorRunTrace';
import { OperatorApprovalCard } from './OperatorApprovalCard';

function sampleRun(overrides: Partial<AssistantRunRecord> = {}): AssistantRunRecord {
  return {
    id: 'run-1',
    conversationId: 'conv-1',
    workspaceId: 'ws-1',
    userId: 'user-1',
    userMessageId: 'msg-1',
    assistantMessageId: null,
    mode: 'operator',
    policy: 'autonomous',
    status: 'running',
    stepCount: 2,
    maxSteps: 25,
    pendingApproval: null,
    environmentSnapshot: null,
    summary: null,
    error: null,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:05.000Z',
    completedAt: null,
    toolCalls: [
      {
        id: 'tc-1',
        runId: 'run-1',
        conversationId: 'conv-1',
        workspaceId: 'ws-1',
        userId: 'user-1',
        stepIndex: 1,
        toolCallId: 'call_1',
        toolName: 'fs_write_file',
        category: 'filesystem',
        riskLevel: 'write_reversible',
        arguments: { path: 'notes/check.txt' },
        status: 'succeeded',
        result: { stdout: 'written 12 bytes', ok: true },
        errorText: null,
        backupPath: '.sv-backups/check.txt.bak',
        durationMs: 42,
        createdAt: '2026-12-04T10:00:01.000Z',
        completedAt: '2026-12-04T10:00:01.042Z'
      }
    ],
    ...overrides
  };
}

test('OperatorRunTrace renders run status, step counter, tool call badges, backup path, and Stop Run button', () => {
  const html = renderToStaticMarkup(
    <OperatorRunTrace
      run={sampleRun()}
      streamingDelta="Checking build output..."
      onAbort={() => {}}
    />
  );

  assert.match(html, /Operator Execution/);
  assert.match(html, /Running/);
  assert.match(html, /Autonomous/);
  assert.match(html, /Step 2 \/ 25/);
  assert.match(html, /fs_write_file/);
  assert.match(html, /filesystem/);
  assert.match(html, /write/);
  assert.match(html, /succeeded/);
  assert.match(html, /42 ms/);
  assert.match(html, /\.sv-backups\/check\.txt\.bak/);
  assert.match(html, /Stop Run/);
  assert.match(html, /Checking build output\.\.\./);
});

test('OperatorRunTrace hides Stop Run when completed and collapses by default', () => {
  const html = renderToStaticMarkup(
    <OperatorRunTrace
      run={sampleRun({ status: 'completed', completedAt: '2026-12-04T10:00:10.000Z' })}
      onAbort={() => {}}
    />
  );

  assert.match(html, /Completed/);
  assert.doesNotMatch(html, /Stop Run/);
});

test('OperatorApprovalCard renders pending tool approval details, command, and action buttons', () => {
  const run = sampleRun({
    status: 'awaiting_approval',
    pendingApproval: {
      toolCallRecordId: 'tc-2',
      toolCallId: 'call_2',
      toolName: 'shell_exec',
      category: 'shell',
      riskLevel: 'destructive_or_external',
      stepIndex: 2,
      arguments: { command: 'rm -rf dist && npm run build', cwd: '/app' },
      reason: 'Destructive shell command requires operator approval.',
      requestedAt: '2026-12-04T10:00:04.000Z'
    }
  });

  const html = renderToStaticMarkup(
    <OperatorApprovalCard
      run={run}
      onApprove={() => {}}
      onDeny={() => {}}
    />
  );

  assert.match(html, /Approval required/);
  assert.match(html, /shell_exec/);
  assert.match(html, /destructive/);
  assert.match(html, /rm -rf dist &amp;&amp; npm run build/);
  assert.match(html, /Approve &amp; Continue/);
  assert.match(html, />Deny</);
});

test('OperatorApprovalCard renders nothing when run is not awaiting approval', () => {
  const html = renderToStaticMarkup(
    <OperatorApprovalCard
      run={sampleRun({ status: 'running', pendingApproval: null })}
      onApprove={() => {}}
      onDeny={() => {}}
    />
  );
  assert.equal(html, '');
});
