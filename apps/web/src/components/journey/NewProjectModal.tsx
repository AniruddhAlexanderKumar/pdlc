import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { JOURNEY_TEMPLATES, journeyTemplate, type JourneyTemplateId, type Project } from '@sv/shared';
import { get, post } from '../../api/client';
import { useSession } from '../../api/hooks';
import { setSelectedProjectId } from '../../lib/projectContext';
import { Button, Field, Input, Modal, Select, Textarea } from '../ui';
import { stageTitles } from './stepLabels';

const typeLabels: Record<JourneyTemplateId, string> = {
  hardware: 'Hardware product',
  software: 'Software product',
  research: 'Research study',
  general: 'General project'
};

function suggestKey(name: string, projects: Project[]) {
  const prefix = name.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^[^A-Z]+/, '').slice(0, 8);
  const base = prefix.length === 1 ? `${prefix}X` : prefix || 'PR';
  const used = new Set(projects.map(project => project.key));
  let candidate = base;
  for (let suffix = 2; used.has(candidate); suffix++) {
    const ending = String(suffix);
    candidate = `${base.slice(0, 10 - ending.length)}${ending}`;
  }
  return candidate;
}

export function NewProjectModal({ onClose, guided = false }: { onClose: () => void; guided?: boolean }) {
  const me = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const formId = useId();
  const [name, setName] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState<JourneyTemplateId>('hardware');
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const suggestedKey = suggestKey(name, projects.data ?? []);
  const key = customKey || suggestedKey;
  const preview = journeyTemplate(template);

  const create = useMutation({
    mutationFn: () => post<Project>('/projects', { key, name: name.trim(), description: description.trim(), template }),
    onSuccess: project => {
      setSelectedProjectId(me.workspace.id, project.id);
      qc.setQueryData<Project[]>(['projects'], current => [...(current ?? []), project]);
      void qc.invalidateQueries({ queryKey: ['projects'] });
      onClose();
      navigate(guided ? `/projects/${project.id}/issues?guide=first-project` : `/?project=${project.id}`);
    },
    onError: () => { void projects.refetch(); }
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() && !create.isPending) create.mutate();
  }

  function close() {
    if (!create.isPending) onClose();
  }

  return (
    <Modal
      title="New project"
      subtitle="Choose a project type to get a guided path you can customize later."
      onClose={close}
      footer={<>
        <Button variant="secondary" onClick={close} disabled={create.isPending}>Cancel</Button>
        <Button type="submit" form={formId} loading={create.isPending} disabled={!name.trim()}>Create project</Button>
      </>}
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        <Field label="Project name" htmlFor={`${formId}-name`}>
          <Input id={`${formId}-name`} required maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Solar water purifier" />
        </Field>
        <Field label="Project type" htmlFor={`${formId}-type`}>
          <Select id={`${formId}-type`} value={template} onChange={event => setTemplate(event.target.value as JourneyTemplateId)}>
            {JOURNEY_TEMPLATES.map(id => <option key={id} value={id}>{typeLabels[id]}</option>)}
          </Select>
        </Field>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          {preview.stages.map(stage => stageTitles[stage.name] ?? stage.name).join(' → ')}
        </p>
        <details open={guided || undefined} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
          <summary className="cursor-pointer text-sm font-medium">Project key and description</summary>
          <div className="mt-3 space-y-3">
            <Field label="Project key" htmlFor={`${formId}-key`} hint={`Used for issue IDs such as ${key}-1.`}>
              <Input id={`${formId}-key`} minLength={2} maxLength={10} pattern="[A-Z][A-Z0-9]{1,9}" value={customKey} placeholder={suggestedKey} onChange={event => setCustomKey(event.target.value.toUpperCase())} autoCapitalize="characters" />
            </Field>
            <Field label="Description (optional)" htmlFor={`${formId}-description`}>
              <Textarea id={`${formId}-description`} rows={2} maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} />
            </Field>
          </div>
        </details>
        {create.error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{create.error.message}</p>}
      </form>
    </Modal>
  );
}
