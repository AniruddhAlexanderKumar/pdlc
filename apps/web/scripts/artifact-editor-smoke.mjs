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
  const project=await api('/projects/personal',{idea:'A mobile banking app',requestId:randomUUID()});
  const studio='/projects/'+project.id+'/design';
  const button=name=>page.getByRole('button',{name,exact:true});
  await open(studio);
  await page.getByText(/Create a wireframe and connect/).first().waitFor();
  await page.getByLabel('Design name').fill('Accounts');
  await button('Create wireframe').click();
  await button('Add Button').click();
  await page.getByLabel('Element text').fill('Continue');
  await button('Add screen').click();
  const select=page.getByRole('combobox',{name:'Screen',exact:true});
  await select.selectOption({label:'Home'});
  await page.getByRole('button',{name:'Continue',exact:true}).last().click();
  await page.getByLabel('Navigate to').selectOption({label:'Screen 2'});
  await button('Save screens').click();
  await page.getByText(/Version 2 · Saved/).first().waitFor();
  const id=new URL(page.url()).pathname.split('/').pop();
  const saved=await api('/designs/'+id);
  assert.equal(saved.source.screens[0].elements[0].target,saved.source.screens[1].id);
  await page.reload();
  await button('Play prototype').click();
  await page.getByRole('group',{name:'Screen canvas'}).getByRole('button',{name:'Continue'}).click();
  assert.equal(await select.inputValue(),saved.source.screens[1].id);
  const downloaded=page.waitForEvent('download');
  await button('Export screen SVG').click();
  assert.equal((await downloaded).suggestedFilename(),'screen.svg');
  await button('Edit screens').click();
  await page.route('**/api/designs/'+id,route=>route.request().method()==='PUT'?route.abort():route.continue());
  await button('Add Text').click();
  await page.getByLabel('Element text').fill('Unsent title');
  await page.getByText(/Save paused/).waitFor();
  await page.unroute('**/api/designs/'+id);
  await page.reload();
  await button('Recover draft').click();
  await button('Save screens').click();
  await page.getByText(/Version 3 · Saved/).waitFor();
  assert.equal((await api('/designs/'+id)).source.screens[1].elements[0].label,'Unsent title');
  console.log('PASS linked screen navigation, SVG, network recovery and version persistence');
  await page.setViewportSize({width:390,height:844});
  await open(studio);
  await page.getByLabel('Design name').fill('Outside screens');
  await button('Use an external design tool').click();
  await page.getByLabel('External tool').fill('Figma');
  await page.getByLabel('External version').fill('draft 1');
  await page.getByLabel('Design description').fill('Proposed welcome screen for a new customer');
  await page.getByLabel('What changed?').fill('First exported image');
  await page.getByLabel(/Original file/).setInputFiles({name:'example.png',mimeType:'image/png',buffer:await page.screenshot()});
  await button('Add new revision').click();
  await page.getByText(/Download original/).waitFor();
  await page.getByRole('link',{name:'Review version 2',exact:true}).click();
  await page.getByText(/Download original/).waitFor();
  await page.locator('summary').filter({hasText:'Design review ·'}).click();
  await page.getByLabel('Review reason').fill('Check the welcome screen.');
  await button('Submit for review').click();
  await page.getByText(/Design review · submit/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS mobile upload, historical download and review submission');
} finally {await browser.close();}
