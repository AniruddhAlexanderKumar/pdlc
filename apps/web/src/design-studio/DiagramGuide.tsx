import {studioKits} from '@sv/shared';
import {useDesignLevel} from './Level';
import {useState} from 'react';
import type {DiagramSource} from '@sv/shared';
import {Button,Input,Select} from '../components/ui';
import {useProjectJourney} from '../api/projectJourney';

const guides={
  other:['Concept','Purpose','Inputs','Output','Uncertainty'],
  digital:['System','Data source','Access boundary','Processing','Failure response'],
  marketplace:['Participant','Request','Matching rule','Fulfilment','Dispute handling'],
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
  const type=choice??profile?.category??'other';
  const {level}=useDesignLevel(projectId);
  const [name,...steps]=studioKits[type];
  function start(){
    const nodes=steps.map((label,i)=>({id:crypto.randomUUID(),label,x:40+i*250,y:100}));
    change({...source,nodes,edges:nodes.slice(1).map((n,i)=>({id:crypto.randomUUID(),from:nodes[i].id,to:n.id,label:''}))});
  }
  const [values,setValues]=useState<string[]>([]);
  const labels=guides[type];
  const docs=source.entries??[];
  return <>
    {level==='beginner'&&<p className="text-sm">Add a box for each step. Connect them to show what happens next. Open the record below to explain a decision.</p>}
    {type==='electronics' && <p className="text-sm">Document signals and components here. Electrical simulation requires a separate tool.</p>}
    {!source.nodes.length&&<Button disabled={locked} onClick={start}>Start {name}</Button>}
    {level!=='beginner'&&<p>{source.nodes.length} boxes · {source.edges.length} connections · {docs.length} records</p>}
    {level==='advanced'&&<p>{docs.filter(d=>!source.nodes.some(n=>n.id===d.id)).length} records without linked boxes</p>}
    <details className="rounded-lg border p-3 text-sm">
    <summary>Document {type} work · {docs.length} records</summary>
    <p className="py-2">Record {labels.slice(0,3).join(' · ')}. Planning notes only. Record actual results and professional reviews in Journey.</p>
    <fieldset disabled={locked} className="space-y-2">
      <label>Record type<Select value={type} onChange={e=>{setChoice(e.target.value as Guide);setValues([]);}}>
        {Object.keys(guides).map(k=><option key={k}>{k}</option>)}</Select></label>
      <div className="grid gap-2 sm:grid-cols-3">
        {labels.map((label,i)=>{
          const field=<label key={label}>{label}<Input value={values[i]??''} maxLength={120}
            onChange={e=>{const v=[...values];v[i]=e.target.value;setValues(v);}}/></label>;
          return i<2?field:<details key={label} open={level==='advanced'||(level==='intermediate'&&i<4)}><summary>{label} details</summary>{field}</details>;
        })}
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
  </details></>;
}
