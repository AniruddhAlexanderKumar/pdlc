// Fixed SQL for the server bundle. Checked against intelligence/categories.sql by intelligence/test.mjs.
export const categoryQuery = `-- Read-only monthly release candidate. Run inside SV with a restricted reporting role.
-- Requires a trusted eligibility view. Never infer consent from account type.
WITH period AS (
 SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS stop
), taxonomy(label,bucket) AS (
 VALUES ('Physical consumer product','physical'),('Software or application','software'),
 ('Electronics or IoT','electronics'),('Mechanical or engineering product','mechanical'),
 ('Connected hardware and software','hybrid'),('Digital platform or AI product','digital'),
 ('Service business','service'),('Two-sided marketplace','marketplace')
), eligible AS (
 SELECT DISTINCT p.id, p.created_by, e.business_id, t.bucket, m.stop
 FROM public.products p
 JOIN public.projects j ON j.id=p.project_id AND j.workspace_id=p.workspace_id
 JOIN taxonomy t ON p.category=t.label
 JOIN sv_intelligence.eligible_product_creators e
 ON e.user_id=p.created_by AND e.workspace_id=p.workspace_id AND e.product_id=p.id
 JOIN sv_intelligence.category_permissions permission
 ON permission.user_id=p.created_by AND permission.workspace_id=p.workspace_id
 AND permission.notice_version='category-analytics-v1'
 AND permission.granted_at<=p.created_at AND permission.expires_at>now()
 JOIN sv_intelligence.verified_business_members v
 ON v.user_id=p.created_by AND v.workspace_id=p.workspace_id
 AND v.audience='verified-adult-business' AND v.expires_at>now() AND v.revoked_at IS NULL
 CROSS JOIN period m
 WHERE p.created_at >= ((m.stop AT TIME ZONE 'UTC') - interval '1 month') AT TIME ZONE 'UTC'
 AND p.created_at < m.stop AND j.archived_at IS NULL
 AND e.audience='verified-adult-business' AND e.commercial_consent IS TRUE
 AND e.business_id IS NOT NULL AND e.granted_at <= p.created_at
 AND e.expires_at > now() AND e.revoked_at IS NULL
), cells AS (
 SELECT bucket, count(DISTINCT id) AS products,
 count(DISTINCT created_by) AS people,count(DISTINCT business_id) AS businesses,
 to_char((stop AT TIME ZONE 'UTC') - interval '1 month','YYYY-MM-DD') AS month
 FROM eligible GROUP BY bucket,stop
 HAVING count(DISTINCT created_by)>=30 AND count(DISTINCT business_id)>=10
)
SELECT jsonb_build_object('scope','commercial','section','development',
 'metric','product_categories','dimension','category','cadence','month','unit','count',
 'cells',jsonb_agg(jsonb_build_object('period',month,'bucket',bucket,'value',products,
 'eligibleUsers',people,'independentBusinesses',businesses) ORDER BY bucket))
 AS restricted_draft FROM cells HAVING count(*)>0;
`;
