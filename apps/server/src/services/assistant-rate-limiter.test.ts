import assert from 'node:assert/strict';
import test, { describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@127.0.0.1:1/disposable';
process.env.AI_BASE_URL = process.env.AI_BASE_URL || 'http://127.0.0.1:1/v1';

const {
  GLOBAL_PROVIDER_RPM_BUCKET,
  acquireProviderRequestSlot,
  checkConcurrentRunQuota,
  computeCapacityEstimates,
  computeRetryAfterMs,
  computeTokenBucketRefill,
  consumeRateBucket,
  getOrbitUsageStats,
  userRpmBucketKey
} = await import('./assistant-rate-limiter.js');
const {
  computeBackoffDelayMs,
  executeAssistantModelTurn,
  extractUsageTokens,
  parseRetryAfterMs
} = await import('./assistant-ai.js');
const { db } = await import('../db/index.js');
const { HttpError } = await import('../lib/http.js');

describe('assistant-rate-limiter', () => {
  it('computes token bucket refill and retry-after math accurately', () => {
    assert.equal(computeTokenBucketRefill(10, 30, 0.5, 10), 15);
    assert.equal(computeTokenBucketRefill(28, 30, 0.5, 20), 30);
    assert.equal(computeTokenBucketRefill(5, 30, 0.5, -5), 5);

    assert.equal(computeRetryAfterMs(1, 1, 15), 0);
    assert.equal(computeRetryAfterMs(0, 1, 15), 67);
    assert.equal(computeRetryAfterMs(0.2, 1, 0.5), 1600);
    assert.equal(computeRetryAfterMs(0.99, 1, 15), 50);
  });

  it('computes capacity estimates across avgCallsPerMessage = 1, 2, 4, 6, 8', () => {
    const estimates = computeCapacityEstimates(900);
    assert.deepEqual(estimates, [
      { avgCallsPerMessage: 1, maxMessagesPerMinute: 900, estimatedConcurrentUsers: 450 },
      { avgCallsPerMessage: 2, maxMessagesPerMinute: 450, estimatedConcurrentUsers: 225 },
      { avgCallsPerMessage: 4, maxMessagesPerMinute: 225, estimatedConcurrentUsers: 112 },
      { avgCallsPerMessage: 6, maxMessagesPerMinute: 150, estimatedConcurrentUsers: 75 },
      { avgCallsPerMessage: 8, maxMessagesPerMinute: 112, estimatedConcurrentUsers: 56 }
    ]);
  });

  it('consumes Postgres rate bucket atomically and calculates retryAfterMs on empty bucket', async () => {
    const realExecutor = db.getExecutor();
    let updateAllowed = true;
    const fakeExecutor = {
      compileQuery: (node: any, queryId: any) => realExecutor.compileQuery(node, queryId),
      transformQuery: (node: any, queryId: any) => realExecutor.transformQuery(node, queryId),
      withPlugin: () => fakeExecutor,
      withPlugins: () => fakeExecutor,
      withoutPlugins: () => fakeExecutor,
      executeQuery: async (compiled: { sql: string }) => {
        if (compiled.sql.includes('INSERT INTO assistant_rate_buckets')) {
          return { rows: [] };
        }
        if (compiled.sql.includes('UPDATE assistant_rate_buckets')) {
          return updateAllowed ? { rows: [{ tokens: 899 }] } : { rows: [] };
        }
        if (compiled.sql.includes('SELECT LEAST')) {
          return { rows: [{ current_tokens: 0.25 }] };
        }
        return { rows: [] };
      }
    };
    const fakeDb = { getExecutor: () => fakeExecutor } as any;

    const ok = await consumeRateBucket(GLOBAL_PROVIDER_RPM_BUCKET, 900, 15, 1, fakeDb);
    assert.deepEqual(ok, { allowed: true, remainingTokens: 899, retryAfterMs: 0 });

    updateAllowed = false;
    const blocked = await consumeRateBucket(GLOBAL_PROVIDER_RPM_BUCKET, 900, 15, 1, fakeDb);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remainingTokens, 0.25);
    assert.equal(blocked.retryAfterMs, 50);
  });

  it('refunds user token when global bucket is saturated, backs off, and succeeds on retry', async () => {
    const refunded: string[] = [];
    const sleeps: number[] = [];
    let globalAttempt = 0;
    let clock = 1000;

    const slot = await acquireProviderRequestSlot(
      { userId: 'u-1', maxWaitMs: 2500 },
      {
        globalRpmLimit: 900,
        userRpmLimit: 30,
        now: () => clock,
        random: () => 0.5,
        sleep: async (ms) => {
          sleeps.push(ms);
          clock += ms;
        },
        refundBucket: async (key) => {
          refunded.push(key);
        },
        consumeBucket: async (key) => {
          if (key === userRpmBucketKey('u-1')) {
            return { allowed: true, remainingTokens: 29, retryAfterMs: 0 };
          }
          globalAttempt++;
          if (globalAttempt === 1) {
            return { allowed: false, remainingTokens: 0, retryAfterMs: 120 };
          }
          return { allowed: true, remainingTokens: 899, retryAfterMs: 0 };
        }
      }
    );

    assert.deepEqual(refunded, [userRpmBucketKey('u-1')]);
    assert.equal(sleeps.length, 1);
    assert.deepEqual(slot, { userRemaining: 29, globalRemaining: 899 });
  });

  it('throws 429 rate_limit_exceeded when bucket stays exhausted past maxWaitMs', async () => {
    let clock = 0;
    await assert.rejects(
      acquireProviderRequestSlot(
        { userId: 'u-2', maxWaitMs: 300 },
        {
          userRpmLimit: 30,
          globalRpmLimit: 900,
          now: () => clock,
          random: () => 0,
          sleep: async (ms) => {
            clock += ms;
          },
          consumeBucket: async () => ({ allowed: false, remainingTokens: 0, retryAfterMs: 2000 })
        }
      ),
      (err: unknown) =>
        err instanceof HttpError &&
        err.status === 429 &&
        err.code === 'rate_limit_exceeded' &&
        (err.details as any)?.scope === 'user' &&
        (err.details as any)?.retryAfterSeconds === 2
    );
  });

  it('enforces distributed per-user, per-workspace, and global concurrent run limits', async () => {
    const ok = await checkConcurrentRunQuota('ws-1', 'u-1', {
      limits: { user: 2, workspace: 5, global: 40 },
      queryCounts: async () => ({ userActive: 1, workspaceActive: 3, globalActive: 10 })
    });
    assert.equal(ok.userActive, 1);

    await assert.rejects(
      checkConcurrentRunQuota('ws-1', 'u-1', {
        limits: { user: 2, workspace: 5, global: 40 },
        queryCounts: async () => ({ userActive: 2, workspaceActive: 2, globalActive: 2 })
      }),
      (err: unknown) => err instanceof HttpError && err.status === 429 && err.code === 'concurrent_run_limit_user'
    );

    await assert.rejects(
      checkConcurrentRunQuota('ws-1', 'u-1', {
        limits: { user: 2, workspace: 5, global: 40 },
        queryCounts: async () => ({ userActive: 1, workspaceActive: 5, globalActive: 5 })
      }),
      (err: unknown) => err instanceof HttpError && err.status === 429 && err.code === 'concurrent_run_limit_workspace'
    );

    await assert.rejects(
      checkConcurrentRunQuota('ws-1', 'u-1', {
        limits: { user: 2, workspace: 5, global: 40 },
        queryCounts: async () => ({ userActive: 0, workspaceActive: 1, globalActive: 40 })
      }),
      (err: unknown) => err instanceof HttpError && err.status === 429 && err.code === 'concurrent_run_limit_global'
    );
  });

  it('aggregates live OrbitUsageStats including 429 count and capacity estimates', async () => {
    const realExecutor = db.getExecutor();
    const fakeExecutor = {
      compileQuery: (node: any, queryId: any) => realExecutor.compileQuery(node, queryId),
      transformQuery: (node: any, queryId: any) => realExecutor.transformQuery(node, queryId),
      withPlugin: () => fakeExecutor,
      withPlugins: () => fakeExecutor,
      withoutPlugins: () => fakeExecutor,
      executeQuery: async (compiled: { sql: string }) => {
        if (compiled.sql.includes('rate_limited_429_1h')) {
          return {
            rows: [
              {
                requests_1m: 12,
                requests_5m: 44,
                requests_1h: 210,
                rate_limited_429_1h: 3,
                tokens_1h: 18500,
                tokens_24h: 92000
              }
            ]
          };
        }
        if (compiled.sql.includes('FROM assistant_rate_buckets')) {
          return { rows: [{ tokens: 880, elapsed_sec: 1 }] };
        }
        if (compiled.sql.includes('active_runs_global')) {
          return { rows: [{ active_runs_global: 4, avg_calls_per_run: 3.25 }] };
        }
        if (compiled.sql.includes('JOIN workspaces')) {
          return { rows: [{ workspace_id: 'ws-1', name: 'Aero Lab', requests: 50, tokens: 24000 }] };
        }
        if (compiled.sql.includes('JOIN users')) {
          return {
            rows: [{ user_id: 'u-1', email: 'lead@aero.test', name: 'Lead Engineer', requests: 30, tokens: 15000 }]
          };
        }
        return { rows: [] };
      }
    };

    const stats = await getOrbitUsageStats({ getExecutor: () => fakeExecutor } as any);
    assert.equal(stats.effectiveRpmLimit, 900);
    assert.equal(stats.globalRpmLimit, 1000);
    assert.equal(stats.globalRpmUsed1m, 12);
    assert.equal(stats.globalRpmRemaining, 895);
    assert.equal(stats.activeRunsGlobal, 4);
    assert.equal(stats.rateLimited429Last1h, 3);
    assert.equal(stats.avgModelCallsPerRun, 3.25);
    assert.equal(stats.topWorkspaces[0].name, 'Aero Lab');
    assert.equal(stats.topUsers[0].email, 'lead@aero.test');
    assert.equal(stats.capacityEstimates.length, 5);
  });

  it('handles 429/503 Retry-After backoff and conservative token estimation in executeAssistantModelTurn', async (t) => {
    assert.equal(parseRetryAfterMs('2'), 2000);
    assert.equal(parseRetryAfterMs('120'), 5000);
    assert.equal(computeBackoffDelayMs(0, '1.5', () => 0), 1500);
    assert.equal(computeBackoffDelayMs(1, null, () => 0), 700);

    const estimated = extractUsageTokens(undefined, 400, 120);
    assert.equal(estimated.totalTokens, 130);

    const prevEnabled = process.env.ASSISTANT_AI_ENABLED;
    const prevProviders = process.env.ASSISTANT_PROVIDERS;
    process.env.ASSISTANT_AI_ENABLED = 'true';
    process.env.ASSISTANT_PROVIDERS = JSON.stringify([
      { name: 'fixture', baseUrl: 'http://127.0.0.1:18099/v1', model: 'fixture-model', apiKey: '' }
    ]);

    const realExecutor = db.getExecutor();
    const settledStatuses: Array<{ status: string; charged: number; httpStatus: number | null }> = [];
    t.mock.method(db, 'transaction', () => ({
      execute: async (fn: (trx: any) => Promise<any>) => {
        const fakeExecutor = {
          compileQuery: (node: any, queryId: any) => realExecutor.compileQuery(node, queryId),
          transformQuery: (node: any, queryId: any) => realExecutor.transformQuery(node, queryId),
          withPlugin: () => fakeExecutor,
          withPlugins: () => fakeExecutor,
          withoutPlugins: () => fakeExecutor,
          executeQuery: async (compiled: { sql: string; parameters: readonly unknown[] }) => {
            if (compiled.sql.includes('UPDATE assistant_allowances') && compiled.sql.includes('remaining_tokens >=')) {
              return { rows: [{ remaining_tokens: 99_000 }] };
            }
            if (compiled.sql.includes('INSERT INTO assistant_usage')) {
              return { rows: [{ id: '66666666-6666-4666-8666-666666666666' }] };
            }
            if (compiled.sql.includes('UPDATE assistant_usage')) {
              settledStatuses.push({
                status: String(compiled.parameters[0]),
                charged: Number(compiled.parameters[1]),
                httpStatus: compiled.parameters[2] !== null ? Number(compiled.parameters[2]) : null
              });
              return { rows: [{ id: '66666666-6666-4666-8666-666666666666' }] };
            }
            return { rows: [] };
          }
        };
        return fn({ getExecutor: () => fakeExecutor });
      }
    }));

    let fetchCount = 0;
    const backoffSleeps: number[] = [];
    t.mock.method(globalThis, 'fetch', async () => {
      fetchCount++;
      if (fetchCount === 1) {
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '1' } });
      }
      if (fetchCount === 2) {
        return new Response('unavailable', { status: 503 });
      }
      // 200 OK without usage.total_tokens -> conservative estimation must kick in!
      return Response.json({
        choices: [{ message: { content: 'Recovered after transient errors.', tool_calls: [] } }]
      });
    });

    try {
      const result = await executeAssistantModelTurn(
        { workspaceId: '11111111-1111-4111-8111-111111111111', userId: '22222222-2222-4222-8222-222222222222' },
        null,
        [{ role: 'user', content: 'Hello Orbit' }],
        {
          acquireSlot: async () => ({ userRemaining: 29, globalRemaining: 899 }),
          sleep: async (ms) => {
            backoffSleeps.push(ms);
          }
        }
      );

      assert.equal(fetchCount, 3);
      assert.equal(backoffSleeps.length, 2);
      assert.equal(backoffSleeps[0], 1000);
      assert.equal(result.message.content, 'Recovered after transient errors.');
      assert.ok(result.tokensUsed > 0);
      assert.deepEqual(
        settledStatuses.map((s) => [s.status, s.httpStatus]),
        [
          ['failed', 429],
          ['failed', 503],
          ['success', 200]
        ]
      );
      assert.ok(settledStatuses[2].charged > 0);
    } finally {
      if (prevEnabled === undefined) delete process.env.ASSISTANT_AI_ENABLED;
      else process.env.ASSISTANT_AI_ENABLED = prevEnabled;
      if (prevProviders === undefined) delete process.env.ASSISTANT_PROVIDERS;
      else process.env.ASSISTANT_PROVIDERS = prevProviders;
    }
  });
});
