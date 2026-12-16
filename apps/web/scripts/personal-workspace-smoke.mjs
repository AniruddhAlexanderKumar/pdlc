import { historicalFile } from '../../server/scripts/historical-file.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const base = new URL(process.env.PERSONAL_SMOKE_ORIGIN ?? 'http://localhost:5173');
assert(['localhost', '127.0.0.1'].includes(base.hostname), 'Use a disposable local deployment');
const url = base.origin;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || process.env.BROWSER_EXECUTABLE,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const identity = { email: `personal-${randomUUID()}@example.test`, password: `Personal-9!${randomUUID()}` };
const errors = [];
const createPage = async viewport => {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  return page;
};
const open = async (page, destination) => {
  await page.goto(url + destination);
  const cookies = page.getByRole('button', { name: 'Essential only' });
  if (await cookies.isVisible()) await cookies.click();
};
const call = (page, path, options) => page.request.fetch(url + '/api' + path, { headers: { origin: url }, ...options });
const read = async (page, path) => {
  const response = await call(page, path);
  assert(response.ok(), `${path} returned ${response.status()}`);
  return response.json();
};

try {
  const page = await createPage({ width: 1440, height: 1000 });
  await open(page, '/signup');
  await page.getByLabel('Your name').fill('Workspace student');
  await page.getByLabel('Email address', { exact: true }).fill(identity.email);
  await page.locator('#register-password').fill(identity.password);
  await page.getByLabel('Confirm password', { exact: true }).fill(identity.password);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('heading', { name: 'Finish signing up' }).waitFor();
  await page.getByRole('checkbox', { name: /I agree to the Terms of Service/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  // Step 4 of signup: download/acknowledge the one-time recovery pack.
  await page.getByRole('heading', { name: 'Save your recovery pack' }).waitFor();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continue to My Workspace' }).click();
  await page.waitForURL(url + '/workspace');
  await page.getByRole('heading', { name: 'What would you like to build?' }).waitFor();
  assert.equal((await read(page, '/auth/me')).workspace.mode, 'solo');
  assert.deepEqual(await read(page, '/projects/personal'), []);

  const firstIdea = 'I want to build a reusable smart water bottle. It must remind students to drink and track daily water consumption.';
  await page.getByRole('main').getByRole('link', { name: 'Create new product', exact: true }).click();
  const idea = page.getByRole('textbox', { name: 'What do you want to build?' });
  await idea.fill(firstIdea);
  let request;
  await page.route('**/api/projects/personal', async route => {
    if (route.request().method() !== 'POST' || request) return route.continue();
    request = route.request().postDataJSON();
    const response = await route.fetch();
    assert.equal(response.status(), 201, await response.text());
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Create product', exact: true }).click();
  await page.getByRole('alert').getByText(/Your idea is saved/).waitFor();
  await page.reload();
  assert.equal(await idea.inputValue(), firstIdea);
  await page.getByRole('button', { name: 'Continue creating product' }).click();
  await page.waitForURL(/\/projects\/[^/]+\/journey$/);
  await page.getByText(/Your Journey is ready\. It uses the built-in planning guidance/).waitFor();
  const [first] = await read(page, '/projects/personal');
  assert.equal(first.originalIdea, firstIdea);
  assert(first.productId);
  assert.equal((await read(page, '/workspace/data')).products.length, 1);
  const init = await read(page, `/journeys/projects/${first.id}`);
  assert.equal(init.journey.adaptiveProfile.idea, firstIdea);
  assert.equal(init.journey.adaptiveProfile.category, 'physical');
  assert.match(init.journey.adaptiveProfile.statedRequirements.join(' '), /must remind students/);
  const replay = await call(page, '/projects/personal', { method: 'POST', data: request });
  assert.equal((await replay.json()).id, first.id);
  const conflict = await call(page, '/projects/personal', { method: 'POST', data: { ...request, idea: 'A different idea' } });
  assert.equal(conflict.status(), 409);

  const step = init.stages[0].activities[0];
  const work = page.locator(`[id="${step.id}"]`);
  await work.getByLabel('Step notes').fill('Students need a reminder they can see during class.');
  await work.getByRole('button', { name: 'Save and finish step' }).click();
  await work.locator(':scope > button').getByText('Done', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Journey updates' }).click();
  await page.getByLabel('New schedule (optional)').fill('Within three weeks');
  await page.getByLabel('Describe the change').fill('The first review is scheduled in three weeks.');
  await page.getByRole('button', { name: 'Preview impact' }).click();
  await page.getByText('Journey update ready for review.').waitFor();
  const changesPath = `/journeys/projects/${first.id}/adaptations`;
  const pending = (await read(page, changesPath)).proposals[0];
  assert.equal(pending.status, 'pending');
  assert.equal(pending.contextChange.field, 'schedule');
  await page.getByRole('button', { name: 'Approve update' }).click();
  await page.getByText('Journey update applied.').waitFor();
  await page.reload();
  assert.equal((await read(page, changesPath)).version, 2);
  const top = page.getByRole('navigation', { name: 'Project destinations' });
  await top.getByRole("link", { name: "Journey", exact: true }).waitFor();
  assert.deepEqual(await top.getByRole('link').allTextContents(), ['Journey','Design','Orbit']);
  await top.getByRole('link', { name: 'Design', exact: true }).click();
  await page.waitForURL(url + `/projects/${first.id}/design`);
  assert.equal(await page.getByRole('button', { name: 'Select project' }).count(), 0);
  await page.getByLabel('Design name').fill('Bottle enclosure');
  await page.getByRole('button', { name: 'Create 3D model' }).click();
  await page.waitForURL(/\/projects\/[^/]+\/design\/[^/?]+/);
  await page.getByLabel('Width (mm)').fill('72');
  await page.getByRole('button', { name: 'Save a version' }).click();
  await page.getByText('Version 2 · Saved', { exact: true }).waitFor();
  const design = (await read(page, `/journeys/projects/${first.id}/records`)).designs.find(entry => entry.label === 'Bottle enclosure');
  assert.equal(design.revision, 2);

  await top.getByRole('link', { name: 'Orbit', exact: true }).click();
  await page.getByRole('heading', { name: `Orbit [${first.name}]`, exact: true }).waitFor();
  const composer = page.getByRole('textbox', { name: 'Message Orbit' });
  await composer.fill('What should I work on next?');
  await composer.press('Enter');
  const messages = page.getByRole('log', { name: 'Messages' });
  await messages.getByText(/Journey progress/).first().waitFor();
  const chats = await read(page, `/assistant/conversations?projectId=${first.id}`);
  assert.equal(chats.length, 1);
  assert.equal(chats[0].project_id, first.id);
  assert.equal((await read(page, `/projects/personal/${first.id}`)).resume.destination, 'orbit');
  await open(page, '/settings');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.waitForURL(/\/login/);
  await open(page, '/login');
  await page.getByLabel('Work email').fill(identity.email);
  await page.getByLabel('Password', { exact: true }).fill(identity.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL(url + '/workspace');
  await page.getByRole('link', { name: `Continue ${first.name}`, exact: true }).click();
  await page.waitForURL(url + `/projects/${first.id}/orbit`);
  await messages.getByText(/Journey progress/).first().waitFor();
  const resumed = await read(page, `/journeys/projects/${first.id}`);
  assert.equal(resumed.journey.id, init.journey.id);
  assert.equal(resumed.stages[0].activities[0].status, 'completed');

  await page.getByRole('navigation', { name: 'My workspace' }).getByRole('link', { name: 'Create new product', exact: true }).click();
  await idea.fill('Build a web app for students to share course reading lists.');
  await page.getByRole('button', { name: 'Create product', exact: true }).click();
  await page.waitForURL(/\/projects\/[^/]+\/journey$/);
  const projects = await read(page, '/projects/personal');
  assert.equal(projects.length, 2);
  const second = projects.find(item => item.id !== first.id);
  await top.getByRole('link', { name: 'Design', exact: true }).click();
  await page.getByRole('heading', { name: 'Project designs' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Bottle enclosure', exact: true }).count(), 0);
  const wrongDesign = await call(page, `/designs/${design.id}?projectId=${second.id}`);
  assert.equal(wrongDesign.status(), 404);
  const wrongChat = await call(page, `/assistant/conversations/${chats[0].id}?projectId=${second.id}`);
  assert.equal(wrongChat.status(), 404);
  assert.deepEqual(await read(page, `/assistant/conversations?projectId=${second.id}`), []);
  await page.goBack();
  await page.waitForURL(url + `/projects/${second.id}/journey`);
  await page.goForward();
  await page.waitForURL(url + `/projects/${second.id}/design`);
  await page.reload();
  await page.getByRole('heading', { name: 'Project designs' }).waitFor();

  const freshBrowser = await createPage({ width: 390, height: 850 });
  await open(freshBrowser, '/login');
  await freshBrowser.getByLabel('Work email').fill(identity.email);
  await freshBrowser.getByLabel('Password', { exact: true }).fill(identity.password);
  await freshBrowser.getByRole('button', { name: 'Log in', exact: true }).click();
  await freshBrowser.waitForURL(url + '/workspace');
  await freshBrowser.getByRole('link', { name: `Continue ${first.name}`, exact: true }).click();
  await freshBrowser.waitForURL(url + `/projects/${first.id}/orbit`);
  await freshBrowser.getByRole('log', { name: 'Messages' }).getByText(/Journey progress/).first().waitFor();
  assert.equal(await freshBrowser.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const restored = await read(freshBrowser, `/journeys/projects/${first.id}`);
  assert.equal(restored.journey.id, init.journey.id);
  assert.equal(restored.journey.adaptiveProfile.schedule, 'Within three weeks');
  assert.equal(restored.journey.adaptiveProfile.provenance.schedule, 'confirmed');
  assert.equal(restored.stages[0].activities[0].state, 'completed');
  assert.equal((await read(freshBrowser, changesPath)).proposals[0].id, pending.id);
  await freshBrowser.getByRole('button', { name: 'Toggle project navigation' }).click();
  const mobileNav = freshBrowser.getByRole('navigation', { name: 'My workspace' });
  await mobileNav.getByRole('link', { name: 'Create new product', exact: true }).click();
  const thirdIdea = 'Start a clothing brand with repairable jackets. Seams must be easy to mend.';
  await freshBrowser.getByRole('textbox', { name: 'What do you want to build?' }).fill(thirdIdea);
  await freshBrowser.getByRole('button', { name: 'Create product', exact: true }).click();
  await freshBrowser.waitForURL(/\/projects\/[^/]+\/journey$/);
  const allProjects = await read(freshBrowser, '/projects/personal');
  assert.equal(allProjects.length, 3);
  const third = allProjects.find(item => item.originalIdea === thirdIdea);
  const [secondJourney, thirdJourney] = await Promise.all([second, third].map(project => read(freshBrowser, `/journeys/projects/${project.id}`)));
  assert.equal(secondJourney.journey.adaptiveProfile.category, 'software');
  assert.equal(thirdJourney.journey.adaptiveProfile.idea, thirdIdea);
  assert.equal(new Set([init.journey.id, secondJourney.journey.id, thirdJourney.journey.id]).size, 3);
  assert(!thirdJourney.stages.flatMap(stage => stage.activities).some(activity => activity.id === step.id));
  const mobileTabs = freshBrowser.getByRole('navigation', { name: 'Project destinations' });
  await mobileTabs.getByRole('link', { name: 'Design', exact: true }).click();
  await freshBrowser.getByRole('heading', { name: 'Project designs' }).waitFor();
  assert.equal(await freshBrowser.getByRole('link', { name: 'Bottle enclosure', exact: true }).count(), 0);
  await mobileTabs.getByRole('link', { name: 'Orbit', exact: true }).click();
  await freshBrowser.getByRole('heading', { name: `Orbit [${third.name}]`, exact: true }).waitFor();
  assert.deepEqual(await read(freshBrowser, `/assistant/conversations?projectId=${third.id}`), []);
  await open(freshBrowser, `/?project=${first.id}&step=${step.id}`);
  await freshBrowser.locator(`[id="${step.id}"]`).locator(':scope > button').getByText('Done', { exact: true }).waitFor();
  await open(freshBrowser, `/designs?project=${first.id}`);
  await freshBrowser.getByRole('link', { name: 'Bottle enclosure', exact: true }).waitFor();

  await open(page, '/workspace');
  const card = page.locator('main .space-y-8 .grid > div').filter({ has: page.getByRole('heading', { name: first.name, exact: true }) }).first();
  await card.getByText('Project settings', { exact: true }).click();
  await card.getByRole('button', { name: 'Edit details' }).click();
  const edit = page.getByRole('dialog');
  await edit.getByLabel('Project name').fill('Hydration bottle');
  await edit.getByLabel('Description').fill('A bottle for use in the classroom.');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('heading', { name: 'Hydration bottle', exact: true }).waitFor();
  const changed = await read(page, `/projects/personal/${first.id}`);
  assert.equal(changed.originalIdea, firstIdea);
  const postEdit = await read(page, `/journeys/projects/${first.id}`);
  assert.equal(postEdit.journey.id, init.journey.id);
  assert.equal(postEdit.stages[0].activities[0].status, 'completed');
  await page.getByRole('link', { name: 'Continue Hydration bottle', exact: true }).click();
  await page.getByRole('heading', { name: 'Orbit [Hydration bottle]', exact: true }).waitFor();

  await open(page, '/workspace');
  const secondCard = page.locator('main .space-y-8 .grid > div').filter({ has: page.getByRole('heading', { name: second.name, exact: true }) }).first();
  await secondCard.getByText('Project settings', { exact: true }).click();
  await secondCard.getByRole('button', { name: 'Archive project', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive project', exact: true }).click();
  await page.getByText('Archived projects (1)').click();
  const archivedCard = page.locator('#archived .grid > div').filter({ has: page.getByRole('heading', { name: second.name, exact: true }) });
  await archivedCard.getByText('Project settings', { exact: true }).click();
  await archivedCard.getByRole('button', { name: 'Restore project', exact: true }).click();
  await page.getByRole('link', { name: `Continue ${second.name}`, exact: true }).waitFor();
  assert.equal((await read(page, `/projects/personal/${second.id}`)).archivedAt, null);

  const outsider = await createPage({ width: 1280, height: 850 });
  const registration = await call(outsider, '/auth/register', {
    method: 'POST', data: { name: 'Another workspace owner', email: `outside-${randomUUID()}@example.test`, password: identity.password, workspaceMode: 'solo', acceptedTerms: true }
  });
  assert.equal(registration.status(), 201);
  const isolated = await call(outsider, `/projects/personal/${first.id}`);
  assert.equal(isolated.status(), 404);
  const resumeDenied = await call(outsider, `/projects/personal/${first.id}/resume`, { method: 'PUT', data: { destination: 'journey', stepId: null } });
  assert.equal(resumeDenied.status(), 404);
  const foreign = await Promise.all([
    call(outsider, `/journeys/projects/${first.id}/records`),
    call(outsider, `/journeys/activities/${step.id}`, { method: 'PATCH', data: { status: 'completed' } }),
    call(outsider, `/designs/${design.id}/revisions`),
    call(outsider, `/assistant/conversations/${chats[0].id}?projectId=${first.id}`)
  ]);
  assert.deepEqual(foreign.map(result => result.status()), [404, 404, 404, 404]);
  const sharedRequest = { requestId: randomUUID(), idea: 'Build a classroom book exchange web app.' };
  const concurrent = await Promise.all(Array.from({ length: 2 }, () =>
    call(outsider, '/projects/personal', { method: 'POST', data: sharedRequest })));
  assert(concurrent.every(response => response.status() === 201));
  const created = await Promise.all(concurrent.map(response => response.json()));
  assert.equal(created[0].id, created[1].id);
  assert.equal((await read(outsider, '/projects/personal')).length, 1);
  const independentReplay = await call(outsider, '/projects/personal', { method: 'POST', data: request });
  assert.equal(independentReplay.status(), 201);
  assert.notEqual((await independentReplay.json()).id, first.id);
  const legacy = await call(outsider, '/projects', { method: 'POST', data: { key: 'OLD', name: 'Existing reading lamp', description: 'Older project', template: 'hardware' } });
  assert.equal(legacy.status(), 201);
  const old = await legacy.json();
  const oldView = await read(outsider, `/journeys/projects/${old.id}`);
  const oldJourney = oldView.journey.id;
  const upload = await call(outsider, `/journeys/projects/${old.id}/records/files/${oldView.stages[0].activities[0].id}?filename=fixture.csv`, {
    method: 'POST', headers: { origin: url, 'Content-Type': 'application/octet-stream' }, data: Buffer.from('a,b\n1,2\n')
  });
  // The uploader owns this project: a valid file is accepted with scan metadata.
  assert.equal(upload.status(), 201, 'owner upload to own project succeeds after validation');
  const uploadedEvidence = (await upload.json()).file;
  assert.match(uploadedEvidence.sha256, /^[0-9a-f]{64}$/);
  assert.equal(uploadedEvidence.scanStatus, 'unscanned');
  assert.equal((await read(outsider, `/journeys/projects/${old.id}/records`)).records.some(r => r.kind === 'file'), true);
  await historicalFile(old.id, oldView.stages[0].activities[0].id, 'fixture.txt', 'isolation fixture');
  assert.equal((await call(page, `/journeys/projects/${old.id}/records`)).status(), 404);
  assert.equal((await read(page, `/journeys/projects/${first.id}/records`)).records.some(r => r.kind === 'file'), false);
  const evidence = (await read(outsider, `/journeys/projects/${old.id}/records`)).records.find(record => record.kind === 'file');
  for (const projectId of [old.id, first.id]) {
    // The main user can neither see the outsider's project nor a foreign version id.
    assert.equal((await call(page, `/journeys/projects/${projectId}/records/files/${evidence.versions[0].id}`)).status(), 404);
  }
  await open(outsider, '/workspace');
  await outsider.getByRole('link', { name: 'Continue Existing reading lamp', exact: true }).click();
  await outsider.waitForURL(`${url}/projects/${old.id}/journey`);
  assert.equal((await read(outsider, `/journeys/projects/${old.id}`)).journey.id, oldJourney);
  assert.equal((await read(outsider, `/projects/personal/${old.id}`)).productId, null);

  const personalWorkspaceId = (await read(outsider, '/auth/me')).workspace.id;
  const personalExport = await read(outsider, '/auth/export');
  assert.equal(personalExport.personalWorkspace.id, personalWorkspaceId);
  assert(personalExport.projects.some(p => p.id === old.id));
  assert(!personalExport.projects.some(p => p.id === first.id));
  assert(!JSON.stringify(personalExport).includes('fixture.txt'));
  const teamSetup = await call(outsider, '/workspace/workspaces', { method: 'POST', data: { name: 'Team fixture', mode: 'team' } });
  assert.equal(teamSetup.status(), 201);
  const teamExport = await read(outsider, '/auth/export');
  assert.equal(teamExport.personalWorkspace, null);
  assert.deepEqual(teamExport.projects, []);
  assert.equal((await call(outsider, '/projects/personal')).status(), 403);
  assert.equal((await call(outsider, `/journeys/projects/${old.id}`)).status(), 404);
  await open(outsider, '/workspace-entry');
  await outsider.waitForURL(url + '/');
  const switchedBack = await call(outsider, '/auth/switch-workspace', { method: 'POST', data: { workspaceId: personalWorkspaceId } });
  assert.equal(switchedBack.status(), 200);
  await open(outsider, '/workspace-entry');
  await outsider.waitForURL(url + '/workspace');
  await outsider.getByRole('link', { name: 'Continue Existing reading lamp', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS personal signup, persisted idempotent creation, scoped Journey and Design, Orbit history, cross-session resume, rename, archive/restore and isolation');
} finally {
  await browser.close();
}
