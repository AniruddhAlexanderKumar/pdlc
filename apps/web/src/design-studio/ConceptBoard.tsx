import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, patch, post } from '../api/client';
import { useSession } from '../api/hooks';
import type { ProjectDesign } from '../api/journeyRecords';
import { Button, Input, Modal, Select, Textarea } from '../components/ui';

const lanes = { ideas:'Ideas', review:'In review', selected:'Selected' } as const;
type Lane = keyof typeof lanes;
type Card = { id: string; title:string; notes:string; color:string; lane:Lane; designId:string|null; revision:number|null; designTitle?:string; author?:string; canEdit:boolean; hasImage:boolean };
const colors = ['#2563eb','#0f766e','#7c3aed','#be185d','#b45309','#475569'];
const blank = { title:'', notes:'', color:colors[0], lane:'ideas' as Lane, designId:null as string|null };
const boardLink = 'text-sm font-medium text-blue-700 underline dark:text-blue-300';
export function ConceptBoard({ projectId, designs }: { projectId:string; designs:ProjectDesign[] }) {
  const qc = useQueryClient();
  const actor = useSession();
  const [form,setForm] = useState<(typeof blank & {id?:string; image?:string|null}) | null>(null);
  const [imageError,setImageError] = useState('');
  const [readingImage,setReadingImage] = useState(false);
  const path = `/studio/projects/${projectId}/concepts`;
  const queryKey = ['studio-concepts',actor.workspace.id,projectId];
  const cards = useQuery({queryKey,queryFn:() => get<Card[]>(path)});
  const save = useMutation({
    mutationFn: (value: NonNullable<typeof form>) => {
      const {id,designId,...fields} = value;
      if (id) return patch(path+'/'+id,fields);
      const design = designs.find(item => item.id === designId);
      return post(path,{...fields,designId:design?.id ?? null,revision:design?.revision ?? null});
    },
    onSuccess: () => { setForm(null); void qc.invalidateQueries({queryKey}); }
  });
  function edit(card?: Card) {
    save.reset();
    setImageError('');
    setForm(card ? {id:card.id,title:card.title,notes:card.notes,color:card.color,lane:card.lane,designId:card.designId} : blank);
  }
  return <section aria-label="Concept board" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Concept board</h2><p className="text-sm text-zinc-600 dark:text-zinc-400">Collect ideas, review options, and keep selected concepts with their designs.</p></div>
      <Button onClick={() => edit()}>Add concept</Button>
    </div>
    {cards.isPending && <p role="status">Loading concepts…</p>}
    {cards.isError && <div role="alert"><p>{cards.error.message}</p><Button variant="secondary" onClick={() => void cards.refetch()}>Retry</Button></div>}
    {cards.isSuccess && <div className="grid gap-3 lg:grid-cols-3">
      {(Object.keys(lanes) as Lane[]).map(lane => {
        const items = cards.data.filter(card => card.lane === lane);
        return <section key={lane} className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-100/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
          <h3 className="flex items-center justify-between font-semibold">{lanes[lane]} <span className="text-sm font-normal text-zinc-500">{items.length}</span></h3>
          {items.length === 0 && <p className="text-sm text-zinc-600 dark:text-zinc-400">No concepts yet.</p>}
          {items.map(card => <article key={card.id} className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950">
            <div className="h-2" style={{backgroundColor:card.color}} />
            {card.hasImage && <img loading="lazy" alt={card.title + ' reference'} src={`/api${path}/${card.id}/image`} className="aspect-[3/2] w-full object-contain bg-zinc-100 dark:bg-zinc-900" />}
            <div className="space-y-2 p-3">
              <h4 className="break-words font-semibold">{card.title}</h4>
              {card.notes && <p className="whitespace-pre-wrap break-words text-sm">{card.notes}</p>}
              {card.designId && <Link className={boardLink} to={`/designs/${card.designId}/review?version=${card.revision}`}>{card.designTitle} · Version {card.revision}</Link>}
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400"><span>{card.author ?? 'Former member'}</span>
                {card.canEdit && (card.lane !== 'selected' || actor.workspace.role !== 'member') && <Button onClick={() => edit(card)} size="sm" variant="ghost">Edit concept</Button>}</div>
            </div>
          </article>)}
        </section>;
      })}
    </div>}
    {form && <Modal title={form.id ? 'Edit concept' : 'New concept'} onClose={() => { if (!save.isPending && !readingImage) setForm(null); }}
      footer={<Button type="submit" form="concept-form" loading={save.isPending} disabled={!form.title.trim() || readingImage}>Save concept</Button>}>
      <form id="concept-form" className="space-y-3" onSubmit={event => { event.preventDefault(); if (!save.isPending && !readingImage) save.mutate(form); }}>
        <label className="block text-sm">Title<Input required maxLength={100} value={form.title} onChange={e => setForm({...form,title:e.target.value})} /></label>
        <label className="block text-sm">Notes<Textarea rows={3} maxLength={1800} value={form.notes} onChange={e => setForm({...form,notes:e.target.value})} /></label>
        <label className="block text-sm">Board column<Select value={form.lane} onChange={e => setForm({...form,lane:e.target.value as Lane})}>
          {Object.entries(lanes).filter(([key]) => key !== 'selected' || actor.workspace.role !== 'member').map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </Select></label>
        <fieldset><legend className="mb-2 text-sm">Color swatch</legend><div className="flex gap-2">
          {colors.map(color => <button key={color} type="button" aria-label={color} aria-pressed={form.color===color}
            onClick={() => setForm({...form,color})} className="size-8 rounded-full border-2 border-white ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-blue-600 dark:border-zinc-900" style={{backgroundColor:color}} />)}
        </div></fieldset>
        <label className="block text-sm">Reference image (optional)<input type="file" disabled title="Images disabled pending security review" accept="image/jpeg,image/png,image/webp"
          className="mt-1 block max-w-full" onChange={async event => {
            const file = event.target.files?.[0];
            if (!file) return;
            setImageError('');setReadingImage(true);
            try {
              const image = await makeReferenceImage(file);
              setForm(previous => previous ? {...previous,image} : previous);
            } catch (error) {
              setImageError(error instanceof Error ? error.message : 'Could not load that image.');
            } finally {setReadingImage(false);}
          }} /></label>
        {imageError && <p role="alert" className="text-sm text-rose-700">{imageError}</p>}
        {form.image && <img alt="Reference preview" src={form.image} className="h-24 rounded object-contain" />}
        {form.image !== null && (form.image || cards.data?.find(card => card.id === form.id)?.hasImage) &&
          <Button size="sm" variant="ghost" disabled={readingImage || save.isPending} onClick={() => setForm({...form,image:null})}>Remove reference image</Button>}
        {!form.id && <label className="block text-sm">Pin a saved design (optional)<Select value={form.designId ?? ''} onChange={e => setForm({...form,designId:e.target.value || null})}>
          <option value="">No design</option>{designs.filter(item => item.kind !== 'sketch').map(item => <option key={item.id} value={item.id}>{item.label} · Version {item.revision}</option>)}
        </Select></label>}
        {save.error && <p role="alert" className="text-sm text-rose-700">{save.error.message}</p>}
      </form>
    </Modal>}
  </section>;
}

async function makeReferenceImage(file: File) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8*1024*1024) {
    throw new Error('Choose a JPEG, PNG or WebP up to 8 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser could not prepare the image.');
    for (const edge of [720,480,320]) {
      const ratio = Math.min(1,edge / Math.max(bitmap.width,bitmap.height));
      canvas.width = Math.max(1,Math.round(bitmap.width*ratio));
      canvas.height = Math.max(1,Math.round(bitmap.height*ratio));
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const data = canvas.toDataURL('image/jpeg',.75);
      if (data.length <= 120_000) return data;
    }
    throw new Error('Choose a smaller reference image.');
  } finally {bitmap.close();}
}
