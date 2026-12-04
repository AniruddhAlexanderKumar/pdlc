import { sql } from 'kysely';
import type { OrbitUsageStats } from '@sv/shared';
import { config } from '../config.js';
import { db, type Db } from '../db/index.js';
import { HttpError } from '../lib/http.js';

export const GLOBAL_PROVIDER_RPM_BUCKET = 'global:provider_rpm';
const CAPACITY_CALL_AVERAGES = [1, 2, 4, 6, 8] as const;
const DEFAULT_ACQUIRE_MAX_WAIT_MS = 3000;

export function userRpmBucketKey(userId: string): string {
  return `user:${userId}:rpm`;
}

export function computeTokenBucketRefill(
  tokens: number,
  maxTokens: number,
  refillPerSec: number,
  elapsedSec: number
): number {
  const safeMax = Math.max(0, maxTokens);
  const safeTokens = Math.max(0, tokens);
  const safeElapsed = Math.max(0, elapsedSec);
  const safeRate = Math.max(0, refillPerSec);
  return Math.min(safeMax, safeTokens + safeElapsed * safeRate);
}

export function computeRetryAfterMs(currentTokens: number, cost: number, refillPerSec: number): number {
  if (currentTokens >= cost) return 0;
  const deficit = cost - Math.max(0, currentTokens);
  const rate = Math.max(refillPerSec, 0.0001);
  return Math.max(50, Math.ceil((deficit / rate) * 1000));
}

export function computeCapacityEstimates(
  effectiveRpmLimit: number,
  avgCallsList: readonly number[] = CAPACITY_CALL_AVERAGES
): OrbitUsageStats['capacityEstimates'] {
  const safeRpm = Math.max(0, effectiveRpmLimit);
  return avgCallsList.map((avgCallsPerMessage) => {
    const maxMessagesPerMinute = Math.floor(safeRpm / Math.max(1, avgCallsPerMessage));
    // Assuming an actively chatting user averages ~2 messages per minute.
    const estimatedConcurrentUsers = Math.floor(maxMessagesPerMinute / 2);
    return {
      avgCallsPerMessage,
      maxMessagesPerMinute,
      estimatedConcurrentUsers
    };
  });
}

export interface RateBucketConsumeResult {
  allowed: boolean;
  remainingTokens: number;
  retryAfterMs: number;
}

export async function consumeRateBucket(
  bucketKey: string,
  maxTokens: number,
  refillPerSec: number,
  cost = 1,
  executor: Db = db
): Promise<RateBucketConsumeResult> {
  await sql`
    INSERT INTO assistant_rate_buckets (bucket_key, tokens, max_tokens, refill_per_sec, updated_at)
    VALUES (${bucketKey}, ${maxTokens}, ${maxTokens}, ${refillPerSec}, now())
    ON CONFLICT (bucket_key) DO NOTHING
  `.execute(executor);

  const updated = await sql<{ tokens: number }>`
    UPDATE assistant_rate_buckets
    SET tokens = LEAST(${maxTokens}::double precision, tokens + GREATEST(0, EXTRACT(EPOCH FROM (now() - updated_at))) * ${refillPerSec}::double precision) - ${cost}::double precision,
        max_tokens = ${maxTokens}::double precision,
        refill_per_sec = ${refillPerSec}::double precision,
        updated_at = now()
    WHERE bucket_key = ${bucketKey}
      AND LEAST(${maxTokens}::double precision, tokens + GREATEST(0, EXTRACT(EPOCH FROM (now() - updated_at))) * ${refillPerSec}::double precision) >= ${cost}::double precision
    RETURNING tokens
  `.execute(executor);

  if (updated.rows.length > 0) {
    return {
      allowed: true,
      remainingTokens: Math.max(0, Number(updated.rows[0].tokens)),
      retryAfterMs: 0
    };
  }

  const currentRes = await sql<{ current_tokens: number }>`
    SELECT LEAST(
      ${maxTokens}::double precision,
      tokens + GREATEST(0, EXTRACT(EPOCH FROM (now() - updated_at))) * ${refillPerSec}::double precision
    ) AS current_tokens
    FROM assistant_rate_buckets
    WHERE bucket_key = ${bucketKey}
  `.execute(executor);

  const currentTokens = Math.max(0, Number(currentRes.rows[0]?.current_tokens ?? 0));
  return {
    allowed: false,
    remainingTokens: currentTokens,
    retryAfterMs: computeRetryAfterMs(currentTokens, cost, refillPerSec)
  };
}

