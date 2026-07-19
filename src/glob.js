'use strict';

/**
 * Dependency-free glob + recursive walker.
 * Supports `**` (any depth), `*` (within a path segment), and `?`.
 */

const fs = require('fs');
const path = require('path');

const KNOWN_EXT = ['.html', '.htm', '.jsx', '.tsx', '.js', '.ts', '.mjs', '.cjs', '.vue', '.astro'];
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.nuxt', 'dist', 'build', 'out', '.cache', 'coverage']);

function hasGlob(s) {
  return /[*?[\]{}]/.test(s);
}

/** Convert a glob (already made absolute or basename) to an anchored RegExp. */
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '/') {
      re += '/';
    } else if ('.+^${}()|[]\\'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  return new RegExp('^' + re + '$');
}

/** The longest leading directory of an (absolute) glob with no glob chars. */
function staticBase(absGlob) {
  const segs = absGlob.split('/');
  const keep = [];
  for (const s of segs) {
    if (hasGlob(s)) break;
    keep.push(s);
  }
  const base = keep.join('/') || '/';
  return base;
}

/** Recursively list every file under `dir` (skipping build/vendor dirs). */
function walkAll(dir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      out.push(...walkAll(full));
    } else if (ent.isFile()) {
      out.push(full);
    }
  }
  return out;
}

/** Build an ignore predicate from the raw `--ignore` patterns. */
function makeIgnore(ignores, cwd) {
  const matchers = ignores.map((ig) => {
    if (!ig.includes('/')) {
      // Basename match, e.g. `*.min.js` or `vendor`.
      const re = globToRegExp(ig);
      return (file) => re.test(path.basename(file));
    }
    const re = globToRegExp(path.resolve(cwd, ig));
    return (file) => re.test(file);
  });
  return (file) => matchers.some((m) => m(file));
}

/**
 * Expand the CLI's positional arguments (files, directories, globs) into a
 * de-duplicated, sorted list of absolute file paths, minus ignores.
 */
function expandInputs(patterns, ignores, cwd = process.cwd()) {
  const ignore = makeIgnore(ignores || [], cwd);
  const files = new Set();
  const missing = [];

  for (const p of patterns) {
    const abs = path.resolve(cwd, p);
    if (hasGlob(p)) {
      const base = staticBase(abs);
      const re = globToRegExp(abs);
      for (const f of walkAll(base)) if (re.test(f)) files.add(f);
    } else if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        for (const f of walkAll(abs)) if (KNOWN_EXT.includes(path.extname(f).toLowerCase())) files.add(f);
      } else {
        files.add(abs);
      }
    } else {
      missing.push(p);
    }
  }

  const result = [...files].filter((f) => !ignore(f)).sort();
  return { files: result, missing };
}

module.exports = { expandInputs, globToRegExp, walkAll, hasGlob, staticBase, KNOWN_EXT };
