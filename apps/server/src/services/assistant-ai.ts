import { sql } from 'kysely';
import type { AssistantMode, OperatorPolicy, WorkspaceMode } from '@sv/shared';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from '../lib/http.js';
import { logger } from '../lib/logger.js';
import type { AiChatMessage } from './ai.js';
import { assistantRequestBody, parseAssistantProviders, type AssistantProvider as Provider } from './assistant-providers.js';
import { acquireProviderRequestSlot } from './assistant-rate-limiter.js';
import {
  executeOperatorTool,
  getAvailableToolDefinitions,
  inspectToolCall,
  type OpenAiToolDefinition,
  type ToolExecutionContext
} from './operator/registry.js';

export interface AssistantModelToolCall {
  id: string;
  type: string;
  function: {
    name: string;
    arguments: string;
  };
}

export interface AssistantModelMessage {
  content: string | null;
  reasoning: string | null;
  tool_calls: AssistantModelToolCall[];
}

export interface ExecuteAssistantModelTurnResult {
  message: AssistantModelMessage;
  tokensUsed: number;
  promptTokens?: number | null;
  completionTokens?: number | null;
  providerName: string;
  model: string;
}

export type AssistantActor = {
  workspaceId: string;
  userId: string;
  role?: string;
  workspaceMode?: WorkspaceMode;
  isAdmin?: boolean;
};

const MAX_TRANSIENT_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 5000;
const MAX_EXPONENTIAL_BACKOFF_MS = 4000;

function configuredProviders(): Provider[] {
  try {
    return parseAssistantProviders(process.env, {
      name: 'configured AI',
      baseUrl: config.aiBaseUrl,
      model: config.AI_MODEL,
      apiKey: config.AI_API_KEY
    });
  } catch {
    logger.error('Assistant provider configuration is invalid');
    return [];
  }
}

export function assistantProviderNames() {
  return configuredProviders().map((provider) => provider.name);
}

export function isAssistantAiEnabled(): boolean {
  return configuredProviders().length > 0;
}

export function parseRetryAfterMs(headerValue: string | null, maxMs = MAX_RETRY_AFTER_MS): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.min(maxMs, Math.max(50, Math.round(seconds * 1000)));
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return null;
  const delta = timestamp - Date.now();
  return Math.min(maxMs, Math.max(50, delta));
}

export function computeBackoffDelayMs(
  attempt: number,
  retryAfterHeader: string | null,
  random: () => number = Math.random
): number {
  const retryAfter = parseRetryAfterMs(retryAfterHeader);
  if (retryAfter !== null) {
    return retryAfter;
  }
  const base = 350 * 2 ** Math.max(0, attempt);
  const jitter = Math.floor(random() * 250);
  return Math.min(MAX_EXPONENTIAL_BACKOFF_MS, base + jitter);
}

export function estimateTokensFromBytes(inputBytes: number, outputBytes: number): number {
  const promptEst = Math.max(1, Math.ceil(Math.max(0, inputBytes) / 4));
  const completionEst = Math.max(1, Math.ceil(Math.max(0, outputBytes) / 4));
  return promptEst + completionEst;
}

