'use strict';

const fs = require('fs');
const path = require('path');

const { detectFramework } = require('./detect');
const { transformSource } = require('./transform');
const { formatDiff } = require('./diff');
const { expandInputs } = require('./glob');
const { printSummary, buildJson } = require('./reporter');

const VERSION = require('../package.json').version;

const HELP = `priority-hints-codemod v${VERSION}

  Automatically applies resource-priority best practices (fetchpriority, lazy
  loading, decoding, preload/preconnect) to your framework templates.

Usage
  priority-hints-codemod <paths/globs...> [options]

Options
  --dry-run              Preview a unified diff, change nothing (this is the DEFAULT)
  --write                Apply the changes to disk
  --framework <name>     auto | html | next | nuxt | astro   (default: auto)
  --max-hero <n>         Max hero images to mark high-priority per file (default: 1)
  --no-lazy              Do not add loading="lazy" to below-the-fold images
  --no-annotate          Do not insert explanatory code comments
  --backup               Write a .bak copy before modifying each file
  --force                Overwrite existing priority attributes (respects intent otherwise)
  --ignore <glob>        Ignore matching files (repeatable)
  --json                 Emit a machine-readable JSON report
  --no-color             Disable ANSI colors
  --version              Print version
  --help                 Print this help

Examples
  priority-hints-codemod "src/**/*.{jsx,tsx}"            # dry-run preview
  priority-hints-codemod public/index.html --write       # apply
  priority-hints-codemod components --framework nuxt --write --backup

Further reading (network-priority.com)
  Framework-specific loading strategies:
    https://www.network-priority.com/framework-specific-loading-strategies/
  fetchpriority & Priority Hints:
    https://www.network-priority.com/core-browser-loading-mechanics-priority-queues/fetchpriority-attribute-priority-hints/
`;

/** Minimal argv parser (supports "--opt value", "--opt=value", and flags). */
function parseArgs(argv) {
  const opts = {
    paths: [],
    dryRun: true,
    write: false,
    framework: 'auto',
    maxHero: 1,
    noLazy: false,
    annotate: true,
    backup: false,
    force: false,
    ignore: [],
    json: false,
    color: process.stdout.isTTY && !process.env.NO_COLOR,
    help: false,
    version: false,
  };

  const takesValue = new Set(['--framework', '--max-hero', '--ignore']);

  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let inlineVal = null;
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq >= 0) {
      inlineVal = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const next = () => (inlineVal != null ? inlineVal : argv[++i]);

    switch (arg) {
      case '--dry-run':
        opts.dryRun = true;
        opts.write = false;
        break;
      case '--write':
        opts.write = true;
        opts.dryRun = false;
        break;
      case '--framework':
        opts.framework = next();
        break;
      case '--max-hero':
        opts.maxHero = parseInt(next(), 10);
        break;
      case '--no-lazy':
        opts.noLazy = true;
        break;
      case '--no-annotate':
        opts.annotate = false;
        break;
      case '--backup':
        opts.backup = true;
        break;
      case '--force':
        opts.force = true;
        break;
      case '--ignore':
        opts.ignore.push(next());
        break;
      case '--json':
        opts.json = true;
        break;
      case '--no-color':
        opts.color = false;
        break;
      case '--color':
        opts.color = true;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--version':
      case '-v':
        opts.version = true;
        break;
      default:
        if (arg.startsWith('-') && arg !== '-') {
          throw new Error(`Unknown option: ${arg}`);
        }
        opts.paths.push(takesValue.has(arg) ? next() : arg);
    }
  }

  if (opts.json) opts.color = false;
  if (!Number.isFinite(opts.maxHero) || opts.maxHero < 0) opts.maxHero = 1;
  const validFw = ['auto', 'html', 'next', 'nuxt', 'astro'];
  if (!validFw.includes(opts.framework)) {
    throw new Error(`Invalid --framework "${opts.framework}". Use one of: ${validFw.join(', ')}`);
  }
  return opts;
}

/** Run the CLI. Returns a process exit code. */
function run(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write(String(err.message) + '\n');
    return 2;
  }

  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write(VERSION + '\n');
    return 0;
  }
  if (!opts.paths.length) {
    process.stderr.write('Error: no input paths given.\n\n' + HELP);
    return 2;
  }

  const { files, missing } = expandInputs(opts.paths, opts.ignore);
  for (const m of missing) process.stderr.write(`warning: no such file or pattern: ${m}\n`);

  const results = [];
  const diffChunks = [];

  for (const file of files) {
    let source;
    try {
      source = fs.readFileSync(file, 'utf8');
    } catch (err) {
      process.stderr.write(`error: cannot read ${file}: ${err.message}\n`);
      continue;
    }

    const framework = detectFramework(file, source, opts.framework);
    if (!framework) continue; // not a template we handle

    let out;
    try {
      out = transformSource(source, {
        framework,
        maxHero: opts.maxHero,
        noLazy: opts.noLazy,
        force: opts.force,
        annotate: opts.annotate,
      });
    } catch (err) {
      process.stderr.write(`error: failed to transform ${file}: ${err.message}\n`);
      continue;
    }

    results.push({ file, framework, changes: out.changes, flags: out.flags, changed: out.changed });

    if (out.changed) {
      if (opts.write) {
        try {
          if (opts.backup) fs.writeFileSync(file + '.bak', source);
          fs.writeFileSync(file, out.code);
        } catch (err) {
          process.stderr.write(`error: cannot write ${file}: ${err.message}\n`);
        }
      } else if (!opts.json) {
        diffChunks.push(formatDiff(source, out.code, path.relative(process.cwd(), file), opts.color));
      }
    }
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(buildJson(results, opts), null, 2) + '\n');
    return 0;
  }

  if (diffChunks.length) {
    process.stdout.write(diffChunks.join('\n\n') + '\n');
  }

  printSummary(results, {
    write: opts.write,
    color: opts.color,
    out: (s) => process.stdout.write(s + '\n'),
  });

  return 0;
}

module.exports = { run, parseArgs, VERSION };
