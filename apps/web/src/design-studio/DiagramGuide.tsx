import {useState} from 'react';
import type {DiagramSource} from '@sv/shared';
import {Button,Input,Select} from '../components/ui';
import {useProjectJourney} from '../api/projectJourney';

const guides={
  electronics:['Component','Input / output','Signal or interface','Firmware responsibility','Enclosure reference'],
  service:['Customer action','Visible response','Internal handoff','Responsible person','Decision or exception'],
  research:['Research question','Variable','Measurement method','Data source','Analysis and limitations'],
  hybrid:['Subsystem','Interface owner','Input','Output','Integration check'],
  mechanical:['Component','Joint or fit','Material','Fabrication decision','Inspection reference'],
  software:['User action','Screen','System response','Failure path','Recovery'],
  physical:['Part','Function','Material','Supplier reference','Quality check']
};
type Guide=keyof typeof guides;
export function DiagramGuide({projectId,source,change,locked}:{projectId:string;source:DiagramSource;change:(s:DiagramSource)=>void;locked:boolean}){
  const profile=useProjectJourney(projectId).data?.journey.adaptiveProfile;
  const [choice,setChoice]=useState<Guide>();
  const suggested=profile?.category==='marketplace'?'service':profile?.category==='digital'?'software':profile?.category;
  const type=choice??(suggested&&suggested!=='other'?suggested:'physical');
  const [values,setValues]=useState<string[]>([]);
  const labels=guides[type];
  const docs=source.entries??[];
  return <details className="rounded-lg border p-3 text-sm">
    <summary>Document {type} work · {docs.length} records</summary>
    <p className="py-2">Planning notes only. Record actual results and professional reviews in Journey.</p>
    <fieldset disabled={locked} className="space-y-2">
      <label>Record type<Select value={type} onChange={e=>{setChoice(e.target.value as Guide);setValues([]);}}>
        {Object.keys(guides).map(k=><option key={k}>{k}</option>)}</Select></label>
      <div className="grid gap-2 sm:grid-cols-3">
        {labels.map((label,i)=><label key={label}>{label}<Input value={values[i]??''} maxLength={120}
          onChange={e=>{const v=[...values];v[i]=e.target.value;setValues(v);}}/></label>)}
      </div>
      <Button disabled={docs.length>=40||!values[0]?.trim()||!values[1]?.trim()||source.nodes.length>=100}
        onClick={()=>{
          const id=crypto.randomUUID(),index=source.nodes.length;
          const fields=labels.map((label,i)=>({label,value:values[i]?.trim()||''}));
          change({...source,entries:[...docs,{id,type,fields}],nodes:[...source.nodes,{id,label:fields[0].value,
            x:40+index%8*230,y:40+Math.floor(index/8)*88}]});setValues([]);
        }}>Add record and box</Button>
    </fieldset>
    {docs.map(record=><article key={record.id} className="mt-2 border-t py-2">
      <strong>{record.type} · {source.nodes.find(n=>n.id===record.id)?.label??'Unlinked record'}</strong>
      {record.fields.map((field,i)=><label key={i} className="mt-1 block">{field.label}
        <Input disabled={locked} maxLength={120} value={field.value} onChange={e=>change({...source,entries:docs.map(d=>d===record?
          {...d,fields:d.fields.map(f=>f===field?{...f,value:e.target.value}:f)}:d)})}/></label>)}
      <Button disabled={locked} variant="secondary" onClick={()=>change({...source,entries:docs.filter(d=>d!==record)})}>Remove record</Button>
    </article>)}
  </details>;
}
