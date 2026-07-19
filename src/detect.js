'use strict';

const path = require('path');

/**
 * Detect the framework for a file from its extension and, for ambiguous
 * JS/TS files, its content. Returns one of:
 *   'html' | 'next' | 'nuxt' | 'astro' | null
 *
 * `null` means "not a template we handle" (e.g. a plain `.js` utility file).
 * An explicit `override` (anything other than 'auto') always wins.
 */
function detectFramework(file, content, override) {
  if (override && override !== 'auto') return override;

  const ext = path.extname(file).toLowerCase();
  switch (ext) {
    case '.html':
    case '.htm':
      return 'html';
    case '.vue':
      return 'nuxt'; // Vue single-file components; covers Nuxt too.
    case '.astro':
      return 'astro';
    case '.jsx':
    case '.tsx':
      return 'next'; // React/JSX; Next.js is the supported flavor.
    case '.js':
    case '.ts':
    case '.mjs':
    case '.cjs': {
      // Only treat as Next/JSX if it actually looks like a component.
      if (
        /from\s+['"]next\/(?:image|script)['"]/.test(content) ||
        /from\s+['"]next['"]/.test(content) ||
        /<Image[\s/>]/.test(content) ||
        /<img[\s/>]/i.test(content)
      ) {
        return 'next';
      }
      return null;
    }
    default:
      return null;
  }
}

module.exports = { detectFramework };
