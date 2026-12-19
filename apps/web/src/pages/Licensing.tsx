import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { get,post,del } from '../api/client';
import { Button, Card, Input, Select } from '../components/ui';

type Release = {id:string;version:number;metric:string;dimension:string;unit:string;cadence:string;approved_at:string|null;withdrawn_at:string|null};
type License = {id:string;version:number;metric:string;organization:string;terms_reference:string;purpose:string;expires_at:string;revoked_at:string|null;reference:string|null;usd_cents:number|null;reads:number};
type Catalog = {sourcesReady:boolean;collection:boolean;enabled:boolean;datasets:Release[];licenses:License[]};
const root='/intelligence/admin';
const usd=(n:number)=>(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const title=(s:string)=>s.replaceAll('_',' ');
export function Licensing(){
  const result=useQuery({queryKey:['sv-licenses'],queryFn:()=>get<Catalog>(root+'/licensing'),gcTime:0,retry:false});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [key,setKey]=useState<{token:string;url:string}>();
  const [search,setSearch]=useState('');
  const [draft,setDraft]=useState<{id:string;cells:{period:string;bucket:string;value:number}[]}>();
  const run=async(fn:()=>Promise<void>)=>{
    setBusy(true);setError('');
    try{await fn();await result.refetch();}
    catch(e){setError(e instanceof Error?e.message:'Unable to save this change.');}
    finally{setBusy(false);}
  };
  const data=result.data;
  if(!data || result.isError) return result.isError ? <Button onClick={()=>void result.refetch()}>Retry licensing</Button> : <p>Loading licenses…</p>;
  const available=data.datasets.filter(d=>d.approved_at&&!d.withdrawn_at);
  const current=(l:License)=>!l.revoked_at&&Date.parse(l.expires_at)>Date.now();
  return <section className="space-y-5 break-words text-sm">
    <h2 className="text-xl font-semibold">Data licensing</h2>
    <p>Only independently approved commercial aggregates can be licensed. Customer accounts and private files stay outside the catalog.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {Object.entries({'Approved versions':available.length,'Unexpired licenses':data.licenses.filter(current).length,
        'Gross receipts recorded':usd(data.licenses.reduce((n,l)=>n+(l.usd_cents??0),0))}).map(([label,value])=>
        <Card key={label} className="p-4">{label}<p className="mt-2 text-xl font-semibold">{value}</p></Card>)}
    </div>
    <p role="status" className="rounded-xl bg-slate-100 p-4 text-slate-800">
      Commercial processing {data.collection?'enabled':'off'} · Analytics API {data.enabled?'enabled':'off'}.
      {' '}Receipts are entered manually after settlement. SV does not charge buyers or verify payment.
    </p>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {key && <Card className="space-y-3 p-5">
      <h3 className="font-semibold">License issued · Save the token now</h3>
      <p>Send the token securely to the contracted buyer. It cannot be retrieved again.</p>
      <code className="block break-all">GET {key.url}</code>
      <code className="block break-all">Authorization: Bearer {key.token}</code>
      <Button onClick={()=>setKey(undefined)}>Hide permanently</Button>
    </Card>}
    <Card className="space-y-3 p-5">
      <h3 className="text-lg font-semibold">Dataset catalog</h3>
      {data.collection && data.sourcesReady ? <Button disabled={busy} onClick={()=>{
        if(window.confirm('Have you reviewed consent and source eligibility for the previous UTC month? This creates an unpublished draft for a second administrator.')) void run(async()=>{
          await post(root+'/category-drafts',{reviewed:true});
        });
      }}>Prepare last month’s category draft</Button> : <p>Category drafts require commercial processing and both verified eligibility sources.</p>}
      {!data.datasets.length && <p>No commercial versions staged. A verified aggregate and independent review are required before listing.</p>}
      {data.datasets.map(d=><div key={d.id} className="space-y-2 border-t py-3">
        <strong>v{d.version} · {title(d.metric)}</strong> · {d.dimension} · {d.cadence} · {d.unit}
        <p>{d.withdrawn_at?'Withdrawn':d.approved_at?'Approved':'Awaiting independent review'}</p>
        {!d.withdrawn_at && <div className="flex flex-wrap gap-2">
          {!d.approved_at && data.collection && <Button disabled={busy} onClick={()=>run(async()=>{
            const r=await get<{cells:{period:string;bucket:string;value:number}[]}>(root+'/datasets/'+d.id+'/review');
            setDraft({id:d.id,cells:r.cells});
          })}>Review version</Button>}
          <Button disabled={busy} variant="secondary" onClick={()=>{
            if(window.confirm('Permanently withdraw version '+d.version+' and revoke every license for it?')) void run(async()=>{
              await del(root+'/catalog/'+d.id);setDraft(undefined);setKey(undefined);
            });
          }}>Withdraw version</Button>
        </div>}
        {data.collection && draft?.id===d.id && !d.withdrawn_at && !d.approved_at && <div className="space-y-2">
          <div className="max-h-56 overflow-auto">{draft.cells.map(c=><p key={c.period+c.bucket}>{c.period} · {c.bucket} · {c.value}</p>)}</div>
          <Button disabled={busy} onClick={()=>{
            if(window.confirm('Have you independently verified consent, eligibility, group sizes, permitted purpose and disclosure risk against source evidence?')) void run(async()=>{
              await post(root+'/datasets/'+d.id+'/approve');setDraft(undefined);
            });
          }}>Approve reviewed version</Button>
        </div>}
      </div>)}
    </Card>
    {data.enabled && available.length>0 && !key && <Card className="p-5">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const fields=Object.fromEntries(new FormData(form)) as Record<string,string>;
        void run(async()=>{
          const license=await post<{token:string}>(root+'/licenses',{
            datasetId:fields.dataset,organization:fields.buyer,termsReference:fields.terms,
            purpose:'analytics',expiresAt:new Date(fields.expiry).toISOString(),
            receipt:{reference:fields.reference,usdCents:Math.round(Number(fields.amount)*100)}
          });
          setKey({token:license.token,url:location.origin+'/api/intelligence/licensed/'+fields.dataset});
          form.reset();
        });
      }}>
        <h3 className="text-lg font-semibold sm:col-span-2">Record paid analytics license</h3>
        <label>Dataset version<Select required name="dataset"><option value="">Select version</option>{available.map(d=><option key={d.id} value={d.id}>v{d.version} · {title(d.metric)}</option>)}</Select></label>
        <label>Buyer organization<Input name="buyer" required maxLength={120}/></label>
        <label>Signed terms reference<Input name="terms" required maxLength={160}/></label>
        <label>Expires at (local time)<Input type="datetime-local" name="expiry" required/></label>
        <label>Settled USD amount<Input type="number" name="amount" required step="0.01" min="0.01" max="10000000"/></label>
        <label>Unique payment reference<Input name="reference" required pattern={'[A-Za-z0-9_\\-]{3,80}'}/></label>
        <label className="sm:col-span-2"><input type="checkbox" required/> I verified the payment, signed agreement and authorization for this buyer.</label>
        <Button disabled={busy} type="submit">Issue expiring license</Button>
      </form>
    </Card>}
    <Card className="space-y-4 p-5">
      <h3 className="text-lg font-semibold">Buyers and licenses</h3>
      <Input type="search" placeholder="Search organizations" aria-label="Search organizations" value={search} onChange={e=>setSearch(e.target.value)}/>
      {!data.licenses.length && <p>No licenses issued.</p>}
      {data.licenses.filter(l=>l.organization.toLowerCase().includes(search.trim().toLowerCase())).map(l=>
        <div key={l.id} className="space-y-2 border-t pt-3">
          <strong>{l.organization} · v{l.version} · {title(l.metric)}</strong>
          <p>{l.purpose} · {l.revoked_at?'Revoked':current(l)?'Unexpired':'Expired'} · {new Date(l.expires_at).toLocaleString()} · {l.reads} API reads</p>
          <p>Terms {l.terms_reference} · {l.usd_cents ? usd(l.usd_cents)+' · '+l.reference : 'No receipt recorded'}</p>
          {current(l) && <Button variant="secondary" disabled={busy} onClick={()=>{
            if(window.confirm('Revoke this license for '+l.organization+' immediately?')) void run(async()=>{
              await del(root+'/licenses/'+l.id);setKey(undefined);
            });
          }}>Revoke access</Button>}
        </div>)}
    </Card>
  </section>;
}
