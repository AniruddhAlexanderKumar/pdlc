import { categoryQuery } from './category-query.js';
import { prepareDataset } from './policy.js';
import { sql } from 'kysely';
import type { IntelligenceQuery, IntelligenceSection } from '@sv/shared';
import { db, type Db } from '../../db/index.js';
import { badRequest, conflict, notFound } from '../../lib/http.js';
import type { PreparedDataset } from './policy.js';

export type ReleasedCell = {
  datasetId: string; version: number; section: IntelligenceSection; metric: string; dimension: string;
  cadence: string; unit: string; period: string; bucket: string; value: number;
};

export async function stageDataset(data: PreparedDataset, actorId: string) {
  return db.transaction().execute(async trx => {
    const { rows: [item] } = await sql<{id:string;version:number}>`
      INSERT INTO sv_intelligence.datasets (scope,section,metric,dimension,cadence,unit,provenance,staged_by)
      VALUES (${data.scope},${data.section},${data.metric},${data.dimension},${data.cadence},${data.unit},${data.provenance},${actorId}::uuid)
      RETURNING id,version
    `.execute(trx);
    await sql`
      INSERT INTO sv_intelligence.cells (dataset_id,period,bucket,value)
      SELECT ${item.id}::uuid,period,bucket,value FROM jsonb_to_recordset(${JSON.stringify(data.cells)}::jsonb)
      AS cell(period date,bucket text,value numeric)
    `.execute(trx);
    await audit(trx,'staged',item.id,actorId);
    return item;
  });
}

export async function approveDataset(id: string, reviewer: string, allowCommercial: boolean) {
  return db.transaction().execute(async trx => {
    const { rows: [draft] } = await sql<{
      scope:string;section:string;metric:string;dimension:string;unit:string;cadence:string;staged_by:string|null;first_period:string
    }>`
      SELECT d.*,(SELECT min(period) FROM sv_intelligence.cells WHERE dataset_id=d.id) AS first_period
      FROM sv_intelligence.datasets d WHERE d.id=${id}::uuid AND approved_at IS NULL AND withdrawn_at IS NULL FOR UPDATE
    `.execute(trx);
    if (!draft) throw notFound('Draft dataset');
    if (draft.scope === 'commercial' && !allowCommercial) throw notFound('Commercial intelligence');
    if (!draft.staged_by || draft.staged_by === reviewer) throw badRequest('A second administrator must review the aggregate release.');
    // Serialize releases for one metric so concurrent approvals cannot publish overlapping partitions.
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${[draft.scope,draft.section,draft.metric].join(':')},0))`.execute(trx);
    if (draft.scope==='commercial' && draft.metric==='product_categories') {
      const {rows:[fresh]}=await sql.raw<{restricted_draft:Record<string,unknown>}>(categoryQuery).execute(trx);
      if (!fresh) throw badRequest('No eligible category groups remain.');
      const check=prepareDataset({...fresh.restricted_draft,provenance:'approved-first-party-aggregate'});
      const {rows}=await sql<{period:string;bucket:string;value:string}>`
        SELECT period,bucket,value FROM sv_intelligence.cells WHERE dataset_id=${id}::uuid ORDER BY bucket
      `.execute(trx);
      if (rows.length!==check.cells.length || rows.some((c,i)=>c.period!==check.cells[i].period ||
          c.bucket!==check.cells[i].bucket || Number(c.value)!==check.cells[i].value)) {
        throw badRequest('Eligibility or reporting month changed. Withdraw this draft and prepare a new one.');
      }
    }
    const { rows: [previous] } = await sql<{ exceeded:boolean; changed:boolean }>`
      SELECT coalesce(bool_or(c.period >= ${draft.first_period}::date),false) AS exceeded,
        coalesce(bool_or(d.dimension<>${draft.dimension} OR d.cadence<>${draft.cadence} OR d.unit<>${draft.unit}),false) AS changed
      FROM sv_intelligence.datasets d JOIN sv_intelligence.cells c ON c.dataset_id=d.id
      WHERE d.scope=${draft.scope} AND d.section=${draft.section} AND d.metric=${draft.metric} AND d.approved_at IS NOT NULL
    `.execute(trx);
    if (previous.exceeded || previous.changed) throw conflict('Keep the published partition and append later, non-overlapping reporting periods.');
    await sql`UPDATE sv_intelligence.datasets SET approved_at=now(),approved_by=${reviewer}::uuid WHERE id=${id}::uuid`.execute(trx);
    await audit(trx,'approved',id,reviewer);
  });
}

export async function readOperational(query: IntelligenceQuery) {
  const { rows } = await sql<ReleasedCell>`
    SELECT d.id AS "datasetId",d.version,d.section,d.metric,d.dimension,d.cadence,d.unit,c.period,c.bucket,c.value
    FROM sv_intelligence.datasets d JOIN sv_intelligence.cells c ON c.dataset_id=d.id
    WHERE d.scope='operational' AND d.approved_at IS NOT NULL AND d.section=${query.section}
    ${query.metric ? sql`AND d.metric=${query.metric}` : sql``}
    ${query.from ? sql`AND c.period >= ${query.from}::date` : sql``}
    ${query.to ? sql`AND c.period <= ${query.to}::date` : sql``}
    ${query.dimension ? sql`AND d.dimension=${query.dimension}` : sql``}
    ${query.bucket ? sql`AND c.bucket=${query.bucket}` : sql``}
    ORDER BY c.period DESC,d.metric,c.bucket LIMIT 2001
  `.execute(db);
  return { cells: rows.slice(0,2000), truncated: rows.length > 2000 };
}
export async function readRelease(id: string, scope: 'operational'|'commercial', trx: Db = db) {
  const { rows } = await sql<ReleasedCell>`
    SELECT d.id AS "datasetId",d.version,d.section,d.metric,d.dimension,d.cadence,d.unit,c.period,c.bucket,c.value
    FROM sv_intelligence.datasets d JOIN sv_intelligence.cells c ON c.dataset_id=d.id
    WHERE d.scope=${scope} AND d.id=${id}::uuid AND d.approved_at IS NOT NULL AND d.withdrawn_at IS NULL
    ORDER BY c.period,c.bucket
  `.execute(trx);
  if (!rows.length) throw notFound('Released dataset');
  return rows;
}
export async function audit(trx: Db, action: string, datasetId: string, actorId?: string, licenseId?: string) {
  await sql`
    INSERT INTO sv_intelligence.audit (action,dataset_id,actor_id,license_id)
    VALUES (${action},${datasetId}::uuid,${actorId ?? null}::uuid,${licenseId ?? null}::uuid)
  `.execute(trx);
}
