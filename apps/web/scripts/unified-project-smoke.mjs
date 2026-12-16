// Disposable local PostgreSQL and compiled application. No provider required.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.SMOKE_URL || 'http://localhost:4000';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
const page = await browser.newPage();
const other = await browser.newPage();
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
  await register(other);
  const create = idea => api('/projects/personal', { idea, requestId:randomUUID() });
  const project = await create('An educational web application for students');
  const root = '/journeys/projects/' + project.id;
  const records = root + '/records';
  const trace = records + '/trace';
  const folder = '/projects/' + project.id;
  const first = (await api(root)).summary.nextAction.activityId;
  await api(records,{ activityId:first,kind:'requirement',label:'Resume reading',text:'Keep the last page. Resume in at most 2 seconds.',state:'To do' });
  const requirement = (await api(trace)).requirements[0];
  const drawing = await api('/designs',{projectId:project.id,title:'Reader outline',productId:null});
  const designId = drawing.document.id;
  const decision = 'Keep a local bookmark for each book and resume in 4 seconds';
  const body = { requirementId:requirement.id, designId, designRevision:1, requirementVersion:1, previous:null, decision };
  await api(trace, undefined,'GET',404,other);
  await api(trace,body,'POST',404,other);
  for (const idea of ['Reusable packaging', 'A research study of library access', 'A multidisciplinary website with sensors']) {
    const foreign = await create(idea);
    const design = await api('/designs',{projectId:foreign.id,title:'Separate drawing',productId:null});
    await api(trace,{...body,designId:design.document.id},'POST',404);
    assert.equal((await api('/journeys/projects/'+foreign.id+'/records/trace')).links.length,0);
  }
  await open(folder + '/design');
  const panel = page.locator('summary').filter({hasText:'Requirements and designs'});
  await panel.click();
  await page.getByRole('combobox',{name:/Product requirement/}).selectOption(requirement.id);
  await page.getByRole('combobox',{name:/Saved design/}).selectOption(designId);
  await page.getByLabel('Design decision',{exact:true}).fill(decision);
  await page.getByRole('button',{name:'Review design decision'}).click();
  assert.equal((await api(trace)).links.length,0);
  await page.getByRole('button',{name:'Confirm design decision'}).click();
  await page.getByText('Design decision recorded.').waitFor();
  await api(trace,body,'POST',200);
  const original = (await api(trace)).links[0];
  const view = await api(root);
  assert.equal(view.stages[0].activities[0].history.filter(h=>h.action==='design_decision').length,1);
  assert.equal(view.summary.percent,0);
  await page.getByRole('link',{name:'Ask Orbit about this design'}).click();
  const composer = page.getByRole('textbox',{name:'Message Orbit'});
  await composer.fill('Which design decisions address my requirements?');
  await composer.press('Enter');
  const messages = page.getByRole('log',{name:'Messages'});
  await messages.getByText(new RegExp(decision)).first().waitFor();
  assert.match(await messages.innerText(),/not inspected CAD geometry/);
  assert.match(await messages.innerText(),/Possible conflict/);
  console.log('PASS browser link review, scoped Orbit, replay, history and isolation');
  const edit = () => api(records+'/'+requirement.id,{ label:'Resume on every device',text:'Check a second device',reason:'New reading flow' },'PATCH',201);
  const approve = id => root+'/adaptations/'+id+'/approve';
  const stale = await edit();
  assert(stale.relatedRecords.some(r=>r.id===designId && r.revision===1));
  await api('/designs/'+designId,{expectedRevision:1,source:{...drawing.source,nodes:[{id:randomUUID(),label:'Bookmark',x:0,y:0}]},summary:'Added bookmark'},'PUT');
  await api(approve(stale.id),{},'POST',409);
  assert.equal((await api(trace)).links[0].needsReview,true);
  await page.setViewportSize({width:390,height:844});
  await open(folder+'/journey');
  await panel.click();
  await page.getByText('Revisit this decision against the latest versions.').waitFor();
  await page.getByRole('link',{name:'Draft a Journey follow-up'}).click();
  await page.getByLabel('Describe the change').waitFor();
  assert.match(await page.getByLabel('Describe the change').inputValue(),/Earlier decision/);
  assert.equal((await api(root+'/adaptations')).proposals.length,1,'Drafting must not submit');
  const race = await Promise.all(['Use local storage','Use a shared account'].map(text=>page.request.post(base+'/api'+trace,{
    data:{...body,designRevision:2,previous:original.id,decision:text},headers:{origin:base}
  })));
  assert.deepEqual(race.map(r=>r.status()).sort(),[200,409]);
  const rejected = await edit();
  await api(root+'/adaptations/'+rejected.id+'/reject',{},'POST',200);
  assert.equal((await api(trace)).requirements[0].version,1);
  await api(records,{activityId:first,kind:'note',text:'Readers lose their place between devices.',complete:true});
  const before = await api(root);
  assert.equal(before.stages[0].activities[0].state,'completed');
  const chat = await api('/assistant/conversations',{projectId:project.id});
  const path = '/assistant/conversations/'+chat.id;
  async function ask(content) {
    await api(path+'/messages',{content});
    return (await api(path)).messages.at(-1).content;
  }
  assert.match(await ask('What should I work on next?'),new RegExp(before.summary.nextAction.title));
  const proposed = await edit();
  assert.match(await ask('Review pending changes'),/Review linked designs/);
  await api(approve(proposed.id),{},'POST',200);
  const after = await api(trace);
  assert.equal(after.requirements[0].version,2);
  assert(after.links[0].needsReview);
  assert.equal(after.links[0].requirement,'Resume reading','A rename must preserve the original linked title');
  assert.equal(after.links[0].currentRequirementVersion,2);
  assert.equal((await api(root)).stages[0].activities[0].state,'completed');
  const report = await ask('Prepare a project review');
  assert.match(report,/Resume on every device/);
  assert.match(report,/Revisit this link/);
  assert.match(report,/Added bookmark/);
  assert(!report.includes('Separate drawing'));
  const brief = await (await page.request.get(base + '/api' + records + '/brief')).text();
  assert.match(brief,/Recorded design decisions/);
  assert.match(brief,/Reader outline v2/);
  assert.match(brief,/Revisit this decision/);
  assert(!brief.includes('Separate drawing'));
  const change = { kind:'market', description:'Offer the lessons for adult learners',
    context:{field:'audience',value:'Adult learners'} };
  const initial = (await api(root)).journey.adaptiveProfile.audience;
  const audience = await api(root+'/adaptations',change);
  assert.equal((await api(root)).journey.adaptiveProfile.audience,initial);
  assert((await api(trace)).pending > 0);
  await api(approve(audience.id),{},'POST',200);
  assert.match(await ask('What happens if I change the target audience?'),/audience \(confirmed\).*Adult learners/);
  assert.equal((await api(root)).journey.adaptiveProfile.audience,'Adult learners');
  assert.equal((await api(trace)).links[0].id,after.links[0].id);
  assert.deepEqual(errors,[]);
  console.log('PASS mobile drift warning, concurrent decisions, stale approvals, rejection, progression and saved review');
} finally {
  await browser.close();
}
