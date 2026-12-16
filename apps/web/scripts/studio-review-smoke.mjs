// Uses a disposable local Solution Velocity instance.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
const base = process.env.STUDIO_REVIEW_BASE ?? 'http://localhost:5173';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || process.env.BROWSER_EXECUTABLE,
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:390,height:850}});
  const duplicateKeys = [];
  page.on('console', message => {
    if (message.text().includes('Encountered two children with the same key')) duplicateKeys.push(message.text());
  });
  page.setDefaultTimeout(15000);
  const request = async (client, method, path, data, status) => {
    const result = await client.fetch(base+'/api'+path,{method,data,headers:{origin:base}});
    assert.equal(result.status(),status,await result.text());
    return status === 204 ? null : result.json();
  };
  const register = (client, name, inviteToken) => request(client,'POST','/auth/register',{
    name,email:randomUUID()+'@example.test',password:'Synthetic-'+randomUUID(),workspaceMode:'team',acceptedTerms:true,
    ...(inviteToken ? {inviteToken} : {})
  },201);
  await register(page.request,'Designer');
  const project = await request(page.request,'POST','/projects',{key:'STUDIO',name:'Studio project'},201);
  const {document,source} = await request(page.request,'POST','/designs',{title:'Layout concept',kind:'diagram',projectId:project.id,productId:null},201);
  await request(page.request,'PUT','/designs/'+document.id,{expectedRevision:1,source:{...source,nodes:[{id:randomUUID(),label:'Lamp body',x:20,y:30}]}},200);
  const path = '/studio/projects/'+project.id+'/concepts';
  const invite = await request(page.request,'POST','/workspace/invites',{role:'member'},201);
  const member = await browser.newContext();
  await register(member.request,'Reviewer',new URL(invite.url).pathname.split('/').pop());
  const card = {title:'Candidate',notes:'Explore the shape.',color:'#2563eb',lane:'ideas',designId:document.id,revision:2};
  await request(member.request,'POST',path,{...card,lane:'selected'},403);
  const other = await browser.newContext();
  await register(other.request,'Outside workspace');
  await request(other.request,'GET',path,undefined,404);
  await request(other.request,'POST',`/designs/${document.id}/revisions/2/notes`,{body:'Outside comment'},404);
  await page.goto(base+`/designs?project=${project.id}&view=concepts`);
  const consent = page.getByRole('button',{name:'Essential only'});
  if(await consent.isVisible()) await consent.click();
  await page.getByRole('button',{name:'Add concept'}).click();
  await page.getByRole('dialog').getByLabel('Title',{exact:true}).fill('Lamp mood');
  await page.getByRole('dialog').getByLabel('Notes',{exact:true}).fill('Use a softer palette.');
  assert(await page.getByLabel('Reference image (optional)').isDisabled());
  const denied = await request(page.request,'POST',path,{...card,image:'data:image/png;base64,AAAA'},403);
  assert.match(denied.error,/disabled pending security review/);
  await page.getByRole('dialog').getByLabel('Pin a saved design',{exact:false}).selectOption(document.id);
  await page.getByRole('button',{name:'Save concept'}).click();
  await page.getByRole('heading',{name:'Lamp mood'}).waitFor();
  assert.equal(await page.getByRole('img',{name:'Lamp mood reference'}).count(),0);
  const concepts = await request(page.request,'GET',path,undefined,200);
  assert.equal(concepts.length,1);
  assert.equal(concepts[0].hasImage,false);
  for (const client of [page.request,other.request]) {
    assert.equal((await request(client,'GET',path+'/'+concepts[0].id+'/image',undefined,403)).code,'transfer_disabled');
  }
  await page.getByRole('link',{name:'Layout concept · Version 2'}).click();
  await page.getByRole('img',{name:'Saved diagram'}).waitFor();
  await page.getByRole('button',{name:'Place pin'}).click();
  await page.getByRole('button',{name:'Pin a point on the diagram'}).press('Enter');
  await page.getByLabel('Comment',{exact:true}).fill('Check clearance around the body.');
  await page.getByRole('button',{name:'Post comment'}).click();
  await page.getByText('Check clearance around the body.',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Open pinned comment 1'}).waitFor();
  await page.getByLabel('Compare with').selectOption('1');
  await page.getByRole('rowheader',{name:'Diagram boxes'}).waitFor();
  await page.getByLabel('Revision',{exact:false}).selectOption('1');
  await page.getByText('No comments on this version yet.').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('link',{name:'Open editor'}).click();
  await page.getByRole('button',{name:'Select Lamp body',exact:true}).press('Enter');
  await page.getByLabel('Box shape').selectOption('ellipse');
  await page.getByRole('button',{name:'Mint',exact:true}).click();
  await page.getByRole('button',{name:'Add box',exact:true}).click();
  await page.getByRole('button',{name:'Select New box',exact:true}).press('Enter');
  await page.getByRole('button',{name:'Select Lamp body',exact:true}).press('Shift+Enter');
  await page.getByRole('button',{name:'Align top',exact:true}).click();
  await page.getByRole('button',{name:'Connect boxes',exact:true}).click();
  await page.getByRole('button',{name:'Select Lamp body',exact:true}).press('Enter');
  await page.getByRole('button',{name:'Select New box',exact:true}).press('Enter');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button',{name:'Export DXF',exact:true}).click();
  assert.match((await downloadPromise).suggestedFilename(), /\.dxf$/);
  await page.getByRole('status').filter({ hasText:/^Saved$/ }).waitFor();
  const saved = await request(page.request,'GET','/designs/'+document.id,undefined,200);
  assert.equal(saved.source.nodes[0].shape,'ellipse');
  assert.equal(saved.source.nodes[0].color,'#c7f4eb');
  assert.equal(saved.source.nodes[0].y,saved.source.nodes[1].y);
  assert.equal(saved.source.edges.length,1);
  await page.goto(base+`/designs?project=${project.id}&view=inspect`);
  await page.getByLabel('STL file').setInputFiles({name:'triangle.stl',mimeType:'model/stl',buffer:Buffer.from(
    'solid triangle\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 10 0 0\n   vertex 0 10 0\n  endloop\n endfacet\nendsolid triangle')});
  await page.getByText(/Dimensions: 10.0 × 10.0 × 0.0 mm/).waitFor();
  await page.getByRole('slider',{name:/Section depth/}).fill('30');
  await page.getByRole('combobox',{name:/Section axis/}).selectOption('0');
  assert.deepEqual(duplicateKeys, [], 'Studio panels must have distinct React keys');
  console.log('PASS concept board, project isolation, selection permissions, pinned revision comments, version switching and local STL inspection');
} finally {await browser.close();}
