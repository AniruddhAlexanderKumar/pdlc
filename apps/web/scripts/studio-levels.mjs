import { readFile } from 'node:fs/promises';
// Disposable local PostgreSQL and compiled application. No provider required.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.SMOKE_URL || 'http://localhost:4000';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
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
const button=name=>page.getByRole('button',{name,exact:true});
const level=page.getByLabel('Design level',{exact:true});
const viewports=[
  {width:390,height:844},
  {width:768,height:1024},
  {width:1280,height:800},
  {width:1440,height:900}
];
async function switchTo(value){
  const done=page.waitForResponse(r=>r.url().includes('/designs/preferences/')&&r.request().method()==='PUT');
  await level.selectOption(value);
  assert.equal((await done).status(),200);
  await page.waitForFunction(v=>document.querySelector('select[aria-label="Design level"]')?.value===v,value);
}
try{
  await register(page);
  const projects={};
  const outsider=await browser.newPage();
  await register(outsider);
  for(const [category,idea,model,frame] of [
    ['physical','A folding organiser',true,false],['software','A mobile journal',false,true],
    ['mechanical','A mechanical desk stand',true,false],['digital','Digital learning platform',false,true],
    ['service','A tutoring service',false,false],['marketplace','A two-sided staffing marketplace',false,true],
    ['electronics','An environmental sensor',true,false],['research','Independent study of shade',false,false],
    ['hybrid','A connected sensor and companion app',true,true],['other','An idea for noticing patterns',true,true]
  ]){
    const {id}=await api('/projects/personal',{idea,category,requestId:randomUUID()});
    projects[category]=id;
    const preference='/designs/preferences/'+id;
    assert.equal((await api(preference)).level,null);
    await api(preference,{level:'admin'},'PUT',400);
    await api(preference,undefined,'GET',404,outsider);
    await api(preference,{level:'advanced'},'PUT',404,outsider);
    await open('/projects/'+id+'/design');
    await page.getByText('How would you like to design?',{exact:true}).waitFor();
    await page.getByText(/Guided instructions, simpler properties and starter templates/).waitFor();
    await page.getByText(/dimensions, materials, layers and component or screen properties/).waitFor();
    await page.getByText(/placement, organisation, styling, spacing and documentation controls/).waitFor();
    await page.getByText('A good place to start',{exact:true}).waitFor();
    await button(category==='other'?'Skip for now':'Beginner — Guide me').click();
    await level.waitFor();
    for(const value of ['beginner','intermediate','advanced']){
      if(value!=='beginner')await switchTo(value);
      assert.equal((await api(preference)).level,value);
      for(const {width,height} of viewports){
        await page.setViewportSize({width,height});
        await page.locator('[data-kit="'+category+'"]').waitFor();
        assert.equal(await button('Create 3D model').isVisible(),model,category);
        assert.equal(await button('Create wireframe').isVisible(),frame,category);
        assert(await button('Create diagram').isVisible());
        assert(await button('Use an external design tool').isVisible());
        assert.equal(await level.inputValue(),value);
        const box=await level.boundingBox();assert(box.x>=0&&box.x+box.width<=width+1);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`${category} overflows at ${width}px`);
      }
    }
    await page.reload();await level.waitFor();assert.equal(await level.inputValue(),'advanced');
    console.log('PASS levels and visibility at all four widths',category);
  }
  await page.setViewportSize({width:1280,height:900});
  await open('/projects/'+projects.mechanical+'/design');
  await page.getByLabel('Design name').fill('Stand');
  await button('Create 3D model').click();
  await page.getByLabel('Width (mm)').fill('25.4');
  for(const [unit,width] of [['cm','2.54'],['m','0.0254'],['mm','25.4']]){
    await page.getByLabel('Display units').selectOption(unit);
    assert.equal(await page.getByLabel(`Width (${unit})`).inputValue(),width);
  }
  await page.getByLabel('Display units').selectOption('in');
  assert.equal(await page.getByLabel('Width (in)').inputValue(),'1');
  await page.getByLabel('Part name').fill('Foot');
  await button('Duplicate part').click();
  await page.getByLabel('Part name').fill('Plate');
  await page.getByLabel('X (in)').fill('2');
  await page.getByLabel('Rotation (°)').fill('90');
  await page.getByLabel('Height (in)').fill('0.5');
  await page.getByText(/Dimensioned projections/).click();
  await page.getByText(/Front · 1 × 0.5 in/).waitFor();
  await button('Save a version').click();
  await page.getByText(/Version \d+ · Saved/).first().waitFor();
  const model='/designs/'+new URL(page.url()).pathname.split('/').pop();
  const before=await api(model);
  const [projectFile] = await Promise.all([
    page.waitForEvent('download'),
    button('Export Materializr sketches').click()
  ]);
  assert.equal(projectFile.suggestedFilename(), 'Stand v'+before.document.headRevision+'.mzr');
  const mzr = await readFile(await projectFile.path(), 'utf8');
  assert.ok(mzr.startsWith('MATERIALIZR_PROJECT v2\nBODY_COUNT 0\nSKETCH_COUNT 2\n'));
  assert.ok(mzr.includes('SKETCH_START 2 "Plate - extrude 12.7 mm" 1 -1 0\nPLANE 50.8 0 0 0 0 1 0 1 0 -1 0 0'));
  assert.equal(await page.getByRole('link',{name:'Inspect an STL locally'}).getAttribute('href'),
    '/projects/'+projects.mechanical+'/design?view=inspect');
  console.log('PASS Materializr download, placement, units and local inspection route');
  assert.equal(before.source.width,25.4);assert.equal(before.source.parts[0].height,12.7);
  assert.equal(before.source.parts[0].x,50.8);assert.equal(before.source.parts[0].rotation,90);
  await switchTo('beginner');
  assert(!await page.getByLabel('Rotation (°)').isVisible());
  await page.getByText('Position and rotation',{exact:true}).click();
  assert(await page.getByLabel('Rotation (°)').isVisible());
  await switchTo('intermediate');
  await page.reload();await level.waitFor();
  assert.equal(await level.inputValue(),'intermediate');
  assert.deepEqual(await api(model),before);
  await page.getByRole('combobox',{name:'Selected part',exact:true}).selectOption(before.source.parts[0].id);
  await button('Remove part').click();await button('Undo').click();
  assert.equal(await page.getByLabel('Part name').inputValue(),'Plate');
  const chat=await api('/assistant/conversations',{projectId:projects.mechanical});
  const path='/assistant/conversations/'+chat.id;
  await api(path+'/messages',{content:'Review my design dimensions'});
  const answer=(await api(path)).messages.at(-1).content;
  assert.match(answer,/25.4/);assert.match(answer,/Compare properties/);
  console.log('PASS units, dimensions, parts, undo, level persistence, Orbit and unchanged revision');
  await open('/projects/'+projects.software+'/design');
  await page.getByLabel('Design name').fill('Sign up');
  await button('Create wireframe').click();
  await page.getByLabel('Screen width (px)').fill('480');
  await page.keyboard.press('Tab');
  await button('Start welcome form').click();
  await page.getByRole('group',{name:'Screen canvas'}).getByRole('button',{name:'Continue'}).click();
  await page.getByLabel('Font size (px)').fill('20');
  await page.getByLabel('Fill color').fill('#986532');
  await button('Copy for another screen').click();
  await button('Add screen').click();
  await button('Place copied control').click();
  await button('Center vertically').click();
  await button('Save screens').click();
  await page.getByText(/Version \d+ · Saved/).first().waitFor();
  const saved=await api('/designs/'+new URL(page.url()).pathname.split('/').pop());
  assert.equal(saved.source.screens[1].width,480);
  assert.equal(saved.source.screens[1].elements[0].fontSize,20);
  assert.equal(saved.source.screens[1].elements[0].fill,'#986532');
  assert.equal(saved.source.screens[1].elements[0].y,402);
  assert.deepEqual(errors,[]);
  console.log('PASS custom frames, typography, cross-screen copy, alignment and persisted style');
}finally{await browser.close();}
