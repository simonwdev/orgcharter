// The date marker: how each seat stands on a day, and what changes when.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seatOn, dayTags, dayAfter, daysTo, dayChanges, dayRange, teamRuns, derive, toDoc, isoDay } = require('./core');

const person = (person, startISO = '', endISO = '', more) => ({ person, startISO, endISO, vacant: false, startTag: '', endTag: '', ...more });
const ada = person('Ada'), theo = person('Theo', '2027-01-11'), finn = person('Finn', '2022-05-02', '2027-03-12'), open = person('Vacant', '', '', { vacant: true });
const team = [ada, theo, finn, open];

test('a seat is filled from the start date to the end date, both included', () => {
  assert.deepEqual(['2027-01-10', '2027-01-11'].map(d => seatOn(theo, d)), ['soon', 'here']);
  assert.deepEqual(['2027-03-12', '2027-03-13'].map(d => seatOn(finn, d)), ['here', 'gone']);
  assert.deepEqual([seatOn(ada, '1999-01-01'), seatOn(open, '2027-01-01')], ['here', 'open']);
});

test('changes are listed by the first day they show, leaving out what has already happened', () => {
  assert.deepEqual(dayChanges(team, '2026-12-22'), [{ day: '2027-01-11', up: ['Theo'], down: [] }, { day: '2027-03-13', up: [], down: ['Finn'] }]);
  assert.deepEqual(dayChanges(team, '2027-01-11').map(c => c.day), ['2027-03-13']);
  // Two people on the same day are one change.
  assert.deepEqual(dayChanges([theo, person('Bram', '', '2027-01-10')], '2026-12-22'), [{ day: '2027-01-11', up: ['Theo'], down: ['Bram'] }]);
});

test('the marker reaches past the last change, between half a year and two years ahead', () => {
  const on = day => dayRange([{ day }], '2026-01-01');
  assert.equal(dayRange([], '2026-01-01'), 182);
  assert.equal(on('2026-02-01'), 182);
  assert.equal(on('2026-12-01'), 334 + 14);
  assert.equal(on('2040-01-01'), 730);
});

test('a team is a run of days for each number of people in it', () => {
  assert.deepEqual(teamRuns(team, '2026-12-22', 182), [
    { at: 0, n: 2, up: [], down: [] }, { at: 20, n: 3, up: ['Theo'], down: [] }, { at: 81, n: 2, up: [], down: ['Finn'] }]);
  assert.deepEqual(teamRuns([open], '2026-12-22', 182), [{ at: 0, n: 0, up: [], down: [] }]);
});

test('days are counted over month ends and clock changes', () => {
  assert.equal(dayAfter('2026-12-31', 1), '2027-01-01');
  assert.equal(dayAfter('2027-03-31', -31), '2027-02-28');
  assert.equal(daysTo('2026-03-01', '2026-11-01'), 245);
});

test('start and end tags follow the day shown, and today they are the ones the rest of the app has', () => {
  assert.match(dayTags(theo, '2026-12-22').start, /^Starts 11 Jan/);
  assert.match(dayTags(theo, '2027-01-20').start, /^Started 11 Jan/);
  assert.equal(dayTags(theo, '2027-06-01').start, '');
  assert.match(dayTags(finn, '2026-12-22').end, /^Ends 12 Mar/);
  assert.match(dayTags(finn, '2027-03-13').end, /^Ended 12 Mar/);
  const today = isoDay(new Date()), near = n => dayAfter(today, n);
  const rows = [['', ''], [near(-3), ''], [near(9), near(90)], ['2020-01-01', near(-4)]].map(([s, e], i) => `${i + 2},1,P${i},Engineer,,${s},${e}`);
  const { people } = derive(toDoc(['PersonID,SupervisorID,Name,Job Title,Notes,Start Date,End Date', '1,,Zoe,CTO,Leaving soon,,', ...rows].join('\n')));
  people.forEach(p => assert.deepEqual(dayTags(p, today), { start: p.startTag, end: p.endTag }, p.person));
});
