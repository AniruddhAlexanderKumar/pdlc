import {PGlite} from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
const sql=fs.readFileSync('intelligence/categories.sql','utf8')
assert.equal(fs.readFileSync('apps/server/src/services/intelligence/category-query.ts','utf8').split('`')[1],sql)
await db.exec(`
create schema sv_intelligence;
create table projects as select 1 id,1 workspace_id,null::timestamp archived_at;
create table products as select i id,i created_by,1 workspace_id,1 project_id,'Software or application' category,date_trunc('month',now())-interval '5 days' created_at from generate_series(1,30)i;
create table sv_intelligence.verified_business_members as select id user_id, workspace_id,'verified-adult-business' audience,now()+interval '1 day' expires_at,null::timestamp revoked_at from products;
create table sv_intelligence.category_permissions as select id user_id,workspace_id,'category-analytics-v1' notice_version,created_at granted_at,now()+interval '1 day' expires_at from products;
create table sv_intelligence.eligible_product_creators as select id user_id,id product_id,workspace_id,id%10 business_id,'verified-adult-business' audience,true commercial_consent,created_at granted_at,now()+interval '1 day' expires_at,null::timestamp revoked_at from products;
`)
const run=async()=> (await db.query(sql)).rows
assert.equal((await run())[0].restricted_draft.cells[0].value,30)
await db.exec('begin; delete from sv_intelligence.category_permissions where user_id=1')
assert.deepEqual(await run(),[])
await db.exec('rollback')
for(const change of ["revoked_at=now()","commercial_consent=false","expires_at=now()","audience='student'","business_id=1 where business_id=0","granted_at=now()"]){
await db.exec('begin;update sv_intelligence.eligible_product_creators set '+change+(change.includes('where')?'':' where user_id=1'))
assert.deepEqual(await run(),[])
await db.exec('rollback')
}
await db.exec("update products set category='private text' where id=1")
assert.deepEqual(await run(),[])
console.log('passed')
await db.close()
