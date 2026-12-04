import { sql } from 'kysely';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { HttpError } from '../lib/http.js';
import type { AiChatMessage } from './ai.js';
import { assistantRequestBody, parseAssistantProviders, type AssistantProvider as Provider } from './assistant-providers.js';
import { ASSISTANT_MCP_TOOLS, executeInternalMcpTool } from './assistant-mcp.js';

function configuredProviders(): Provider[] {
  try {
    return parseAssistantProviders(process.env, {name:'configured AI',baseUrl:config.aiBaseUrl,model:config.AI_MODEL,apiKey:config.AI_API_KEY});
  } catch { logger.error('Assistant provider configuration is invalid'); return []; }
}
export function assistantProviderNames() { return configuredProviders().map(provider => provider.name); }

/** Reserve before each attempt. On ambiguous transport errors the reservation is charged, never silently released. */
async function reserve(workspaceId:string,userId:string,conversationId:string|null,provider:Provider,amount:number) {
 return db.transaction().execute(async trx=>{
  const isFree = provider.model.includes(':free');
  let balance=await sql<{remaining_tokens:number}>`SELECT remaining_tokens FROM assistant_allowances WHERE workspace_id=${workspaceId}::uuid FOR UPDATE`.execute(trx);
  if (!balance.rows[0]) {
    await sql`INSERT INTO assistant_allowances(workspace_id,remaining_tokens) VALUES(${workspaceId}::uuid, 10000000) ON CONFLICT (workspace_id) DO NOTHING`.execute(trx);
    balance=await sql<{remaining_tokens:number}>`SELECT remaining_tokens FROM assistant_allowances WHERE workspace_id=${workspaceId}::uuid FOR UPDATE`.execute(trx);
  }
  if(!isFree && (!balance.rows[0] || Number(balance.rows[0].remaining_tokens)<amount)) {
    throw new HttpError(402,'Not enough assistant token credits for this request. Ask a system administrator about your allowance.','assistant_allowance_exhausted');
  }
  const reserveAmt = isFree ? 0 : amount;
  if (reserveAmt > 0) {
    await sql`UPDATE assistant_allowances SET remaining_tokens=remaining_tokens-${reserveAmt},updated_at=now() WHERE workspace_id=${workspaceId}::uuid`.execute(trx);
  }
  const result=await sql<{id:string}>`INSERT INTO assistant_usage(workspace_id,user_id,conversation_id,provider,model,reserved_tokens,status) VALUES(${workspaceId}::uuid,${userId}::uuid,${conversationId}::uuid,${provider.name},${provider.model},${reserveAmt},'reserved') RETURNING id`.execute(trx);
  return result.rows[0].id;
 });
}
async function settle(id:string,workspaceId:string,reserved:number,charged:number,status:'success'|'failed'|'uncertain') {
 await db.transaction().execute(async trx=>{
  const row=await sql<{id:string}>`UPDATE assistant_usage SET status=${status},charged_tokens=${charged},completed_at=now() WHERE id=${id}::uuid AND status='reserved' RETURNING id`.execute(trx);
  if(row.rows.length && reserved > 0) await sql`UPDATE assistant_allowances SET remaining_tokens=remaining_tokens+${reserved-charged},updated_at=now() WHERE workspace_id=${workspaceId}::uuid`.execute(trx);
 });
}
export async function generateAssistantReply(actor:{workspaceId:string;userId:string;role?:string;isAdmin?:boolean},conversationId:string|null,messages:AiChatMessage[], projectScoped = false,
  options?: { deadlineMs?: number; noTools?: boolean }):Promise<string> {
 const providers=configuredProviders();
 // A selected project's data is already projected into the request. No tool
 // can widen that scope or write project records.
 const deadline = options?.deadlineMs ? Date.now() + options.deadlineMs : null;
 const tools = options?.noTools ? [] : projectScoped ? ASSISTANT_MCP_TOOLS.filter(tool => tool.function.name === 'search_help_centre') : ASSISTANT_MCP_TOOLS;
 const allowedTools = new Set(tools.map(tool => tool.function.name));
 if(!providers.length) throw new HttpError(503,'AI generation is not configured. Project summaries and Help Centre search remain available.','assistant_ai_unavailable');
 // Conservative UTF-8 byte budget; charge reported actual tokens and allow a negative balance if a provider exceeds its reservation.
 const maxOutput=2048, budget=Math.min(100000,Buffer.byteLength(JSON.stringify(messages),'utf8')*2+maxOutput+512);
 for(const [index,provider] of providers.entries()) {
  const remaining = deadline === null ? 30_000 : deadline - Date.now();
  if (remaining <= 0) break;
  // Give the first provider room to respond while reserving time for configured fallbacks.
  const timeout = Math.min(30_000, deadline === null ? remaining : Math.ceil(remaining / (providers.length - index)));
  const usageId=await reserve(actor.workspaceId,actor.userId,conversationId,provider,budget);
  let response:Response;
  const currentMessages: any[] = [...messages];
  try {
   response=await fetch(`${provider.baseUrl.replace(/\/+$/,'')}/chat/completions`,{
     method:'POST',
     headers:{'content-type':'application/json',...(provider.apiKey?{authorization:`Bearer ${provider.apiKey}`}:{})},
     body:JSON.stringify(assistantRequestBody(provider,currentMessages,maxOutput,tools)),
     signal:AbortSignal.timeout(timeout)
   });
  } catch {
   await settle(usageId,actor.workspaceId,budget,budget,'uncertain');
   logger.warn({provider:provider.name,attempt:index+1},'Assistant provider transport failed; reserved credits retained for reconciliation');
   continue;
  }
  if(!response.ok) {
   const retry=[401,402,403,408,429].includes(response.status)||response.status>=500;
   // A provider error may have incurred usage. Retain the reservation for uncertain server/time-out failures.
   const uncertain=response.status===408||response.status>=500;
   await settle(usageId,actor.workspaceId,budget,uncertain?budget:0,uncertain?'uncertain':'failed');
   logger.warn({provider:provider.name,status:response.status,attempt:index+1},'Assistant provider request failed');
   if(retry) continue;
   throw new HttpError(502,'The AI provider rejected the request.','assistant_provider_error');
  }
  try {
   let data=await response.json() as {
     choices?:{
       message?:{
         content?:unknown;
         reasoning?:unknown;
         tool_calls?:Array<{id:string;type:string;function:{name:string;arguments:string}}>;
       }
     }[];
     usage?:{total_tokens?:unknown};
   };
   let msg=data.choices?.[0]?.message;
   if (options?.noTools && msg?.tool_calls?.length) throw new Error('Tool calls are unavailable for this request');
   let cumulativeTokens=Number(data.usage?.total_tokens??0);

   // If the model invoked internal MCP tools, execute them and request follow-up response (up to 3 turns)
   let loopCount = 0;
   while (loopCount < 3 && msg?.tool_calls && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
     loopCount++;
     currentMessages.push({
       role: 'assistant',
       content: msg.content ?? null,
       tool_calls: msg.tool_calls
     });

     for (const call of msg.tool_calls) {
       let toolArgs: Record<string, unknown> = {};
       try { toolArgs = JSON.parse(call.function.arguments || '{}'); } catch {}
       const toolResult = allowedTools.has(call.function.name)
         ? await executeInternalMcpTool(actor, call.function.name, toolArgs)
         : { error: 'Tool is unavailable in this conversation.' };
       currentMessages.push({
         role: 'tool',
         tool_call_id: call.id,
         content: JSON.stringify(toolResult)
       });
     }

     const followUp = await fetch(`${provider.baseUrl.replace(/\/+$/,'')}/chat/completions`, {
       method: 'POST',
       headers: { 'content-type': 'application/json', ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}) },
       body: JSON.stringify(assistantRequestBody(provider, currentMessages, maxOutput, tools)),
       signal: AbortSignal.timeout(30000)
     });

     if (followUp.ok) {
       const followUpData = (await followUp.json()) as typeof data;
       if (followUpData.choices?.[0]?.message) {
         msg = followUpData.choices[0].message;
         cumulativeTokens += Number(followUpData.usage?.total_tokens ?? 0);
       } else {
         break;
       }
     } else {
       break;
     }
   }

   let text=typeof msg?.content==='string'&&msg.content.trim()?msg.content:'';
   if(!options?.noTools&&!text&&typeof msg?.reasoning==='string'&&msg.reasoning.trim()){
     text=msg.reasoning;
   }
   const tokens=Number.isSafeInteger(cumulativeTokens)&&cumulativeTokens>=0?cumulativeTokens:1;
   if(typeof text!=='string'||!text.trim()||text.length>50000) throw new Error('Invalid provider response');
   await settle(usageId,actor.workspaceId,budget,tokens,'success');
   if(index) logger.info({provider:provider.name,attempt:index+1},'Assistant provider fallback succeeded');
   return text;
  } catch {
   await settle(usageId,actor.workspaceId,budget,budget,'uncertain');
   logger.warn({provider:provider.name,attempt:index+1},'Assistant provider response could not be accounted for');
  }
 }
 throw new HttpError(503,'AI providers are unavailable or did not return usable usage information. Any uncertain attempts are reserved for review.','assistant_ai_unavailable');
}
