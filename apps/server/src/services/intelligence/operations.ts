import { ADAPTIVE_CATEGORY_LABELS, STAGES } from '@sv/shared';
import { sql } from 'kysely';
import { db } from '../../db/index.js';

// One consistent snapshot. No caller-controlled filters or customer-defined labels.
export async function operations() {
  const { rows: [row] } = await sql`
    WITH clock AS (
      SELECT (now() AT TIME ZONE 'UTC')::date AS today
    ), accounts AS (
      SELECT id, created_at FROM users u WHERE NOT is_disabled
        AND NOT EXISTS (SELECT FROM demo_guests g WHERE g.user_id=u.id)
    ), spaces AS (
      SELECT id FROM workspaces w WHERE NOT EXISTS
        (SELECT FROM demo_guests g WHERE g.workspace_id=w.id)
    ), events AS (
      SELECT e.user_id, (e.created_at AT TIME ZONE 'UTC')::date AS day,
        CASE WHEN event_type='page_view' THEN split_part(page_path,'?',1) END AS path
      FROM analytics_events e JOIN accounts a ON a.id=e.user_id CROSS JOIN clock
      WHERE e.created_at >= ((today-59)::timestamp AT TIME ZONE 'UTC')
        AND e.created_at <= now() AND event_type IN ('login','page_view','action','interaction')
    ), users_by_period AS (
      SELECT user_id, max(day) AS latest, bool_or(day < today-29) AS prior
      FROM events CROSS JOIN clock GROUP BY user_id
    ), features AS (
      SELECT user_id, CASE
        WHEN path ~ '^/projects/[^/]+/journey(/|$)' THEN 'Journey'
        WHEN path ~ '^/projects/[^/]+/design(/|$)|^/designs(/|$)' THEN 'Design'
        WHEN path ~ '^/projects/[^/]+/orbit(/|$)|^/assistant(/|$)' THEN 'Orbit'
        WHEN path ~ '^/materials(/|$)' THEN 'Materials'
        WHEN path ~ '^/suppliers(/|$)' THEN 'Suppliers'
        WHEN path ~ '^/products(/|$)' THEN 'Products'
        WHEN path ~ '^/projects(/|$)' THEN 'Projects'
      END AS label FROM events CROSS JOIN clock WHERE day>=today-29 AND path IS NOT NULL
    ), projects_live AS (
      SELECT p.id,p.workspace_id,p.updated_at FROM projects p JOIN spaces w ON w.id=p.workspace_id
      WHERE p.archived_at IS NULL
    ), progress AS (
      SELECT p.id, bool_and(a.status='completed') AS finished,
        greatest(p.updated_at,max(a.updated_at)) AS last_change
      FROM projects_live p JOIN journey_activities a ON p.id=a.project_id
      WHERE a.skipped_at IS NULL GROUP BY p.id,p.updated_at
    ), inventory AS (
      SELECT p.id,p.workspace_id,
        CASE WHEN p.category IN (${sql.join(Object.values(ADAPTIVE_CATEGORY_LABELS))})
          THEN p.category ELSE 'Other or custom' END AS category,
        CASE WHEN p.stage IN (${sql.join(STAGES.map(s=>s.id))}) THEN p.stage ELSE 'Other' END AS stage
      FROM products p JOIN spaces w ON w.id=p.workspace_id
      LEFT JOIN projects_live j ON j.id=p.project_id AND j.workspace_id=p.workspace_id
      WHERE p.project_id IS NULL OR j.id IS NOT NULL
    ), sourcing AS (
      SELECT DISTINCT i.id, m.id AS material, s.id AS supplier
      FROM inventory i JOIN product_materials pm ON pm.product_id=i.id
      JOIN materials m ON m.id=pm.material_id AND m.workspace_id=i.workspace_id
      LEFT JOIN material_quotes q ON q.material_id=m.id
      LEFT JOIN suppliers s ON s.id=q.supplier_id AND s.workspace_id=i.workspace_id
    )
    SELECT now() AS refreshed,
      (SELECT count(*) FROM accounts) AS accounts,
      (SELECT count(*) FROM accounts WHERE created_at >= ((today-29)::timestamp AT TIME ZONE 'UTC')) AS signups,
      (SELECT count(*) FROM accounts WHERE created_at >= ((today-59)::timestamp AT TIME ZONE 'UTC')
        AND created_at < ((today-29)::timestamp AT TIME ZONE 'UTC')) AS previous,
      (SELECT count(*) FROM users_by_period WHERE latest=today) AS daily,
      (SELECT count(*) FROM users_by_period WHERE latest>=today-6) AS weekly,
      (SELECT count(*) FROM users_by_period WHERE latest>=today-29) AS monthly,
      (SELECT count(*) FROM users_by_period WHERE prior) AS cohort,
      (SELECT count(*) FROM users_by_period WHERE prior AND latest>=today-29) AS retained,
      (SELECT json_agg(json_build_object('label',d,'value',n) ORDER BY d)
        FROM (SELECT today-i AS d, count(DISTINCT e.user_id) AS n FROM generate_series(0,13) i
          LEFT JOIN events e ON e.day=today-i GROUP BY today-i) days) AS trend,
      (SELECT json_object_agg(label,n) FROM
        (SELECT label,count(DISTINCT user_id) n FROM features WHERE label IS NOT NULL GROUP BY label) f) AS features,
      (SELECT count(*) FROM projects_live) AS projects,
      (SELECT count(*) FROM progress) AS tracked,
      (SELECT count(*) FROM progress WHERE finished) AS finished,
      (SELECT count(*) FROM progress WHERE NOT finished AND last_change < now()-interval '30 days') AS quiet,
      (SELECT count(*) FROM inventory) AS products,
      (SELECT json_object_agg(category,n) FROM (SELECT category,count(*) n FROM inventory GROUP BY category) c) AS categories,
      (SELECT json_object_agg(stage,n) FROM (SELECT stage,count(*) n FROM inventory GROUP BY stage) s) AS stages,
      (SELECT count(DISTINCT id) FROM sourcing) AS sourced,
      (SELECT count(DISTINCT material) FROM sourcing) AS materials,
      (SELECT count(DISTINCT material) FROM sourcing WHERE supplier IS NOT NULL) AS quoted,
      (SELECT count(DISTINCT supplier) FROM sourcing) AS suppliers
    FROM clock
  `.execute(db);
  return row;
}

// One quote per inbound request. A counterproposal supersedes the original.
export async function pipeline() {
  const { rows: [row] } = await sql`
    WITH requests AS (
      SELECT status, coalesce(proposed_education_pricing_snapshot, proposed_pricing_snapshot,
        education_pricing_snapshot, pricing_snapshot) AS quote
      FROM access_requests
    ), values_usd AS (
      SELECT status, CASE WHEN quote->>'currency'='USD'
        AND quote->>'effectiveMonthlyCents' ~ '^[0-9]{1,12}$'
        THEN (quote->>'effectiveMonthlyCents')::bigint END AS cents
      FROM requests
    )
    SELECT count(*) FILTER (WHERE status='pending') AS pending,
      count(*) FILTER (WHERE status='reviewing') AS reviewing,
      count(*) FILTER (WHERE status='needs_info') AS waiting,
      count(*) FILTER (WHERE status='approved') AS approved,
      count(*) FILTER (WHERE status='declined') AS declined,
      count(cents) FILTER (WHERE status IN ('pending','reviewing','needs_info')) AS priced,
      coalesce(sum(cents) FILTER (WHERE status IN ('pending','reviewing','needs_info')),0)::bigint AS monthly
    FROM values_usd
  `.execute(db);
  return row;
}
