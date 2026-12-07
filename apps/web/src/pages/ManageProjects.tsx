import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router';
import type { Project } from '@sv/shared';
import { get, patch } from '../api/client';
import { useSession } from '../api/hooks';
import { NewProjectModal } from '../components/journey/NewProjectModal';
import { Button, Card, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui';

export function ManageProjectsPage() {
  const me = useSession();
  if (me.demo || me.workspace.mode !== 'team' || me.workspace.role === 'member') return <Navigate to="/projects" replace />;
  return <ManageProjects key={me.workspace.id} />;
}

function ManageProjects() {
  const qc = useQueryClient();
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Project | null>(null);
  const [creating, setCreating] = useState(false);
  const save = useMutation({
    mutationFn: ({ id, name, description }: Project) =>
      patch<Pick<Project,'id'|'name'|'description'|'updatedAt'>>(`/projects/${id}/settings`, { name, description }),
    onSuccess: updated => {
      qc.setQueryData<Project[]>(['projects'], existing => existing?.map(item => item.id === updated.id ? { ...item, ...updated } : item));
      void qc.invalidateQueries({ queryKey: ['projects'] });
      setEditing(null);
    }
  });
  const visible = projects.data?.filter(project => `${project.name} ${project.key}`.toLowerCase().includes(search.trim().toLowerCase()));
  function edit(project: Project) {
    save.reset();
    setEditing(project);
  }
  return <>
    <PageHeader title="Manage projects" subtitle="Create projects or update their details for your team."
      actions={<Button onClick={() => setCreating(true)}>New project</Button>} />
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <Link to="/" className="text-sm font-medium text-blue-700 underline dark:text-blue-300">Back to Journey</Link>
      <Input aria-label="Search team projects" placeholder="Search by project name or code" value={search} onChange={event => setSearch(event.target.value)} />
      {projects.isLoading && <Spinner label="Loading team projects" />}
      {projects.isError && <div role="alert"><p>Could not load team projects.</p><Button variant="secondary" onClick={() => void projects.refetch()}>Retry</Button></div>}
      {projects.isSuccess && !visible?.length && <p>{search.trim() ? 'No projects match your search.' : 'Your team has no projects yet.'}</p>}
      {visible?.map(project => <Card key={project.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{project.key}</p>
          <h2 className="break-words font-semibold">{project.name}</h2>
          {project.description && <p className="mt-1 line-clamp-2 break-words text-sm text-zinc-600 dark:text-zinc-300">{project.description}</p>}
        </div>
        <div className="flex items-center gap-3">
          <Link className="text-sm font-medium text-blue-700 underline dark:text-blue-300" to={`/?project=${project.id}`}>Open Journey</Link>
          <Button variant="secondary" size="sm" onClick={() => edit(project)}>Edit details</Button>
        </div>
      </Card>)}
    </div>
    {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={() => setCreating(false)} />}
    {editing && <Modal title="Edit project details" onClose={() => { if (!save.isPending) setEditing(null); }}
      footer={<><Button variant="secondary" disabled={save.isPending} onClick={() => setEditing(null)}>Cancel</Button>
        <Button type="submit" form="project-details" disabled={!editing.name.trim()} loading={save.isPending}>Save changes</Button></>}>
      <form id="project-details" className="space-y-3" onSubmit={event => {
        event.preventDefault();
        if (!save.isPending && editing.name.trim()) save.mutate(editing);
      }}>
        <label className="block text-sm">Project name<Input required maxLength={120} disabled={save.isPending} value={editing.name}
          onChange={event => setEditing({ ...editing, name:event.target.value })} /></label>
        <label className="block text-sm">Project description<Textarea rows={4} maxLength={2000} disabled={save.isPending} value={editing.description}
          onChange={event => setEditing({ ...editing, description:event.target.value })} /></label>
        {save.error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{save.error.message}</p>}
      </form>
    </Modal>}
  </>;
}
