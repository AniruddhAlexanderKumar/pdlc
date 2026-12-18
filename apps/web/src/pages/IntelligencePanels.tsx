import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { AdminUser } from '@sv/shared';
import { get } from '../api/client';
import { Button, Card, Input, Select } from '../components/ui';

const link = 'font-semibold text-blue-700 underline dark:text-blue-300';
const date = (value:string|null) => value ? new Date(value).toLocaleDateString() : 'Never';

export function Directory() {
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('all');
  const [page,setPage] = useState(0);
  const result = useQuery({
    queryKey:['sv-admin-directory'], queryFn:()=>get<AdminUser[]>('/admin/users'),
    gcTime:0, retry:false
  });
  if (result.isError) return <Button onClick={()=>void result.refetch()}>Retry account directory</Button>;
  if (!result.data) return <p role="status">Loading users…</p>;
  const term = search.trim().toLowerCase();
  const matches = result.data.filter(u =>
    (filter==='all' || (filter==='disabled' ? u.isDisabled : filter==='admin' ? u.isAdmin : !u.isDisabled)) &&
    [u.name,u.email,...u.workspaces.map(w=>w.name)].some(value=>value.toLowerCase().includes(term)));
  const current = Math.min(page, Math.max(0,Math.ceil(matches.length/15)-1));
  return <section className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">User directory</h2>
      <Link className={link} to="/admin?tab=users">Manage accounts</Link>
    </div>
    <p>For account support only. Includes disabled and demo accounts. Search stays in this tab.</p>
    <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
      <Input type="search" aria-label="Search accounts" placeholder="Name, email or workspace" value={search}
        onChange={e=>{setSearch(e.target.value);setPage(0);}} />
      <Select aria-label="Account filter" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}>
        <option value="all">All accounts</option><option value="enabled">Enabled</option>
        <option value="disabled">Disabled</option><option value="admin">System admins</option>
      </Select>
    </div>
    <p role="status">{matches.length} of {result.data.length} accounts</p>
    <Card className="divide-y divide-slate-200 dark:divide-zinc-700">
      {matches.slice(current*15,current*15+15).map(u=><details key={u.id} className="p-4">
        <summary className="cursor-pointer break-words font-semibold">
          {u.name} · {u.isDisabled ? 'Disabled' : 'Enabled'}{u.isAdmin ? ' · System admin' : ''}
          <span className="mt-1 block font-normal opacity-80">{u.workspaces.length} workspaces · {u.productCount} products created · Last login {date(u.lastLoginAt)}</span>
        </summary>
        <div className="mt-3 space-y-1 break-words">
          <p>{u.email} · Joined {date(u.createdAt)}</p>
          {u.workspaces.map(w=><p key={w.id}>{w.name} · {w.role}</p>)}
        </div>
      </details>)}
      {!matches.length && <p className="p-4">No matching accounts. Try a different search or filter.</p>}
    </Card>
    {matches.length>15 && <div className="flex items-center justify-between">
      <Button size="sm" disabled={!current} onClick={()=>setPage(current-1)}>Previous</Button>
      {current+1} / {Math.ceil(matches.length/15)}
      <Button size="sm" disabled={(current+1)*15>=matches.length} onClick={()=>setPage(current+1)}>Next</Button>
    </div>}
  </section>;
}

type Pipeline = Record<'pending'|'reviewing'|'waiting'|'approved'|'declined'|'priced'|'monthly',number>;
const dollars = (cents:number) => (cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
export function Revenue() {
  const [rate,setRate] = useState(25);
  const result = useQuery({queryKey:['sv-request-pipeline'],gcTime:0,retry:false,refetchInterval:60000,
    queryFn:()=>get<Pipeline>('/intelligence/admin/pipeline')});
  const d=result.data;
  if(result.isError) return <Button onClick={()=>void result.refetch()}>Retry quote summary</Button>;
  if(!d) return <p role="status">Loading quotes…</p>;
  const open=d.pending+d.reviewing+d.waiting;
  return <section className="space-y-5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Subscription opportunities</h2>
      <Link className={link} to="/admin?tab=access-requests">Review access requests</Link>
    </div>
    <div className="grid gap-4 md:grid-cols-3">
      {[['Open requests',open],['Without a USD quote',open-d.priced],['Monthly quoted value',dollars(d.monthly)]].map(([title,value])=>
        <Card key={title} className="p-5"><p>{title}</p><p className="my-2 break-words text-2xl font-semibold">{value}</p></Card>)}
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="space-y-4 p-5">
        <h3 className="font-semibold">All access requests</h3>
        {Object.entries({'Pending review':d.pending,'In review':d.reviewing,'Needs information':d.waiting,'Approved':d.approved,'Declined':d.declined}).map(([label,n])=>
          <p key={label} className="flex justify-between">{label}<strong>{n}</strong></p>)}
      </Card>
      <div className="rounded-2xl bg-slate-900 p-6 text-white">
        <h3>Potential monthly subscriptions</h3>
        <p className="my-3 break-words text-3xl font-semibold">{d.priced ? dollars(d.monthly*rate/100) : 'No open priced requests'}</p>
        <label htmlFor="win-rate">Assumed share of quoted value won · {rate}%</label>
        <input className="my-4 w-full accent-teal-400" id="win-rate" type="range" min="0" max="100" value={rate} onChange={e=>setRate(Number(e.target.value))}/>
        <p className="text-slate-300">Estimate from {d.priced} open USD quotes. No payment or subscription is confirmed by this estimate.</p>
      </div>
    </div>
    <p>Counts requests, including repeat submissions. Each open request uses its proposed quote if available, otherwise its original quote. Longer billing periods use the monthly equivalent. Approved and declined requests are excluded from the estimate.</p>
  </section>;
}
