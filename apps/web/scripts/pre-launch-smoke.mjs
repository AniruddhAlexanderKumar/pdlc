// Run against two builds of the Express app sharing a disposable PostgreSQL database.
// Start one with PRE_LAUNCH_MODE=true, and the other with the flag unset.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const gated = process.env.PRE_LAUNCH_TEST_URL || 'http://localhost:4016';
const workspace = process.env.PRE_LAUNCH_WORKSPACE_URL || 'http://localhost:4000';
const target = Date.parse('2026-12-18T18:30:00Z');
const before = target - 183_845_000;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--no-sandbox']
});

try {
  const page = await browser.newPage({ timezoneId: 'America/Los_Angeles', viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  const api = (base, route, options) => page.request.fetch(base + route, { maxRedirects: 0, ...options });
  assert.equal((await api(workspace, '/api/projects')).status(), 401);
  const email = `pre-launch-${randomUUID()}@example.test`;
  const auth = await api(workspace, '/api/auth/register', {
    method: 'POST',
    headers: { origin: workspace },
    data: { name: 'Pre-launch test', email, password: `Test-${randomUUID()}`, workspaceMode: 'solo', acceptedTerms: true }
  });
  assert.equal(auth.status(), 201, await auth.text());
  const created = await api(workspace, '/api/projects', {
    method: 'POST',
    headers: { origin: workspace },
    data: { key: 'PRE', name: 'Existing pre-launch project', description: 'Disposable data' }
  });
  assert.equal(created.status(), 201, await created.text());
  const project = await created.json();
  const regular = await api(workspace, '/');
  const regularHtml = await regular.text();
  const bundle = regularHtml.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert(bundle, 'Regular homepage should retain its application bundle');
  assert.equal((await api(workspace, bundle)).status(), 200);
  assert.equal((await api(workspace, '/product-designer.html')).status(), 200);

  for (const route of ['/login', '/signup', '/designs?project=test', '/assistant', '/index.html', '/product-designer.html', bundle]) {
    const response = await api(gated, route);
    assert.equal(response.status(), 307, route);
    assert.equal(response.headers().location, '/');
    assert.equal(response.headers()['cache-control'], 'no-store');
  }
  for (const route of ['/api/auth/me', '/api/projects', '/api/assistant/conversations', '/api/designs']) {
    assert.equal((await api(gated, route)).status(), 503, route);
  }
  assert.equal((await api(gated, '/api/auth/register', { method: 'POST' })).status(), 503);
  assert.equal((await api(gated, '/api/health', { method: 'HEAD' })).status(), 200);
  assert.equal((await api(gated, '/api/health', { method: 'POST' })).status(), 503);
  assert.deepEqual(await (await api(gated, '/api/health')).json(), { status: 'ok' });

  await page.clock.install({ time: before - 1000 });
  await page.clock.pauseAt(before);
  const numbers = page.locator('[data-unit]');
  const countdown = page.getByRole('timer');
  const expired = page.getByText('The countdown is over.', { exact: true });
  const response = await page.goto(gated + '/login');
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(response.headers()['cache-control'], 'no-store');
  assert(await page.getByRole('heading', { name: /Building something\? We're building something for you\./ }).isVisible());
  assert(await page.getByRole('img', { name: 'Solution Velocity' }).evaluate((image) => image.naturalWidth > 0));
  assert.match(await page.title(), /December 19, 2026/);
  assert.match(await page.locator('meta[name="description"]').getAttribute('content'), /December 19, 2026/);
  assert.equal(await page.locator('time').textContent(), 'December 19, 2026');
  assert.equal(Date.parse(await page.locator('time').getAttribute('datetime')), target);
  assert.deepEqual(await numbers.allTextContents(), ['02', '03', '04', '05']);
  await page.clock.runFor(1000);
  assert.deepEqual(await numbers.allTextContents(), ['02', '03', '04', '04']);
  await page.reload();
  assert.deepEqual(await numbers.allTextContents(), ['02', '03', '04', '04']);

  for (const [label, width, height] of [['desktop', 1440, 900], ['tablet', 768, 1024], ['mobile', 390, 844], ['narrow', 320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.clock.runFor(1000);
    assert(await countdown.isVisible(), label);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, label);
    const box = await countdown.boundingBox();
    assert(box.x >= 0 && box.x + box.width <= width, label);
    if (process.env.PRE_LAUNCH_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.PRE_LAUNCH_SCREENSHOTS}/pre-launch-${label}.png`, fullPage: true, animations: 'disabled' });
    }
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.intro').evaluate((element) => getComputedStyle(element).animationName), 'none');
  const visibility = (hidden) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await visibility(true);
  await page.clock.setSystemTime(target - 2000);
  await visibility(false);
  assert.deepEqual(await numbers.allTextContents(), ['00', '00', '00', '02']);
  await page.clock.runFor(1000);
  assert.deepEqual(await numbers.allTextContents(), ['00', '00', '00', '01']);
  assert.equal(await page.locator('.number').last().evaluate((element) => element.getAnimations().length), 0);
  await page.clock.runFor(1000);
  assert(await expired.isVisible());
  assert(await page.getByText("We're preparing to open your workspace. Check back shortly.").isVisible());
  assert.equal(await countdown.isVisible(), false);
  await page.reload();
  assert(await expired.isVisible());
  assert.equal((await api(gated, '/api/projects')).status(), 503);
  assert.equal((await api(gated, '/assistant')).status(), 307);
  assert.deepEqual(errors, []);

  const india = await browser.newPage({ timezoneId: 'Asia/Kolkata' });
  await india.clock.setFixedTime(before);
  await india.goto(gated);
  assert.deepEqual(await india.locator('[data-unit]').allTextContents(), ['02', '03', '04', '05']);

  const me = await api(workspace, '/api/auth/me');
  assert.equal(me.status(), 200);
  assert.equal((await me.json()).user.email, email);
  const projects = await api(workspace, '/api/projects');
  assert.equal(projects.status(), 200);
  assert.deepEqual((await projects.json()).find(({ id }) => id === project.id), project);
  await page.goto(workspace + '/login');
  assert.equal(await page.getByRole('timer').count(), 0);
  console.log('Pre-launch gate, countdown, expiration, responsive layouts, and existing workspace preservation passed.');
} finally {
  await browser.close();
}
