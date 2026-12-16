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
  for (const width of [1280,390]) {
    await page.setViewportSize({width,height:850});
    await open('/workspace');
    await page.getByRole('main').getByRole('link',{name:'Create new product',exact:true}).click();
    const idea = page.getByLabel('What do you want to build?');
    await idea.fill('An index of borrowed afternoons');
    await page.getByText('What will people use or receive?',{exact:false}).first().waitFor();
    await idea.fill('A mobile banking application');
    const type = page.getByLabel('Product type',{exact:true});
    assert.match(await type.locator('option:checked').innerText(),/Suggested.*Software/);
    await type.selectOption('hybrid');
    await page.reload();
    assert.equal(await type.inputValue(),'hybrid');
    await page.getByRole('button',{name:'Create product',exact:true}).click();
    await page.waitForURL(/\/projects\/[^/]+\/journey$/);
    const id = new URL(page.url()).pathname.split('/')[2];
    const root = '/journeys/projects/'+id;
    const before = await api(root);
    assert.equal(before.journey.adaptiveProfile.provenance.category,'explicit');
    assert.equal(before.journey.adaptiveProfile.category,'hybrid');
    const step = page.locator('[id="'+before.summary.nextAction.activityId+'"]');
    await step.getByLabel('Step notes').fill('Consider a device and an app for the same customer.');
    await step.getByRole('button',{name:'Save and finish step'}).click();
    await page.waitForFunction(async path => (await (await fetch('/api'+path)).json()).stages[0].milestone.achieved,root);
    await open('/projects/'+id+'/design');
    await page.getByText(/Connected hardware and software.*device.*software/).first().waitFor();
    await open('/projects/'+id+'/orbit');
    const composer = page.getByRole('textbox',{name:'Message Orbit'});
    await composer.fill('What subsystems and integration issues should I review?');
    await composer.press('Enter');
    const messages = page.getByRole('log',{name:'Messages'});
    await messages.getByText(/Planned interfaces.*device, software/).first().waitFor();
    assert.match(await messages.innerText(),/explicit.*hybrid/);
    assert.equal((await api(root)).stages[0].activities[0].state,'completed');
    console.log('PASS classification, override, evidence, Studio, Orbit at width',width);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
