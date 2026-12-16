import {useEffect,useRef,useState} from 'react';
import type {DesignDocument} from '@sv/shared';
import {useSession} from '../api/hooks';
import {Button} from '../components/ui';

// Per-tab copies avoid one concurrent editor clearing a different editor's changes.
export function Recovery<T>({doc,draft,dirty,apply}:{doc:DesignDocument;draft:T;dirty:boolean;apply:(value:T)=>void}){
  const {user,workspace}=useSession();
  const key=['sv-recovery',workspace.id,user.id,doc.projectId,doc.id].join(':');
  const [old,setOld]=useState<{revision:number;value:T}|null>(()=>{
    try{return JSON.parse(sessionStorage.getItem(key)??'null');}catch{return null;}
  });
  const wrote=useRef(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!doc.canEdit||old)return;
    try{
      if(dirty){
        sessionStorage.setItem(key,JSON.stringify({revision:doc.headRevision,value:draft}));
        wrote.current=true;
      }else if(wrote.current){sessionStorage.removeItem(key);wrote.current=false;}
    }catch{setFailed(true);}
  },[key,dirty,draft,doc.headRevision,old,doc.canEdit]);
  if(!doc.canEdit)return null;
  if(failed)return <p role="alert">This tab cannot keep a recovery copy. Save before leaving.</p>;
  if(!old)return null;
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <p>Unsaved draft from version {old.revision}. Keep a copy before working on a newer version.</p>
    {old.revision===doc.headRevision&&!dirty&&<Button onClick={()=>{apply(old.value);setOld(null);}}>Recover draft</Button>}
    <Button variant="secondary" onClick={()=>{
      const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(old)],{type:'application/json'}));
      link.download='local-draft.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }}>Export recovery copy</Button>
    <Button variant="secondary" onClick={()=>{sessionStorage.removeItem(key);setOld(null);}}>Discard local draft</Button>
  </div>;
}
