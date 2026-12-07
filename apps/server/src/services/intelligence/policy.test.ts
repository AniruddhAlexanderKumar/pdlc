import test from 'node:test';
import assert from 'node:assert/strict';
import { admitCommercialEvent, intelligenceFlag, permitsLicense, prepareDataset } from './policy.js';

const now = new Date('2026-12-07T12:00:00Z');
const data = {
  scope:'operational',section:'market',metric:'materials',dimension:'category',cadence:'day',unit:'count',
  provenance:'approved-first-party-aggregate',cells:[{period:'2026-11-30',bucket:'polymers',value:37,eligibleUsers:42,independentBusinesses:12}]
};
test('approved fixed cells are coarsened and contributor counts are discarded', () => {
  assert.deepEqual(prepareDataset(data,now).cells,[{period:'2026-11-30',bucket:'polymers',value:40}]);
  for (const cell of [
    {...data.cells[0],eligibleUsers:29},
    {...data.cells[0],independentBusinesses:9},
    {...data.cells[0],period:'2026-12-07'},
    {...data.cells[0],bucket:'overall'},
    {...data.cells[0],rawPrompt:'private'}
  ]) assert.throws(() => prepareDataset({...data,cells:[cell]},now));
  assert.throws(() => prepareDataset({...data,cells:[data.cells[0],data.cells[0]]},now));
  assert.throws(() => prepareDataset({...data,unit:'percent'},now));
  assert.throws(() => prepareDataset({...data,section:'market',metric:'raw_data'},now));
});
test('commercial event contracts are isolated, reject extra input and fail closed on eligibility', () => {
  const event = {kind:'procurement-category-selected',taxonomy:'polymers',day:'2026-12-07'};
  const eligible = { audience:'verified-adult-business',commercialConsent:true,expiresAt:new Date('2026-12-08') } as const;
  const enabled = {SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED:'true'};
  assert.equal(intelligenceFlag('SV_INTELLIGENCE_ENABLED',{}),true);
  assert.equal(admitCommercialEvent(event,eligible,{},now),null);
  assert.deepEqual(admitCommercialEvent(event,eligible,enabled,now),event);
  for (const audience of ['minor','student','school','unknown'] as const) {
    assert.equal(admitCommercialEvent(event,{...eligible,audience},enabled,now),null);
  }
  assert.equal(admitCommercialEvent(event,{...eligible,expiresAt:now},enabled,now),null);
  for (const field of ['email','projectDescription','cad','prompt','keystrokes','anonymousId']) {
    assert.equal(admitCommercialEvent({...event,[field]:'private'},eligible,enabled,now),null);
  }
});
test('enterprise read access needs both flags and an additional flag for AI rights', () => {
  const env = {SV_INTELLIGENCE_EXTERNAL_ACCESS_ENABLED:'true',SV_INTELLIGENCE_API_ENABLED:'true'};
  assert.equal(permitsLicense('analytics',{}),false);
  assert.equal(permitsLicense('analytics',env),true);
  assert.equal(permitsLicense('ai-training',env),false);
  assert.equal(permitsLicense('ai-evaluation',{...env,SV_INTELLIGENCE_AI_LICENSING_ENABLED:'true'}),true);
});
