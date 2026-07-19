'use strict';

/**
 * Priority-hints transforms.
 *
 * The public entry point is `transformSource(source, opts)`. It:
 *   1. Locates the framework's image (and script) tags.
 *   2. Classifies each image as "hero", "below", or "neutral" using the
 *      heuristics documented below.
 *   3. Rewrites attributes with the correct framework-specific casing, and
 *      optionally injects <link rel="preload"/preconnect"> into a <head>.
 *
 * Heuristics
 * ----------
 * HERO (above the fold): the first significant image in the file, OR an image
 *   whose class/id/alt/src or nearest un-closed section matches
 *   hero|banner|masthead|cover|jumbotron|splash. The first qualifying image
 *   (up to `maxHero`, default 1) becomes high priority. A contradictory
 *   `loading="lazy"` on a hero is removed and flagged.
 *
 * BELOW the fold: images whose class matches thumb|thumbnail|avatar|icon|
 *   sprite|badge|footer, or which live inside <footer>/<aside>. They get
 *   `loading="lazy"`, `decoding="async"` and `fetchpriority="low"`.
 *
 * NEUTRAL: any other non-hero image (typically further down the page). It gets
 *   `loading="lazy"` + `decoding="async"` but no fetchpriority (we don't
 *   demote what we cannot prove is off-screen).
 *
 * Framework-specific attribute casing
 * ------------------------------------
 *   HTML / Vue / Nuxt / Astro : fetchpriority, loading, decoding  (all lowercase)
 *   Next.js <img>             : fetchPriority (React camelCase), loading, decoding
 *   Next.js <Image>           : the boolean `priority` prop (NOT fetchpriority)
 */

const t = require('./tokenizer');

const ANNOTATION = 'priority hint added by priority-hints-codemod — see network-priority.com';

const TARGETS = {
  html: ['img'],
  next: ['img', 'Image', 'Script'],
  nuxt: ['img', 'nuxt-img', 'NuxtImg'],
  astro: ['img', 'Image'],
};

const HERO_CLASS = /\b(hero|banner|masthead|cover|jumbotron|splash)\b/i;
const BELOW_CLASS = /\b(thumb|thumbnail|avatar|icon|sprite|badge|footer)\b/i;

const HERO_SECTION_OPEN =
  /<(?:header|section|div|figure|main)\b[^>]*(?:class|className|id)\s*=\s*["'{`][^"'}`]*(?:hero|banner|masthead|cover|jumbotron|splash)/i;
const HERO_SECTION_CLOSE = /<\/(?:header|section|div|figure|main)>/i;
const BELOW_OPEN = /<(?:footer|aside)\b/i;
const BELOW_CLOSE = /<\/(?:footer|aside)>/i;

function lastMatchIndex(text, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let last = -1;
  let m;
  while ((m = g.exec(text))) {
    last = m.index;
    if (m.index === g.lastIndex) g.lastIndex++;
  }
  return last;
}

/** True if `before` ends inside an open block (opener seen after its last closer). */
function insideBlock(before, openRe, closeRe) {
  const o = lastMatchIndex(before, openRe);
  if (o < 0) return false;
  const c = lastMatchIndex(before, closeRe);
  return o > c;
}

function lineOf(source, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < source.length; i++) if (source[i] === '\n') line++;
  return line;
}

/** Collect the "class-ish" text used for hero/below signal matching. */
function classish(tag) {
  const parts = [];
  for (const n of ['class', 'className', 'id', 'alt', 'role']) {
    const v = t.getAttrValue(tag, n);
    if (typeof v === 'string' && v) parts.push(v);
  }
  const src = t.getAttrValue(tag, 'src') || t.getAttrValue(tag, 'href');
  if (typeof src === 'string' && src) parts.push(src);
  return parts.join(' ');
}

