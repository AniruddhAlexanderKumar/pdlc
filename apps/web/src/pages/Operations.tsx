import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { get } from '../api/client';
import { Button, Card } from '../components/ui';

type Counts = Record<string,number> | null;
type Snapshot = {
  refreshed:string; accounts:number; signups:number; previous:number; daily:number; weekly:number;
  monthly:number; cohort:number; retained:number; projects:number; tracked:number; finished:number;
  quiet:number; products:number; sourced:number; materials:number; quoted:number; suppliers:number;
  trend:{label:string;value:number}[]; features:Counts; categories:Counts; stages:Counts;
};
const fmt = (n:number) => n.toLocaleString();
function Bars({title,counts,empty}:{title:string;counts:Counts;empty:string}) {
  const rows = Object.entries(counts ?? {}).sort((a,b)=>b[1]-a[1]);
  return <Card className="min-w-0 p-5">
    <h3 className="mb-4 font-semibold">{title}</h3>
    {!rows.length && <p className="text-sm opacity-75">{empty}</p>}
    {rows.map(([label,n]) => <div key={label} className="mt-3 text-sm">
      <div className="flex justify-between gap-3"><span>{label}</span><strong>{fmt(n)}</strong></div>
      <div className="mt-1 h-1.5 rounded bg-slate-200 dark:bg-zinc-700">
        <div className="h-full rounded bg-blue-600 dark:bg-blue-400" style={{width:100*n/rows[0][1]+'%'}} />
      </div>
    </div>)}
  </Card>;
}

export function Operations({productsOnly}:{productsOnly:boolean}) {
  const result = useQuery({
    queryKey:['sv-internal-operations'], queryFn:()=>get<Snapshot>('/intelligence/admin/operations'),
    gcTime:0, retry:false, refetchInterval:60000, staleTime:15000
  });
  const d = result.data;
  const refresh = <Button size="sm" variant="secondary" loading={result.isFetching}
    onClick={()=>void result.refetch()}>Refresh activity</Button>;
  if (result.isError) return <Card className="p-4"><p role="alert">Unable to load live activity. Check your admin session and try again.</p>{refresh}</Card>;
  if (!d) return <p role="status">Loading SV activity…</p>;
  const peak = Math.max(1,...d.trend.map(x=>x.value));
  const cards = [
    ['Daily active users',fmt(d.daily),'Today · UTC'],
    ['Weekly active users',fmt(d.weekly),'Last 7 calendar days'],
    ['Monthly active users',fmt(d.monthly),'Last 30 calendar days'],
    ['Enabled accounts',fmt(d.accounts),fmt(d.signups)+' joined in 30 days vs '+fmt(d.previous)+' previously'],
    ['30-day retention',d.cohort ? (100*d.retained/d.cohort).toFixed(1)+'%' : '—',
      d.cohort ? fmt(d.retained)+' of '+fmt(d.cohort)+' previously active users returned' : 'No prior active users'],
    ['Open projects',fmt(d.projects),'Excludes archived projects'],
    ['Journeys completed',fmt(d.finished)+' / '+fmt(d.tracked),'All remaining activities complete'],
    ['Inactive journeys',fmt(d.quiet),'Incomplete with no project or activity edits for 30 days']
  ];
  return <section aria-label="Internal operations" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-semibold">{productsOnly ? 'Products and sourcing' : 'Live operations'}</h2>
        <p className="text-xs opacity-75">Internal use only · Updated {new Date(d.refreshed).toLocaleString()} · Refreshes every minute</p>
      </div>{refresh}
    </div>
    {!productsOnly && <>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(([label,value,detail])=><Card key={label} className="p-4">
        <p className="text-sm font-medium">{label}</p>
        <p className="my-1 text-2xl font-semibold tabular-nums">{value}</p>
        <p className="text-xs leading-5 opacity-75">{detail}</p>
      </Card>)}
    </div>
    <Card className="p-5">
      <h3 className="font-semibold">Daily activity · 14 days</h3>
      <div className="mt-5 grid grid-cols-7 gap-2 md:grid-cols-[repeat(14,minmax(0,1fr))]">
        {d.trend.map(day=><div key={day.label} className="text-center text-[11px] tabular-nums sm:text-xs">
          <div className="flex h-20 items-end justify-center">
            <div className="w-3/5 max-w-10 rounded-t bg-teal-600" style={{height:100*day.value/peak+'%'}} />
          </div>
          <strong className="block border-t pt-1" title={String(day.value)}>{Intl.NumberFormat('en',{notation:'compact'}).format(day.value)}</strong>
          <time dateTime={day.label}>{day.label.slice(5)}</time>
        </div>)}
      </div>
      <p className="mt-4 text-xs leading-5 opacity-75">Counts distinct enabled accounts with a recorded login, page view, action or interaction. Includes staff and excludes demo guests. Windows include today. Consent settings and event retention affect coverage. Zero means no qualifying activity recorded.</p>
    </Card>
    <div className="grid gap-4 lg:grid-cols-2">
      <Bars title="Feature visitors · 30 days" counts={d.features} empty="No signed-in page views for tracked tools." />
      <Card className="space-y-4 p-5 text-sm">
        <h3 className="font-semibold">Explore SV</h3>
        <Link to="?view=products" className="block underline">{fmt(d.products)} products · View categories and stages</Link>
        <Link to="?view=users" className="block underline">Find a user or workspace</Link>
        <Link to="?view=revenue" className="block underline">Review subscription quotes</Link>
      </Card>
    </div>
    </>}
    {productsOnly && <>
    <div className="grid gap-4 lg:grid-cols-2">
      <Bars title={'Product categories · '+fmt(d.products)+' products'} counts={d.categories} empty="No products in active inventory." />
      <Bars title="Products by stage" counts={d.stages} empty="No stages recorded." />
    </div>
    <Card className="p-5">
      <h3 className="font-semibold">Material and supplier coverage</h3>
      <p className="mt-2 text-sm">{fmt(d.sourced)} products use {fmt(d.materials)} distinct materials. {fmt(d.quoted)} of those materials have quotes from {fmt(d.suppliers)} distinct suppliers.</p>
      <p className="mt-2 text-xs opacity-75">Inventory excludes demo workspaces and archived projects. Quotes indicate sourcing activity, not purchases.</p>
    </Card>
    </>}
    <div className="flex flex-wrap gap-5 text-sm font-semibold text-blue-700 underline dark:text-blue-300">
      <Link to="/admin?tab=users">Manage users</Link>
      <Link to="/admin?tab=analytics">Server analytics</Link>
    </div>
  </section>;
}
