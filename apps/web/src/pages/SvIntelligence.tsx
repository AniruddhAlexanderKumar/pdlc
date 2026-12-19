import { Licensing } from './Licensing';
import { Operations } from './Operations';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Directory, Revenue } from './IntelligencePanels';
import { Link, useSearchParams } from 'react-router';
import { intelligenceFunnelStages, intelligenceMetrics, intelligenceSections, type IntelligenceSection } from '@sv/shared';
import { ApiError, get } from '../api/client';
import { Button, Card, Input, Select, Spinner } from '../components/ui';

type Cell = {
  datasetId: string; version: number; metric: string; dimension: string;
  cadence: string; unit: string; period: string; bucket: string; value: number;
};
const sections: Record<IntelligenceSection,string> = {
  behaviour:'User Behaviour', development:'Product Development', ai:'AI Interaction',
  journey:'Journey', design:'Design Studio', market:'Market Intelligence'
};
const dimensions = {
  industry:'Industry', product:'Product category', stage:'Development stage',
  feature:'Feature', cohort:'Cohort', category:'Category', overall:'Overall'
};
const labels = { count:'', percent:'%', minutes:' min', days:' days', average:'' };
const format = (value: number, unit: string) => value.toLocaleString() + (labels[unit as keyof typeof labels] ?? '');
const labelBucket = (bucket: string) => bucket === 'overall' ? 'Overall' : bucket.replaceAll('-',' ');

