// Tests for the planner's small text rules, run against the code in index.html itself.
// Run with: node --test   (from the repo root; Node 18 or later)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Pulls top-level `const name=...` definitions out of index.html. A definition runs until the next line that starts
// in the first column, so continuation lines must stay indented.
const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function load(...names) {
  const code = names.map(name => {
    const start = src.indexOf('\nconst ' + name + '=');
    assert.ok(start >= 0, `index.html has no top-level const ${name}`);
    const end = src.slice(start + 1).search(/\n(?=\S)/);
    return src.slice(start + 1, start + 1 + end);
  }).join('\n');
  return new Function(code + `\nreturn {${names.join(',')}};`)();
}

const { headName, toISO, toPct } = load('noParens', 'headName', 'toISO', 'toPct');

test('stream name from a lead\'s title', () => {
  const cases = {
    'Engineering Leader [Prem]': 'Prem',
    'Engineering Leader': 'Engineering',
    'Quality Lead': 'Quality',
    'Head of Clinical Innovation': 'Clinical Innovation',
    'Director Product Design': 'Product Design',
    'Director, Product Design': 'Product Design',
    'Leader, UX Design': 'UX Design',
    'Assistant Director, Data & AI': 'Data & AI',
    '(Acting) Assistant Director, Architecture & Data': 'Architecture & Data',
    'CTO': 'CTO',
  };
  for (const [title, stream] of Object.entries(cases)) assert.equal(headName(title), stream, title);
});

test('dates in any accepted form read as the same day', () => {
  assert.equal(toISO('2026-10-13'), '2026-10-13');
  assert.equal(toISO('13/10/2026'), '2026-10-13');
  assert.equal(toISO('46308'), '2026-10-13');   // Excel's date number for 13 Oct 2026
  assert.equal(toISO('2026-1-5'), '2026-01-05');
  assert.equal(toISO(''), '');
  assert.equal(toISO('next week'), '');
});

test('allocation: 50, 50% and 0.5 are half; blank is full time', () => {
  assert.equal(toPct('50'), 50);
  assert.equal(toPct('50%'), 50);
  assert.equal(toPct(0.5), 50);
  assert.equal(toPct(''), 100);
  assert.equal(toPct(null), 100);
  assert.equal(toPct('150'), 100);
  assert.equal(toPct('-10'), 0);
});
