'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { globToRegExp, expandInputs, hasGlob } = require('../src/glob');

test('globToRegExp handles *, ?, ** and escaping', () => {
  assert.ok(globToRegExp('/a/*.js').test('/a/b.js'));
  assert.ok(!globToRegExp('/a/*.js').test('/a/b/c.js'));
  assert.ok(globToRegExp('/a/**/*.js').test('/a/b/c.js'));
  assert.ok(globToRegExp('/a/**/*.js').test('/a/b.js'));
  assert.ok(globToRegExp('/a/?.js').test('/a/x.js'));
  assert.ok(!globToRegExp('/a/?.js').test('/a/xy.js'));
  assert.ok(globToRegExp('/a/file.min.js').test('/a/file.min.js'));
});

test('hasGlob detects glob metacharacters', () => {
  assert.ok(hasGlob('a/*.js'));
  assert.ok(!hasGlob('a/b.js'));
});

test('expandInputs walks directories, matches globs and applies ignores', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phc-'));
  fs.mkdirSync(path.join(root, 'sub'));
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'a.html'), '<img>');
  fs.writeFileSync(path.join(root, 'sub', 'b.tsx'), '<img/>');
  fs.writeFileSync(path.join(root, 'skip.min.js'), 'x');
  fs.writeFileSync(path.join(root, 'node_modules', 'dep.js'), 'x');

  const dir = expandInputs([root], [], process.cwd());
  const names = dir.files.map((f) => path.basename(f)).sort();
  // node_modules is skipped; .html/.tsx/.js are all known extensions.
  assert.deepStrictEqual(names, ['a.html', 'b.tsx', 'skip.min.js']);

  const globbed = expandInputs([path.join(root, '**/*.tsx')], [], process.cwd());
  assert.deepStrictEqual(globbed.files.map((f) => path.basename(f)), ['b.tsx']);

  const ignored = expandInputs([root], ['*.html', '*.min.js'], process.cwd());
  assert.deepStrictEqual(ignored.files.map((f) => path.basename(f)), ['b.tsx']);

  const missing = expandInputs([path.join(root, 'nope.html')], [], process.cwd());
  assert.strictEqual(missing.files.length, 0);
  assert.strictEqual(missing.missing.length, 1);
});