export function extractUsageTokens(
  usage: { total_tokens?: unknown; prompt_tokens?: unknown; completion_tokens?: unknown } | undefined,
  inputBytes: number,
  outputBytes: number
): { totalTokens: number; promptTokens: number; completionTokens: number } {
  const estPrompt = Math.max(1, Math.ceil(Math.max(0, inputBytes) / 4));
  const estCompletion = Math.max(1, Math.ceil(Math.max(0, outputBytes) / 4));

  const rawPrompt = usage?.prompt_tokens;
  const rawCompletion = usage?.completion_tokens;
  const promptTokens =
    typeof rawPrompt === 'number' && Number.isSafeInteger(rawPrompt) && rawPrompt >= 0 ? rawPrompt : estPrompt;
  const completionTokens =
    typeof rawCompletion === 'number' && Number.isSafeInteger(rawCompletion) && rawCompletion >= 0
      ? rawCompletion
      : estCompletion;

  const rawTotal = usage?.total_tokens;
  if (rawTotal === undefined || rawTotal === null) {
    return {
      totalTokens: Math.max(1, promptTokens + completionTokens),
      promptTokens,
      completionTokens
    };
  }

  const parsedTotal = Number(rawTotal);
  if (!Number.isSafeInteger(parsedTotal) || parsedTotal < 0 || parsedTotal > 1_000_000) {
    throw new Error('Invalid provider usage');
  }

  const totalTokens = parsedTotal > 0 ? parsedTotal : Math.max(1, promptTokens + completionTokens);
  return { totalTokens, promptTokens, completionTokens };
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

/**
 * Lock-free atomic reservation before each attempt.
 * On ambiguous transport errors the reservation is charged, never silently released.
 */
async function reserve(
  workspaceId: string,
  userId: string,
  conversationId: string | null,
  provider: Provider,
  amount: number,
  meta?: { runId?: string | null; stepIndex?: number | null; requestKind?: string; retryCount?: number }
) {
  return db.transaction().execute(async (trx) => {
    const isFree = provider.model.includes(':free');
    const reserveAmt = isFree ? 0 : amount;

    if (reserveAmt > 0) {
      let deducted = await sql<{ remaining_tokens: number }>`
        UPDATE assistant_allowances
        SET remaining_tokens = remaining_tokens - ${reserveAmt}, updated_at = now()
        WHERE workspace_id = ${workspaceId}::uuid AND remaining_tokens >= ${reserveAmt}
        RETURNING remaining_tokens
      `.execute(trx);

      if (deducted.rows.length === 0) {
        const seeded = await sql<{ workspace_id: string }>`
          INSERT INTO assistant_allowances(workspace_id, remaining_tokens)
          VALUES(${workspaceId}::uuid, 10000000)
          ON CONFLICT (workspace_id) DO NOTHING
          RETURNING workspace_id
        `.execute(trx);

        if (seeded.rows.length > 0) {
          deducted = await sql<{ remaining_tokens: number }>`
            UPDATE assistant_allowances
            SET remaining_tokens = remaining_tokens - ${reserveAmt}, updated_at = now()
            WHERE workspace_id = ${workspaceId}::uuid AND remaining_tokens >= ${reserveAmt}
            RETURNING remaining_tokens
          `.execute(trx);
        }
      }

      if (deducted.rows.length === 0) {
        throw new HttpError(
          402,
          'Not enough assistant token credits for this request. Ask a system administrator about your allowance.',
          'assistant_allowance_exhausted'
        );
      }
    }

    const result = await sql<{ id: string }>`
      INSERT INTO assistant_usage(
        workspace_id, user_id, conversation_id, provider, model, reserved_tokens, status,
        run_id, step_index, request_kind, retry_count
      )
      VALUES(
        ${workspaceId}::uuid,
        ${userId}::uuid,
        ${conversationId}::uuid,
        ${provider.name},
        ${provider.model},
        ${reserveAmt},
        'reserved',
        ${meta?.runId ?? null}::uuid,
        ${meta?.stepIndex ?? null},
        ${meta?.requestKind ?? 'chat'},
        ${meta?.retryCount ?? 0}
      )
      RETURNING id
    `.execute(trx);
    return result.rows[0].id;
  });
}

async function settle(
  id: string,
  workspaceId: string,
  reserved: number,
  charged: number,
  status: 'success' | 'failed' | 'uncertain',
  telemetry?: {
    httpStatus?: number | null;
    latencyMs?: number | null;
    promptTokens?: number | null;
    completionTokens?: number | null;
  }
) {
  await db.transaction().execute(async (trx) => {
    const row = await sql<{ id: string }>`
      UPDATE assistant_usage
      SET status = ${status},
          charged_tokens = ${charged},
          http_status = COALESCE(${telemetry?.httpStatus ?? null}, http_status),
          latency_ms = COALESCE(${telemetry?.latencyMs ?? null}, latency_ms),
          prompt_tokens = COALESCE(${telemetry?.promptTokens ?? null}, prompt_tokens),
          completion_tokens = COALESCE(${telemetry?.completionTokens ?? null}, completion_tokens),
          completed_at = now()
      WHERE id = ${id}::uuid AND status = 'reserved'
      RETURNING id
    `.execute(trx);
    if (row.rows.length && reserved > 0) {
      await sql`
        UPDATE assistant_allowances
        SET remaining_tokens = remaining_tokens + ${reserved - charged}, updated_at = now()
        WHERE workspace_id = ${workspaceId}::uuid
      `.execute(trx);
    }
  });
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === 'AbortError';
}

function normalizeToolCalls(raw: unknown): AssistantModelToolCall[] {
  if (!Array.isArray(raw)) return [];
  const normalized: AssistantModelToolCall[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as any;
    const name = typeof item?.function?.name === 'string' ? item.function.name.trim() : '';
    if (!name) continue;
    const argsRaw = item.function?.arguments;
    const argsStr = typeof argsRaw === 'string' ? argsRaw : JSON.stringify(argsRaw ?? {});
    normalized.push({
      id: typeof item.id === 'string' && item.id ? item.id : `call_${Date.now()}_${i}`,
      type: typeof item.type === 'string' && item.type ? item.type : 'function',
      function: { name, arguments: argsStr }
    });
  }
  return normalized;
}

export async function executeAssistantModelTurn(
  actor: AssistantActor,
  conversationId: string | null,
  messages: Array<Record<string, unknown>>,
  options?: {
    tools?: OpenAiToolDefinition[];
    maxOutput?: number;
    deadlineMs?: number;
    signal?: AbortSignal;
    noTools?: boolean;
    runId?: string | null;
    stepIndex?: number | null;
    requestKind?: string;
    useFastModel?: boolean;
    acquireSlot?: typeof acquireProviderRequestSlot;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  }
): Promise<ExecuteAssistantModelTurnResult> {
  if (options?.signal?.aborted) {
    throw new DOMException('Assistant run aborted', 'AbortError');
  }
  const providers = configuredProviders();
  if (!providers.length) {
    throw new HttpError(
      503,
      'AI generation is not configured. Project summaries and Help Centre search remain available.',
      'assistant_ai_unavailable'
    );
  }

  const tools = options?.noTools ? [] : (options?.tools ?? []);
  const maxOutput = options?.maxOutput ?? 4096;
  const deadline = options?.deadlineMs ? Date.now() + options.deadlineMs : null;
  const acquireSlot = options?.acquireSlot ?? acquireProviderRequestSlot;
  const sleep = options?.sleep ?? sleepWithSignal;
  const fastModel = options?.useFastModel !== false && tools.length === 0 ? config.ASSISTANT_FAST_MODEL.trim() : '';

  // Conservative UTF-8 byte budget; charge reported actual tokens and allow a negative balance if a provider exceeds its reservation.
  const budget = Math.min(100_000, Buffer.byteLength(JSON.stringify(messages), 'utf8') * 2 + maxOutput + 512);
  let lastHttpStatus: number | null = null;

  for (const [index, baseProvider] of providers.entries()) {
    const provider: Provider = fastModel ? { ...baseProvider, model: fastModel } : baseProvider;

    for (let retryCount = 0; retryCount <= MAX_TRANSIENT_RETRIES; retryCount++) {
      if (options?.signal?.aborted) {
        throw new DOMException('Assistant run aborted', 'AbortError');
      }

      const defaultTimeout = Math.max(config.AI_TIMEOUT_MS, 30_000);
      const remaining = deadline === null ? defaultTimeout : deadline - Date.now();
      if (remaining <= 0) break;

      await acquireSlot({ userId: actor.userId, signal: options?.signal });

      // Give the first provider room to respond while reserving time for configured fallbacks.
      const timeout = Math.min(
        defaultTimeout,
        deadline === null ? remaining : Math.ceil(remaining / (providers.length - index))
      );

      const usageId = await reserve(actor.workspaceId, actor.userId, conversationId, provider, budget, {
        runId: options?.runId,
        stepIndex: options?.stepIndex,
        requestKind: options?.requestKind ?? 'chat',
        retryCount
      });

      const requestBodyJson = JSON.stringify(assistantRequestBody(provider, messages, maxOutput, tools));
      const inputBytes = Buffer.byteLength(requestBodyJson, 'utf8');
      const startedAt = Date.now();
      let response: Response;
      const timeoutSignal = AbortSignal.timeout(timeout);
      const combinedSignal = options?.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal;

      try {
        response = await fetch(`${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {})
          },
          body: requestBodyJson,
          signal: combinedSignal
        });
      } catch (error) {
        const latencyMs = Date.now() - startedAt;
        await settle(usageId, actor.workspaceId, budget, budget, 'uncertain', { latencyMs });
        if (isAbortError(error, options?.signal)) {
          throw error;
        }
        logger.warn(
          { provider: provider.name, attempt: index + 1, retryCount },
          'Assistant provider transport failed; reserved credits retained for reconciliation'
        );
        break;
      }

      const latencyMs = Date.now() - startedAt;
      lastHttpStatus = response.status;

      if (!response.ok) {
        const isTransient = response.status === 429 || response.status === 503;
        if (isTransient && retryCount < MAX_TRANSIENT_RETRIES) {
          await settle(usageId, actor.workspaceId, budget, 0, 'failed', {
            httpStatus: response.status,
            latencyMs
          });
          const backoffMs = computeBackoffDelayMs(retryCount, response.headers.get('retry-after'));
          const remAfter = deadline === null ? backoffMs + 100 : deadline - Date.now();
          if (remAfter > backoffMs + 50) {
            logger.warn(
              { provider: provider.name, status: response.status, retryCount: retryCount + 1, backoffMs },
              'Assistant provider returned transient error; backing off before retry'
            );
            await sleep(backoffMs, options?.signal);
            continue;
          }
        }

        const retryNextProvider = [401, 402, 403, 408, 429].includes(response.status) || response.status >= 500;
        // A provider error may have incurred usage. Retain the reservation for uncertain server/time-out failures.
        const uncertain = response.status === 408 || response.status >= 500;
        await settle(usageId, actor.workspaceId, budget, uncertain ? budget : 0, uncertain ? 'uncertain' : 'failed', {
          httpStatus: response.status,
          latencyMs
        });
        logger.warn(
          { provider: provider.name, status: response.status, attempt: index + 1, retryCount },
          'Assistant provider request failed'
        );
        if (retryNextProvider) break;
        throw new HttpError(502, 'The AI provider rejected the request.', 'assistant_provider_error');
      }

      try {
        const rawBodyText = await response.text();
        const data = JSON.parse(rawBodyText) as {
          choices?: {
            message?: {
              content?: unknown;
              reasoning?: unknown;
              tool_calls?: unknown;
            };
          }[];
          usage?: { total_tokens?: unknown; prompt_tokens?: unknown; completion_tokens?: unknown };
        };
        const rawMsg = data.choices?.[0]?.message;
        const toolCalls = normalizeToolCalls(rawMsg?.tool_calls);
        if (options?.noTools && toolCalls.length) {
          throw new Error('Tool calls are unavailable for this request');
        }

        const content = typeof rawMsg?.content === 'string' ? rawMsg.content : null;
        const reasoning = typeof rawMsg?.reasoning === 'string' ? rawMsg.reasoning : null;
        const hasText = Boolean(content?.trim() || (!options?.noTools && reasoning?.trim()));
        if (!toolCalls.length && !hasText) {
          throw new Error('Invalid provider response');
        }
        if (content && content.length > 100_000) {
          throw new Error('Invalid provider response');
        }

        const outputBytes = Buffer.byteLength(rawBodyText, 'utf8');
        const { totalTokens, promptTokens, completionTokens } = extractUsageTokens(
          data.usage,
          inputBytes,
          outputBytes
        );

        await settle(usageId, actor.workspaceId, budget, totalTokens, 'success', {
          httpStatus: response.status,
          latencyMs,
          promptTokens,
          completionTokens
        });
        if (index || retryCount) {
          logger.info(
            { provider: provider.name, attempt: index + 1, retryCount },
            'Assistant provider request succeeded after retry/fallback'
          );
        }
        return {
          message: {
            content,
            reasoning,
            tool_calls: toolCalls
          },
          tokensUsed: totalTokens,
          promptTokens,
          completionTokens,
          providerName: provider.name,
          model: provider.model
        };
      } catch (error) {
        await settle(usageId, actor.workspaceId, budget, budget, 'uncertain', {
          httpStatus: response.status,
          latencyMs
        });
        if (isAbortError(error, options?.signal)) {
          throw error;
        }
        logger.warn({ provider: provider.name, attempt: index + 1 }, 'Assistant provider response could not be accounted for');
        break;
      }
    }
  }

  if (lastHttpStatus === 429) {
    throw new HttpError(
      429,
      'Orbit is temporarily busy due to upstream rate limits. Please try again in a few seconds.',
      'rate_limit_exceeded'
    );
  }

  throw new HttpError(
    503,
    'AI providers are unavailable or did not return usable usage information. Any uncertain attempts are reserved for review.',
    'assistant_ai_unavailable'
  );
}

const MAX_REPLY_TOOL_LOOPS = 12;

export async function generateAssistantReply(
  actor: AssistantActor,
  conversationId: string | null,
  messages: AiChatMessage[],
  _projectScoped = false,
  options?: {
    deadlineMs?: number;
    noTools?: boolean;
    mode?: AssistantMode;
    policy?: OperatorPolicy;
    projectId?: string | null;
    projectWorkspaceRoot?: string | null;
  }
): Promise<string> {
  const mode: AssistantMode =
    options?.mode === 'operator' && actor.isAdmin && config.ASSISTANT_OPERATOR_ENABLED ? 'operator' : 'workspace';
  const policy: OperatorPolicy = options?.policy ?? 'autonomous';
  const projectId = options?.projectId ?? null;
  const projectWorkspaceRoot = options?.projectWorkspaceRoot ?? null;
  const deadline = options?.deadlineMs ? Date.now() + options.deadlineMs : null;

  const { definitions } = options?.noTools
    ? { definitions: [] as OpenAiToolDefinition[] }
    : await getAvailableToolDefinitions(actor, mode, policy, projectId);

  const currentMessages: Array<Record<string, unknown>> = messages.map((m) => ({ ...m }));
  const remainingMs = () => (deadline === null ? undefined : Math.max(1, deadline - Date.now()));

  let turn = await executeAssistantModelTurn(actor, conversationId, currentMessages, {
    tools: definitions,
    maxOutput: 4096,
    deadlineMs: remainingMs(),
    noTools: options?.noTools,
    requestKind: options?.noTools ? 'workspace_planner' : 'chat'
  });

  let loopCount = 0;
  while (loopCount < MAX_REPLY_TOOL_LOOPS && turn.message.tool_calls.length > 0) {
    if (deadline !== null && Date.now() >= deadline) break;
    loopCount++;
    currentMessages.push({
      role: 'assistant',
      content: turn.message.content ?? null,
      tool_calls: turn.message.tool_calls
    });

    for (const call of turn.message.tool_calls) {
      let toolArgs: Record<string, unknown> = {};
      try {
        const parsed = call.function.arguments ? JSON.parse(call.function.arguments) : {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          toolArgs = parsed as Record<string, unknown>;
        }
      } catch {
        // Leave empty args so inspector/executor returns clear validation feedback.
      }

      const inspection = await inspectToolCall(
        call.function.name,
        toolArgs,
        policy,
        actor,
        mode,
        projectId,
        projectWorkspaceRoot
      );
      let toolPayload: unknown;
      if (inspection.blockedByPolicy) {
        toolPayload = { error: inspection.blockReason || inspection.reason || 'Tool blocked by policy.' };
      } else if (inspection.requiresApproval) {
        toolPayload = {
          error: `Tool '${call.function.name}' requires interactive approval (${inspection.reason}). Start an autonomous assistant run to approve this action.`
        };
      } else {
        const ctx: ToolExecutionContext = {
          actor,
          mode,
          policy,
          conversationId: conversationId ?? undefined,
          projectId,
          projectWorkspaceRoot
        };
        const out = await executeOperatorTool(ctx, call.function.name, toolArgs, { approved: false });
        toolPayload = out.ok ? (out.redactedResult ?? out.result) : { error: out.errorText || 'Tool execution failed' };
      }

      currentMessages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify(toolPayload)
      });
    }

    const nextDeadline = remainingMs();
    if (nextDeadline !== undefined && nextDeadline <= 0) break;

    turn = await executeAssistantModelTurn(actor, conversationId, currentMessages, {
      tools: loopCount >= MAX_REPLY_TOOL_LOOPS ? [] : definitions,
      maxOutput: 4096,
      deadlineMs: nextDeadline,
      noTools: options?.noTools,
      requestKind: 'chat'
    });
  }

  let text = typeof turn.message.content === 'string' && turn.message.content.trim() ? turn.message.content : '';
  if (!options?.noTools && !text && typeof turn.message.reasoning === 'string' && turn.message.reasoning.trim()) {
    text = turn.message.reasoning;
  }
  if (!text.trim() || text.length > 100_000) {
    throw new Error('Invalid provider response');
  }
  return text;
}
