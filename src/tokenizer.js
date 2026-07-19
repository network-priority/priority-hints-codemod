'use strict';

/**
 * Dependency-free, formatting-preserving tag tokenizer.
 *
 * It understands enough HTML/JSX/Vue tag syntax to locate specific tags
 * (`<img>`, `<Image>`, `<NuxtImg>`, ...) and read / rewrite their attributes
 * WITHOUT reflowing the surrounding source. Every byte we do not intentionally
 * change is preserved: quote style, whitespace, boolean attributes, JSX
 * expression braces, spreads, etc.
 *
 * A parsed tag looks like:
 *   {
 *     name,        // tag name as written, e.g. "img" | "Image" | "NuxtImg"
 *     rawName,     // same as name (kept for callers)
 *     attrs,       // array of attribute records (see below)
 *     trailing,    // whitespace between the last attribute and the closing ">"
 *     selfClose,   // true for "/>", false for ">"
 *     start, end,  // indices into the source string (end is exclusive)
 *   }
 *
 * Attribute record:
 *   {
 *     pre,       // leading whitespace (at least " ") before the attribute
 *     name,      // attribute name, or null for a JSX spread {...props}
 *     eq,        // literal text from the name to the value start ("=" +/- ws), "" if boolean/spread
 *     quote,     // '"' | "'" | '{' | ''   ('' = unquoted, '{' = JSX expression / spread)
 *     value,     // inner value text (without the surrounding quotes/braces)
 *     hasValue,  // false for boolean attributes (e.g. `priority`)
 *     spread,    // true for {...props}
 *   }
 */