export function SvIntelligencePage() {
  const [params] = useSearchParams();
  const views = {overview:'Overview',users:'Users',products:'Products',revenue:'Revenue',licensing:'Licensing',reports:'Reports'};
  const requested = params.get('view') ?? '';
  const view = Object.hasOwn(views,requested) ? requested : 'overview';
  const [section,setSection] = useState<IntelligenceSection>('behaviour');
  const [metric,setMetric] = useState('daily_active');
  const [dimension,setDimension] = useState('');
  const [bucket,setBucket] = useState('');
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [active,setActive] = useState('');
  const validRange = !from || !to || from <= to;
  const query = new URLSearchParams({ section, metric });
  if (dimension) query.set('dimension',dimension);
  if (from) query.set('from',from);
  if (to) query.set('to',to);
  const source = useQuery({
    queryKey:['sv-intelligence-source'],
    queryFn:() => get<{provider:string; eligibilityViewVisible:boolean; commercialEnabled:boolean}>('/intelligence/admin/source'),
    retry:false, gcTime:0, enabled:view === 'reports'
  });
  const data = useQuery({
    queryKey:['sv-intelligence',query.toString()],
    queryFn:() => get<{cells:Cell[];truncated:boolean;exportEnabled:boolean}>(`/intelligence/admin/dashboard?${query}`),
    enabled:validRange && view === 'reports',
    retry:false
  });
  const metrics: Record<string,string> = intelligenceMetrics[section];
  const metricCells = useMemo(() => data.data?.cells.filter(cell => cell.metric === metric) ?? [],[data.data,metric]);
  const buckets = [...new Set(metricCells.map(cell => cell.bucket))].sort();
  const selectedBucket = buckets.includes(bucket) ? bucket : buckets[0];
  const series = metricCells.filter(cell => cell.bucket === selectedBucket).slice(0,24).reverse();
  const chosen = series.find(cell => cell.period === active) ?? series.at(-1);
  const last = series.at(-1);
  const previous = series.at(-2);
  const max = Math.max(1,...series.map(cell => cell.value));
  const periods = [...new Set(metricCells.map(cell => cell.period))].slice(0,8).reverse();
  const viewed = metricCells.filter(cell => !bucket || cell.bucket === bucket);
  const distribution = metricCells.filter(cell => cell.period === periods.at(-1) && cell.bucket !== 'overall').slice(0,12);
  const funnel = metric === 'funnel';
  if (funnel) distribution.sort((a,b) => intelligenceFunnelStages.indexOf(a.bucket)-intelligenceFunnelStages.indexOf(b.bucket));
  const maxDistribution = Math.max(1,...distribution.map(cell => cell.value));
  const grid = new Map(metricCells.map(cell => [cell.period + ':' + cell.bucket,cell]));
  const disabled = data.error instanceof ApiError && data.error.status === 404;
  const runLabel = funnel ? 'Stage funnel' : metric === 'industries' ? 'Industry distribution'
    : ['development','journey'].includes(section) ? 'Development stage breakdown' : 'Latest reporting period';

  return <main className="min-h-screen bg-slate-50 text-slate-950 dark:bg-zinc-950 dark:text-zinc-50">
    <header className="border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mx-auto flex max-w-screen-2xl flex-wrap items-end justify-between gap-4 px-5 py-5 sm:px-8">
        <div><h1 className="text-2xl font-semibold tracking-tight">SV Intelligence</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-300">Internal activity and reviewed reports across Solution Velocity</p></div>
        <Link to="/admin" className="text-sm font-medium text-blue-700 underline dark:text-blue-300">Back to admin</Link>
      </div>
    </header>
    <div className="mx-auto max-w-screen-2xl space-y-5 px-5 py-5 sm:px-8">
      <nav aria-label="Dashboard pages" className="sticky top-0 z-10 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:grid-cols-6 dark:border-zinc-700 dark:bg-zinc-900">
        {Object.entries(views).map(([key,name])=><Link key={key}
          to={key==='overview' ? '/intelligence' : '/intelligence?view='+key}
          aria-current={view===key ? 'page' : undefined}
          className={'rounded-lg py-3 text-center text-sm font-semibold '+(view===key ? 'bg-blue-700 text-white' : 'hover:bg-slate-100 dark:hover:bg-zinc-800')}>
          {name}
        </Link>)}
      </nav>
      {view==='licensing' ? <Licensing /> : view==='users' ? <Directory /> : view==='revenue' ? <Revenue /> :
        view!=='reports' ? <Operations productsOnly={view==='products'} /> : <>
      <details className="text-sm"><summary className="cursor-pointer">Data source and permissions</summary>
      {source.data ? <p className="text-sm">
        PostgreSQL provider hint · {source.data.provider} · Eligibility view {source.data.eligibilityViewVisible ? 'visible' : 'unavailable'} · Commercial collection flag {source.data.commercialEnabled ? 'on' : 'off'}
      </p> : source.isError ? <p role="status">Source details unavailable.</p> : null}
      </details>
      <div className="border-t pt-6">
        <h2 className="text-xl font-semibold">Approved reports</h2>
        <p className="text-sm opacity-75">These filters apply only to reviewed releases. Live operations above update independently.</p>
      </div>
      <nav aria-label="Intelligence sections" className="flex flex-wrap gap-2">
        {intelligenceSections.map(key => <Button key={key} size="sm" variant={section === key ? 'primary' : 'secondary'}
          aria-pressed={section === key} onClick={() => {
            setSection(key);setMetric(Object.keys(intelligenceMetrics[key])[0]);setDimension('');setBucket('');setActive('');
          }}>{sections[key]}</Button>)}
      </nav>
      <Card className="grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
        <label>Metric<Select value={metric} onChange={event => {setMetric(event.target.value);setBucket('');setActive('');}}>
          {Object.entries(metrics).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </Select></label>
        <label>From<Input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
        <label>To<Input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
        <label>Breakdown<Select value={dimension} onChange={event => {setDimension(event.target.value);setBucket('');setActive('');}}>
          <option value="">Published breakdown</option>
          {Object.entries(dimensions).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </Select></label>
        <label>Group<Select value={bucket} disabled={!buckets.length} onChange={event => {setBucket(event.target.value);setActive('');}}>
          <option value="">All published groups</option>
          {buckets.map(key => <option key={key} value={key}>{labelBucket(key)}</option>)}
        </Select></label>
      </Card>
      {!validRange && <p role="alert">The end date must be on or after the start date.</p>}
      {validRange && data.isLoading && <Spinner label="Loading approved statistics" />}
      {validRange && data.isError && <Card className="space-y-2 p-5">
        <p role="alert">{disabled ? 'SV Intelligence is disabled.' : 'The approved statistics could not be loaded.'}</p>
        {!disabled && <Button variant="secondary" onClick={() => void data.refetch()}>Retry</Button>}
      </Card>}
      {validRange && data.isSuccess && <>
        {data.data.truncated && <p className="text-sm">Showing up to 2,000 approved cells. Narrow the date range to see the rest.</p>}
        {!last ? <Card className="p-8">
          <h2 className="font-semibold">{metrics[metric]}</h2>
          <p role="status" className="mt-2 text-sm text-slate-600 dark:text-zinc-300">Insufficient approved data for these filters.</p>
        </Card> : <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4"><p className="text-sm">{metrics[metric]} · {labelBucket(last.bucket)}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{format(last.value,last.unit)}</p><p className="text-xs">{last.period}</p></Card>
            <Card className="p-4"><p className="text-sm">Change since previous published period</p><p className="mt-1 text-2xl font-semibold tabular-nums">{previous ? `${last.value > previous.value ? '+' : ''}${format(last.value-previous.value,last.unit === 'percent' ? 'points' : last.unit)}${last.unit === 'percent' ? ' pp' : ''}` : 'Insufficient data'}</p></Card>
            <Card className="p-4"><p className="text-sm">Published cadence</p><p className="mt-1 text-2xl font-semibold capitalize">{last.cadence}</p><p className="text-xs">Dataset version {last.version}</p></Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card className="space-y-3 p-5" aria-label="Historical trend">
              <h2 className="font-semibold">Historical trend</h2>
              <p aria-live="polite" className="text-sm text-slate-600 dark:text-zinc-300">{chosen?.period} · {format(chosen?.value ?? 0,last.unit)}</p>
              <div className="flex h-36 items-end gap-1 border-b border-slate-300 dark:border-zinc-700">
                {series.map(cell => <button key={cell.period} type="button" aria-pressed={chosen?.period === cell.period}
                  aria-label={`${cell.period}: ${format(cell.value,cell.unit)}`} title={`${cell.period} · ${format(cell.value,cell.unit)}`}
                  onFocus={() => setActive(cell.period)} onClick={() => setActive(cell.period)}
                  className="min-w-0 flex-1 rounded-t bg-blue-300 hover:bg-blue-600 aria-pressed:bg-blue-700 dark:bg-blue-800 dark:aria-pressed:bg-blue-400"
                  style={{height:`${Math.max(3,cell.value/max*100)}%`}} />)}
              </div>
              <div className="flex justify-between text-xs"><span>{series[0]?.period}</span><span>{last.period}</span></div>
            </Card>
            <Card className="space-y-3 p-5">
              <h2 className="font-semibold">{runLabel}</h2>
              {distribution.length ? distribution.map(cell => <div key={cell.bucket} className="space-y-1 text-xs">
                <div className="flex justify-between gap-2"><span>{labelBucket(cell.bucket)}</span><span>{format(cell.value,cell.unit)}</span></div>
                <div className={funnel ? 'flex h-4 justify-center' : 'h-2 rounded bg-slate-100 dark:bg-zinc-800'}>
                  <div className="h-full rounded bg-teal-600" style={{width:`${cell.value/maxDistribution*100}%`}} />
                </div>
              </div>) : <p className="text-sm">Insufficient data for a group breakdown.</p>}
            </Card>
          </div>
          {buckets.length > 1 && <Card className="overflow-x-auto p-5">
            <h2 className="mb-3 font-semibold">{metric === 'retention' ? 'Retention matrix' : 'Group activity heatmap'}</h2>
            <table className="w-full text-sm"><thead><tr><th scope="col" className="text-left">Group</th>
              {periods.map(period => <th scope="col" key={period} className="px-2 pb-2 text-right">{period}</th>)}</tr></thead>
              <tbody>{buckets.slice(0,12).map(key => <tr key={key}><th scope="row" className="text-left font-medium">{labelBucket(key)}</th>
                {periods.map(period => {const cell = grid.get(period + ':' + key); return <td key={period} className="px-2 py-1 text-right tabular-nums"
                  style={cell ? {backgroundColor:`rgb(14 165 233 / ${Math.min(.32,.06+cell.value/Math.max(max,maxDistribution)*.22)})`} : undefined}>
                  {cell ? format(cell.value,cell.unit) : '—'}</td>;})}
              </tr>)}</tbody>
            </table>
          </Card>}
          <Card className="overflow-x-auto p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Approved data</h2>
              {data.data.exportEnabled && <a className="text-sm underline" href={`/api/intelligence/admin/datasets/${last.datasetId}/export`}>Download dataset version {last.version}</a>}</div>
            <table className="w-full text-left text-sm"><thead><tr>{['Period','Group','Value','Dataset version'].map(label => <th scope="col" key={label} className="p-2">{label}</th>)}</tr></thead>
              <tbody>{viewed.slice(0,80).map(cell => <tr key={cell.period+':'+cell.bucket} className="border-t border-slate-200 dark:border-zinc-800">
                <td className="p-2">{cell.period}</td><td className="p-2">{labelBucket(cell.bucket)}</td><td className="p-2 tabular-nums">{format(cell.value,cell.unit)}</td><td className="p-2">{cell.version}</td>
              </tr>)}</tbody>
            </table>
            {viewed.length > 80 && <p className="mt-2 text-sm text-slate-600 dark:text-zinc-300">Showing the latest 80 rows. Filter by date or group for earlier rows.</p>}
          </Card>
        </>}
      </>}
      </>}
    </div>
  </main>;
}
