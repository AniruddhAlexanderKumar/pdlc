import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { SponsoredPlacement } from './SponsoredPlacement';

const creative = { headline: 'Synthetic supplier', description: 'Synthetic description', destination: 'https://example.test' };

test('disabled, empty and invalid placements render nothing', () => {
  assert.equal(renderToStaticMarkup(<SponsoredPlacement enabled={false} creative={creative} />), '');
  assert.equal(renderToStaticMarkup(<SponsoredPlacement enabled creative={null} />), '');
  assert.equal(renderToStaticMarkup(<SponsoredPlacement enabled creative={{ ...creative, destination: 'http://example.test' }} />), '');
});

test('eligible placements identify sponsorship and omit an outbound referrer', () => {
  const markup = renderToStaticMarkup(<SponsoredPlacement enabled creative={creative} />);
  assert.match(markup, /aria-label="Sponsored"/);
  assert.match(markup, /rel="sponsored noopener noreferrer"/);
});
