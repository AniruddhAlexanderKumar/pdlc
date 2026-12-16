import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DesignLevel } from '@sv/shared';
import { get, put } from '../api/client';
import { useSession } from '../api/hooks';
import { Button } from '../components/ui';

const levels: Record<DesignLevel, { label: string; description: string }> = {
  beginner: {
    label: 'Beginner — Guide me',
    description: 'Guided instructions, simpler properties and starter templates. Expand advanced controls whenever you need them.'
  },
  intermediate: {
    label: 'Intermediate — Give me more control',
    description: 'Work with dimensions, materials, layers and component or screen properties.'
  },
  advanced: {
    label: 'Advanced — Full control',
    description: 'See detailed placement, organisation, styling, spacing and documentation controls.'
  }
};

type Setting = { level: DesignLevel | null };

export function useDesignLevel(project?: string | null) {
  const me = useSession();
  const qc = useQueryClient();
  const key = ['studio-level', me.workspace.id, me.user.id, project];
  const path = '/designs/preferences/' + project;
  const read = useQuery({ queryKey: key, queryFn: () => get<Setting>(path), enabled: !!project && !me.demo, retry: false });
  const save = useMutation({
    mutationFn: async (level: DesignLevel) => {
      const saved = await put<Setting>(path, { level });
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData(key, saved);
    }
  });
  return { level: read.data?.level ?? 'beginner', read, save };
}

export function DesignLevelBar({ project }: { project: string }) {
  const { level, read, save } = useDesignLevel(project);
  if (read.isLoading) return null;

  if (read.isError) {
    return (
      <section className="my-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm dark:border-rose-900 dark:bg-rose-950/30" aria-label="Design preferences">
        <p role="alert">Your saved design level couldn’t be loaded. Your design is safe; retry before changing this setting.</p>
        <Button size="sm" variant="secondary" onClick={() => void read.refetch()}>Retry</Button>
      </section>
    );
  }

  const first = read.data?.level === null;
  return (
    <section className="my-3 rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900/60" aria-label="Design preferences">
      {first ? (
        <fieldset disabled={save.isPending} className="space-y-3">
          <legend className="font-semibold text-zinc-900 dark:text-zinc-100">How would you like to design?</legend>
          <p className="max-w-3xl text-zinc-600 dark:text-zinc-400">Choose how much guidance and detail you want. You can change this later without changing or losing saved designs.</p>
          <div className="grid gap-2 lg:grid-cols-3">
            {(Object.keys(levels) as DesignLevel[]).map(key => (
              <div key={key} className="flex min-w-0 flex-col items-start gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
                <p className="text-sm leading-5 text-zinc-600 dark:text-zinc-400">{levels[key].description}</p>
                {key === 'beginner' && <span className="text-xs font-medium text-blue-700 dark:text-blue-300">A good place to start</span>}
                <button
                  type="button"
                  className="mt-auto inline-flex min-h-10 items-center rounded-lg border border-zinc-300 px-3 py-2 text-left font-semibold text-zinc-800 hover:border-blue-500 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-blue-950"
                  onClick={() => save.mutate(key)}
                >
                  {levels[key].label}
                </button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" className="min-h-10 rounded-md px-2 font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:text-blue-300" onClick={() => save.mutate('beginner')}>
              Skip for now
            </button>
            <span className="text-xs text-zinc-600 dark:text-zinc-400">Beginner is the default. Your level only changes which controls and guidance are shown.</span>
          </div>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">Design level</p>
            <p className="mt-0.5 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">{levels[level].description}</p>
          </div>
          <label className="flex min-h-10 items-center gap-2 font-medium">
            <span className="sr-only">Design level</span>
            <select
              aria-label="Design level"
              className="min-h-10 max-w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              disabled={save.isPending}
              value={level}
              onChange={event => save.mutate(event.target.value as DesignLevel)}
            >
              {Object.entries(levels).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
            </select>
          </label>
        </div>
      )}
      {save.error && <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">Could not save your choice. Please try again.</p>}
    </section>
  );
}
