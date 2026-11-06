import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtHours } from '../utils/format.js';
import { escapeText } from '../utils/sanitize.js';

test('fmtHours formats null, hours, and days correctly', () => {
  assert.equal(fmtHours(null), '—');
  assert.equal(fmtHours(undefined), '—');
  assert.equal(fmtHours(6), '6h');
  assert.equal(fmtHours(18), '18h');
  assert.equal(fmtHours(48), '2d');
  assert.equal(fmtHours(72), '3d');
});

test('escapeText sanitizes XSS characters', () => {
  assert.equal(escapeText('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  assert.equal(escapeText("It's a test & check"), 'It&#39;s a test &amp; check');
  assert.equal(escapeText(null), '');
  assert.equal(escapeText(undefined), '');
});

test('profile data normalization helper', () => {
  const normalizeLanguages = (langs) => {
    const valid = new Set(['Python', 'JavaScript', 'TypeScript', 'Java', 'Go', 'Rust', 'C++', 'C']);
    return (langs || [])
      .map(l => l.trim())
      .filter(l => valid.has(l));
  };

  const raw = ['Python', 'UnknownLang', 'Go', '  Rust  '];
  const cleaned = normalizeLanguages(raw.map(s => s.trim()));
  assert.deepEqual(cleaned, ['Python', 'Go', 'Rust']);
});
