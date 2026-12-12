import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

import { ICONS } from '../../src/infrastructure/web/public/js/icons.js';

const PUBLIC = new URL('../../src/infrastructure/web/public/', import.meta.url);
const SOURCES = [...readdirSync(new URL('js/', PUBLIC)).filter((f) => f.endsWith('.js') && f !== 'icons.js').map((f) => `js/${f}`), 'index.html', 'login.html'];

describe('button icons', () => {
  it('every data-icon used in the UI exists in the icon set', () => {
    const used = new Set();
    for (const file of SOURCES) {
      const text = readFileSync(new URL(file, PUBLIC), 'utf8');
      for (const match of text.matchAll(/data-icon(?:=["']|["']?: ?['"]|\s*=\s*)([a-z-]+)|dataset\.icon = [^;]*/g)) {
        if (match[1]) used.add(match[1]);
      }
      for (const match of text.matchAll(/dataset\.icon = [^;]*'([a-z-]+)' : '([a-z-]+)'/g)) {
        used.add(match[1]);
        used.add(match[2]);
      }
    }
    assert.ok(used.size > 20, 'icons are in use');
    for (const name of used) assert.ok(name in ICONS, `unknown icon: ${name}`);
  });

  it('the icon set only contains path data', () => {
    for (const [name, path] of Object.entries(ICONS)) assert.match(path, /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,-]+$/, name);
  });
});
