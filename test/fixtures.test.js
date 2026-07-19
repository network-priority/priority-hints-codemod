'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { transformSource } = require('../src/transform');
const { detectFramework } = require('../src/detect');

const FIXTURES = [
  { dir: 'html', input: 'input.html', expected: 'expected.html' },
  { dir: 'next', input: 'input.tsx', expected: 'expected.tsx' },
  { dir: 'nuxt', input: 'input.vue', expected: 'expected.vue' },
  { dir: 'astro', input: 'input.astro', expected: 'expected.astro' },
];

for (const fx of FIXTURES) {
  const base = path.join(__dirname, 'fixtures', fx.dir);
  const inputPath = path.join(base, fx.input);
  const expectedPath = path.join(base, fx.expected);

  test(`${fx.dir}: transforms input to exactly the expected output`, () => {
    const input = fs.readFileSync(inputPath, 'utf8');
    const expected = fs.readFileSync(expectedPath, 'utf8');
    const framework = detectFramework(inputPath, input, 'auto');
    const { code } = transformSource(input, { framework });
    assert.strictEqual(code, expected);
  });

  test(`${fx.dir}: is idempotent (transforming the output changes nothing)`, () => {
    const expected = fs.readFileSync(expectedPath, 'utf8');
    const framework = detectFramework(expectedPath, expected, 'auto');
    const { code, changed } = transformSource(expected, { framework });
    assert.strictEqual(code, expected);
    assert.strictEqual(changed, false);
  });
}
