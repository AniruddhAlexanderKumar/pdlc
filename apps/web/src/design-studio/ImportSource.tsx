import {useState} from 'react';
import {post} from '../api/client';
import {Button} from '../components/ui';
import type {DiagramSource} from '@sv/shared';

export function ImportSource({id,apply,disabled}:{id:string;apply:(value:DiagramSource)=>void;disabled:boolean}){
  const [pending,setPending]=useState<DiagramSource>();
  const [error,setError]=useState('');
  return <details className="text-sm"><summary>Import SV JSON</summary>
    <p>Choose the same document type. Applying the import replaces this draft and starts autosave. Saved versions remain available.</p>
    <input className="block max-w-full" type="file" accept=".json" aria-label="SV JSON file" disabled={disabled}
      onChange={async e=>{
        const file=e.target.files?.[0];setPending(undefined);setError('');
        if(!file)return;
        try{
          if(file.size>195000)throw Error('Choose a file under 195 KB.');
          const input=JSON.parse(await file.text());
          const data=await post<{source:DiagramSource}>('/designs/'+id+'/check-import',{source:input.source??input});
          setPending(data.source);
        }catch(err){setError(err instanceof Error?err.message:'Invalid file');}
      }}/>
    {error&&<p role="alert">{error}</p>}
    {pending&&<Button type="button" disabled={disabled} onClick={()=>{apply(pending);setPending(undefined);}}>
      Apply import · {pending.screens?pending.screens.length+' screens':pending.nodes.length+' boxes'}
    </Button>}
  </details>;
}
