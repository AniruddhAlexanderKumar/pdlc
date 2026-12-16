// Disposable local PostgreSQL and compiled application. No provider required.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.SMOKE_URL || 'http://localhost:4000';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(15000);
async function api(path, data, method = data ? 'POST' : 'GET', status = method === 'POST' ? 201 : 200, client = page) {
  const response = await client.request.fetch(base + '/api' + path, { method, data, headers: { origin: base } });
  assert.equal(response.status(), status, path + ' ' + (await response.text()).slice(0,240));
  return response.json();
}
async function register(client) {
  await api('/auth/register', { name:'Review owner', email:randomUUID()+'@example.test', password:'Review-9'+randomUUID(),
    workspaceMode:'solo', acceptedTerms:true }, 'POST', 201, client);
}
async function open(path) {
  await page.goto(base + path);
  const cookies = page.getByRole('button',{name:'Essential only'});
  if (await cookies.isVisible()) await cookies.click();
}
try {
  await register(page);
  const cases=[
    ['A physical water filter','physical','Part','Filter housing','Function','Hold the cartridge'],
    ['Mechanical transmission assembly','mechanical','Component','Cover','Joint or fit','Confirm clearance'],
    ['Arduino environmental sensor','electronics','Component','Display','Input / output','Reading status'],
    ['On-demand cleaning service','service','Customer action','Request a visit','Visible response','Show available slots'],
    ['Independent scientific study','research','Research question','When do visitors arrive?','Variable','Arrival time'],
    ['Connected sensor and companion app','hybrid','Subsystem','Device','Interface owner','App team']
  ];
  for(const [idea,type,label,name,second,detail] of cases){
    const project=await api('/projects/personal',{idea,requestId:randomUUID()});
    const url='/projects/'+project.id+'/design';
    const t=performance.now();
    await open(url);
    await page.getByLabel('Design name').fill('Design record');
    await page.getByRole('button',{name:'Create diagram',exact:true}).click();
    const guide=page.locator('details').filter({has:page.locator('summary',{hasText:'Document '+type+' work'})});
    await guide.locator(':scope > summary').click();
    await guide.getByLabel(label,{exact:true}).fill(name);
    await guide.getByLabel(second,{exact:true}).fill(detail);
    await guide.getByRole('button',{name:'Add record and box'}).click();
    await page.getByText(/revision 2 · editable/).waitFor();
    const id=new URL(page.url()).pathname.split('/').pop();
    const saved=await api('/designs/'+id);
    assert.equal(saved.source.entries[0].type,type);
    assert.equal(saved.source.entries[0].fields[1].value,detail);
    assert.equal(saved.document.projectId,project.id);
    await page.reload();
    await page.getByRole('button',{name:'Select '+name,exact:true}).waitFor();
    if(type==='mechanical'){
      await open(url);
      await page.getByLabel('Design name').fill('Cover size');
      await page.getByRole('button',{name:'Create 3D model'}).click();
      await page.getByText(/Dimensioned projections/).click();
      await page.getByText('Top · 40 × 25 mm').waitFor();
      await page.getByText('Side · 25 × 12 mm').waitFor();
    }
    console.log('PASS',type,'record saved and reopened, workflow ms',Math.round(performance.now()-t));
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
