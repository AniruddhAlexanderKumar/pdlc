import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AssistantRunRecord, Project } from '@sv/shared';
import { ChooseProjectModal } from './ChooseProjectModal';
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
    mode: 'workspace',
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

function sampleProjects(): Project[] {
  return [
    {
      id: 'proj-1',
      key: 'DESK',
      name: 'Desk light',
      description: 'Portable reading light for students',
      issueCount: 4,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-04T10:00:00.000Z'
    },
    {
      id: 'proj-2',
      key: 'WEB',
      name: 'Reading app',
      description: '',
      issueCount: 0,
      createdAt: '2026-12-02T10:00:00.000Z',
      updatedAt: '2026-12-04T10:00:00.000Z'
    }
  ];
}

test('OperatorRunTrace hides raw tool jargon for ordinary users and renders friendly activity + sanitized markdown delta', () => {
  const html = renderToStaticMarkup(
    <OperatorRunTrace
      run={sampleRun()}
      streamingDelta={'Checking **build** output [link](https://evil.example) <script>alert(1)</script> ![img](https://evil.example/x.png)'}
      onAbort={() => {}}
      isAdmin={false}
    />
  );

  assert.match(html, /Orbit is working/);
  assert.match(html, /Working/);
  assert.match(html, /Updating your project files…/);
  assert.match(html, /notes\/check\.txt/);
  assert.match(html, /Stop/);
  assert.match(html, /<strong>build<\/strong>/);
  assert.doesNotMatch(html, /<a\b/);
  assert.doesNotMatch(html, /<img\b/);
  assert.doesNotMatch(html, /<script\b/);
  assert.doesNotMatch(html, /fs_write_file/);
  assert.doesNotMatch(html, /write_reversible/);
  assert.doesNotMatch(html, /Operator Execution/);
  assert.doesNotMatch(html, /Server Operator/);
  assert.doesNotMatch(html, /Technical details/);
  assert.doesNotMatch(html, /\.sv-backups\/check\.txt\.bak/);
});

test('OperatorRunTrace renders Technical details toggle and full telemetry for admins in operator mode', () => {
  const html = renderToStaticMarkup(
    <OperatorRunTrace
      run={sampleRun({ mode: 'operator' })}
      streamingDelta="Checking build output..."
      onAbort={() => {}}
      isAdmin
    />
  );

  assert.match(html, /Technical details/);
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
  assert.match(html, /Stop/);
  assert.match(html, /Checking build output\.\.\./);
});

test('OperatorRunTrace hides Stop when completed and collapses by default', () => {
  const html = renderToStaticMarkup(
    <OperatorRunTrace
      run={sampleRun({ status: 'completed', completedAt: '2026-12-04T10:00:10.000Z' })}
      onAbort={() => {}}
      isAdmin={false}
    />
  );

  assert.match(html, /Completed/);
  assert.doesNotMatch(html, />Stop</);
});

test('OperatorApprovalCard renders plain-English confirmation without raw jargon for ordinary users', () => {
  const run = sampleRun({
    status: 'awaiting_approval',
    pendingApproval: {
      toolCallRecordId: 'tc-2',
      toolCallId: 'call_2',
      toolName: 'shell_exec',
      category: 'shell',
      riskLevel: 'destructive_or_external',
      friendlyLabel: 'Run project build check',
      friendlyDetail: 'Orbit needs your approval to clean and rebuild the project output.',
      stepIndex: 2,
      arguments: { command: 'rm -rf dist && npm run build', cwd: '/app', path: 'dist/' },
      reason: 'Destructive shell command requires operator approval.',
      requestedAt: '2026-12-04T10:00:04.000Z'
    }
  });

  const html = renderToStaticMarkup(
    <OperatorApprovalCard
      run={run}
      onApprove={() => {}}
      onDeny={() => {}}
      isAdmin={false}
    />
  );

  assert.match(html, /Confirm action/);
  assert.match(html, /Run project build check/);
  assert.match(html, /Orbit needs your approval to clean and rebuild the project output\./);
  assert.match(html, /Target file:/);
  assert.match(html, /dist\//);
  assert.match(html, />Approve</);
  assert.match(html, />Cancel</);
  assert.doesNotMatch(html, /shell_exec/);
  assert.doesNotMatch(html, /destructive_or_external/);
  assert.doesNotMatch(html, /Inspect arguments \(redacted\)/);
  assert.doesNotMatch(html, /Technical details/);
});

test('OperatorApprovalCard renders Technical details toggle and raw operator metadata for admins', () => {
  const run = sampleRun({
    mode: 'operator',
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
      isAdmin
    />
  );

  assert.match(html, /Technical details/);
  assert.match(html, /Approval required/);
  assert.match(html, /shell_exec/);
  assert.match(html, /destructive/);
  assert.match(html, /rm -rf dist &amp;&amp; npm run build/);
  assert.match(html, />Approve</);
  assert.match(html, />Cancel</);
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

test('ChooseProjectModal renders Existing Project, New Project, and No Project options for owners', () => {
  const html = renderToStaticMarkup(
    <ChooseProjectModal
      projects={sampleProjects()}
      selectedProjectId="proj-1"
      workspaceRole="owner"
      onSelectProject={() => {}}
      onStartCreateProject={() => {}}
      onClose={() => {}}
    />
  );

  assert.match(html, /Choose Project/);
  assert.match(html, /Existing Project/);
  assert.match(html, /DESK/);
  assert.match(html, /Desk light/);
  assert.match(html, /Reading app/);
  assert.match(html, /Active/);
  assert.match(html, /Create new project/);
  assert.match(html, /Continue without a project/);
});

test('ChooseProjectModal explains owner\/admin restriction to workspace members', () => {
  const html = renderToStaticMarkup(
    <ChooseProjectModal
      projects={sampleProjects()}
      selectedProjectId={null}
      workspaceRole="member"
      onSelectProject={() => {}}
      onClose={() => {}}
    />
  );

  assert.match(html, /Workspace owners and admins create new projects/);
  assert.doesNotMatch(html, /Create new project/);
  assert.match(html, /Active · Continue without a project/);
});
