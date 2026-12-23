// Tests for the planner's small text rules, run against the code in index.html itself.
// Run with: node --test   (from the repo root; Node 18 or later)
const test = require('node:test');
const assert = require('node:assert/strict');
const { headName, toISO, toPct, streamCounts, derive, toDoc } = require('./core');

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

test('seats by stream and team, with leavers counted as filled', () => {
  const people = derive(toDoc(`PersonID,SupervisorID,Name,Job Title,Hiring,End Date
1,,Ada,CTO,,
2,1,Bram,Engineering Leader,,
3,2,(TEAM),Apps,,
4,3,Cleo,Software Engineer,,2099-01-31
5,3,Vacant,Software Engineer,Yes,
6,3,Vacant,Software Engineer,Yes,2099-01-31
7,1,Dov,Quality Leader,,
8,7,Esme,Quality Engineer,,
`)).people;
  const row = (name, seats, filled, vacant, leaving) => ({ name, seats, filled, vacant, leaving });
  assert.deepEqual(streamCounts(people), [
    { ...row('Engineering', 4, 2, 2, 1), teams: [row('Apps', 3, 1, 2, 1), row('Shared in stream', 1, 1, 0, 0)] },
    { ...row('Quality', 2, 2, 0, 0), teams: [] },
    { ...row('Executive', 1, 1, 0, 0), teams: [] },
  ]);
  assert.deepEqual(streamCounts([]), []);
});