/** Apply attribute hints for one image tag (mutates `tag`). */
function applyHints(tag, role, framework, force, noLazy) {
  const changes = [];
  const flags = [];
  let modified = false;

  const isNextImage = framework === 'next' && tag.rawName === 'Image';
  const isAstroImage = framework === 'astro' && tag.rawName === 'Image';
  const react = framework === 'next';
  const fp = react ? 'fetchPriority' : 'fetchpriority';

  const add = (n, v) => {
    t.addAttr(tag, n, v, '"');
    modified = true;
  };
  const addBool = (n) => {
    t.addBooleanAttr(tag, n);
    modified = true;
  };
  const rm = (n) => {
    if (t.removeAttr(tag, n)) modified = true;
  };

  const loadingVal = t.getAttrValue(tag, 'loading');

  if (role === 'hero') {
    if (isNextImage) {
      if (!t.hasAttr(tag, 'priority')) {
        addBool('priority');
        changes.push('next-image-priority');
      }
      if (loadingVal === 'lazy') {
        rm('loading');
        changes.push('remove-lazy');
        flags.push('Removed loading="lazy" on hero <Image> (contradicts `priority`)');
      }
    } else {
      if (!t.hasAttr(tag, fp)) {
        add(fp, 'high');
        changes.push('add-fetchpriority-high');
      } else if (force) {
        t.setAttrValue(tag, fp, 'high');
        modified = true;
        changes.push('set-fetchpriority-high');
      } else if (t.getAttrValue(tag, fp) !== 'high') {
        flags.push(`Hero image already has ${fp}="${t.getAttrValue(tag, fp)}"; not overriding (use --force)`);
      }
      if (loadingVal === 'lazy') {
        rm('loading');
        changes.push('remove-lazy');
        flags.push('Removed loading="lazy" on hero image (lazy + high priority is contradictory)');
      }
      // Astro's <Image> defaults to loading="lazy"; make eager loading explicit
      // so the hero is not lazily deferred.
      if (isAstroImage && !t.hasAttr(tag, 'loading')) {
        add('loading', 'eager');
        changes.push('set-loading-eager');
      }
      if (!t.hasAttr(tag, 'decoding')) {
        add('decoding', 'async');
        changes.push('add-decoding');
      }
    }
  } else if (role === 'below') {
    if (isNextImage) {
      // next/image is lazy by default; only intervene on an explicit priority.
      if (t.hasAttr(tag, 'priority') && force) {
        rm('priority');
        changes.push('remove-priority');
        flags.push('Removed `priority` on a below-the-fold <Image>');
      }
    } else {
      if (!noLazy && !t.hasAttr(tag, 'loading')) {
        add('loading', 'lazy');
        changes.push('add-lazy');
      }
      if (!t.hasAttr(tag, 'decoding')) {
        add('decoding', 'async');
        changes.push('add-decoding');
      }
      if (!t.hasAttr(tag, fp)) {
        add(fp, 'low');
        changes.push('add-fetchpriority-low');
      }
    }
  } else {
    // neutral
    if (!isNextImage) {
      if (!noLazy && !t.hasAttr(tag, 'loading')) {
        add('loading', 'lazy');
        changes.push('add-lazy');
      }
      if (!t.hasAttr(tag, 'decoding')) {
        add('decoding', 'async');
        changes.push('add-decoding');
      }
    }
  }

  return { changes, flags, modified };
}

/** Build an edit that inserts an annotation comment on the line above a tag. */
function annotationEdit(source, tagStart, framework) {
  const lineStart = source.lastIndexOf('\n', tagStart - 1) + 1;
  const pre = source.slice(lineStart, tagStart);
  if (!/^\s*$/.test(pre)) return null; // tag is not at the start of its own line
  const indent = pre;
  // Idempotency: don't add a second annotation.
  const prevLineEnd = lineStart - 1;
  if (prevLineEnd > 0) {
    const prevLineStart = source.lastIndexOf('\n', prevLineEnd - 1) + 1;
    const prevLine = source.slice(prevLineStart, prevLineEnd);
    if (prevLine.includes('priority-hints-codemod')) return null;
  }
  const comment =
    framework === 'next' ? `{/* ${ANNOTATION} */}` : `<!-- ${ANNOTATION} -->`;
  return { start: lineStart, end: lineStart, repl: indent + comment + '\n' };
}

/** Build an edit that inserts a next/script strategy hint above a <Script>. */
function scriptAnnotationEdit(source, tagStart) {
  const lineStart = source.lastIndexOf('\n', tagStart - 1) + 1;
  const pre = source.slice(lineStart, tagStart);
  if (!/^\s*$/.test(pre)) return null;
  const prevLineEnd = lineStart - 1;
  if (prevLineEnd > 0) {
    const prevLineStart = source.lastIndexOf('\n', prevLineEnd - 1) + 1;
    const prevLine = source.slice(prevLineStart, prevLineEnd);
    if (prevLine.includes('next/script strategy')) return null;
  }
  const comment =
    '{/* choose a next/script strategy (beforeInteractive | afterInteractive | lazyOnload) — see network-priority.com */}';
  return { start: lineStart, end: lineStart, repl: pre + comment + '\n' };
}

/** Build a <link rel="preload"> line for a hero image. */
function buildPreload(tag, src) {
  let line = `<link rel="preload" as="image" href="${src}"`;
  const srcset = t.getAttrValue(tag, 'srcset');
  if (typeof srcset === 'string' && srcset && !srcset.includes('{')) {
    line += ` imagesrcset="${srcset}"`;
    const sizes = t.getAttrValue(tag, 'sizes');
    if (typeof sizes === 'string' && sizes && !sizes.includes('{')) line += ` imagesizes="${sizes}"`;
  }
  line += ` fetchpriority="high">`;
  return line;
}

