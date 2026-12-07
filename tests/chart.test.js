// Loading a chart, reading it, editing it, tracking changes and carrying baseline fixes into scenarios.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCSV, toDoc, toCSV, derive, move, remove, copy, add, newId, changes, flow } = require('./core');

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

test('a Miro export, with titles under Name, is read the right way round', () => {
  const doc = toDoc('PersonID,SupervisorID,Name,Job Title\n1,,CTO,Jess\n2,1,Mobile,(TEAM)\n3,2,Software Engineer,Alex\n4,2,Software Engineer,Kim\n');
  assert.equal(doc.nodes['3'].person, 'Alex');
  assert.equal(doc.nodes['3'].title, 'Software Engineer');
  assert.equal(doc.nodes['2'].type, 'team');
  assert.equal(doc.swapped, true);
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
  assert.equal(newId(doc, new Set(['8'])), '9');   // taken in another scenario
  remove(doc, '7');
  assert.equal(newId(doc), '8');                   // 7 was on the loaded chart, so it is not handed out again
});

// ---------- change tracking and scenarios ----------

test('each kind of change is counted once', () => {
  const doc = load();
  move(doc, '7', '1');
  doc.nodes['4'].loc = 'Brisbane';
  add(doc, '2', 'seat');
  remove(doc, '5');
  assert.deepEqual(changes(doc), { moved: 1, added: 1, edited: 1, removed: 1 });
});

test('a baseline fix reaches a scenario, unless the scenario changed that seat itself', () => {
  const base = load(), scenario = load();
  scenario.nodes['4'].loc = 'Sydney';                        // the scenario's own plan
  const was = JSON.parse(JSON.stringify(base.nodes));
  base.nodes['4'].loc = 'Melbourne';                         // fixes in the baseline
  base.nodes['6'].title = 'Senior Software Engineer';
  remove(base, '5');
  const added = add(base, '2', 'seat');
  flow(was, base, scenario);
  assert.equal(scenario.nodes['4'].loc, 'Sydney');
  assert.equal(scenario.nodes['6'].title, 'Senior Software Engineer');
  assert.equal(scenario.nodes['5'], undefined);
  assert.equal(scenario.nodes[added].sup, '2');
});
