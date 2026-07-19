'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { transformSource } = require('../src/transform');

function count(res, type) {
  return res.changes.filter((c) => c.type === type).length;
}

test('respects an existing fetchpriority (no override without --force) and flags it', () => {
  const src = '<header class="hero"><img src="/h.jpg" fetchpriority="low"></header>';
  const res = transformSource(src, { framework: 'html' });
  // The author's fetchpriority is left as-is (not promoted to high)...
  assert.match(res.code, /fetchpriority="low"/);
  assert.doesNotMatch(res.code, /fetchpriority="high"/);
  assert.strictEqual(count(res, 'add-fetchpriority-high'), 0);
  assert.ok(res.flags.some((f) => /not overriding/.test(f.message)));
});

test('--force overwrites an existing fetchpriority on the hero', () => {
  const src = '<header class="hero"><img src="/h.jpg" fetchpriority="low"></header>';
  const res = transformSource(src, { framework: 'html', force: true });
  assert.match(res.code, /fetchpriority="high"/);
});

test('removes lazy loading on a hero (lazy + high is contradictory) and flags it', () => {
  const src = '<header class="hero"><img src="/h.jpg" loading="lazy"></header>';
  const res = transformSource(src, { framework: 'html' });
  assert.doesNotMatch(res.code, /loading="lazy"/);
  assert.match(res.code, /fetchpriority="high"/);
  assert.ok(res.flags.some((f) => /contradictory/.test(f.message)));
});

test('--no-lazy suppresses added lazy loading', () => {
  const src = '<main><img src="/h.jpg"><img src="/b.jpg"></main>';
  const res = transformSource(src, { framework: 'html', noLazy: true });
  assert.strictEqual(count(res, 'add-lazy'), 0);
});

test('--max-hero controls how many images become high priority', () => {
  const src = '<img src="/a.jpg"><img src="/b.jpg" class="hero"><img src="/c.jpg" class="banner">';
  const one = transformSource(src, { framework: 'html', maxHero: 1 });
  const two = transformSource(src, { framework: 'html', maxHero: 2 });
  assert.strictEqual(count(one, 'add-fetchpriority-high'), 1);
  assert.strictEqual(count(two, 'add-fetchpriority-high'), 2);
});

test('--no-annotate omits the explanatory comment', () => {
  const src = '<header class="hero">\n  <img src="/h.jpg">\n</header>';
  const withAnn = transformSource(src, { framework: 'html' });
  const without = transformSource(src, { framework: 'html', annotate: false });
  assert.match(withAnn.code, /priority-hints-codemod/);
  assert.doesNotMatch(without.code, /priority-hints-codemod/);
});

test('Next.js <Image> uses the priority prop, not fetchpriority', () => {
  const src = 'import Image from "next/image";\n<Image src={h} alt="x" />';
  const res = transformSource(src, { framework: 'next' });
  assert.match(res.code, /<Image[^>]*\spriority\s*\//);
  assert.doesNotMatch(res.code, /fetchPriority/);
});

test('Next.js does not touch <Image> when next/image is not imported', () => {
  const src = '<Image src={h} alt="x" />';
  const res = transformSource(src, { framework: 'next' });
  assert.strictEqual(res.changed, false);
});

test('React <img> uses camelCase fetchPriority', () => {
  const src = '<main><img src="/a.jpg" /><footer><img class="avatar" src="/b.jpg" /></footer></main>';
  const res = transformSource(src, { framework: 'next' });
  assert.match(res.code, /fetchPriority="low"/);
  assert.doesNotMatch(res.code, /fetchpriority=/);
});

test('injects preload + preconnect into <head> and is idempotent', () => {
  const src =
    '<head>\n<link href="https://fonts.googleapis.com/x">\n</head>\n<img src="/hero.jpg">';
  const first = transformSource(src, { framework: 'html' });
  assert.match(first.code, /rel="preload" as="image" href="\/hero.jpg"/);
  assert.match(first.code, /rel="preconnect" href="https:\/\/fonts.gstatic.com" crossorigin/);
  const second = transformSource(first.code, { framework: 'html' });
  assert.strictEqual(second.code, first.code);
  assert.strictEqual(second.changed, false);
});

test('Astro hero <Image> gets loading="eager" to override the lazy default', () => {
  const src =
    'import { Image } from "astro:assets";\n<section class="hero"><Image src={h} alt="x" /></section>';
  const res = transformSource(src, { framework: 'astro' });
  assert.match(res.code, /loading="eager"/);
  assert.match(res.code, /fetchpriority="high"/);
});

test('does not add fetchpriority=high to more than the hero; neutral gets lazy only', () => {
  const src = '<main><img src="/hero.jpg"><img src="/second.jpg"></main>';
  const res = transformSource(src, { framework: 'html' });
  assert.strictEqual(count(res, 'add-fetchpriority-high'), 1);
  assert.strictEqual(count(res, 'add-fetchpriority-low'), 0); // neutral, not "below"
  assert.strictEqual(count(res, 'add-lazy'), 1);
});

test('a below-the-fold-classed first image is not promoted to hero', () => {
  const src = '<footer><img class="avatar" src="/a.jpg"></footer>';
  const res = transformSource(src, { framework: 'html' });
  assert.strictEqual(count(res, 'add-fetchpriority-high'), 0);
  assert.strictEqual(count(res, 'add-fetchpriority-low'), 1);
});