export async function refundRateBucket(
  bucketKey: string,
  maxTokens: number,
  amount = 1,
  executor: Db = db
): Promise<void> {
  await sql`
    UPDATE assistant_rate_buckets
    SET tokens = LEAST(${maxTokens}::double precision, tokens + ${amount}::double precision),
        updated_at = now()
    WHERE bucket_key = ${bucketKey}
  `.execute(executor);
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Assistant run aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Assistant run aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface AcquireSlotDeps {
  consumeBucket?: typeof consumeRateBucket;
  refundBucket?: typeof refundRateBucket;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  globalRpmLimit?: number;
  userRpmLimit?: number;
  now?: () => number;
  random?: () => number;
}

export async function acquireProviderRequestSlot(
  input: {
    userId: string;
    signal?: AbortSignal;
    maxWaitMs?: number;
  },
  deps?: AcquireSlotDeps
): Promise<{ userRemaining: number; globalRemaining: number }> {
  const consumeBucket = deps?.consumeBucket ?? consumeRateBucket;
  const refundBucket = deps?.refundBucket ?? refundRateBucket;
  const sleep = deps?.sleep ?? sleepWithSignal;
  const now = deps?.now ?? Date.now;
  const random = deps?.random ?? Math.random;

  const globalLimit = Math.max(1, deps?.globalRpmLimit ?? config.ASSISTANT_GLOBAL_RPM_LIMIT);
  const userLimit = Math.max(1, deps?.userRpmLimit ?? config.ASSISTANT_USER_RPM_LIMIT);
  const globalRefillPerSec = globalLimit / 60;
  const userRefillPerSec = userLimit / 60;
  const userKey = userRpmBucketKey(input.userId);
  const maxWaitMs = Math.max(0, input.maxWaitMs ?? DEFAULT_ACQUIRE_MAX_WAIT_MS);
  const deadline = now() + maxWaitMs;

  while (true) {
    if (input.signal?.aborted) {
      throw new DOMException('Assistant run aborted', 'AbortError');
    }

    const userRes = await consumeBucket(userKey, userLimit, userRefillPerSec, 1);
    let blockedScope: 'user' | 'global' | null = null;
    let blockedRetryAfterMs = 0;

    if (!userRes.allowed) {
      blockedScope = 'user';
      blockedRetryAfterMs = userRes.retryAfterMs;
    } else {
      const globalRes = await consumeBucket(GLOBAL_PROVIDER_RPM_BUCKET, globalLimit, globalRefillPerSec, 1);
      if (globalRes.allowed) {
        return {
          userRemaining: userRes.remainingTokens,
          globalRemaining: globalRes.remainingTokens
        };
      }
      // Return the user's token when the global pool is saturated so retrying does not double-charge.
      await refundBucket(userKey, userLimit, 1).catch(() => {});
      blockedScope = 'global';
      blockedRetryAfterMs = globalRes.retryAfterMs;
    }

    const remainingBudgetMs = deadline - now();
    const jitterMs = Math.floor(random() * 75);
    const waitMs = Math.min(remainingBudgetMs, Math.max(40, Math.min(800, blockedRetryAfterMs)) + jitterMs);

    if (remainingBudgetMs <= 0 || waitMs <= 0 || blockedRetryAfterMs > maxWaitMs + 500 && remainingBudgetMs < 150) {
      const retryAfterSeconds = Math.max(1, Math.ceil(blockedRetryAfterMs / 1000));
      const msg =
        blockedScope === 'user'
          ? `You are sending messages too quickly (${userLimit} RPM limit). Please wait about ${retryAfterSeconds}s and retry.`
          : `Orbit is currently experiencing high demand (${globalLimit} RPM global pool). Please wait about ${retryAfterSeconds}s and retry.`;
      throw new HttpError(429, msg, 'rate_limit_exceeded', {
        scope: blockedScope,
        retryAfterMs: blockedRetryAfterMs,
        retryAfterSeconds
      });
    }

    await sleep(waitMs, input.signal);
  }
}

export interface ConcurrentRunCounts {
  userActive: number;
  workspaceActive: number;
  globalActive: number;
}

export interface ConcurrentQuotaDeps {
  queryCounts?: (workspaceId: string, userId: string) => Promise<ConcurrentRunCounts>;
  limits?: {
    user?: number;
    workspace?: number;
    global?: number;
  };
}

export async function checkConcurrentRunQuota(
  workspaceId: string,
  userId: string,
  deps?: ConcurrentQuotaDeps
): Promise<ConcurrentRunCounts & { limits: { user: number; workspace: number; global: number } }> {
  const userLimit = deps?.limits?.user ?? config.ASSISTANT_MAX_CONCURRENT_RUNS_USER;
  const workspaceLimit = deps?.limits?.workspace ?? config.ASSISTANT_MAX_CONCURRENT_RUNS_WORKSPACE;
  const globalLimit = deps?.limits?.global ?? config.ASSISTANT_MAX_CONCURRENT_RUNS_GLOBAL;

  const counts = deps?.queryCounts
    ? await deps.queryCounts(workspaceId, userId)
    : await sql<{ user_active: number; workspace_active: number; global_active: number }>`
        SELECT
          count(*) FILTER (WHERE user_id = ${userId}::uuid)::int AS user_active,
          count(*) FILTER (WHERE workspace_id = ${workspaceId}::uuid)::int AS workspace_active,
          count(*)::int AS global_active
        FROM assistant_runs
        WHERE status = 'running'
      `
        .execute(db)
        .then((res) => ({
          userActive: Number(res.rows[0]?.user_active ?? 0),
          workspaceActive: Number(res.rows[0]?.workspace_active ?? 0),
          globalActive: Number(res.rows[0]?.global_active ?? 0)
        }));

  if (counts.userActive >= userLimit) {
    throw new HttpError(
      429,
      `You already have ${counts.userActive} active Orbit runs in progress (limit ${userLimit}). Stop or wait for one to finish before starting another.`,
      'concurrent_run_limit_user',
      { scope: 'user', active: counts.userActive, limit: userLimit }
    );
  }

  if (counts.workspaceActive >= workspaceLimit) {
    throw new HttpError(
      429,
      `This workspace has reached its limit of ${workspaceLimit} concurrent Orbit runs.`,
      'concurrent_run_limit_workspace',
      { scope: 'workspace', active: counts.workspaceActive, limit: workspaceLimit }
    );
  }

  if (counts.globalActive >= globalLimit) {
    throw new HttpError(
      429,
      'Orbit is currently at maximum concurrent run capacity. Please try again in a moment.',
      'concurrent_run_limit_global',
      { scope: 'global', active: counts.globalActive, limit: globalLimit }
    );
  }

  return {
    ...counts,
    limits: {
      user: userLimit,
      workspace: workspaceLimit,
      global: globalLimit
    }
  };
}

export async function getUserRpmState(
  userId: string,
  executor: Db = db
): Promise<{
  rateLimitRpm: number;
  remainingRpm: number;
  activeRuns: number;
  maxConcurrentRuns: number;
}> {
  const rateLimitRpm = config.ASSISTANT_USER_RPM_LIMIT;
  const refillPerSec = rateLimitRpm / 60;
  const userKey = userRpmBucketKey(userId);

  const [bucketRes, activeRes] = await Promise.all([
    sql<{ tokens: number; elapsed_sec: number }>`
      SELECT tokens, GREATEST(0, EXTRACT(EPOCH FROM (now() - updated_at))) AS elapsed_sec
      FROM assistant_rate_buckets
      WHERE bucket_key = ${userKey}
    `.execute(executor),
    sql<{ active_runs: number }>`
      SELECT count(*)::int AS active_runs
      FROM assistant_runs
      WHERE user_id = ${userId}::uuid AND status = 'running'
    `.execute(executor)
  ]);

  const bucket = bucketRes.rows[0];
  const remainingRpm = bucket
    ? Math.floor(computeTokenBucketRefill(Number(bucket.tokens), rateLimitRpm, refillPerSec, Number(bucket.elapsed_sec)))
    : rateLimitRpm;

  return {
    rateLimitRpm,
    remainingRpm,
    activeRuns: Number(activeRes.rows[0]?.active_runs ?? 0),
    maxConcurrentRuns: config.ASSISTANT_MAX_CONCURRENT_RUNS_USER
  };
}

export async function getOrbitUsageStats(executor: Db = db): Promise<OrbitUsageStats> {
  const effectiveRpmLimit = config.ASSISTANT_GLOBAL_RPM_LIMIT;
  const globalRpmLimit = Math.max(1000, effectiveRpmLimit);
  const refillPerSec = effectiveRpmLimit / 60;

  const [usageSummaryRes, bucketRes, runsSummaryRes, topWorkspacesRes, topUsersRes] = await Promise.all([
    sql<{
      requests_1m: number;
      requests_5m: number;
      requests_1h: number;
      rate_limited_429_1h: number;
      tokens_1h: number;
      tokens_24h: number;
    }>`
      SELECT
        count(*) FILTER (WHERE created_at >= now() - interval '1 minute')::int AS requests_1m,
        count(*) FILTER (WHERE created_at >= now() - interval '5 minutes')::int AS requests_5m,
        count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS requests_1h,
        count(*) FILTER (WHERE http_status = 429 AND created_at >= now() - interval '1 hour')::int AS rate_limited_429_1h,
        COALESCE(SUM(charged_tokens) FILTER (WHERE created_at >= now() - interval '1 hour'), 0)::bigint AS tokens_1h,
        COALESCE(SUM(charged_tokens) FILTER (WHERE created_at >= now() - interval '24 hours'), 0)::bigint AS tokens_24h
      FROM assistant_usage
      WHERE created_at >= now() - interval '24 hours'
    `.execute(executor),

    sql<{ tokens: number; elapsed_sec: number }>`
      SELECT tokens, GREATEST(0, EXTRACT(EPOCH FROM (now() - updated_at))) AS elapsed_sec
      FROM assistant_rate_buckets
      WHERE bucket_key = ${GLOBAL_PROVIDER_RPM_BUCKET}
    `.execute(executor),

    sql<{ active_runs_global: number; avg_calls_per_run: number }>`
      SELECT
        count(*) FILTER (WHERE status = 'running')::int AS active_runs_global,
        COALESCE(
          AVG(model_calls_used) FILTER (WHERE created_at >= now() - interval '24 hours' AND model_calls_used > 0),
          0
        )::double precision AS avg_calls_per_run
      FROM assistant_runs
    `.execute(executor),

    sql<{ workspace_id: string; name: string; requests: number; tokens: number }>`
      SELECT
        au.workspace_id,
        w.name,
        count(*)::int AS requests,
        COALESCE(SUM(au.charged_tokens), 0)::bigint AS tokens
      FROM assistant_usage au
      JOIN workspaces w ON w.id = au.workspace_id
      WHERE au.created_at >= now() - interval '24 hours'
      GROUP BY au.workspace_id, w.name
      ORDER BY requests DESC, tokens DESC
      LIMIT 10
    `.execute(executor),

    sql<{ user_id: string; email: string; name: string; requests: number; tokens: number }>`
      SELECT
        au.user_id,
        u.email,
        u.name,
        count(*)::int AS requests,
        COALESCE(SUM(au.charged_tokens), 0)::bigint AS tokens
      FROM assistant_usage au
      JOIN users u ON u.id = au.user_id
      WHERE au.created_at >= now() - interval '24 hours'
      GROUP BY au.user_id, u.email, u.name
      ORDER BY requests DESC, tokens DESC
      LIMIT 10
    `.execute(executor)
  ]);

  const usage = usageSummaryRes.rows[0];
  const bucket = bucketRes.rows[0];
  const runs = runsSummaryRes.rows[0];

  const globalRpmRemaining = bucket
    ? Math.floor(computeTokenBucketRefill(Number(bucket.tokens), effectiveRpmLimit, refillPerSec, Number(bucket.elapsed_sec)))
    : effectiveRpmLimit;

  const requestsLast1m = Number(usage?.requests_1m ?? 0);

  return {
    globalRpmLimit,
    effectiveRpmLimit,
    globalRpmUsed1m: requestsLast1m,
    globalRpmRemaining,
    userRpmLimit: config.ASSISTANT_USER_RPM_LIMIT,
    activeRunsGlobal: Number(runs?.active_runs_global ?? 0),
    maxConcurrentRunsGlobal: config.ASSISTANT_MAX_CONCURRENT_RUNS_GLOBAL,
    requestsLast1m,
    requestsLast5m: Number(usage?.requests_5m ?? 0),
    requestsLast1h: Number(usage?.requests_1h ?? 0),
    rateLimited429Last1h: Number(usage?.rate_limited_429_1h ?? 0),
    tokensLast1h: Number(usage?.tokens_1h ?? 0),
    tokensLast24h: Number(usage?.tokens_24h ?? 0),
    avgModelCallsPerRun: Math.round(Number(runs?.avg_calls_per_run ?? 0) * 100) / 100,
    topWorkspaces: topWorkspacesRes.rows.map((row) => ({
      workspaceId: row.workspace_id,
      name: row.name,
      requests: Number(row.requests),
      tokens: Number(row.tokens)
    })),
    topUsers: topUsersRes.rows.map((row) => ({
      userId: row.user_id,
      email: row.email,
      name: row.name,
      requests: Number(row.requests),
      tokens: Number(row.tokens)
    })),
    capacityEstimates: computeCapacityEstimates(effectiveRpmLimit)
  };
}
