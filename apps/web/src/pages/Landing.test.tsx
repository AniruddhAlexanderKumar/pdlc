import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LandingPage } from './Landing';
import { AuthPage } from './auth/Auth';
import { safeReturnPath } from '../lib/returnPath';

test('landing shows actual product screens and accurately describes the sample workflow', () => {
  const page = renderToStaticMarkup(<MemoryRouter><LandingPage /></MemoryRouter>);
  for (const screen of ['journey', 'studio', 'assistant']) {
    const asset = `/product-screens/${screen}.webp`;
    assert.ok(page.includes(`src="${asset}"`));
    assert.ok(page.includes(`href="${asset}"`));
  }
  assert.match(page, /Turn your idea into a product/);
  assert.match(page, /Sample project/);
  assert.match(page, /id="design"/);
  assert.match(page, /journey-next-step\.webp/);
  assert.match(page, /Get a plan/);
  assert.match(page, /Show what you mean/);
  assert.match(page, /Ask for help/);
  assert.match(page, /Follow a desk lamp project/);
  assert.match(page, /The assigned person completes the step/);
});

test('landing leads with Get Started and never links to pricing', () => {
  const page = renderToStaticMarkup(<MemoryRouter><LandingPage /></MemoryRouter>);
  // Primary call to action, secondary action, and the footer pair.
  assert.match(page, /<a\b[^>]*href="\/signup"[^>]*>(?:(?!<\/a>)[\s\S])*Get Started<\/a>/);
  assert.match(page, /<a\b[^>]*href="\/login"[^>]*>(?:(?!<\/a>)[\s\S])*Log In<\/a>/);
  assert.match(page, /Get Started/);
  assert.match(page, /Log In/);
  // Terms and Privacy are reachable before an account exists.
  assert.match(page, /href="\/terms"/);
  assert.match(page, /href="\/privacy"/);
  // No public pricing surface, price list or payment claim survives. The single
  // remaining mention is the FAQ answer that says pricing is not offered here.
  assert.doesNotMatch(page, /(?:href|to)="\/pricing/);
  assert.doesNotMatch(page, /\$\s?\d/);
  assert.doesNotMatch(page, /per month|\/ month|billing period/i);
  assert.equal((page.match(/pricing/gi) ?? []).length, 1);
  assert.match(page, /Pricing is not currently offered on this website/);
  // The CTA must not imply a permanent free tier either.
  assert.doesNotMatch(page, /forever free|free forever|free plan/i);
});

test('landing shows hours left till launch in a side widget', () => {
  const page = renderToStaticMarkup(<MemoryRouter><LandingPage /></MemoryRouter>);
  assert.match(page, /Launching Dec 19/);
  assert.match(page, /\d+h \d{2}m/);
  assert.match(page, /left till launch/);
});

test('sign-in offers a clear link back to the landing page', () => {
  const client = new QueryClient();
  const page = renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/login?next=%2Fdesigns']}><AuthPage mode="login" /></MemoryRouter></QueryClientProvider>);
  assert.match(page, /<a\b[^>]*href="\/"[^>]*>(?:(?!<\/a>)[\s\S])*Back to landing page<\/a>/);
  assert.match(page, /Welcome back/);
  assert.match(page, /id="login-email"/);
  assert.match(page, /id="login-password"/);
});

test('authentication return paths stay on the application after normalisation', () => {
  assert.equal(safeReturnPath('/designs?step=example#editor'), '/designs?step=example#editor');
  assert.equal(safeReturnPath('//another.example'), null);
  assert.equal(safeReturnPath('/\t/another.example'), null);
  assert.equal(safeReturnPath('/\\another.example'), null);
  assert.equal(safeReturnPath('/a/..//another.example'), null);
});
