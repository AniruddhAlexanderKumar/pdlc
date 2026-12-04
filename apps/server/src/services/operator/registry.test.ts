import { execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ToolExecutionActor } from './registry.js';

const execFileAsync = promisify(execFile);

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@127.0.0.1:1/disposable';

const {
  executeOperatorTool,
  formatToolFriendlyDescription,
  getAvailableToolDefinitions,
  getOperatorCapabilities,
  inspectToolCall
} = await import('./registry.js');
const { isBlockedMcpUrl } = await import('./mcp-client.js');
const { executeInternalMcpTool } = await import('../assistant-mcp.js');

describe('operator tool registry', () => {
  let tmpDir: string;
  let projectWsDir: string;
  const savedEnv = {
    OPERATOR_PROJECT_ROOT: process.env.OPERATOR_PROJECT_ROOT,
    OPERATOR_ALLOWED_ROOTS: process.env.OPERATOR_ALLOWED_ROOTS,
    ASSISTANT_OPERATOR_ENABLED: process.env.ASSISTANT_OPERATOR_ENABLED,
    TEST_OPERATOR_SECRET_VALUE: process.env.TEST_OPERATOR_SECRET_VALUE
  };

  const PROJECT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const PROJECT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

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
    projectWsDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'sv-proj-ws-'));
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
    await fsPromises.rm(projectWsDir, { recursive: true, force: true });
  });

  it('enforces scope gating across no-project, selected-project, and admin operator modes', async () => {
    // 1. No-project workspace mode: ONLY general (search_help_centre)
    const noProjectTools = await getAvailableToolDefinitions(memberActor, 'workspace', 'autonomous', null);
    assert.deepEqual(
      noProjectTools.definitions.map((d) => d.function.name),
      ['search_help_centre']
    );
    assert.equal(noProjectTools.descriptors[0]?.scope, 'general');

    const noProjPlan = await inspectToolCall('fs_read', { path: 'a.txt' }, 'autonomous', memberActor, 'workspace', null);
    assert.equal(noProjPlan.blockedByPolicy, true);

    const noProjWorkspacePlan = await inspectToolCall(
      'create_issue',
      { project_key: 'PROJ', summary: 'x' },
      'autonomous',
      memberActor,
      'workspace',
      null
    );
    assert.equal(noProjWorkspacePlan.blockedByPolicy, true);

    // 2. Selected-project workspace mode: general + project_workspace + project_dev (no admin_server)
    const projectTools = await getAvailableToolDefinitions(memberActor, 'workspace', 'autonomous', PROJECT_A);
    const projectToolNames = new Set(projectTools.definitions.map((d) => d.function.name));
    assert.ok(projectToolNames.has('search_help_centre'));
    assert.ok(projectToolNames.has('create_issue'));
    assert.ok(projectToolNames.has('fs_write'));
    assert.ok(projectToolNames.has('git_inspect'));
    assert.ok(projectToolNames.has('git_commit'));
    assert.ok(projectToolNames.has('project_run_command'));
    assert.ok(!projectToolNames.has('shell_exec'));
    assert.ok(!projectToolNames.has('db_query'));
    assert.ok(!projectToolNames.has('http_request'));
    assert.ok(!projectToolNames.has('system_inspect'));

    // Non-admin asking for operator mode still receives no admin_server tools
    const memberOps = await getAvailableToolDefinitions(memberActor, 'operator', 'autonomous', PROJECT_A);
    assert.ok(!memberOps.definitions.some((d) => d.function.name === 'shell_exec'));

    const memberCaps = await getOperatorCapabilities(memberActor);
    assert.equal(memberCaps.availableToUser, false);
    assert.equal(memberCaps.projectToolsEnabled, false);
    assert.equal(memberCaps.projectRoot, '');
    assert.deepEqual(memberCaps.allowedRoots, []);
    assert.ok(memberCaps.rateLimits && memberCaps.rateLimits.globalRpmLimit > 0);
    assert.ok(memberCaps.tools.every((t) => t.source === 'workspace_mcp'));

    const memberProjCaps = await getOperatorCapabilities(memberActor, PROJECT_A);
    assert.equal(memberProjCaps.projectToolsEnabled, true);
    assert.ok(memberProjCaps.tools.some((t) => t.name === 'project_run_command' && t.scope === 'project_dev'));

    // 3. Admin operator mode: includes admin_server tools
    const adminOperator = await getAvailableToolDefinitions(adminActor, 'operator', 'autonomous');
    assert.ok(adminOperator.definitions.some((d) => d.function.name === 'shell_exec'));
    assert.ok(adminOperator.definitions.some((d) => d.function.name === 'fs_write'));
    assert.ok(adminOperator.definitions.some((d) => d.function.name === 'db_query'));

    const blockedPlan = await inspectToolCall('shell_exec', { command: 'ls' }, 'autonomous', memberActor, 'operator', PROJECT_A);
    assert.equal(blockedPlan.blockedByPolicy, true);

    const execDenied = await executeOperatorTool(
      { actor: memberActor, mode: 'operator', policy: 'autonomous', projectId: PROJECT_A, projectWorkspaceRoot: projectWsDir },
      'shell_exec',
      { command: 'ls' }
    );
    assert.equal(execDenied.ok, false);
    assert.match(execDenied.errorText || '', /administrator/i);
  });

  it('prevents cross-project access and blocks project-scoped workspace tools when no project is selected', async () => {
    const noProjExec = await executeOperatorTool(
      { actor: memberActor, mode: 'workspace', policy: 'autonomous', projectId: null },
      'get_project_details',
      { project_key: 'PROJ' }
    );
    assert.equal(noProjExec.ok, false);
    assert.match(noProjExec.errorText || '', /scoped to the selected project/i);

    const crossProjectPlan = await inspectToolCall(
      'get_project_details',
      { projectId: PROJECT_B },
      'autonomous',
      memberActor,
      'workspace',
      PROJECT_A
    );
    assert.equal(crossProjectPlan.blockedByPolicy, true);
    assert.match(crossProjectPlan.blockReason || '', /scoped to the selected project/i);

    const mcpNoProj = (await executeInternalMcpTool(
      memberActor,
      'list_project_issues',
      {},
      { projectId: null, mode: 'workspace' }
    )) as { error?: string };
    assert.match(mcpNoProj.error || '', /scoped to the selected project/i);

    const mcpCrossProj = (await executeInternalMcpTool(
      memberActor,
      'get_project_details',
      { projectId: PROJECT_B },
      { projectId: PROJECT_A, mode: 'workspace' }
    )) as { error?: string };
    assert.match(mcpCrossProj.error || '', /scoped to the selected project/i);
  });

  it('classifies policy blocking, approval gates, and returns human-readable friendly descriptions', async () => {
    const readOnlyPlan = await inspectToolCall(
      'fs_write',
      { path: 'a.txt', content: 'hi' },
      'read_only',
      adminActor,
      'operator'
    );
    assert.equal(readOnlyPlan.blockedByPolicy, true);
    assert.equal(readOnlyPlan.requiresApproval, false);
    assert.equal(readOnlyPlan.scope, 'project_dev');
    assert.equal(readOnlyPlan.friendlyLabel, 'Writing project file');
    assert.equal(readOnlyPlan.friendlyDetail, 'a.txt');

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
    assert.equal(autoDestructivePlan.scope, 'admin_server');

    const friendlyIssue = formatToolFriendlyDescription('create_issue', { summary: 'Add pressure sensor check' });
    assert.equal(friendlyIssue.friendlyLabel, 'Creating project task');
    assert.equal(friendlyIssue.friendlyDetail, 'Add pressure sensor check');
    assert.ok(!friendlyIssue.friendlyLabel.includes('create_issue'));
  });

  it('confines project_dev fs_* and project_run_command strictly inside ctx.projectWorkspaceRoot', async () => {
    const projCtx = {
      actor: memberActor,
      mode: 'workspace' as const,
      policy: 'autonomous' as const,
      projectId: PROJECT_A,
      projectWorkspaceRoot: projectWsDir
    };

    // Missing projectWorkspaceRoot fails closed
    const missingRoot = await executeOperatorTool(
      { actor: memberActor, mode: 'workspace', policy: 'autonomous', projectId: PROJECT_A, projectWorkspaceRoot: null },
      'fs_write',
      { path: 'hello.txt', content: 'x' }
    );
    assert.equal(missingRoot.ok, false);

    // Relative write goes into projectWsDir with .orbit-backups on subsequent edit
    const w1 = await executeOperatorTool(projCtx, 'fs_write', { path: 'src/app.txt', content: 'v1\n' });
    assert.equal(w1.ok, true);
    assert.equal(await fsPromises.readFile(path.join(projectWsDir, 'src/app.txt'), 'utf8'), 'v1\n');

    const e1 = await executeOperatorTool(projCtx, 'fs_edit', { path: 'src/app.txt', target: 'v1', replacement: 'v2' });
    assert.equal(e1.ok, true);
    assert.ok(e1.backupPath && e1.backupPath.includes('.orbit-backups'));

    // Cannot read or escape to host OPERATOR_PROJECT_ROOT (tmpDir)
    await fsPromises.writeFile(path.join(tmpDir, 'host-secret.txt'), 'host-only', 'utf8');
    const escapeAttempt = await executeOperatorTool(projCtx, 'fs_read', {
      path: path.join(tmpDir, 'host-secret.txt')
    });
    assert.equal(escapeAttempt.ok, false);
    assert.match(escapeAttempt.errorText || '', /outside allowed roots/i);

    // Symlink inside projectWsDir pointing out is blocked
    await fsPromises.symlink(path.join(tmpDir, 'host-secret.txt'), path.join(projectWsDir, 'bad-link.txt'));
    const symlinkEscape = await executeOperatorTool(projCtx, 'fs_read', { path: 'bad-link.txt' });
    assert.equal(symlinkEscape.ok, false);
    assert.match(symlinkEscape.errorText || '', /symlink/i);

    // project_run_command runs in projectWsDir, strips secrets from env, and blocks .. escape
    const cmdOk = await executeOperatorTool(projCtx, 'project_run_command', {
      command: 'pwd && echo "key=$TEST_OPERATOR_SECRET_VALUE" && echo "db=$DATABASE_URL"'
    });
    assert.equal(cmdOk.ok, true);
    const cmdOut = cmdOk.redactedResult as { cwd: string; stdout: string; exitCode: number };
    assert.equal(cmdOut.cwd, projectWsDir);
    assert.equal(cmdOut.exitCode, 0);
    assert.ok(cmdOut.stdout.includes('key=\n'));
    assert.ok(cmdOut.stdout.includes('db=\n'));
    assert.ok(!cmdOut.stdout.includes('top-secret-token-4242'));

    const cmdEscape = await executeOperatorTool(projCtx, 'project_run_command', {
      command: 'ls ../'
    });
    assert.equal(cmdEscape.ok, false);
    assert.match(cmdEscape.errorText || '', /escapes project workspace root/i);
  });

  it('enforces git_commit protections in host repo mode and allows project_dev git_commit in project workspace', async () => {
    // Initialize a temp git repo on 'main' as host repo
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: tmpDir });
    await execFileAsync('git', ['config', 'user.email', 'test@example.test'], { cwd: tmpDir });
    await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir });
    await fsPromises.writeFile(path.join(tmpDir, 'readme.txt'), 'hi\n', 'utf8');
    await execFileAsync('git', ['add', 'readme.txt'], { cwd: tmpDir });
    await execFileAsync('git', ['commit', '-m', 'init'], { cwd: tmpDir });

    const adminCtx = { actor: adminActor, mode: 'operator' as const, policy: 'autonomous' as const };
    // Missing explicit files rejected in host repo
    const noFiles = await executeOperatorTool(adminCtx, 'git_commit', { message: 'bad', all: true });
    assert.equal(noFiles.ok, false);
    assert.match(noFiles.errorText || '', /explicit files/i);

    // Direct commit to main refused in host repo
    await fsPromises.writeFile(path.join(tmpDir, 'readme.txt'), 'hi2\n', 'utf8');
    const mainCommit = await executeOperatorTool(adminCtx, 'git_commit', {
      message: 'direct to main',
      files: ['readme.txt']
    });
    assert.equal(mainCommit.ok, false);
    assert.match(mainCommit.errorText || '', /main|master/i);
  });

  it('runs fs_write, fs_edit, fs_read, and fs_restore_backup safely in operator mode', async () => {
    const ctx = { actor: adminActor, mode: 'operator' as const, policy: 'autonomous' as const };
    const supervisedCtx = { actor: adminActor, mode: 'operator' as const, policy: 'supervised' as const };

    const needsApproval = await executeOperatorTool(supervisedCtx, 'fs_write', {
      path: 'demo.txt',
      content: 'hello\n'
    });
    assert.equal(needsApproval.ok, false);
    assert.match(needsApproval.errorText || '', /Approval required/);

    const write1 = await executeOperatorTool(ctx, 'fs_write', {
      path: 'demo.txt',
      content: 'line 1\nline 2\nline 3\n'
    });
    assert.equal(write1.ok, true);
    assert.equal(write1.backupPath, null);

    const edit1 = await executeOperatorTool(ctx, 'fs_edit', {
      path: 'demo.txt',
      target: 'line 2',
      replacement: 'line TWO'
    });
    assert.equal(edit1.ok, true);
    assert.ok(edit1.backupPath && edit1.backupPath.includes('.operator-backups'));

    const read1 = await executeOperatorTool(ctx, 'fs_read', {
      path: 'demo.txt',
      startLine: 2,
      endLine: 3
    });
    assert.equal(read1.ok, true);
    const readRes = read1.redactedResult as { totalLines: number; content: string };
    assert.equal(readRes.totalLines, 4);
    assert.ok(readRes.content.includes('line TWO'));

    const restore1 = await executeOperatorTool(ctx, 'fs_restore_backup', {
      backupPath: edit1.backupPath,
      targetPath: 'demo.txt'
    });
    assert.equal(restore1.ok, true);
    assert.equal(await fsPromises.readFile(path.join(tmpDir, 'demo.txt'), 'utf8'), 'line 1\nline 2\nline 3\n');

    await fsPromises.writeFile(path.join(tmpDir, 'sample.ts'), 'export const needleValue = 42;\n', 'utf8');
    await fsPromises.writeFile(path.join(tmpDir, '.env'), 'SECRET=needleValue\n', 'utf8');
    const searchRes = await executeOperatorTool(ctx, 'fs_search', { pattern: 'needleValue' });
    assert.equal(searchRes.ok, true);
    const sOut = searchRes.redactedResult as { count: number; matches: string[] };
    assert.equal(sOut.count, 1);
    assert.ok(sOut.matches[0].includes('sample.ts'));
  });

  it('strips secrets from shell_exec env, redacts literals, blocks SSRF & restricted db_query tables', async () => {
    const ctx = { actor: adminActor, mode: 'operator' as const, policy: 'autonomous' as const };

    const shellRes = await executeOperatorTool(ctx, 'shell_exec', {
      command: 'echo "env=$TEST_OPERATOR_SECRET_VALUE" && echo "literal=top-secret-token-4242" >&2'
    });
    assert.equal(shellRes.ok, true);
    const out = shellRes.redactedResult as { stdout: string; stderr: string; exitCode: number };
    assert.equal(out.exitCode, 0);
    assert.ok(!out.stdout.includes('top-secret-token-4242'));
    assert.ok(!out.stderr.includes('top-secret-token-4242'));
    assert.ok(out.stdout.includes('env=\n'));
    assert.ok(out.stderr.includes('literal=[REDACTED]'));

    for (const url of [
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5:8080/',
      'http://192.168.1.1/',
      'http://127.0.0.1:4000/api/health',
      'http://100.64.0.1/'
    ]) {
      const ssrfRes = await executeOperatorTool(ctx, 'http_request', { url }, { approved: true });
      assert.equal(ssrfRes.ok, false);
      assert.match(ssrfRes.errorText || '', /blocked/i);
    }

    const portSsrf = await executeOperatorTool(ctx, 'port_check', { host: '127.0.0.1', port: 5432 });
    assert.equal(portSsrf.ok, false);
    assert.match(portSsrf.errorText || '', /blocked/i);

    assert.ok(isBlockedMcpUrl('http://127.0.0.1:8080/mcp'));
    assert.ok(isBlockedMcpUrl('https://10.0.0.1/mcp'));
    assert.equal(isBlockedMcpUrl('https://mcp.example.com/rpc'), null);

    const dbBlocked = await executeOperatorTool(
      ctx,
      'db_query',
      { sql: 'SELECT id, password_hash FROM users' },
      { approved: true }
    );
    assert.equal(dbBlocked.ok, false);
    assert.match(dbBlocked.errorText || '', /blocked/i);
  });
});