/** Find the index of the matching "}" for the "{" at index i (JSX aware). */
function matchBrace(src, i) {
  let depth = 0;
  for (let k = i; k < src.length; k++) {
    const ch = src[k];
    if (ch === '"' || ch === "'" || ch === '`') {
      k = skipString(src, k);
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/** Return the index of the closing quote of a string literal starting at i. */
function skipString(src, i) {
  const q = src[i];
  for (let k = i + 1; k < src.length; k++) {
    if (src[k] === '\\') {
      k++;
      continue;
    }
    if (src[k] === q) return k;
  }
  return src.length - 1;
}

const WS = /\s/;

/**
 * Parse a single tag whose "<" is at `start`.
 * Returns a tag object, or null if the tag is malformed / unterminated.
 */
function parseTag(src, start) {
  if (src[start] !== '<') return null;
  let i = start + 1;
  const nameMatch = /^[A-Za-z][\w:-]*/.exec(src.slice(i, i + 128));
  if (!nameMatch) return null;
  const name = nameMatch[0];
  i += name.length;

  const attrs = [];
  while (i < src.length) {
    // Leading whitespace before the next attribute (or before the close).
    const wsStart = i;
    while (i < src.length && WS.test(src[i])) i++;
    const pre = src.slice(wsStart, i);
    if (i >= src.length) return null;

    const c = src[i];
    if (c === '>') {
      return { name, rawName: name, attrs, trailing: pre, selfClose: false, start, end: i + 1 };
    }
    if (c === '/' && src[i + 1] === '>') {
      return { name, rawName: name, attrs, trailing: pre, selfClose: true, start, end: i + 2 };
    }

    // JSX spread: {...props}
    if (c === '{') {
      const braceEnd = matchBrace(src, i);
      if (braceEnd < 0) return null;
      attrs.push({ pre, name: null, eq: '', quote: '{', value: src.slice(i + 1, braceEnd), hasValue: true, spread: true });
      i = braceEnd + 1;
      continue;
    }

    // Attribute name.
    const anMatch = /^[^\s=/>]+/.exec(src.slice(i));
    if (!anMatch) return null;
    const aname = anMatch[0];
    i += aname.length;

    // Optional "=" (with surrounding whitespace) + value.
    let j = i;
    while (j < src.length && WS.test(src[j])) j++;
    if (src[j] === '=') {
      const eqStart = i;
      j++;
      while (j < src.length && WS.test(src[j])) j++;
      const eq = src.slice(eqStart, j);
      const vc = src[j];
      if (vc === '"' || vc === "'") {
        let k = j + 1;
        while (k < src.length && src[k] !== vc) k++;
        if (k >= src.length) return null;
        attrs.push({ pre, name: aname, eq, quote: vc, value: src.slice(j + 1, k), hasValue: true, spread: false });
        i = k + 1;
      } else if (vc === '{') {
        const be = matchBrace(src, j);
        if (be < 0) return null;
        attrs.push({ pre, name: aname, eq, quote: '{', value: src.slice(j + 1, be), hasValue: true, spread: false });
        i = be + 1;
      } else {
        const uv = /^[^\s>]+/.exec(src.slice(j));
        const val = uv ? uv[0] : '';
        attrs.push({ pre, name: aname, eq, quote: '', value: val, hasValue: true, spread: false });
        i = j + val.length;
      }
    } else {
      // Boolean attribute (no value), e.g. `priority` or `disabled`.
      attrs.push({ pre, name: aname, eq: '', quote: '', value: null, hasValue: false, spread: false });
      // i stays after the name; the whitespace is read as the next attr's `pre`.
    }
  }
  return null;
}

/** Serialize an attribute record back to source text. */
function renderAttr(a) {
  if (a.spread) return a.pre + '{' + a.value + '}';
  let s = a.pre + a.name;
  if (a.hasValue) {
    s += a.eq;
    if (a.quote === '"') s += '"' + a.value + '"';
    else if (a.quote === "'") s += "'" + a.value + "'";
    else if (a.quote === '{') s += '{' + a.value + '}';
    else s += a.value;
  }
  return s;
}

/** Serialize a whole tag back to source text (round-trips byte-for-byte if untouched). */
function serializeTag(tag) {
  let s = '<' + tag.name;
  for (const a of tag.attrs) s += renderAttr(a);
  s += tag.trailing + (tag.selfClose ? '/>' : '>');
  return s;
}

/**
 * Find every opening tag whose name is in `names` (case-insensitive), in
 * document order. Skips HTML comments. Closing tags are ignored.
 */
function findTags(source, names) {
  const set = new Set(names.map((n) => n.toLowerCase()));
  const result = [];
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt < 0) break;
    if (source.startsWith('<!--', lt)) {
      const e = source.indexOf('-->', lt + 4);
      i = e < 0 ? source.length : e + 3;
      continue;
    }
    const nm = /^<\/?([A-Za-z][\w:-]*)/.exec(source.slice(lt, lt + 128));
    if (!nm) {
      i = lt + 1;
      continue;
    }
    if (source[lt + 1] === '/') {
      // Closing tag.
      i = lt + 2;
      continue;
    }
    if (set.has(nm[1].toLowerCase())) {
      const tag = parseTag(source, lt);
      if (tag) {
        result.push(tag);
        i = tag.end;
        continue;
      }
    }
    i = lt + 1;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Attribute helpers (all attribute-name lookups are case-insensitive).
// ---------------------------------------------------------------------------

function findAttr(tag, name) {
  const lower = name.toLowerCase();
  return tag.attrs.find((a) => a.name && a.name.toLowerCase() === lower) || null;
}

function hasAttr(tag, name) {
  return !!findAttr(tag, name);
}

/** Normalize a JSX/HTML attribute value to a plain string, or null if absent. */
function normalizeValue(a) {
  if (!a || !a.hasValue) return a && !a.hasValue ? null : null;
  if (a.quote === '{') {
    const inner = a.value.trim();
    const m = /^(['"`])([\s\S]*)\1$/.exec(inner);
    return m ? m[2] : inner;
  }
  return a.value;
}

function getAttrValue(tag, name) {
  const a = findAttr(tag, name);
  if (!a) return null;
  if (!a.hasValue) return true; // boolean attribute present
  return normalizeValue(a);
}

/** Append a new attribute `name="value"` (quote defaults to `"`). */
function addAttr(tag, name, value, quote = '"') {
  tag.attrs.push({ pre: ' ', name, eq: '=', quote, value, hasValue: true, spread: false });
}

/** Append a boolean attribute, e.g. `priority`. */
function addBooleanAttr(tag, name) {
  tag.attrs.push({ pre: ' ', name, eq: '', quote: '', value: null, hasValue: false, spread: false });
}

/** Remove an attribute (case-insensitive). Returns true if something was removed. */
function removeAttr(tag, name) {
  const before = tag.attrs.length;
  const lower = name.toLowerCase();
  tag.attrs = tag.attrs.filter((a) => !(a.name && a.name.toLowerCase() === lower));
  return tag.attrs.length !== before;
}

/** Overwrite an existing attribute's value, preserving its quote style. */
function setAttrValue(tag, name, value) {
  const a = findAttr(tag, name);
  if (!a) return false;
  a.hasValue = true;
  if (a.quote === '{') a.value = '"' + value + '"';
  else {
    if (!a.quote) a.quote = '"';
    a.value = value;
  }
  if (!a.eq) a.eq = '=';
  return true;
}

module.exports = {
  parseTag,
  serializeTag,
  renderAttr,
  findTags,
  findAttr,
  hasAttr,
  getAttrValue,
  addAttr,
  addBooleanAttr,
  removeAttr,
  setAttrValue,
  normalizeValue,
  matchBrace,
};
