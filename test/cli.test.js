'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BIN = path.join(__dirname, '..', 'bin', 'priority-hints-codemod');

function runCli(args, opts = {}) {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], {
      encoding: 'utf8',
      ...opts,
    });
    return { stdout, code: 0 };
  } catch (err) {
    return { stdout: err.stdout || '', stderr: err.stderr || '', code: err.status };
  }
}

test('--version prints the version', () => {
  const { stdout, code } = runCli(['--version']);
  assert.strictEqual(code, 0);
  assert.match(stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('--help prints usage and the network-priority.com footer', () => {
  const { stdout } = runCli(['--help']);
  assert.match(stdout, /Usage/);
  assert.match(stdout, /network-priority\.com/);
});

test('dry-run is the default and does not modify files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phc-cli-'));
  const file = path.join(root, 'page.html');
  const original = '<header class="hero">\n  <img src="/h.jpg">\n</header>\n';
  fs.writeFileSync(file, original);

  const { stdout, code } = runCli([file, '--no-color']);
  assert.strictEqual(code, 0);
  assert.match(stdout, /^@@/m); // a diff was printed
  assert.match(stdout, /summary/i);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), original, 'file untouched in dry-run');
});

test('--write applies changes and --backup writes a .bak', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phc-cli-'));
  const file = path.join(root, 'page.html');
  const original = '<header class="hero">\n  <img src="/h.jpg">\n</header>\n';
  fs.writeFileSync(file, original);

  const { code } = runCli([file, '--write', '--backup', '--no-color']);
  assert.strictEqual(code, 0);
  const after = fs.readFileSync(file, 'utf8');
  assert.match(after, /fetchpriority="high"/);
  assert.strictEqual(fs.readFileSync(file + '.bak', 'utf8'), original);

  // Running again is a no-op (idempotent).
  runCli([file, '--write', '--no-color']);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), after);
});

test('--json emits a machine-readable report', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phc-cli-'));
  const file = path.join(root, 'page.html');
  fs.writeFileSync(file, '<header class="hero"><img src="/h.jpg"></header>');

  const { stdout, code } = runCli([file, '--json']);
  assert.strictEqual(code, 0);
  const report = JSON.parse(stdout);
  assert.strictEqual(report.mode, 'dry-run');
  assert.strictEqual(report.filesScanned, 1);
  assert.strictEqual(report.filesChanged, 1);
  assert.ok(report.transformsByType['add-fetchpriority-high'] >= 1);
});

test('exits non-zero on an unknown option', () => {
  const { code } = runCli(['--bogus']);
  assert.notStrictEqual(code, 0);
});

test('exits non-zero when no paths are given', () => {
  const { code } = runCli([]);
  assert.notStrictEqual(code, 0);
});
