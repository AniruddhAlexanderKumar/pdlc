import { useState } from 'react';
import { Check, Code2, ShieldAlert, X } from 'lucide-react';
import type { AssistantRunRecord } from '@sv/shared';
import { Button, Input } from '../ui';
import { CategoryBadge, RiskBadge, describeToolCallFriendly, formatJsonSafe } from './OperatorRunTrace';

export function OperatorApprovalCard({
  run,
  onApprove,
  onDeny,
  isApproving = false,
  isDenying = false,
  error,
  isAdmin = false,
  defaultTechnicalDetails
}: {
  run: AssistantRunRecord;
  onApprove: (runId: string, reason?: string) => void;
  onDeny: (runId: string, reason?: string) => void;
  isApproving?: boolean;
  isDenying?: boolean;
  error?: string;
  isAdmin?: boolean;
  defaultTechnicalDetails?: boolean;
}) {
  const [note, setNote] = useState('');
  const [showTechnical, setShowTechnical] = useState(
    Boolean(isAdmin && (defaultTechnicalDetails ?? run.mode === 'operator'))
  );
  const approval = run.pendingApproval;
  if (run.status !== 'awaiting_approval' || !approval) return null;

  const args = approval.arguments ?? {};
  const command = typeof args.command === 'string' ? args.command : null;
  const cwd = typeof args.cwd === 'string' ? args.cwd : null;
  const sqlQuery = typeof args.sql === 'string' ? args.sql : typeof args.query === 'string' ? args.query : null;
  const filePath = typeof args.path === 'string' ? args.path : typeof args.targetPath === 'string' ? args.targetPath : null;
  const summary =
    typeof args.summary === 'string'
      ? args.summary
      : typeof args.name === 'string'
        ? args.name
        : null;
  const isBusy = isApproving || isDenying;
  const trimmedNote = note.trim() || undefined;

  const technicalMode = isAdmin && showTechnical;
  const { label: friendlyActionLabel, detail: friendlyActionDetail } = describeToolCallFriendly(approval);

  return (
    <section
      role="region"
      aria-label={technicalMode ? `Approval required for ${approval.toolName}` : `Confirmation needed: ${friendlyActionLabel}`}
      className="w-full max-w-[95%] self-start rounded-xl border-2 border-amber-400 bg-amber-50/90 p-4 text-sm shadow-sm sm:max-w-[88%] dark:border-amber-700 dark:bg-amber-950/50"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-300">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="font-semibold text-amber-950 dark:text-amber-100">
                {technicalMode ? 'Approval required' : 'Confirm action'}
              </h3>
              {technicalMode && (
                <>
                  <span className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-950 dark:bg-amber-900 dark:text-amber-200">
                    Step {approval.stepIndex}
                  </span>
                  <CategoryBadge category={approval.category} />
                  <RiskBadge riskLevel={approval.riskLevel} />
                </>
              )}
            </div>
            {technicalMode ? (
              <p className="mt-1 font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">{approval.toolName}</p>
            ) : (
              <p className="mt-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100">{friendlyActionLabel}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              aria-pressed={showTechnical}
              onClick={() => setShowTechnical((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white/80 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-white dark:border-amber-700 dark:bg-zinc-900/80 dark:text-amber-200"
            >
              <Code2 className="h-3 w-3" aria-hidden="true" />
              Technical details
            </button>
          )}
          <span className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
            {new Date(approval.requestedAt).toLocaleTimeString()}
          </span>
        </div>
      </div>

      <p className="mt-2.5 text-xs leading-5 text-amber-950 dark:text-amber-200">
        {technicalMode
          ? approval.reason
          : friendlyActionDetail ?? approval.reason ?? 'Orbit is asking for your confirmation before making this change.'}
      </p>

      {filePath && (
        <div className="mt-2.5 rounded-md border border-amber-200 bg-white/80 px-2.5 py-1.5 text-xs text-zinc-800 dark:border-amber-800/60 dark:bg-zinc-900/80 dark:text-zinc-200">
          <span className="mr-1.5 text-[11px] font-semibold uppercase text-zinc-500">
            {technicalMode ? 'Path:' : 'Target file:'}
          </span>
          <span className={technicalMode ? 'font-mono' : 'font-medium'}>{filePath}</span>
        </div>
      )}

      {!technicalMode && summary && (
        <div className="mt-2 rounded-md border border-amber-200 bg-white/80 px-2.5 py-1.5 text-xs text-zinc-800 dark:border-amber-800/60 dark:bg-zinc-900/80 dark:text-zinc-200">
          <span className="mr-1.5 text-[11px] font-semibold uppercase text-zinc-500">Summary:</span>
          <span className="font-medium">{summary}</span>
        </div>
      )}

      {!technicalMode && command && (
        <div className="mt-2 rounded-md border border-amber-200 bg-white/80 px-2.5 py-1.5 text-xs text-zinc-800 dark:border-amber-800/60 dark:bg-zinc-900/80 dark:text-zinc-200">
          <span className="mr-1.5 text-[11px] font-semibold uppercase text-zinc-500">Command:</span>
          <code className="font-mono text-[11px]">{command}</code>
        </div>
      )}

      {technicalMode && command && (
        <div className="mt-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-amber-900/80 dark:text-amber-300">
            <span>Command</span>
            {cwd && <span className="font-mono font-normal lowercase">cwd: {cwd}</span>}
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-xs text-zinc-100">
            $ {command}
          </pre>
        </div>
      )}

      {technicalMode && sqlQuery && (
        <div className="mt-2.5">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-amber-900/80 dark:text-amber-300">SQL</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-indigo-200 bg-white p-2.5 font-mono text-xs text-zinc-900 dark:border-indigo-900/60 dark:bg-zinc-950 dark:text-zinc-100">
            {sqlQuery}
          </pre>
        </div>
      )}

      {technicalMode && Object.keys(args).length > 0 && (
        <details className="mt-2.5 text-xs" open={!command && !sqlQuery}>
          <summary className="cursor-pointer font-medium text-amber-900 dark:text-amber-200">
            Inspect arguments (redacted)
          </summary>
          <pre className="mt-1.5 max-h-48 overflow-auto rounded-lg border border-amber-200 bg-white/90 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-800 dark:border-amber-800/60 dark:bg-zinc-950 dark:text-zinc-200">
            {formatJsonSafe(args)}
          </pre>
        </details>
      )}

      <div className="mt-3 space-y-2.5">
        <label className="block">
          <span className="sr-only">Optional note</span>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={technicalMode ? 'Optional note or reason (recorded in audit log)…' : 'Optional note…'}
            className="bg-white/90 py-2 text-xs dark:bg-zinc-900/90"
            disabled={isBusy}
          />
        </label>

        {error && (
          <p role="alert" className="rounded-md bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            loading={isApproving}
            disabled={isBusy}
            icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onApprove(run.id, trimmedNote)}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="danger"
            loading={isDenying}
            disabled={isBusy}
            icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onDeny(run.id, trimmedNote)}
          >
            Cancel
          </Button>
        </div>
      </div>
    </section>
  );
}
