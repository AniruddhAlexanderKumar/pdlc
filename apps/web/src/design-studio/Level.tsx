import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import type {DesignLevel} from '@sv/shared';
import {get,put} from '../api/client';
import {useSession} from '../api/hooks';

const labels={beginner:'Beginner — Guide me',intermediate:'Intermediate — Give me more control',advanced:'Advanced — Full control'};
type Setting={level:DesignLevel|null};
export function useDesignLevel(project?:string|null){
  const me=useSession(),qc=useQueryClient();
  const key=['studio-level',me.workspace.id,me.user.id,project];
  const path='/designs/preferences/'+project;
  const read=useQuery({queryKey:key,queryFn:()=>get<Setting>(path),enabled:!!project&&!me.demo,retry:false});
  const save=useMutation({mutationFn:async(level:DesignLevel)=>{
    const saved=await put<Setting>(path,{level});
    await qc.cancelQueries({queryKey:key});
    qc.setQueryData(key,saved);
  }});
  return {level:read.data?.level??'beginner',read,save};
}
export function DesignLevelBar({project}:{project:string}){
  const {level,read,save}=useDesignLevel(project);
  const first=read.data?.level===null;
  if(read.isLoading)return null;
  return <section className="my-2 rounded-xl border border-sky-300/60 p-3 text-sm" aria-label="Design preferences">
    {first?<fieldset disabled={save.isPending}>
      <legend className="mb-2 font-semibold">How would you like to design?</legend>
      <div className="flex flex-wrap gap-2">{(Object.keys(labels) as DesignLevel[]).map(k=>
        <button key={k} type="button" className="min-h-11 rounded-lg border px-3 hover:border-sky-500" onClick={()=>save.mutate(k)}>{labels[k]}</button>)}
        <button type="button" className="min-h-11 px-3 underline" onClick={()=>save.mutate('beginner')}>Skip for now</button></div>
      <p className="mt-2">Beginner is the default. You can change tools here without changing your design.</p>
    </fieldset>:<label>Design level <select aria-label="Design level" className="max-w-full rounded border bg-transparent p-2" disabled={save.isPending} value={level}
      onChange={e=>save.mutate(e.target.value as DesignLevel)}>{Object.entries(labels).map(([v,text])=><option key={v} value={v}>{text}</option>)}</select></label>}
    {read.isError&&<button type="button" onClick={()=>read.refetch()}>Could not load settings. Retry</button>}
    {save.error&&<p role="alert">Could not save your choice. Please try again.</p>}
  </section>;
}