/** Inject missing lines just before </head>. Returns { edit, added:[type,...] }. */
function injectHead(source, hero, framework) {
  const m = /<\/head>/i.exec(source);
  if (!m) return null;
  const closeIdx = m.index;
  const lineStart = source.lastIndexOf('\n', closeIdx - 1) + 1;
  const indent = (source.slice(lineStart, closeIdx).match(/^[ \t]*/) || [''])[0];

  const candidates = [];
  if (hero && hero.src) {
    candidates.push({ type: 'add-preload', line: buildPreload(hero.tag, hero.src) });
  }
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(source)) {
    candidates.push({ type: 'add-preconnect', line: '<link rel="preconnect" href="https://fonts.googleapis.com">' });
    candidates.push({
      type: 'add-preconnect',
      line: '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    });
  }

  // Idempotency: skip any line already present in the document.
  const toAdd = candidates.filter((c) => !source.includes(c.line));
  if (!toAdd.length) return null;

  const text = toAdd.map((c) => indent + c.line + '\n').join('');
  return { edit: { start: lineStart, end: lineStart, repl: text }, added: toAdd.map((c) => c.type) };
}

/** Apply a set of {start,end,repl} edits to `source` (non-overlapping). */
function applyEdits(source, edits) {
  const sorted = edits
    .filter(Boolean)
    .slice()
    .sort((a, b) => a.start - b.start || a.end - b.end);
  let out = '';
  let cur = 0;
  for (const e of sorted) {
    if (e.start < cur) continue; // drop overlapping edits defensively
    out += source.slice(cur, e.start) + e.repl;
    cur = e.end;
  }
  out += source.slice(cur);
  return out;
}

/**
 * Transform a source string.
 *
 * opts: { framework, maxHero=1, noLazy=false, force=false, annotate=true }
 * returns: { code, changes: [{type,line,tag,role}], flags: [{message,line}], changed }
 */
function transformSource(source, opts) {
  const framework = opts.framework;
  const maxHero = opts.maxHero == null ? 1 : opts.maxHero;
  const annotate = opts.annotate !== false;
  const noLazy = !!opts.noLazy;
  const force = !!opts.force;

  const changes = [];
  const flags = [];
  const edits = [];

  const names = TARGETS[framework] || ['img'];
  const nextImageOk = framework === 'next' && /from\s+['"]next\/image['"]/.test(source);
  const nextScriptOk = framework === 'next' && /from\s+['"]next\/script['"]/.test(source);
  const astroImageOk = framework === 'astro' && /from\s+['"]astro:assets['"]/.test(source);

  const tags = t.findTags(source, names);
  const imageTags = [];
  const scriptTags = [];
  for (const tag of tags) {
    const rn = tag.rawName;
    if (rn === 'Script') {
      if (nextScriptOk) scriptTags.push(tag);
      continue;
    }
    if (rn === 'Image') {
      if (framework === 'next' && !nextImageOk) continue;
      if (framework === 'astro' && !astroImageOk) continue;
      if (framework !== 'next' && framework !== 'astro') continue;
    }
    imageTags.push(tag);
  }

  let heroAssigned = 0;
  let hero = null; // { tag, src }

  for (const tag of imageTags) {
    const before = source.slice(0, tag.start);
    const cls = classish(tag);
    const strongHero = HERO_CLASS.test(cls) || insideBlock(before, HERO_SECTION_OPEN, HERO_SECTION_CLOSE);
    const strongBelow = BELOW_CLASS.test(cls) || insideBlock(before, BELOW_OPEN, BELOW_CLOSE);

    let role;
    if (strongBelow && !strongHero) {
      role = 'below';
    } else if (heroAssigned < maxHero && (strongHero || heroAssigned === 0)) {
      role = 'hero';
      heroAssigned++;
    } else {
      role = 'neutral';
    }

    const line = lineOf(source, tag.start);
    const res = applyHints(tag, role, framework, force, noLazy);
    for (const c of res.changes) changes.push({ type: c, line, tag: tag.rawName, role });
    for (const f of res.flags) flags.push({ message: f, line });

    if (res.modified) {
      edits.push({ start: tag.start, end: tag.end, repl: t.serializeTag(tag) });
      if (role === 'hero' && annotate) {
        const ann = annotationEdit(source, tag.start, framework);
        if (ann) edits.push(ann);
      }
    }

    if (role === 'hero' && !hero) {
      const srcAttr = t.findAttr(tag, 'src') || t.findAttr(tag, 'href');
      const staticSrc = srcAttr && (srcAttr.quote === '"' || srcAttr.quote === "'") ? srcAttr.value : null;
      hero = { tag, src: staticSrc };
    }
  }

  // next/script strategy hints.
  for (const st of scriptTags) {
    if (!t.hasAttr(st, 'strategy') && annotate) {
      const ann = scriptAnnotationEdit(source, st.start);
      if (ann) {
        edits.push(ann);
        changes.push({ type: 'next-script-annotate', line: lineOf(source, st.start), tag: 'Script', role: 'script' });
      }
    }
  }

  // <head> injection: preload the hero image + preconnect known font CDNs.
  // Skipped for Next.js, where next/image + metadata own the document head.
  if (framework !== 'next' && /<\/head>/i.test(source)) {
    const inj = injectHead(source, hero, framework);
    if (inj) {
      edits.push(inj.edit);
      for (const type of inj.added) changes.push({ type, line: lineOf(source, inj.edit.start), tag: 'head', role: 'head' });
    }
  }

  const code = applyEdits(source, edits);
  return { code, changes, flags, changed: code !== source };
}

module.exports = { transformSource, TARGETS, ANNOTATION };
