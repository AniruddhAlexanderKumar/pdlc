import test from 'node:test';
import assert from 'node:assert/strict';
import { adDeliveryAllowed, adEnabled, adsFlags, eligibleForAds, relevance, type AdEligibility } from './policy.js';

test('all flags default off and only explicit true enables them', () => {
  for (const key of Object.keys(adsFlags) as (keyof typeof adsFlags)[]) {
    assert.equal(adEnabled(key, {}), false);
    assert.equal(adEnabled(key, { [key]: '1' }), false);
    assert.equal(adEnabled(key, { [key]: 'true' }), true);
  }
  const env = { SV_ADS_ENABLED: 'true' };
  assert.equal(adDeliveryAllowed('journey-stage', true, true, env), false);
  assert.equal(adDeliveryAllowed('journey-stage', false, false, env), false);
  assert.equal(adDeliveryAllowed('assistant-resources', false, true, env), false);
  assert.equal(adDeliveryAllowed('assistant-resources', false, true, { ...env, SV_SPONSORED_RECOMMENDATIONS_ENABLED: 'true' }), true);
});

test('unknown age, minors, students, schools and excluded or opted-out adults are ineligible', () => {
  const now = new Date('2026-12-07');
  const adult: AdEligibility = { audience: 'verified-adult-business', excluded: false, contextualConsent: true, measurementConsent: false, expiresAt: new Date('2027-01-01') };
  assert.equal(eligibleForAds(adult, now), true);
  assert.equal(eligibleForAds(adult, now, true), false);
  assert.equal(eligibleForAds({ ...adult, measurementConsent: true }, now, true), true);
  assert.equal(eligibleForAds(null, now), false);
  for (const audience of ['minor', 'student', 'school', 'unknown'] as const) {
    assert.equal(eligibleForAds({ ...adult, audience }, now), false);
  }
  assert.equal(eligibleForAds({ ...adult, excluded: true }, now), false);
  assert.equal(eligibleForAds({ ...adult, contextualConsent: false }, now), false);
  assert.equal(eligibleForAds({ ...adult, expiresAt: now }, now), false);
});

test('relevance supports new industries, requires all configured dimensions and rejects private fields', () => {
  for (const term of ['Mycelial packaging', 'Optical metrology', '音響工学']) {
    assert.equal(relevance({ industries: [term], stages: ['Prototype'], regions: ['IN'] },
      { industries: [term.toLowerCase()], stages: ['prototype'], regions: ['in'] }), 5);
    assert.equal(relevance({ industries: [term], regions: ['IN'] }, { industries: [term] }), 0);
  }
  assert.equal(relevance({}, { industries: ['Design'] }), 0);
  assert.equal(relevance({ industries: ['Design'] }, { industries: ['Design'] }, ['design']), 0);
  for (const field of ['projectDescription', 'conversation', 'cad', 'email', 'document']) {
    assert.equal(relevance({ products: ['Lamp'] }, { products: ['Lamp'], [field]: 'private' }), 0);
  }
});
