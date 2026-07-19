'use strict';

/**
 * A tiny, dependency-free unified-diff printer.
 * Uses an LCS line diff (fine for the small source files a codemod touches).
 */

function diffRows(a, b) {
  const A = a.split('\n');
  const B = b.split('\n');
  const n = A.length;
  const m = B.length;
  // dp[i][j] = length of LCS of A[i..] and B[j..]
  const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      rows.push({ t: ' ', v: A[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ t: '-', v: A[i] });
      i++;
    } else {
      rows.push({ t: '+', v: B[j] });
      j++;
    }
  }
  while (i < n) rows.push({ t: '-', v: A[i++] });
  while (j < m) rows.push({ t: '+', v: B[j++] });
  return rows;
}

const COLORS = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
};

/**
 * Produce a unified diff string for one file. Returns '' when identical.
 * `color` toggles ANSI coloring.
 */
function formatDiff(oldStr, newStr, file, color = true) {
  const rows = diffRows(oldStr, newStr);

  // Assign old/new line numbers.
  let oldNo = 0;
  let newNo = 0;
  const ann = rows.map((r) => {
    const out = { t: r.t, v: r.v };
    if (r.t === ' ') {
      out.o = ++oldNo;
      out.n = ++newNo;
    } else if (r.t === '-') {
      out.o = ++oldNo;
    } else {
      out.n = ++newNo;
    }
    return out;
  });

  const changedIdx = [];
  ann.forEach((r, idx) => {
    if (r.t !== ' ') changedIdx.push(idx);
  });
  if (!changedIdx.length) return '';

  const ctx = 3;
  const hunks = [];
  let cur = null;
  for (const idx of changedIdx) {
    const s = Math.max(0, idx - ctx);
    const e = Math.min(ann.length - 1, idx + ctx);
    if (cur && s <= cur.e + 1) cur.e = Math.max(cur.e, e);
    else {
      if (cur) hunks.push(cur);
      cur = { s, e };
    }
  }
  if (cur) hunks.push(cur);

  const c = (code, s) => (color ? COLORS[code] + s + COLORS.reset : s);
  const lines = [];
  lines.push(c('bold', `--- ${file}`));
  lines.push(c('bold', `+++ ${file}`));

  for (const h of hunks) {
    let oStart = 0;
    let nStart = 0;
    let oCount = 0;
    let nCount = 0;
    for (let k = h.s; k <= h.e; k++) {
      const r = ann[k];
      if (r.t !== '+') {
        if (!oStart) oStart = r.o;
        oCount++;
      }
      if (r.t !== '-') {
        if (!nStart) nStart = r.n;
        nCount++;
      }
    }
    lines.push(c('cyan', `@@ -${oStart || 0},${oCount} +${nStart || 0},${nCount} @@`));
    for (let k = h.s; k <= h.e; k++) {
      const r = ann[k];
      if (r.t === '-') lines.push(c('red', '-' + r.v));
      else if (r.t === '+') lines.push(c('green', '+' + r.v));
      else lines.push(' ' + r.v);
    }
  }
  return lines.join('\n');
}

module.exports = { formatDiff, diffRows };
