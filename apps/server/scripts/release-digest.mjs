// Read-only comparison for a quiescent disposable database. Never log rows.
import pg from 'pg';
import assert from 'node:assert/strict';
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,'127.0.0.1');
assert.match(url.pathname,/test/);
const client=new pg.Client({connectionString:url.href});
await client.connect();
try {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  // Include all public data, including file versions, trace links and preferences.
  // Keep the check usable against pre-053 databases during upgrade rehearsals.
  const {rows: tables}=await client.query(`SELECT tablename FROM pg_tables
    WHERE schemaname='public' ORDER BY tablename COLLATE "C"`);
  for(const {tablename: table} of tables){
    const qualified='public.'+pg.escapeIdentifier(table);
    const {rows:[result]}=await client.query(`SELECT count(*) n,
      encode(sha256(convert_to(string_agg(h,'' ORDER BY h),'UTF8')),'hex') digest
      FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h FROM ${qualified} t) s`);
    console.log(table,result.n,result.digest);
  }
  const {rows:[files]}=await client.query(`SELECT count(*) n,sum(octet_length(original_file)) bytes,
    bool_and(encode(sha256(original_file),'hex') IS NOT DISTINCT FROM source#>>'{external,file,sha256}') intact
    FROM design_revisions WHERE original_file IS NOT NULL`);
  assert.equal(files.intact,true);
  console.log('Originals',files.n,files.bytes);
  await client.query('COMMIT');
} finally {await client.end();}
