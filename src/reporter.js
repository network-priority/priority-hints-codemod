'use strict';

/** Human-readable labels for change types. */
const LABELS = {
  'add-fetchpriority-high': 'fetchpriority="high" added (hero)',
  'set-fetchpriority-high': 'fetchpriority set to "high" (hero, --force)',
  'next-image-priority': 'priority prop added (next/image hero)',
  'add-fetchpriority-low': 'fetchpriority="low" added (below-the-fold)',
  'add-lazy': 'loading="lazy" added',
  'set-loading-eager': 'loading="eager" set (Astro hero <Image>)',
  'add-decoding': 'decoding="async" added',
  'remove-lazy': 'loading="lazy" removed (conflicted with high priority)',
  'remove-priority': 'priority removed (below-the-fold)',
  'add-preload': '<link rel="preload"> added for hero image',
  'add-preconnect': '<link rel="preconnect"> added for font origin',
  'next-script-annotate': 'next/script strategy hint annotated',
};

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};

function paint(color, s, on) {
  return on ? C[color] + s + C.reset : s;
}

/**
 * Print a summary of a run.
 * results: [{ file, framework, changes, flags, changed }]
 * opts: { write, color, out }
 */
function printSummary(results, opts) {
  const color = opts.color;
  const out = opts.out || ((s) => process.stdout.write(s + '\n'));

  const scanned = results.length;
  const changedFiles = results.filter((r) => r.changed);
  const byType = {};
  let flagCount = 0;
  for (const r of results) {
    for (const c of r.changes) byType[c.type] = (byType[c.type] || 0) + 1;
    flagCount += r.flags.length;
  }

  // Per-file flags (warnings worth surfacing).
  for (const r of results) {
    if (!r.flags.length) continue;
    out(paint('yellow', `! ${r.file}`, color));
    for (const f of r.flags) out(paint('yellow', `    line ${f.line}: ${f.message}`, color));
  }

  out('');
  out(paint('bold', 'Priority Hints Codemod — summary', color));
  out(`  Files scanned : ${scanned}`);
  out(`  Files ${opts.write ? 'changed' : 'to change'} : ${changedFiles.length}`);
  if (flagCount) out(`  Warnings      : ${flagCount}`);

  const types = Object.keys(byType).sort();
  if (types.length) {
    out(paint('bold', '  Transforms applied:', color));
    for (const type of types) {
      const label = LABELS[type] || type;
      out(`    ${String(byType[type]).padStart(3)}  ${label}`);
    }
  } else {
    out('  No changes needed — everything already optimal. ✓');
  }

  if (!opts.write && changedFiles.length) {
    out('');
    out(paint('cyan', '  Dry run: no files were modified. Re-run with --write to apply.', color));
  }
}

/** Build the machine-readable JSON report. */
function buildJson(results, opts) {
  const byType = {};
  for (const r of results) for (const c of r.changes) byType[c.type] = (byType[c.type] || 0) + 1;
  return {
    mode: opts.write ? 'write' : 'dry-run',
    filesScanned: results.length,
    filesChanged: results.filter((r) => r.changed).length,
    transformsByType: byType,
    files: results.map((r) => ({
      file: r.file,
      framework: r.framework,
      changed: r.changed,
      changes: r.changes,
      flags: r.flags,
    })),
  };
}

module.exports = { printSummary, buildJson, LABELS };
