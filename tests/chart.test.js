// Loading a chart, reading it, editing it, and tracking changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCSV, toDoc, toCSV, derive, move, remove, copy, add, newId, changes, editsOf, howLong } = require('./core');

// CTO > Engineering Leader [Apps] > Mobile team (Alex, an open seat, Kim who is leaving), plus Lee reporting straight
// to the lead. Rows are in chart order, so writing the chart back out gives the same text.
const CSV = [
  'PersonID,SupervisorID,Name,Job Title,Hiring,Location,Notes,Start Date,End Date',
  '1,,Jess,CTO,,Brisbane,,,',
  '2,1,Sam,Engineering Leader [Apps],,Brisbane,,,',
  '3,2,(TEAM),Mobile,,,,,',
  '4,3,Alex,Software Engineer,,Bundaberg,,,',
  '5,3,Vacant,Software Engineer,Yes,,,,',
  '6,3,Kim,Software Engineer,,Hamilton,,,2099-12-31',
  '7,2,Lee,Principal Engineer,,Brisbane,Relocating to Brisbane,,',
  '',
].join('\n');
const load = () => toDoc(CSV, 'test.csv');

// ---------- loading ----------

test('CSV: quoted values keep their commas and quotes', () => {
  const t = parseCSV('Name,Job Title\n"Smith, ""Jo""",Engineer\n');
  assert.deepEqual(t.head, ['Name', 'Job Title']);
  assert.equal(t.rows[0].Name, 'Smith, "Jo"');
});

test('a file without PersonID and SupervisorID is refused', () => {
  assert.throws(() => toDoc('Name,Job Title\nAlex,Engineer\n'), /Missing columns: PersonID, SupervisorID/);
});

test('names come from Name and titles from Job Title, whatever is in them', () => {
  const doc = toDoc('PersonID,SupervisorID,Job Title,Name\n1,,Lead,Sam\n2,1,Engineer,\n3,1,Vacant,Kim\n4,2,Tester,Sam\n5,4,Tester,Lee\n');
  assert.deepEqual(Object.values(doc.nodes).map(n => [n.type, n.person, n.title]), [['seat', 'Sam', 'Lead'], ['seat', '', 'Engineer'], ['seat', 'Kim', 'Vacant'], ['seat', 'Sam', 'Tester'], ['seat', 'Lee', 'Tester']]);
  assert.throws(() => toDoc('PersonID,SupervisorID,Name\n1,,Sam\n'), /Expected a Name column and a Job Title column/);
});

test('(TEAM) rows become teams and everyone else is a seat', () => {
  const doc = load();
  assert.equal(doc.nodes['3'].type, 'team');
  assert.equal(doc.nodes['4'].type, 'seat');
  assert.deepEqual(doc.nodes['3'].kids, ['4', '5', '6']);
});

test('a reporting loop is broken, and nobody is lost', () => {
  const doc = toDoc('PersonID,SupervisorID,Name,Job Title\n1,2,Ann,Lead\n2,1,Bob,Developer\n');
  assert.deepEqual(doc.roots, ['1']);
  assert.equal(doc.nodes['2'].sup, '1');
});

test('loading a chart and writing it back gives the same text', () => {
  assert.equal(toCSV(load()), CSV);
});

// ---------- reading the chart ----------

test('streams and teams come from the reporting line', () => {
  const { info } = derive(load());
  assert.equal(info['2'].stream, 'Apps');                 // the lead names the stream
  assert.equal(info['4'].stream, 'Apps');
  assert.equal(info['4'].team, 'Mobile');
  assert.equal(info['7'].team, 'Shared in stream');      // reports straight to the lead
  assert.equal(info['1'].stream, 'Executive');           // above every stream
  assert.equal(info['3'], undefined);                    // teams are not people
});

test('open seats, leavers and movers are flagged', () => {
  const { info } = derive(load());
  assert.equal(info['5'].vacant, true);
  assert.equal(info['4'].vacant, false);
  assert.equal(info['6'].leaving, true);
  assert.equal(info['6'].endTag, 'Ends 31 Dec 2099');
  assert.equal(info['7'].moving, true);
  assert.equal(info['4'].leaving || info['4'].moving, false);
});

// ---------- editing ----------

test('a manager cannot be moved under one of their own reports', () => {
  const doc = load();
  assert.equal(move(doc, '2', '4'), false);
  assert.equal(doc.nodes['2'].sup, '1');
});

test('moving someone changes who they report to', () => {
  const doc = load();
  assert.equal(move(doc, '7', '1'), true);
  assert.equal(doc.nodes['7'].sup, '1');
  assert.deepEqual(doc.nodes['1'].kids, ['2', '7']);
  assert.deepEqual(doc.nodes['2'].kids, ['3']);
});

test('removing a manager moves their reports up into the same spot', () => {
  const doc = load();
  remove(doc, '3');
  assert.deepEqual(doc.nodes['2'].kids, ['4', '5', '6', '7']);
  assert.equal(doc.nodes['4'].sup, '2');
});

test('copying a team gives new IDs and leaves the original alone', () => {
  const doc = load();
  const id = copy(doc, '3', '2');
  const kids = doc.nodes[id].kids;
  assert.equal(kids.length, 3);
  assert.ok(![id, ...kids].some(k => ['1', '2', '3', '4', '5', '6', '7'].includes(k)));
  assert.equal(doc.nodes[kids[0]].person, 'Alex');
  assert.deepEqual(doc.nodes['3'].kids, ['4', '5', '6']);
});

test('new IDs are never reused', () => {
  const doc = load();
  assert.equal(newId(doc), '8');
  remove(doc, '7');
  assert.equal(newId(doc), '8');                   // 7 was on the loaded chart, so it is not handed out again
});

// ---------- change tracking ----------

test('each kind of change is counted once', () => {
  const doc = load();
  move(doc, '7', '1');
  doc.nodes['4'].loc = 'Brisbane';
  add(doc, '2', 'seat');
  remove(doc, '5');
  assert.deepEqual(changes(doc), { moved: 1, added: 1, edited: 1, removed: 1 });
});

test('what changed on one seat is listed with what it was', () => {
  const doc = load();
  assert.deepEqual(editsOf(doc, '4'), []);
  Object.assign(doc.nodes['4'], { loc: 'Brisbane', notes: 'Back in May' });
  assert.deepEqual(editsOf(doc, '4'), [{ k: 'loc', was: 'Bundaberg' }, { k: 'notes', was: '' }]);
  assert.equal(editsOf(doc, add(doc, '2', 'seat')), null, 'a new seat');
});

test('the time between two dates, in words', () => {
  for (const [a, b, words] of [['2026-12-22', '2026-12-22', '0 days'], ['2026-12-21', '2026-12-22', '1 day'], ['2027-01-11', '2026-12-22', '20 days'], ['2026-01-31', '2026-02-28', '28 days'],
    ['2026-11-22', '2026-12-22', '1 month'], ['2021-03-01', '2026-12-22', '5 years 9 months'], ['2024-02-29', '2025-02-28', '11 months'], ['2025-12-22', '2026-12-22', '1 year']]) assert.equal(howLong(a, b), words, `${a} to ${b}`);
});
