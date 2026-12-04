import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ToolExecutionActor } from './registry.js';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@127.0.0.1:1/disposable';

const {
  executeOperatorTool,
  getAvailableToolDefinitions,
  getOperatorCapabilities,
  inspectToolCall
} = await import('./registry.js');

describe('operator tool registry', () => {
  let tmpDir: string;
  const savedEnv = {
    OPERATOR_PROJECT_ROOT: process.env.OPERATOR_PROJECT_ROOT,
    OPERATOR_ALLOWED_ROOTS: process.env.OPERATOR_ALLOWED_ROOTS,
    ASSISTANT_OPERATOR_ENABLED: process.env.ASSISTANT_OPERATOR_ENABLED,
    TEST_OPERATOR_SECRET_VALUE: process.env.TEST_OPERATOR_SECRET_VALUE
  };

  const adminActor: ToolExecutionActor = {
    workspaceId: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    role: 'owner',
    workspaceMode: 'solo',
    isAdmin: true
  };

  const memberActor: ToolExecutionActor = {
    workspaceId: '11111111-1111-4111-8111-111111111111',
    userId: '33333333-3333-4333-8333-333333333333',
    role: 'member',
    workspaceMode: 'team',
    isAdmin: false
  };

  beforeEach(async () => {
    tmpDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'sv-op-reg-'));
    process.env.OPERATOR_PROJECT_ROOT = tmpDir;
    process.env.OPERATOR_ALLOWED_ROOTS = tmpDir;
    process.env.ASSISTANT_OPERATOR_ENABLED = 'true';
    process.env.TEST_OPERATOR_SECRET_VALUE = 'top-secret-token-4242';
  });

  afterEach(async () => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await fsPromises.rm(tmpDir, { recursive: true, force: true });
  });

  it('enforces admin-only operator tool visibility and execution', async () => {
    const memberOps = await getAvailableToolDefinitions(memberActor, 'operator', 'autonomous');
    assert.ok(memberOps.definitions.some((d) => d.function.name === 'list_workspace_projects'));
    assert.ok(memberOps.definitions.some((d) => d.function.name === 'list_journey_records'));
    assert.ok(!memberOps.definitions.some((d) => d.function.name === 'shell_exec'));
    assert.ok(!memberOps.definitions.some((d) => d.function.name === 'fs_write'));

    const memberCaps = await getOperatorCapabilities(memberActor);
    assert.equal(memberCaps.availableToUser, false);
    assert.equal(memberCaps.projectRoot, '');
    assert.deepEqual(memberCaps.allowedRoots, []);
    assert.ok(memberCaps.tools.every((t) => t.source === 'workspace_mcp'));

    const adminWorkspace = await getAvailableToolDefinitions(adminActor, 'workspace', 'autonomous');
    assert.ok(!adminWorkspace.definitions.some((d) => d.function.name === 'shell_exec'));

    const adminOperator = await getAvailableToolDefinitions(adminActor, 'operator', 'autonomous');
    assert.ok(adminOperator.definitions.some((d) => d.function.name === 'shell_exec'));
    assert.ok(adminOperator.definitions.some((d) => d.function.name === 'fs_write'));
    assert.ok(adminOperator.definitions.some((d) => d.function.name === 'db_query'));

    const blockedPlan = await inspectToolCall('shell_exec', { command: 'ls' }, 'autonomous', memberActor, 'operator');
    assert.equal(blockedPlan.blockedByPolicy, true);

    const execDenied = await executeOperatorTool(
      { actor: memberActor, mode: 'operator', policy: 'autonomous' },
      'shell_exec',
      { command: 'ls' }
    );
    assert.equal(execDenied.ok, false);
    assert.match(execDenied.errorText || '', /administrator/i);
  });

  it('classifies policy blocking and approval gates across autonomous, supervised, and read_only', async () => {
    const readOnlyPlan = await inspectToolCall(
      'fs_write',
      { path: 'a.txt', content: 'hi' },
      'read_only',
      adminActor,
      'operator'
    );
    assert.equal(readOnlyPlan.blockedByPolicy, true);
    assert.equal(readOnlyPlan.requiresApproval, false);

    const supervisedWritePlan = await inspectToolCall(
      'fs_write',
      { path: 'a.txt', content: 'hi' },
      'supervised',
      adminActor,
      'operator'
    );
    assert.equal(supervisedWritePlan.blockedByPolicy, false);
    assert.equal(supervisedWritePlan.requiresApproval, true);

    const autoWritePlan = await inspectToolCall(
      'fs_write',
      { path: 'a.txt', content: 'hi' },
      'autonomous',
      adminActor,
      'operator'
    );
    assert.equal(autoWritePlan.blockedByPolicy, false);
    assert.equal(autoWritePlan.requiresApproval, false);

    const autoDestructivePlan = await inspectToolCall(
      'shell_exec',
      { command: 'rm -rf ./tmp' },
      'autonomous',
      adminActor,
      'operator'
    );
    assert.equal(autoDestructivePlan.blockedByPolicy, false);
    assert.equal(autoDestructivePlan.riskLevel, 'destructive_or_external');
    assert.equal(autoDestructivePlan.requiresApproval, true);
  });

  it('runs fs_write, fs_edit, fs_read, and fs_restore_backup safely in a temp dir', async () => {
    const ctx = { actor: adminActor, mode: 'operator' as const, policy: 'autonomous' as const };
    const supervisedCtx = { actor: adminActor, mode: 'operator' as const, policy: 'supervised' as const };

    // Supervised mode refuses unapproved write
    const needsApproval = await executeOperatorTool(supervisedCtx, 'fs_write', {
      path: 'demo.txt',
      content: 'hello\n'
    });
    assert.equal(needsApproval.ok, false);
    assert.match(needsApproval.errorText || '', /Approval required/);

    // Initial write (no prior file => backupPath null)
    const write1 = await executeOperatorTool(ctx, 'fs_write', {
      path: 'demo.txt',
      content: 'line 1\nline 2\nline 3\n'
    });
    assert.equal(write1.ok, true);
    assert.equal(write1.backupPath, null);

    // Edit creates automatic backup
    const edit1 = await executeOperatorTool(ctx, 'fs_edit', {
      path: 'demo.txt',
      target: 'line 2',
      replacement: 'line TWO'
    });
    assert.equal(edit1.ok, true);
    assert.ok(edit1.backupPath && edit1.backupPath.includes('.operator-backups'));

    // Read line range
    const read1 = await executeOperatorTool(ctx, 'fs_read', {
      path: 'demo.txt',
      startLine: 2,
      endLine: 3
    });
    assert.equal(read1.ok, true);
    const readRes = read1.redactedResult as { totalLines: number; content: string };
    assert.equal(readRes.totalLines, 4);
    assert.ok(readRes.content.includes('line TWO'));

    // Restore from backup
    const restore1 = await executeOperatorTool(ctx, 'fs_restore_backup', {
      backupPath: edit1.backupPath,
      targetPath: 'demo.txt'
    });
    assert.equal(restore1.ok, true);
    assert.equal(await fsPromises.readFile(path.join(tmpDir, 'demo.txt'), 'utf8'), 'line 1\nline 2\nline 3\n');

    // fs_search matches normal files (and does not fail due to .env.example glob)
    await fsPromises.writeFile(path.join(tmpDir, 'sample.ts'), 'export const needleValue = 42;\n', 'utf8');
    await fsPromises.writeFile(path.join(tmpDir, '.env'), 'SECRET=needleValue\n', 'utf8');
    const searchRes = await executeOperatorTool(ctx, 'fs_search', { pattern: 'needleValue' });
    assert.equal(searchRes.ok, true);
    const sOut = searchRes.redactedResult as { count: number; matches: string[] };
    assert.equal(sOut.count, 1);
    assert.ok(sOut.matches[0].includes('sample.ts'));
  });

  it('executes shell_exec with secret redaction and blocks metadata IPs in http_request', async () => {
    const ctx = { actor: adminActor, mode: 'operator' as const, policy: 'autonomous' as const };

    const shellRes = await executeOperatorTool(ctx, 'shell_exec', {
      command: 'echo "secret=$TEST_OPERATOR_SECRET_VALUE" && echo "err=$TEST_OPERATOR_SECRET_VALUE" >&2'
    });
    assert.equal(shellRes.ok, true);
    const out = shellRes.redactedResult as { stdout: string; stderr: string; exitCode: number };
    assert.equal(out.exitCode, 0);
    assert.ok(!out.stdout.includes('top-secret-token-4242'));
    assert.ok(!out.stderr.includes('top-secret-token-4242'));
    assert.ok(out.stdout.includes('[REDACTED]'));
    assert.ok(out.stderr.includes('[REDACTED]'));

    const ssrfRes = await executeOperatorTool(
      ctx,
      'http_request',
      { url: 'http://169.254.169.254/latest/meta-data/' },
      { approved: true }
    );
    assert.equal(ssrfRes.ok, false);
    assert.match(ssrfRes.errorText || '', /blocked/i);
  });
});
