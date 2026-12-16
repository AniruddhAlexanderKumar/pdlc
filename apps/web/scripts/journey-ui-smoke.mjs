import { historicalFile } from '../../server/scripts/historical-file.mjs';
// Run against a disposable local stack with Chromium installed.
// CHROMIUM_PATH=/usr/bin/chromium node apps/web/scripts/journey-ui-smoke.mjs
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';

const base = process.env.JOURNEY_UI_BASE || 'http://localhost:5173';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || process.env.BROWSER_EXECUTABLE,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  headless: true
});

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  // Keep the GPU drawing buffer readable for the native model regression check.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, attributes) {
      return getContext.call(this, type, /webgl/.test(type) ? { ...attributes, preserveDrawingBuffer: true } : attributes);
    };
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const externalEditorRequests = [];
  await page.route('https://app.cadit.app/**', route => {
    externalEditorRequests.push(route.request().url());
    return route.abort();
  });
  await page.goto(base + '/signup?next=%2F');
  const consent = page.getByRole('button', { name: 'Essential only' });
  if (await consent.isVisible()) await consent.click();
  const password = `Synthetic-${randomBytes(18).toString('base64url')}`;
  await page.getByLabel('Your name').fill('Lifecycle student');
  await page.getByLabel('Email address', { exact: true }).fill(`journey-${randomBytes(8).toString('hex')}@example.test`);
  await page.locator('#register-password').fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('heading', { name: 'Finish signing up' }).waitFor();
  assert.equal(await page.getByText('What are you trying to build?', { exact: true }).count(), 0);
  await page.locator('summary').filter({ hasText: 'Customize workspace' }).click();
  await page.getByRole('radio', { name: /Personal workspace/ }).check();
  await page.getByRole('checkbox', { name: /I agree to the Terms of Service/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  // Step 4 of signup: the one-time recovery pack must be acknowledged first.
  await page.getByRole('heading', { name: 'Save your recovery pack' }).waitFor();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continue to My Workspace' }).click();
  const tour = page.getByRole('region', { name: 'Find your next step' });
  await tour.getByText('Quick walkthrough').waitFor();
  await tour.getByRole('button', { name: 'Open practice step' }).click();
  await tour.getByRole('heading', { name: 'Find out who needs the lamp' }).waitFor();
  await tour.getByRole('button', { name: 'I opened the step' }).click();
  const designTour = page.getByRole('region', { name: 'Try a 3D design' });
  await designTour.getByText('2 of 3').waitFor();
  await page.reload();
  await designTour.getByRole('link', { name: 'Try Design Studio' }).click();
  await page.getByRole('heading', { name: 'Design Studio', exact: true }).waitFor();
  await designTour.locator('canvas').waitFor();
  const nextTour = designTour.getByRole('button', { name: 'Continue walkthrough' });
  assert(await nextTour.isDisabled());
  await designTour.getByRole('button', { name: 'Cylinder' }).click();
  await nextTour.click();
  const assistantTour = page.getByRole('region', { name: 'Send your first message' });
  await assistantTour.getByText('3 of 3').waitFor();
  await assistantTour.getByRole('link', { name: 'Open Orbit' }).click();
  await page.getByRole('heading', { name: 'Orbit', exact: true }).waitFor();
  const composer = page.getByRole('textbox', { name: 'Message Orbit' });
  await composer.fill('How do I create a project?');
  const [introAnswer] = await Promise.all([
    page.waitForResponse(response => /\/assistant\/conversations\/[^/]+\/runs$/.test(response.url())),
    composer.press('Enter')
  ]);
  assert.equal(introAnswer.status(), 201);
  await assistantTour.waitFor({ state: 'hidden' });
  await page.getByRole('log', { name: 'Messages' }).getByText('How do I create a project?').waitFor();
  const sources = page.getByRole('log', { name: 'Messages' }).getByText('Sources:', { exact: true }).locator('..').getByRole('link');
  for (const source of await sources.all()) {
    const bounds = await source.boundingBox();
    assert(bounds && bounds.width >= 24 && bounds.height >= 24, 'Orbit source link must have a usable touch target');
  }
  await page.goto(base + '/help');
  await page.locator('summary').filter({ hasText: 'Get a quick overview' }).click();
  await page.locator('#overview').getByRole('link', { name: 'Design Studio', exact: true }).click();
  await page.getByRole('heading', { name: 'Make a diagram or simple 3D model' }).waitFor();
  await page.waitForURL('**/help/make-and-share-a-design');
  await page.locator('article ol > li').first().waitFor();
  assert.equal(await page.locator('article ol > li').count(), 5);
  await page.goto(base + '/help#walkthrough');
  await page.getByRole('button', { name: 'Restart walkthrough' }).click();
  const replay = page.getByRole('region', { name: 'Find your next step' });
  await replay.getByText('1 of 3').waitFor();
  await replay.getByRole('button', { name: 'Skip walkthrough' }).click();
  await page.getByRole('button', { name: 'Restart walkthrough' }).waitFor();
  await page.goto(base);
  await page.getByRole('heading', { name: 'Start with your idea' }).waitFor();
  await page.getByRole('button', { name: 'Create a project', exact: true }).click();
  await page.getByRole('dialog', { name: 'What are you trying to build?' }).waitFor();
  const api = async (path, method = 'GET', data) => {
    const result = await page.request.fetch(base + '/api' + path, { method, data, headers: { origin: base } });
    assert(result.ok(), `${method} ${path} ${result.status()} ${await result.text()}`);
    return result.json();
  };

  const onboarding = page.getByRole('dialog');
  await onboarding.getByLabel('What are you trying to build?').fill('A standalone reading lamp for students sharing a room.');
  assert.equal(await onboarding.locator('input, textarea, select').count(), 1);
  await onboarding.getByRole('button', { name: 'Send idea', exact: true }).click();
  await onboarding.getByText('A standalone reading lamp for students sharing a room.', { exact: true }).waitFor();
  await onboarding.getByRole('textbox', { name: 'What would a successful first version do?' }).fill('Light one desk without disturbing a roommate');
  await onboarding.getByRole('button', { name: 'Add project details', exact: true }).click();
  for (let i = 0; i < 3; i++) await onboarding.getByRole('button', { name: 'Next optional question' }).click();
  await onboarding.getByLabel('What is your estimated budget?').fill('₹3,000');
  const [lampPreview] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/projects/journey-preview')),
    onboarding.getByRole('button', { name: 'See my plan' }).click()
  ]);
  const lampPlan = (await lampPreview.json()).plan;
  assert.equal(lampPlan.profile.objective, 'Light one desk without disturbing a roommate');
  assert.equal(lampPlan.profile.budget, '₹3,000');
  await onboarding.getByRole('heading', { name: 'Review your plan' }).waitFor();
  const physicalStages = await onboarding.getByRole('list', { name: 'Proposed stages' }).locator(':scope > li > details > summary').allTextContents();
  assert.ok(physicalStages.length < 9);
  assert.equal((await api('/projects')).length, 0);
  await onboarding.getByLabel('Project name').fill('Adaptive lamp');
  await onboarding.getByRole('button', { name: 'Start with Journey', exact: true }).click();
  await page.getByRole('heading', { name: /Adaptive lamp/ }).waitFor();
  const adaptiveId = new URL(page.url()).searchParams.get('project');
  assert(adaptiveId);
  const adaptiveJourney = await api(`/journeys/projects/${adaptiveId}`);
  assert.deepEqual(adaptiveJourney.stages.map(stage => stage.name), physicalStages);
  const lockedActivity = adaptiveJourney.stages[1].activities[0];
  const completion = await page.request.patch(base + `/api/journeys/activities/${lockedActivity.id}`, {
    headers: { origin: base },
    data: { status: 'completed' }
  });
  assert.equal(completion.ok(), false, 'locked activity must not complete via HTTP');
  const mobileSize = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert(mobileSize[0] <= mobileSize[1], String(mobileSize));

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const firstAdaptive = page.locator(`[id="${adaptiveJourney.stages[0].activities[0].id}"]`);
  await firstAdaptive.getByLabel('Step notes').fill('Students sharing a room need light for one desk.');
  await firstAdaptive.getByRole('button', { name: 'Save and finish step' }).click();
  await firstAdaptive.getByRole('button', { name: 'Go to next step' }).click();
  await page.locator(`[id="${lockedActivity.id}"]`).getByRole('button', { name: 'Save and finish step' }).waitFor();

  await page.getByRole('button', { name: 'Journey updates' }).click();
  await page.getByLabel('New build budget (optional)').fill('₹2,000');
  await page.getByLabel('Describe the change').fill('We can borrow the equipment, so we need less money for the first build.');
  await page.getByRole('button', { name: 'Preview impact' }).click();
  await page.getByText('Journey update ready for review.').waitFor();
  assert.equal((await api(`/journeys/projects/${adaptiveId}`)).journey.adaptiveProfile.budget, '₹3,000');
  await page.getByRole('button', { name: 'Approve update' }).click();
  await page.getByText('Journey update applied.').waitFor();
  assert.equal((await api(`/journeys/projects/${adaptiveId}/adaptations`)).version, 2);
  assert.equal((await api(`/journeys/projects/${adaptiveId}`)).journey.adaptiveProfile.budget, '₹2,000');

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(base + '/projects?create=1');
  await onboarding.getByLabel('What are you trying to build?').fill('A web app for students to share reading lists.');
  await onboarding.getByRole('button', { name: 'See my plan' }).click();
  await onboarding.getByRole('heading', { name: 'Review your plan' }).waitFor();
  const softwareStages = await onboarding.getByRole('list', { name: 'Proposed stages' }).locator(':scope > li > details > summary').allTextContents();
  assert.ok(softwareStages.length < 9);
  assert.notDeepEqual(softwareStages, physicalStages);
  assert.equal((await api('/projects')).length, 1, 'a preview must not create a project');
  await onboarding.getByRole('button', { name: 'Create project and open Design Studio', exact: true }).click();
  await page.getByRole('heading', { name: 'Start with your design' }).waitFor();
  const studioProjectId = new URL(page.url()).searchParams.get('project');
  assert(studioProjectId);
  await page.getByText('View the full Journey plan', { exact: true }).click();
  assert.equal(await page.locator('details').filter({ has: page.getByText('View the full Journey plan', { exact: true }) })
    .locator(':scope > ol > li').count(), softwareStages.length);
  const studioTask = (await api(`/journeys/projects/${studioProjectId}`)).stages.flatMap(stage => stage.activities)
    .find(activity => activity.completionPolicy?.studioRequired);
  assert(studioTask);
  assert(await page.getByRole('button', { name: 'Complete design task' }).isDisabled());
  await page.getByText('Add materials (optional)', { exact: true }).click();
  await page.getByLabel('Part or material name').fill('Shared test tablet');
  await page.getByRole('button', { name: 'Add part', exact: true }).click();
  await page.getByText('Shared test tablet × 1', { exact: true }).waitFor();
  await page.getByText('Add materials (optional)', { exact: true }).click();
  await page.getByLabel('Design name').fill('Reading list example');
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await page.getByRole('heading', { name: 'Reading list example' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('step'), studioTask.id);
  await page.getByRole('button', { name: 'Add box', exact: true }).click();
  const finishDesign = page.getByRole('button', { name: 'Complete design task', exact: true });
  await finishDesign.click();
  await page.getByText('Design task complete', { exact: true }).waitFor();
  const studioJourney = await api(`/journeys/projects/${studioProjectId}`);
  assert.equal(studioJourney.stages.flatMap(stage => stage.activities).find(activity => activity.id === studioTask.id).state, 'completed');
  await page.getByRole('link', { name: 'Back to Journey', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('step') === studioTask.id);

  // Keep exercising the existing lifecycle and CAD behavior on a legacy journey.
  const legacy = await api('/projects', 'POST', { name: 'Desk light', key: 'DESKLIGHT', template: 'hardware' });
  const projectId = legacy.id;
  const projectPath = `/journeys/projects/${projectId}`;
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto(base + `/?project=${projectId}`);
  await page.getByRole('heading', { name: 'Describe your idea' }).waitFor();
  await page.getByRole('button', { name: 'Toggle project navigation' }).click();
  await page.getByRole('navigation', { name: 'My workspace', exact: true }).getByRole('link', { name: 'My Workspace', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Toggle project navigation' }).click();
  await page.setViewportSize({ width: 320, height: 750 });
  const browse = page.getByRole('button', { name: 'Browse workspace' });
  await browse.click();
  const tools = page.getByRole('navigation', { name: 'Workspace tools' });
  await tools.getByRole('link', { name: 'Help Centre' }).waitFor();
  const bounds = await tools.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 320, JSON.stringify(bounds));
  await tools.getByRole('link', { name: 'Help Centre' }).focus();
  await page.keyboard.press('Escape');
  await tools.waitFor({ state: 'hidden' });
  assert.equal(await browse.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Control+k');
  const workspaceSearch = page.getByRole('dialog', { name: 'Search workspace' });
  const searchBox = workspaceSearch.getByRole('textbox');
  await searchBox.fill('DESKLIGHT');
  await workspaceSearch.getByRole('button', { name: 'DESKLIGHT · Desk light' }).waitFor();
  await page.keyboard.press('Escape');
  await workspaceSearch.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.getByRole('link', { name: 'Ask Orbit', exact: true }).click();
  await page.getByRole('heading', { name: 'Orbit', exact: true }).waitFor();
  await page.getByRole('button', { name: 'DESKLIGHT · Desk light', exact: true }).waitFor();
  const [answer] = await Promise.all([
    page.waitForResponse(response => /\/assistant\/conversations\/[^/]+\/runs$/.test(response.url())),
    page.getByRole('button', { name: 'What should I work on next?', exact: true }).click()
  ]);
  assert.equal(answer.status(), 201, await answer.text());
  await page.getByText(/Journey progress:?\s*(?:·\s*)?0%/).first().waitFor();
  await page.getByRole('button', { name: 'DESKLIGHT · Desk light', exact: true }).click();
  const chooseProjectDialog = page.getByRole('dialog', { name: 'Choose Project' });
  await chooseProjectDialog.waitFor();
  await chooseProjectDialog.getByRole('button', { name: /Continue without a project/ }).click();
  await page.getByRole('button', { name: 'General chat', exact: true }).click();
  await chooseProjectDialog.waitFor();
  await chooseProjectDialog.getByRole('option', { name: /Desk light/ }).click();
  await page.getByRole('button', { name: 'DESKLIGHT · Desk light', exact: true }).waitFor();
  assert.equal(await page.getByText(/shell_exec|write_reversible|destructive_or_external|Server Operator/).count(), 0);
  await page.getByRole('button', { name: 'Chats', exact: true }).click();
  await page.getByRole('complementary', { name: 'Conversation history' }).getByRole('button', { name: 'What should I work on next?', exact: true }).waitFor();
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(base + `/?project=${projectId}`);
  await page.getByRole('heading', { name: 'Describe your idea', exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 850 });
  let layout = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert(layout[0] <= layout[1], String(layout));

  const view = await api(projectPath);
  const steps = view.stages.flatMap(stage => stage.activities);
  const getStep = title => steps.find(step => step.title === title);
  const open = async title => {
    const activity = getStep(title);
    const row = page.locator(`[id="${activity.id}"]`);
    const toggle = row.locator(':scope > button');
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    return row;
  };
  const done = async row => {
    await row.getByRole('button', { name: 'Mark step done' }).click();
    await row.locator(':scope > button').getByText('Done', { exact: true }).waitFor();
  };
  const notes = async (title, text) => {
    const row = await open(title);
    await row.getByLabel('Step notes').fill(text);
    await row.getByRole('button', { name: 'Save notes' }).click();
    await done(row);
  };
  const checklist = async (title, text) => {
    const row = await open(title);
    await row.getByLabel('Requirement', { exact: true }).fill(text);
    const [saved] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith(projectPath + '/records') && response.request().method() === 'POST'),
      row.getByRole('button', { name: 'Add requirement' }).click()
    ]);
    assert.equal(saved.status(), 201, await saved.text());
    await row.getByLabel(`Status for ${text}`).selectOption('Done');
    await done(row);
  };
  const approval = async title => {
    const row = await open(title);
    await row.getByRole('button', { name: 'Ask for approval', exact: true }).click();
    await row.getByText('Waiting for approval.', { exact: true }).waitFor();
    await row.getByLabel('Review notes').fill('Reviewed the evidence.');
    await row.getByRole('button', { name: 'Approve', exact: true }).click();
    await row.getByText('Approved.', { exact: true }).waitFor();
  };

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await notes('Capture the problem and target user', 'A lamp for a student desk.');
  const scope = await open('Confirm project scope');
  await scope.getByLabel('What changed?').fill('Use a replaceable bulb');
  await scope.getByLabel('Why did it change?').fill('Easier to repair.');
  await scope.getByRole('button', { name: 'Record change' }).filter({ visible: true }).click();
  await done(scope);
  await notes('Problem statement and use cases', 'Read at night.');
  await checklist('Draft functional requirements', 'Lights a book evenly');
  const optional = await open('Log technical feasibility risks');
  await optional.getByRole('button', { name: 'Skip optional step' }).click();
  await optional.getByText('Skipped', { exact: true }).waitFor();
  await approval('Requirements baseline review');

  const design = await open('Concept sketches and architecture');
  await design.getByRole('link', { name: 'Open Design Studio' }).click();
  const studio = page.getByRole('region', { name: 'Project designs' });
  await studio.waitFor().catch(async error => {
    throw new Error(`Design Studio did not open at ${page.url()}: ${await page.locator('body').innerText({ timeout: 2000 })}`, { cause: error });
  });
  await studio.getByLabel('Design name').fill('Lamp assembly');
  await studio.getByRole('button', { name: 'Create diagram' }).click();
  await page.getByRole('heading', { name: 'Lamp assembly' }).waitFor();
  await page.getByRole('link', { name: 'Ask about this design' }).click();
  await page.getByRole('button', { name: 'Summarise this design' }).click();
  await page.getByRole('heading', { name: /Saved design · Lamp assembly/ }).waitFor();
  await page.getByRole('link', { name: /Back to Lamp assembly/ }).click();
  await page.getByRole('button', { name: 'Add box' }).click();
  await page.getByRole('button', { name: 'Save a version' }).click();
  await page.getByText(/revision 2/i).first().waitFor();
  await page.getByRole('link', { name: 'Back to Journey', exact: true }).click();
  await design.getByRole('link', { name: 'Lamp assembly' }).waitFor();
  assert(await design.getByLabel('Attach an existing file').isDisabled());
  await historicalFile(projectId, getStep('Concept sketches and architecture').id, 'lamp.stl', 'first design bytes');
  await page.reload();
  await open('Concept sketches and architecture');
  assert.equal(await design.getByRole('link', { name: 'lamp.stl', exact: true }).count(), 0);
  await done(design);
  const choice = await open('Select the preferred concept');
  await choice.getByLabel('What changed?').fill('Choose the modular version');
  await choice.getByLabel('Why did it change?').fill('Easier to assemble.');
  await choice.getByRole('button', { name: 'Record change' }).click();
  await done(choice);
  await approval('Concept design review');

  const detailedDesign = await open('Detailed CAD and drawings');
  await detailedDesign.getByLabel('Link a design').selectOption((await api(projectPath + '/records')).designs[0].id);
  await detailedDesign.getByRole('link', { name: 'Lamp assembly' }).waitFor();
  await detailedDesign.getByRole('link', { name: 'Open Design Studio' }).click();
  await studio.getByLabel('Design name').fill('Lamp enclosure');
  await studio.getByRole('button', { name: 'Create 3D model', exact: true }).click();
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas');
    const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
    if (!gl) return false;
    const pixel = new Uint8Array(4);
    gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2),
      1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[2] > 65 && pixel[2] > pixel[0] + 30 && pixel[2] > pixel[1] + 25;
  });
  await page.getByRole('heading', { name: 'Lamp enclosure', exact: true }).waitFor();
  await page.getByRole('heading', { name: '3D preview' }).waitFor();
  await page.getByLabel('Shape', { exact: true }).selectOption('circle');
  await page.getByLabel('Diameter (mm)').fill('55');
  await page.getByLabel('Height (mm)').fill('24');
  await page.getByRole('button', { name: 'Save a version', exact: true }).click();
  await page.getByText('Version 2 · Saved', { exact: true }).waitFor();
  await page.getByText(/256 facets/).waitFor();
  const nativeModel = (await api(projectPath + '/records')).designs.find(item => item.kind === 'model');
  const stlUrl = `/api/designs/${nativeModel.id}/revisions/2/stl`;
  const v2 = await page.request.get(base + stlUrl);
  assert.equal(v2.status(), 200);
  assert.equal((await v2.body()).readUInt32LE(80), 256);
  await page.getByRole('link', { name: 'Back to Journey', exact: true }).click();
  await detailedDesign.getByRole('link', { name: 'Lamp enclosure' }).waitFor();
  await done(detailedDesign);
  const parts = await open('Bill of materials');
  await parts.getByLabel('Part or material name').fill('Housing');
  await parts.getByLabel('Quantity', { exact: true }).fill('2');
  await parts.getByRole('button', { name: 'Add part' }).click();
  await done(parts);
  await checklist('Specify materials and tolerances', 'Heat-resistant housing');
  await notes('Prototype build plan', 'Assemble the enclosure.');
  const test = await open('Test plan and results');
  await test.getByLabel('What did you test?').fill('Switch');
  await test.getByLabel('What happened?').fill('The light turned on.');
  await test.getByLabel('What needs fixing? (optional)').fill('Move the switch closer.');
  await test.getByRole('button', { name: 'Record test' }).click();
  await test.getByRole('checkbox', { name: /Move the switch/ }).click();
  await test.getByText('Fixed · Move the switch closer.', { exact: true }).waitFor();
  await done(test);
  await notes('First working prototype', 'First prototype worked.');
  await approval('Final design sign-off');

  const release = await open('Production release');
  await release.getByRole('button', { name: 'Review release' }).click();
  await release.getByText('Lamp assembly · Design version 2').waitFor();
  await release.getByText(/Lamp enclosure · Design version 2/).waitFor();
  await release.getByLabel('Release name').fill('Desk light v1');
  await release.getByRole('button', { name: 'Save this release', exact: true }).click();
  await release.getByText('Desk light v1', { exact: true }).waitFor();
  await done(release);
  await notes('Launch checklist and handover notes', 'Include the illustrated assembly instructions.');
  await page.getByRole('heading', { name: 'Journey complete', exact: true }).waitFor();
  const initial = await api(projectPath + '/records');
  const saved = initial.records.find(item => item.kind === 'release');
  const fileRecord = initial.records.find(item => item.kind === 'file');
  const oldVersion = fileRecord.versions[0].id;
  assert.deepEqual(saved.data.records.map(item => item.kind), ['file','part','test']);
  assert.equal(saved.data.records.find(item => item.kind === 'test').data.fixed, true);

  await open('Concept sketches and architecture');
  await design.getByText('File versions (1)').click();
  await design.getByText('Version 1 · lamp.stl').waitFor();
  assert(await design.getByLabel('Save a new file version').isDisabled());
  const update = await page.request.post(base + '/api' + projectPath + '/records/files/' + getStep('Concept sketches and architecture').id + '?filename=lamp-updated.stl&recordId=' + fileRecord.id,
    { headers: { origin: base }, data: Buffer.from('new design bytes') });
  assert.equal(update.status(),400);
  assert.equal((await update.json()).code,'bad_request','malformed STL rejected by structure validation');
  assert.deepEqual((await api(projectPath + '/records')).records.find(r => r.id === fileRecord.id).versions,fileRecord.versions);
  await design.getByRole('link', { name: 'Lamp assembly' }).click();
  await page.getByRole('heading', { name: 'Lamp assembly' }).waitFor();
  await page.getByRole('link', { name: 'Ask about this design' }).click();
  await page.getByRole('button', { name: 'Summarise this design' }).click();
  await page.getByRole('heading', { name: /Saved design · Lamp assembly/ }).waitFor();
  await page.getByRole('link', { name: /Back to Lamp assembly/ }).click();
  await page.getByRole('button', { name: 'Add box' }).click();
  await page.getByRole('button', { name: 'Save a version' }).click();
  await page.getByText(/revision 3/i).first().waitFor();
  await page.getByRole('link', { name: 'Back to Journey', exact: true }).click();
  await open('Bill of materials');
  await parts.getByRole('button', { name: 'Edit part' }).click();
  await parts.getByLabel('Quantity', { exact: true }).fill('3');
  await parts.getByRole('button', { name: 'Save part' }).click();
  await parts.getByText('Quantity 3').waitFor();
  const updated = await api(projectPath + '/records');
  assert.equal(updated.designs[0].revision, 3);
  assert.deepEqual(updated.records.find(item => item.id === saved.id), saved);
  await open('Detailed CAD and drawings');
  await detailedDesign.getByRole('link', { name: 'Lamp enclosure' }).click();
  await page.getByLabel('Height (mm)').fill('30');
  await page.getByRole('button', { name: 'Save a version', exact: true }).click();
  await page.getByText('Version 3 · Saved', { exact: true }).waitFor();
  const latestBody = await (await page.request.get(base + stlUrl.replace('/2/', '/3/'))).body();
  assert.notDeepEqual(latestBody, await v2.body());
  await Promise.all([
    page.waitForEvent('dialog').then(dialog => dialog.accept()),
    page.getByRole('button', { name: 'Restore version 2', exact: true }).click()
  ]);
  await page.getByText('Version 4 · Saved', { exact: true }).waitFor();
  assert.deepEqual(await (await page.request.get(base + stlUrl.replace('/2/', '/4/'))).body(), await v2.body());
  await page.getByRole('link', { name: 'Back to Journey', exact: true }).click();
  const snapshotResponse = await page.request.get(base + '/api' + projectPath + '/records/release/' + saved.id);
  assert.equal(snapshotResponse.status(), 200);
  const snapshot = await snapshotResponse.json();
  assert.equal(snapshot.designs[0].revision, 2);
  assert.equal(snapshot.designs[0].source.nodes.length, 1);
  assert.equal(snapshot.designs.find(item => item.kind === 'model').source.width, 55);
  await open('Production release');
  await release.getByText('Desk light v1', { exact: true }).click();
  assert.equal(await release.getByRole('link', { name: 'Download STL', exact: true }).getAttribute('href'), stlUrl);
  assert.equal(snapshot.records.find(item => item.kind === 'part').data.quantity, 2);
  // The author downloads their own preserved file version: authz allows it with hardening headers (was 403 pre-unblock).
  assert.equal((await page.request.get(base + '/api' + projectPath + '/records/files/' + oldVersion)).status(), 200);

  const second = await api('/projects', 'POST', { name: 'Second project', key: 'SECOND', template: 'software' });
  await page.reload();
  await page.getByRole('button', { name: 'Select project' }).click();
  await page.getByRole('option', { name: /Second project/ }).click();
  await page.getByRole('heading', { name: /Second project/ }).waitFor();
  assert.equal(await page.getByRole('progressbar', { name: 'Journey progress' }).getAttribute('value'), '0');
  await page.getByRole('heading', { name: 'Learn and improve', exact: true }).waitFor();
  const foreignVersion = await page.request.get(base + `/api/journeys/projects/${second.id}/records/files/${oldVersion}`);
  // A version id from another project: project membership fails first (404, not 403 — authz, not transfer gating).
  assert.equal(foreignVersion.status(), 404);
  const foreignDesign = await page.request.post(base + `/api/journeys/projects/${second.id}/records`, {
    headers: { origin: base },
    data: {
      activityId: (await api(`/journeys/projects/${second.id}`)).stages[0].activities[0].id,
      kind: 'diagram',
      designId: initial.designs[0].id
    }
  });
  assert.equal(foreignDesign.status(), 404);
  await page.goto(base + '/designs');
  await page.getByRole('heading', { name: 'Project designs' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Lamp assembly' }).count(), 0);
  assert.deepEqual((await api(`/journeys/projects/${second.id}/records`)).records, []);
  await page.getByRole('button', { name: 'Select project' }).click();
  await page.getByRole('option', { name: /Desk light/ }).click();
  await page.getByRole('link', { name: 'Lamp assembly' }).waitFor();
  await page.getByLabel('Link new work to').selectOption(getStep('Concept sketches and architecture').id);
  await page.getByRole('link', { name: 'Back to Journey step' }).click();
  await page.getByRole('heading', { name: /Desk light/ }).waitFor();
  assert(Number(await page.getByRole('progressbar', { name: 'Journey progress' }).getAttribute('value')) > 0);
  layout = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert(layout[0] <= layout[1], String(layout));

  const { data: product } = await api('/products', 'POST', { name: 'Lamp base', category: 'Hardware' });
  const cadPath = `/products/${product.id}/cad`;
  const productStlPath = `/products/${product.id}/cad-model`;
  const olderStl = [
    'solid older', 'facet normal 0 0 1', 'outer loop', 'vertex 0 0 0', 'vertex 10 0 0',
    'vertex 0 10 0', 'endloop', 'endfacet', 'endsolid older'
  ].join('\n');
  const denied = await page.request.post(base + '/api' + productStlPath, { headers: { origin: base },
    data: {filename: 'older-lamp.stl', stlBase64: Buffer.from(olderStl).toString('base64')} });
  assert.equal(denied.status(),403);
  assert.equal((await denied.json()).code,'transfer_disabled');
  await page.goto(base + cadPath);
  await page.getByRole('button', { name: 'Open 3D Design Studio' }).click();
  await page.getByRole('heading', { name: '3D Design Studio' }).waitFor();
  await page.getByLabel('Model name').fill('Editable lamp base');
  await page.getByLabel('Journey project (optional)').selectOption(projectId);
  await page.getByRole('button', { name: 'Create 3D model' }).click();
  await page.getByRole('heading', { name: 'Editable lamp base' }).waitFor();
  await page.getByRole('link', { name: 'Ask about this design' }).waitFor();
  const productDesignPath = new URL(page.url()).pathname;
  const productDesignId = productDesignPath.split('/').at(-1);
  const { designs: projectDesigns } = await api(projectPath + '/records');
  assert(projectDesigns.some(design => design.id === productDesignId));
  await page.getByLabel('Shape', { exact: true }).selectOption('circle');
  await page.getByLabel('Diameter (mm)').fill('72');
  await page.getByRole('button', { name: 'Save a version', exact: true }).click();
  await page.getByText('Version 2 · Saved', { exact: true }).waitFor();
  assert(await page.getByRole('button', { name: 'Add version to product STL history' }).isDisabled());
  const expectedStl = await page.request.get(base + '/api' + productDesignPath + '/revisions/2/stl');
  const actualStl = await page.request.get(base + '/api' + productStlPath + '/download');
  assert.equal(expectedStl.status(), 200);
  assert.equal((await expectedStl.body()).readUInt32LE(80), 256);
  assert.equal(actualStl.status(),403);
  assert.equal((await page.request.get(base + '/api' + productStlPath + '/download?revision=1')).status(),403);
  const unrelatedModel = await page.request.post(base + '/api' + productStlPath, {
    headers: { origin: base },
    data: { designId: initial.designs.find(design => design.kind === 'model').id, revision: 2 }
  });
  assert.equal(unrelatedModel.status(), 403);
  await page.getByRole('link', { name: 'Back to product models' }).click();
  await page.getByRole('link', { name: 'Editable lamp base' }).click();
  await page.getByText('Version 2 · Saved', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Diameter (mm)').inputValue(), '72');
  console.log('PASS built-in Product CAD editor, Journey project link, saved model reopening, native STL export and product STL denial');

  assert.deepEqual(errors, []);
  assert.deepEqual(externalEditorRequests, []);
  console.log('PASS project creation, path, optional step, approvals, native 3D model, STL, diagram versions, historical file containment, parts, tests/fixes, immutable release, mobile and project switching');

  const teamOwner = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const teamMember = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const teamCall = async (client, path, data) => {
    const response = await client.request.fetch(base + '/api' + path, {
      method: data ? 'POST' : 'GET', data, headers: { origin: base }
    });
    assert(response.ok(), `${path} ${response.status()}`);
    return response.json();
  };
  const identity = name => ({
    name, email: `team-${randomBytes(8).toString('hex')}@example.test`,
    password: `Team-9!${randomBytes(18).toString('hex')}`, acceptedTerms: true
  });
  await teamCall(teamOwner, '/auth/register', { ...identity('Team owner'), workspaceMode: 'team' });
  const memberInvite = await teamCall(teamOwner, '/workspace/invites', { role: 'member' });
  const memberData = await teamCall(teamMember, '/auth/register', { ...identity('Named teammate'), inviteToken: new URL(memberInvite.url).pathname.split('/').pop() });
  const teamProposal = await teamCall(teamOwner, '/projects/journey-preview', { idea: 'A reading list application', category: 'software' });
  const teamProject = await teamCall(teamOwner, '/projects', { key: 'TEAMAPP', name: 'Team reading list', proposalId: teamProposal.proposalId });
  const teamRoot = `/journeys/projects/${teamProject.id}`;
  const teamStep = (await teamCall(teamOwner, teamRoot)).stages[0].activities[0];
  const teamUrl = `${base}/?project=${teamProject.id}&step=${teamStep.id}`;
  for (const client of [teamOwner, teamMember]) {
    await client.goto(teamUrl);
    const banner = client.getByRole('button', { name: 'Essential only' });
    if (await banner.isVisible()) await banner.click();
  }
  const memberTour = teamMember.getByRole('region', { name: 'Find your next step' });
  await memberTour.getByRole('button', { name: 'Skip walkthrough' }).click();
  await memberTour.waitFor({ state: 'hidden' });
  const memberGuide = (await teamCall(teamMember, '/help/progress')).find(item => item.guide_key === 'first-project');
  assert.equal(memberGuide.step, 3);
  assert.equal(memberGuide.completed, false);
  assert.deepEqual(await teamCall(teamOwner, '/help/progress'), []);
  const ownerStep = teamOwner.locator(`[id="${teamStep.id}"]`);
  await ownerStep.getByLabel('Assign this step').selectOption(memberData.user.id);
  await ownerStep.getByText('Only Named teammate can finish this step.').waitFor();
  assert.equal(await ownerStep.getByRole('button', { name: 'Save and finish step' }).count(), 0);
  await teamMember.reload();
  const memberStep = teamMember.locator(`[id="${teamStep.id}"]`);
  assert.equal(await memberStep.getByLabel('Assign this step').count(), 0);
  await memberStep.getByLabel('Step notes').fill('Students need a shared list they can use during class.');
  await memberStep.getByRole('button', { name: 'Save and finish step' }).click();
  await memberStep.getByText('Step complete', { exact: true }).waitFor();
  assert.equal(await teamMember.getByRole('link', { name: 'Manage projects', exact: true }).count(), 0);
  await teamMember.goto(base + '/projects/manage');
  await teamMember.waitForURL(url => url.pathname === '/projects');
  await teamOwner.getByRole('link', { name: 'Manage projects', exact: true }).click();
  await teamOwner.getByRole('heading', { name: 'Manage projects', exact: true }).waitFor();
  await teamOwner.getByLabel('Search team projects').fill('TEAMAPP');
  await teamOwner.getByRole('button', { name: 'Edit details', exact: true }).click();
  await teamOwner.getByLabel('Project name').fill('Team reading list revised');
  await teamOwner.getByRole('button', { name: 'Save changes', exact: true }).click();
  await teamOwner.getByRole('heading', { name: 'Team reading list revised', exact: true }).waitFor();
  await teamOwner.close();
  await teamMember.close();
  console.log('PASS owner assignment and assignee-only completion on mobile');

} finally {
  await browser.close();
}
