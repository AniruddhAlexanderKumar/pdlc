import { z } from 'zod';
import { ACCESS_POLICIES, DEFAULT_ACCESS_POLICY } from '@sv/shared';

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  /** Public URL users open in the browser, e.g. https://velocity.example.com. Used for invite links and the CSRF origin check. */
  APP_URL: z.string().url().default('http://localhost:5173'),
  /** postgres://user:pass@host:5432/db — append ?sslmode=require for TLS to a remote database. */
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  /** Preserve legacy automatic migrations by default. Controlled deployments may disable them. */
  MIGRATIONS_ON_STARTUP: bool.default(true),
  /** Close public product entry while serving the temporary launch page. */
  PRE_LAUNCH_MODE: bool.optional(),
  PUBLIC_RELEASE_AUTHORIZED: bool.default(false),
  DESIGN_USER_MIB: z.coerce.number().int().min(1).max(1000000).default(250),
  DESIGN_PROJECT_MIB: z.coerce.number().int().min(1).max(1000000).default(500),
  DESIGN_WORKSPACE_MIB: z.coerce.number().int().min(1).max(1000000).default(1000),
  /** Session lifetime in days. Sessions slide forward while in use. */
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  /**
   * Temporary launch access policy (see packages/shared/src/access-policy.ts).
   * `beta-open` / `registered`: anyone can create an account and use the
   * standard product-development workspace without payment.
   * `invite-only`: accounts require an invite link.
   */
  ACCESS_POLICY: z.enum(ACCESS_POLICIES).default(DEFAULT_ACCESS_POLICY),
  /**
   * Legacy switch, superseded by ACCESS_POLICY. When explicitly set to false it
   * forces the invite-only policy so existing deployments keep their choice.
   */
  ALLOW_SIGNUP: bool.optional(),
  /**
   * Legacy flag. Email verification is never mandatory: registration always
   * issues a session immediately and SMTP is never required to create or use
   * an account. When SMTP is configured a verification email is still offered
   * as an optional step; unverified addresses are never presented as verified
   * and are never used for password recovery.
   */
  REQUIRE_EMAIL_VERIFICATION: bool.optional(),
  /**
   * Whether administrators may complete pending account-deletion requests
   * (irreversible PII removal). Stays false until the operator approves a
   * retention policy — no retention period is assumed by default.
   */
  DELETION_COMPLETION_ENABLED: bool.default(false),
  /** Trust X-Forwarded-* headers from this many proxies (set to 1 behind nginx/Caddy). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RESET_SMTP_HOST: z.string().default(''),
  RESET_SMTP_FROM: z.string().default(''),
  RESET_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  RESET_SMTP_SECURE: bool.default(false),
  RESET_SMTP_USER: z.string().default(''),
  RESET_SMTP_PASSWORD: z.string().default(''),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Insight provider: "rules" (built in) or "ai" once an AI provider is configured. */
  INSIGHTS_PROVIDER: z.enum(['rules', 'ai']).default('rules'),
  /** Optional help article ranking; only a user question and permitted published help text are sent to the AI provider. */
  HELP_AI_ENABLED: bool.default(false),
  /** Internal, opt-in API for the unfinished native sketch work. No product UI yet. */
  CAD_NATIVE_EXPERIMENTAL: bool.default(false),
  /** Local-only founder lifecycle testing. Never enabled in production. */
  FOUNDER_AUTH_EXPERIMENTAL: bool.default(false),
  /** Additional opt-in for an unfinished local-only founder customer dashboard. */
  FOUNDER_MANAGEMENT_EXPERIMENTAL: bool.default(false),
  SV_FOUNDER_TOTP_KEY: z.string().default(''),
  SV_FOUNDER_RATE_LIMIT_KEY: z.string().default(''),
  AI_BASE_URL: z.string().default('http://127.0.0.1:8091/v1'),
  AI_MODEL: z.string().default('qwen2.5-14b-instruct'),
  AI_API_KEY: z.string().optional().default(''),
  AI_NVIDIA_API_KEY: z.string().optional().default(''),
  AI_NVIDIA_BASE_URL: z.string().default('https://integrate.api.nvidia.com/v1'),
  AI_NVIDIA_MODEL: z.string().default('nvidia/nemotron-3.5-super-vl-120b-a12b'),
  AI_HEALTH_URL: z.string().default('http://127.0.0.1:8091/health'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  /** Host endpoint for llama.cpp server, e.g. http://127.0.0.1:8091 */
  LLAMA_CPP_URL: z.string().default('http://127.0.0.1:8091'),
  /** Host endpoint for local/server Ollama inference, e.g. http://127.0.0.1:11434 */
  OLLAMA_HOST: z.string().default('http://127.0.0.1:11434'),
  /** Qwen model tag to run on Ollama, e.g. qwen2.5:latest, qwen2.5:7b, qwen2.5:14b */
  QWEN_MODEL: z.string().default('qwen2.5:latest'),
  /** Host endpoint for local Whisper STT server (OpenAI /v1/audio/transcriptions format) */
  WHISPER_URL: z.string().default('http://127.0.0.1:8081/v1/audio/transcriptions'),
  /** Whisper model tag if required by the server */
  WHISPER_MODEL: z.string().default('whisper-1'),
  /** Enable the autonomous operator mode in the AI assistant. */
  ASSISTANT_OPERATOR_ENABLED: bool.default(false),
  /** Project root used by operator tools; empty string falls back to process.cwd() at runtime. */
  OPERATOR_PROJECT_ROOT: z.string().default(''),
  /** Comma-separated filesystem roots allowed for operator tools, or '*'. */
  OPERATOR_ALLOWED_ROOTS: z.string().default(''),
  /** Maximum autonomous tool-execution steps per assistant operator run. */
  OPERATOR_MAX_STEPS: z.coerce.number().int().min(1).max(50).default(25),
  /** Default command execution timeout (ms) for operator shell/process tools. */
  OPERATOR_COMMAND_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(60_000),
  /** Optional JSON array describing external MCP servers for the operator. */
  OPERATOR_MCP_SERVERS: z.string().default(''),
  /** Base directory for per-project isolated workspace roots (Orbit project assistant). */
  PROJECT_WORKSPACES_ROOT: z.string().default(''),
  /** Global RPM ceiling for Orbit AI model calls (10% buffer below 1,000 RPM). */
  ASSISTANT_GLOBAL_RPM_LIMIT: z.coerce.number().int().min(1).max(10_000).default(900),
  /** Per-user RPM ceiling for Orbit AI model calls. */
  ASSISTANT_USER_RPM_LIMIT: z.coerce.number().int().min(1).max(1000).default(30),
  /** Maximum concurrent active Orbit runs per user. */
  ASSISTANT_MAX_CONCURRENT_RUNS_USER: z.coerce.number().int().min(1).max(20).default(2),
  /** Maximum concurrent active Orbit runs per workspace. */
  ASSISTANT_MAX_CONCURRENT_RUNS_WORKSPACE: z.coerce.number().int().min(1).max(50).default(5),
  /** Maximum concurrent active Orbit runs globally. */
  ASSISTANT_MAX_CONCURRENT_RUNS_GLOBAL: z.coerce.number().int().min(1).max(500).default(40),
  /** Maximum model calls allowed per Orbit run. */
  ASSISTANT_RUN_MAX_MODEL_CALLS: z.coerce.number().int().min(1).max(50).default(18),
  /** Maximum token budget allowed per Orbit run. */
  ASSISTANT_RUN_MAX_TOKENS: z.coerce.number().int().min(1000).max(500_000).default(64_000),
  /** Optional fast model override for lightweight Orbit classification/summarization tasks. */
  ASSISTANT_FAST_MODEL: z.string().default('')
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

const legacySignupClosed = parsed.data.ALLOW_SIGNUP === false;
// ALLOW_SIGNUP=false historically meant invite-only; keep that meaning unless
// an operator has deliberately chosen a different policy.
const accessPolicy = legacySignupClosed && parsed.data.ACCESS_POLICY === DEFAULT_ACCESS_POLICY ? 'invite-only' : parsed.data.ACCESS_POLICY;

const production = parsed.data.NODE_ENV === 'production';
export const config = {
  ...parsed.data,
  PRE_LAUNCH_MODE: production
    ? !(parsed.data.PUBLIC_RELEASE_AUTHORIZED && parsed.data.PRE_LAUNCH_MODE === false && new URL(parsed.data.APP_URL).protocol === 'https:')
    : parsed.data.PRE_LAUNCH_MODE ?? false,
  ASSISTANT_OPERATOR_ENABLED: !production && parsed.data.ASSISTANT_OPERATOR_ENABLED,
  CAD_NATIVE_EXPERIMENTAL: !production && parsed.data.CAD_NATIVE_EXPERIMENTAL,
  FOUNDER_AUTH_EXPERIMENTAL: !production && parsed.data.FOUNDER_AUTH_EXPERIMENTAL,
  FOUNDER_MANAGEMENT_EXPERIMENTAL: !production && parsed.data.FOUNDER_MANAGEMENT_EXPERIMENTAL,
  accessPolicy,
  isProd: parsed.data.NODE_ENV === 'production',
  appOrigin: new URL(parsed.data.APP_URL).origin,
  secureCookies: new URL(parsed.data.APP_URL).protocol === 'https:',
  aiBaseUrl: (parsed.data.AI_BASE_URL || 'http://127.0.0.1:8091/v1').replace(/\/+$/, ''),
  nvidiaBaseUrl: (parsed.data.AI_NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, ''),
  nvidiaModel: parsed.data.AI_NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b'
};
