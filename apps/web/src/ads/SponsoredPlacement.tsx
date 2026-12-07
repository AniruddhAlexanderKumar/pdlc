type Creative = { headline: string; description: string; destination: string };

/** Standalone surface for future placements. Disabled and empty slots have no layout. */
export function SponsoredPlacement({ enabled, creative }: { enabled: boolean; creative: Creative | null }) {
  if (!enabled || !creative) return null;
  let url: URL;
  try {
    url = new URL(creative.destination);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return <aside aria-label="Sponsored" className="rounded-lg border border-zinc-300 p-4 dark:border-zinc-700">
    <p className="text-xs font-semibold">Sponsored</p>
    <a href={url.href} rel="sponsored noopener noreferrer" target="_blank" className="font-semibold underline">{creative.headline}</a>
    <p className="text-sm">{creative.description}</p>
  </aside>;
}
