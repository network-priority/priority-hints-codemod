'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const t = require('../src/tokenizer');

test('round-trips a tag byte-for-byte when untouched', () => {
  const cases = [
    '<img src="a.png" alt="x">',
    "<img src='a.png' alt='x' />",
    '<img\n  src="a.png"\n  alt="x"\n/>',
    '<Image src={hero} alt="x" width={100} priority />',
    '<img src="a.png" {...rest} data-flag />',
    '<NuxtImg src="/a.jpg" loading="lazy"/>',
  ];
  for (const src of cases) {
    const tag = t.parseTag(src, 0);
    assert.ok(tag, `parsed: ${src}`);
    assert.strictEqual(t.serializeTag(tag), src);
  }
});

test('reads attribute values case-insensitively and normalizes JSX strings', () => {
  const tag = t.parseTag('<img SRC="a.png" fetchPriority={"high"} loading="lazy">', 0);
  assert.strictEqual(t.getAttrValue(tag, 'src'), 'a.png');
  assert.strictEqual(t.getAttrValue(tag, 'fetchpriority'), 'high');
  assert.strictEqual(t.getAttrValue(tag, 'loading'), 'lazy');
  assert.strictEqual(t.getAttrValue(tag, 'missing'), null);
});

test('preserves quote style and boolean attributes', () => {
  const tag = t.parseTag('<img src="a.png">', 0);
  t.addAttr(tag, 'decoding', 'async', '"');
  t.addBooleanAttr(tag, 'ismap');
  assert.strictEqual(t.serializeTag(tag), '<img src="a.png" decoding="async" ismap>');
});

test('removeAttr and setAttrValue work', () => {
  const tag = t.parseTag('<img src="a.png" loading="lazy" fetchpriority="low">', 0);
  assert.ok(t.removeAttr(tag, 'loading'));
  t.setAttrValue(tag, 'fetchpriority', 'high');
  assert.strictEqual(t.serializeTag(tag), '<img src="a.png" fetchpriority="high">');
});

test('findTags finds only requested tags, skips comments and closing tags', () => {
  const src = '<div><!-- <img skip> --><img src="a"><Image src={x} /></div>';
  const imgs = t.findTags(src, ['img']);
  assert.strictEqual(imgs.length, 1);
  assert.strictEqual(imgs[0].rawName, 'img');
  const both = t.findTags(src, ['img', 'Image']);
  assert.strictEqual(both.length, 2);
});

test('handles JSX expressions with nested braces and strings in attributes', () => {
  const src = '<Image src={cond ? {a:1} : `x>${y}`} alt="x" />';
  const tag = t.parseTag(src, 0);
  assert.ok(tag);
  assert.strictEqual(t.serializeTag(tag), src);
});
