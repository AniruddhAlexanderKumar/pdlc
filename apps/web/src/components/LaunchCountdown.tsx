import { useEffect, useState } from 'react';
import { Link } from 'react-router';

/**
 * Public launch moment. Keep in sync with the static pre-launch page
 * (`apps/web/public/pre-launch/index.html`, the `<time datetime>` element).
 */
export const LAUNCH_AT = Date.parse('2026-12-19T00:00:00+05:30');

function timeLeft(now: number) {
  const ms = Math.max(0, LAUNCH_AT - now);
  const totalMinutes = Math.floor(ms / 60_000);
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60, ms };
}

function useLaunchCountdown(nowOverride?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (nowOverride !== undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [nowOverride]);
  return timeLeft(nowOverride ?? now);
}

const sidePosition = 'fixed bottom-4 right-3 z-30 sm:bottom-auto sm:right-0 sm:top-1/2 sm:-translate-y-1/2';
const sideCard = 'rounded-2xl border bg-white/95 px-3.5 py-2.5 text-center shadow-[0_12px_32px_-20px_rgba(16,56,72,0.6)] backdrop-blur sm:rounded-r-none sm:rounded-l-2xl sm:border-r-0 sm:text-left';

/**
 * Small fixed card at the side of the landing page showing how many hours
 * are left till launch; after launch it flips to a "We're live" note.
 */
export function LaunchSideWidget({ now }: { now?: number } = {}) {
  const { hours, minutes, ms } = useLaunchCountdown(now);
  if (ms <= 0) {
    return (
      <aside aria-label="Launch status" className={sidePosition}>
        <div className={`${sideCard} border-emerald-300`}>
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-600">We&rsquo;re live 🎉</p>
          <p className="text-base font-semibold text-[#113c55]">Open for everyone</p>
          <Link to="/signup" className="inline-flex text-[10px] font-semibold text-[#165b70] underline-offset-2 hover:underline">Get started →</Link>
        </div>
      </aside>
    );
  }
  return (
    <aside aria-label="Time until launch" className={sidePosition}>
      <div className={`${sideCard} border-[#b9cdd3]`}>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5b7f8d]">Launching Dec 19</p>
        <p className="text-xl font-semibold tabular-nums text-[#113c55]">
          {hours}h {String(minutes).padStart(2, '0')}m
        </p>
        <p className="text-[10px] text-[#5b7f8d]">left till launch</p>
      </div>
    </aside>
  );
}

/** Compact banner shown on the signup form so people creating an account see how long is left. */
export function LaunchCountdownBanner({ className = '', now }: { className?: string; now?: number } = {}) {
  const { hours, minutes, ms } = useLaunchCountdown(now);
  if (ms <= 0) {
    return (
      <p
        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200 ${className}`}
      >
        <span className="font-medium">We&rsquo;re live 🎉 — Solution Velocity has launched.</span>
        <span className="font-semibold">Welcome aboard.</span>
      </p>
    );
  }
  return (
    <p
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-[#b9cdd3] bg-[#eef6f5] px-3 py-2 text-xs text-[#165b70] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 ${className}`}
    >
      <span className="font-medium">Launching December 19, 2026</span>
      <span className="font-semibold tabular-nums">{hours}h {String(minutes).padStart(2, '0')}m left</span>
    </p>
  );
}
