import { sql } from 'kysely';
import type { AssistantMode, OperatorPolicy } from '@sv/shared';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from '../lib/http.js';
import { logger } from '../lib/logger.js';
import type { AiChatMessage } from './ai.js';
import { assistantRequestBody, parseAssistantProviders, type AssistantProvider as Provider } from './assistant-providers.js';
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
  providerName: string;
  model: string;
}

export type AssistantActor = {
  workspaceId: string;
  userId: string;
  role?: string;
  isAdmin?: boolean;
};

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

/** Reserve before each attempt. On ambiguous transport errors the reservation is charged, never silently released. */
async function reserve(workspaceId: string, userId: string, conversationId: string | null, provider: Provider, amount: number) {
  return db.transaction().execute(async (trx) => {
    const isFree = provider.model.includes(':free');
    let balance = await sql<{ remaining_tokens: number }>`
      SELECT remaining_tokens FROM assistant_allowances WHERE workspace_id = ${workspaceId}::uuid FOR UPDATE
    `.execute(trx);
    if (!balance.rows[0]) {
      await sql`
        INSERT INTO assistant_allowances(workspace_id, remaining_tokens)
        VALUES(${workspaceId}::uuid, 10000000)
        ON CONFLICT (workspace_id) DO NOTHING
      `.execute(trx);
      balance = await sql<{ remaining_tokens: number }>`
        SELECT remaining_tokens FROM assistant_allowances WHERE workspace_id = ${workspaceId}::uuid FOR UPDATE
      `.execute(trx);
    }
    if (!isFree && (!balance.rows[0] || Number(balance.rows[0].remaining_tokens) < amount)) {
      throw new HttpError(
        402,
        'Not enough assistant token credits for this request. Ask a system administrator about your allowance.',
        'assistant_allowance_exhausted'
      );
    }
    const reserveAmt = isFree ? 0 : amount;
    if (reserveAmt > 0) {
      await sql`
        UPDATE assistant_allowances
        SET remaining_tokens = remaining_tokens - ${reserveAmt}, updated_at = now()
        WHERE workspace_id = ${workspaceId}::uuid
      `.execute(trx);
    }
    const result = await sql<{ id: string }>`
      INSERT INTO assistant_usage(workspace_id, user_id, conversation_id, provider, model, reserved_tokens, status)
      VALUES(${workspaceId}::uuid, ${userId}::uuid, ${conversationId}::uuid, ${provider.name}, ${provider.model}, ${reserveAmt}, 'reserved')
      RETURNING id
    `.execute(trx);
    return result.rows[0].id;
  });
}

async function settle(id: string, workspaceId: string, reserved: number, charged: number, status: 'success' | 'failed' | 'uncertain') {
  await db.transaction().execute(async (trx) => {
    const row = await sql<{ id: string }>`
      UPDATE assistant_usage
      SET status = ${status}, charged_tokens = ${charged}, completed_at = now()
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
  // Conservative UTF-8 byte budget; charge reported actual tokens and allow a negative balance if a provider exceeds its reservation.
  const budget = Math.min(100_000, Buffer.byteLength(JSON.stringify(messages), 'utf8') * 2 + maxOutput + 512);

  for (const [index, provider] of providers.entries()) {
    if (options?.signal?.aborted) {
      throw new DOMException('Assistant run aborted', 'AbortError');
    }
    const defaultTimeout = Math.max(config.AI_TIMEOUT_MS, 30_000);
    const remaining = deadline === null ? defaultTimeout : deadline - Date.now();
    if (remaining <= 0) break;
    // Give the first provider room to respond while reserving time for configured fallbacks.
    const timeout = Math.min(defaultTimeout, deadline === null ? remaining : Math.ceil(remaining / (providers.length - index)));
    const usageId = await reserve(actor.workspaceId, actor.userId, conversationId, provider, budget);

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
        body: JSON.stringify(assistantRequestBody(provider, messages, maxOutput, tools)),
        signal: combinedSignal
      });
    } catch (error) {
      await settle(usageId, actor.workspaceId, budget, budget, 'uncertain');
      if (isAbortError(error, options?.signal)) {
        throw error;
      }
      logger.warn({ provider: provider.name, attempt: index + 1 }, 'Assistant provider transport failed; reserved credits retained for reconciliation');
      continue;
    }

    if (!response.ok) {
      const retry = [401, 402, 403, 408, 429].includes(response.status) || response.status >= 500;
      // A provider error may have incurred usage. Retain the reservation for uncertain server/time-out failures.
      const uncertain = response.status === 408 || response.status >= 500;
      await settle(usageId, actor.workspaceId, budget, uncertain ? budget : 0, uncertain ? 'uncertain' : 'failed');
      logger.warn({ provider: provider.name, status: response.status, attempt: index + 1 }, 'Assistant provider request failed');
      if (retry) continue;
      throw new HttpError(502, 'The AI provider rejected the request.', 'assistant_provider_error');
    }

    try {
      const data = (await response.json()) as {
        choices?: {
          message?: {
            content?: unknown;
            reasoning?: unknown;
            tool_calls?: unknown;
          };
        }[];
        usage?: { total_tokens?: unknown };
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

      const rawTokens = Number(data.usage?.total_tokens ?? 0);
      const tokens = Number.isSafeInteger(rawTokens) && rawTokens >= 0 ? rawTokens : 1;
      await settle(usageId, actor.workspaceId, budget, tokens, 'success');
      if (index) {
        logger.info({ provider: provider.name, attempt: index + 1 }, 'Assistant provider fallback succeeded');
      }
      return {
        message: {
          content,
          reasoning,
          tool_calls: toolCalls
        },
        tokensUsed: tokens,
        providerName: provider.name,
        model: provider.model
      };
    } catch (error) {
      await settle(usageId, actor.workspaceId, budget, budget, 'uncertain');
      if (isAbortError(error, options?.signal)) {
        throw error;
      }
      logger.warn({ provider: provider.name, attempt: index + 1 }, 'Assistant provider response could not be accounted for');
    }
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
  }
): Promise<string> {
  const mode: AssistantMode = options?.mode === 'operator' && actor.isAdmin && config.ASSISTANT_OPERATOR_ENABLED ? 'operator' : 'workspace';
  const policy: OperatorPolicy = options?.policy ?? 'autonomous';
  const deadline = options?.deadlineMs ? Date.now() + options.deadlineMs : null;

  const { definitions } = options?.noTools
    ? { definitions: [] as OpenAiToolDefinition[] }
    : await getAvailableToolDefinitions(actor, mode, policy);

  const currentMessages: Array<Record<string, unknown>> = messages.map((m) => ({ ...m }));
  const remainingMs = () => (deadline === null ? undefined : Math.max(1, deadline - Date.now()));

  let turn = await executeAssistantModelTurn(actor, conversationId, currentMessages, {
    tools: definitions,
    maxOutput: 4096,
    deadlineMs: remainingMs(),
    noTools: options?.noTools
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

      const inspection = await inspectToolCall(call.function.name, toolArgs, policy, actor, mode);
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
          conversationId: conversationId ?? undefined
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
      noTools: options?.noTools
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
