// Updating the chart from an HR extract: reading it, finding each person, what is offered, and what applying it does.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCSV, toDoc, toCSV, readHR, isHRHead, matchHR, hrChanges, hrNew, hrPlaces, seatDirs, scopeOf, applyHR, pruneHR, copy, changes, move, byDir, mgrCheck, hrLines, ehUrl, onProbation, threeMonths, derive, isoDay, upgradeDoc, SIG_KEYS, HR_FIELDS } = require('./core');

const TODAY = '2026-12-22';
const HEAD = 'First name,Last name,Member ID,Employment start date,Termination date,Job title,Groups,Location,Tenure,Probation end date';
const hr = (...rows) => readHR(parseCSV([HEAD, ...rows].join('\n')));
const CHART = [
  'PersonID,SupervisorID,Name,Job Title,Hiring,Location,Notes,Start Date,End Date,Tags,HR ID,HR Title',
  '1,,Jo,CTO,,Brisbane,,,,,,',
  '2,1,Alex Reed,Software Engineer,,Brisbane,,,,,100,Software Developer',
  '3,1,Matt Stone,Software Engineer,,Brisbane,,,,,,',
  '4,1,Vacant,Quality Engineer,Yes,Brisbane,,,,,,',
  '5,1,Priya Nair,Software Engineer,,Brisbane,Relocating to Brisbane,,2026-12-31,,300,Software Developer',
  '',
].join('\n');
const chart = () => toDoc(CHART, 'test.csv');
const DEV = 'Work Model | In-Office Anchor | DIRECTORATE - Product | Visa note';
const ALEX = `Alex,Reed,100,01/02/2020,N/A,Software Developer,${DEV},QLD - Brisbane,,`;
const how = (doc, people) => Object.fromEntries(matchHR(doc, people, TODAY).map(m => [m.id, m.how + ':' + m.hr]));

// ---------- reading the file ----------

test('an HR extract is recognised by its columns', () => {
  assert.equal(isHRHead(HEAD.split(',')), true);
  assert.equal(isHRHead(['PersonID', 'SupervisorID', 'Name', 'Job Title']), false);
});

test('dates, locations and directorates are tidied, and nothing else is kept from Groups', () => {
  const { people, warn } = hr(ALEX, 'Kim,Lo,101,3/12/2026,31/12/2026,,DIRECTORATE- Design,NSW - Other,,', 'Al,Oh,102,01/01/2020,N/A,X,,NZ- Christchurch,,');
  assert.deepEqual(people[0], { id: '100', name: 'Alex Reed', title: 'Software Developer', loc: 'Brisbane', start: '2020-02-01', end: '', hrDir: 'Product', hrStream: '', hrProg: '', hrProb: '' });
  assert.deepEqual([people[1].start, people[1].end, people[1].loc, people[1].hrDir], ['2026-12-03', '2026-12-31', 'NSW', 'Design']);
  assert.equal(people[2].loc, 'Christchurch');
  assert.deepEqual(warn, []);
});

test('a file with one row per past job, or without a needed column, is refused', () => {
  assert.throws(() => hr(ALEX, ALEX), /1 HR ID is in the file more than once/);
  assert.throws(() => readHR(parseCSV('First name,Last name,Member ID\nA,B,1\n')), /Missing columns: Employment start date, Termination date, Job title, Location/);
});

test('a date that cannot be read is reported, not guessed', () => {
  const { people, warn } = hr('Alex,Reed,100,12/22/2026,soon,X,,QLD - Brisbane,,');
  assert.deepEqual([people[0].start, people[0].end], ['', '']);
  assert.match(warn[0], /12\/22\/2026.*soon/);
});

// ---------- finding people ----------

test('people are found by HR ID, then by exact name, then suggested', () => {
  const { people } = hr('Alexandra,Reed-Jones,100,01/02/2020,N/A,Software Developer,,QLD - Brisbane,,',   // renamed in HR, same ID
    'Matthew,Stone,200,01/02/2020,N/A,Developer,,QLD - Brisbane,,', 'Joanne,White,1,01/02/2010,N/A,Chief Technology Officer,,QLD - Brisbane,,',
    'Joseph,Black,2,01/02/2010,N/A,Accountant,,QLD - Brisbane,,', 'Priya,Nair,300,01/02/2020,N/A,Software Developer,,QLD - Brisbane,,');
  assert.deepEqual(how(chart(), people), { 1: 'none:', 2: 'linked:100', 3: 'guess:200', 5: 'linked:300' });   // "Jo" is too short to go on
  const doc = chart(); doc.nodes['1'].person = 'Joan'; doc.nodes['3'].person = 'matthew  stone';
  assert.equal(how(doc, people)['1'], 'guess:1');            // CTO points at the Chief Technology Officer
  assert.equal(how(doc, people)['3'], 'name:200');
});

test('two people with one surname are not suggested the same record', () => {
  const doc = toDoc('PersonID,SupervisorID,Name,Job Title,Hiring\n1,,Xander Hall,Engineer,\n2,1,Fred Hall,Engineer,\n', 't');
  const { people } = hr('Frederick,Hall,20,01/01/2020,N/A,Developer,,QLD - Brisbane,,', 'Alexander,Hall,10,01/01/2020,N/A,Developer,,QLD - Brisbane,,');
  assert.deepEqual(how(doc, people), { 1: 'guess:10', 2: 'guess:20' });
});

test('a new HR ID after a transfer is offered, and replaces dates that came from the old one', () => {
  const doc = chart(); Object.assign(doc.nodes['2'], { start: '2020-02-01', end: '2026-12-11' });
  const { people } = hr('Alex,Reed,100,01/02/2020,11/12/2026,Software Developer,,NZ - Hamilton,,', 'Alex,Reed,900,14/12/2026,N/A,Software Developer,,QLD - Brisbane,,');
  const m = matchHR(doc, people, TODAY).find(x => x.id === '2');
  assert.deepEqual([m.how, m.hr, m.was], ['moved', '900', '100']);
  assert.deepEqual(hrChanges(doc.nodes['2'], people[1], people[0]).map(c => [c.f, c.to, c.on]), [['start', '2026-12-14', true], ['end', '', true]]);
});

// ---------- what is offered ----------

test('blanks are filled and end dates followed; differences that may be plans are only offered', () => {
  const n = chart().nodes['5'], r = { id: '300', title: 'Software Developer', loc: 'Hamilton', start: '2015-04-01', end: '' };
  assert.deepEqual(hrChanges(n, r).map(c => [c.f, c.on]), [['start', true], ['loc', false]]);   // the planned end date is kept
  assert.deepEqual(hrChanges(n, { ...r, end: '2026-11-27' }).map(c => [c.f, c.on]), [['start', true], ['end', true], ['loc', false]]);
  assert.deepEqual(hrChanges({ ...n, start: '2026-10-19' }, r).map(c => [c.f, c.on]), [['start', false], ['loc', false]]);
});

test('an HR job title is only news when HR changes it, and a blank one never is', () => {
  const n = chart().nodes['2'], r = { id: '100', title: 'Software Developer', loc: 'Brisbane', start: '', end: '' };
  assert.deepEqual(hrChanges(n, r), []);
  assert.deepEqual(hrChanges(n, { ...r, title: '' }), []);
  assert.deepEqual(hrChanges(n, { ...r, title: 'Principal Software Developer' }).map(c => c.f), ['hrTitle']);
});

test('newcomers are offered from directorates that are mostly on the chart', () => {
  const p = (id, dir, end = '') => ({ id, name: id, end, hrDir: dir });
  const people = [p('a', 'Product'), p('b', 'Product'), p('c', 'Product'), p('left', 'Product', '2026-01-01'), p('s1', 'Support'), p('s3', 'Support'), p('s2', 'Support'), p('none', ''), p('x', 'Admin')];
  const { list, rest } = hrNew(people, new Set(['a', 'b', 's1']), TODAY);
  assert.deepEqual(list.map(r => r.id), ['c']);
  assert.deepEqual(rest.map(r => r.id), ['x', 's2', 's3', 'none'], 'everyone else, by directorate, those with none last');
});

// ---------- applying ----------

test('applying links people and leaves reporting lines, titles and names alone', () => {
  const doc = chart(), sups = () => Object.values(doc.nodes).map(n => [n.id, n.sup, n.title, n.person]), before = sups();
  const r = { id: '200', name: 'Matthew Stone', title: 'Software Developer', loc: 'Brisbane', start: '2020-02-01', end: '' };
  applyHR(doc, { links: [{ id: '3', r, ch: hrChanges(doc.nodes['3'], r).filter(c => c.on) }] });
  assert.deepEqual([doc.nodes['3'].hr, doc.nodes['3'].hrTitle, doc.nodes['3'].start], ['200', 'Software Developer', '2020-02-01']);
  assert.deepEqual(sups(), before);
  assert.equal(changes(doc).edited, 1);
});

test('a newcomer fills an open seat or gets a new one; a leaver\'s seat can be opened up', () => {
  const doc = chart(), kim = { id: '400', name: 'Kim Lo', title: 'Tester', loc: 'Bundaberg', start: '2027-01-04', end: '' };
  applyHR(doc, { add: [{ r: kim, to: '4' }, { r: { ...kim, id: '401', name: 'Al Oh', title: '' }, to: 'new' }], left: { 2: 'vacant', 5: 'remove' } });
  const s = doc.nodes['4'];
  assert.deepEqual([s.person, s.title, s.hiring, s.hr, s.loc], ['Kim Lo', 'Quality Engineer', '', '400', 'Bundaberg']);
  const al = Object.values(doc.nodes).find(n => n.person === 'Al Oh');
  assert.deepEqual([al.title, doc.nodes[al.sup].title, doc.nodes[al.sup].type], ['TBC', 'New from HR', 'team']);
  assert.deepEqual([doc.nodes['2'].person, doc.nodes['2'].hiring, doc.nodes['2'].hr, doc.nodes['2'].notes], ['Vacant', 'Yes', '', 'Backfill for Alex Reed']);
  assert.equal(doc.nodes['5'], undefined);
});

test('HR details are saved with the chart', () => {
  assert.equal(toCSV(chart()), CHART);
});

test('an HR ID stays with a copy of the person, and goes when the seat is vacant', () => {
  const doc = chart(), id = copy(doc, '2', '1');
  assert.equal(doc.nodes[id].hr, '100');
  doc.nodes['2'].person = 'Vacant'; pruneHR(doc);
  assert.deepEqual([doc.nodes['2'].hr, doc.nodes['2'].hrTitle, doc.nodes[id].hr], ['', '', '100']);
});

// ---------- directorate, stream and program ----------

const GROUPS = 'Approved - Flexible Work Arrangement (FWA) | DIRECTORATE - Product | Program - Omni | Program - Premier | Resident VISA Approval (New Zealand) | STREAM - Apps  | Work Model | In-Office Anchor | ZZ - STREAM - Old Apps | ZZ- DIRECTORATE - Old';
const alex = groups => hr(`Alex,Reed,100,01/02/2020,N/A,Software Developer,${groups},QLD - Brisbane,,`).people[0];

test('directorate, stream and program are read; private and retired groups are not', () => {
  const r = alex(GROUPS);
  assert.deepEqual([r.hrDir, r.hrStream, r.hrProg], ['Product', 'Apps', 'Omni; Premier']);
  assert.doesNotMatch(JSON.stringify(r), /VISA|Flexible|Anchor|Old/i);
});

test('they are filled in on the first update, saved in the workbook and read back', () => {
  const doc = chart(), r = alex(GROUPS);
  assert.deepEqual(hrChanges(doc.nodes['2'], r).map(c => c.f), ['start']);   // blanks are not listed as changes
  applyHR(doc, { links: [{ id: '2', r, ch: [] }] });
  const back = toDoc(toCSV(doc), 'test.csv').nodes['2'];
  assert.deepEqual([back.hrDir, back.hrStream, back.hrProg], ['Product', 'Apps', 'Omni; Premier']);
});

test('a later change in HR is offered, including a group that was taken away', () => {
  const doc = chart(), n = doc.nodes['2'];
  applyHR(doc, { links: [{ id: '2', r: alex(GROUPS), ch: [] }] });
  const ch = hrChanges(n, alex('DIRECTORATE - Design | STREAM - Apps')).filter(c => c.f !== 'start');
  assert.deepEqual(ch.map(c => [c.f, c.from, c.to]), [['hrDir', 'Product', 'Design'], ['hrProg', 'Omni; Premier', '']]);
});

test('an extract without the Groups column does not clear them', () => {
  const doc = chart();
  applyHR(doc, { links: [{ id: '2', r: alex(GROUPS), ch: [] }] });
  const { people } = readHR(parseCSV('First name,Last name,Member ID,Employment start date,Termination date,Job title,Location\nAlex,Reed,100,01/02/2020,N/A,Software Developer,QLD - Brisbane\n'));
  assert.deepEqual(hrChanges(doc.nodes['2'], people[0]).map(c => c.f), ['start']);
});

test('they go with the person when a seat becomes vacant', () => {
  const doc = chart();
  applyHR(doc, { links: [{ id: '2', r: alex(GROUPS), ch: [] }] });
  applyHR(doc, { left: { 2: 'vacant' } });
  assert.deepEqual([doc.nodes['2'].hr, doc.nodes['2'].hrDir, doc.nodes['2'].hrStream, doc.nodes['2'].hrProg], ['', '', '', '']);
});

test('people are grouped by directorate and stream, each listed once, biggest first', () => {
  const p = (id, hrDir, hrStream) => ({ id, hrDir, hrStream });
  const groups = byDir([p('1', ['Design', 'Product'], ['UX', 'Apps']), p('2', [], []), p('3', ['Design'], ['UX']),
    p('4', ['Product'], ['Apps', 'Web']), p('5', ['Product'], ['Web']), p('6', ['Product'], ['Apps']), p('7', ['Product'], ['Apps'])]);
  assert.deepEqual(groups.map(g => [g.d, g.n, ...g.streams.map(x => x.s + ' ' + x.ps.map(q => q.id))]), [
    ['Product', 4, 'Apps 6,7', 'Web 5', 'Several streams 4'],
    ['Design', 1, 'UX 3'],
    ['Not known', 1, 'Not known 2'],
    ['Several directorates', 1, 'Several streams 1'],
  ]);
});

// ---------- showing only some directorates ----------

test('seats count with the nearest person above when HR has no directorate for them', () => {
  // Jo (Tech) > Alex (Product) > open seat, team > Matt; Jo > open seat; Priya, at the top, has none.
  const doc = toDoc('PersonID,SupervisorID,Name,Job Title,Hiring,HR ID,HR Directorate\n1,,Jo,CTO,,1,Tech\n2,1,Alex,Lead,,2,Product; Design\n3,2,Vacant,Engineer,Yes,,\n4,2,(TEAM),Core,,,\n5,4,Matt,Engineer,,,\n6,1,Vacant,Lead,Yes,,\n7,,Priya,Adviser,,7,\n8,1,(TEAM),Empty,,,\n', 't.csv');
  const dirs = seatDirs(doc);
  assert.deepEqual(dirs, { 1: ['Tech'], 2: ['Product', 'Design'], 3: ['Product', 'Design'], 4: ['Product', 'Design'], 5: ['Product', 'Design'], 6: ['Tech'], 7: ['No directorate'], 8: ['Tech'] });
  const scope = (...d) => { const s = scopeOf(doc, dirs, new Set(d)); return [[...s.in].sort().join(''), [...s.shown].sort().join('')]; };
  assert.deepEqual(scope('Design'), ['235', '12345'], 'with the people above them');
  assert.deepEqual(scope('Tech'), ['16', '168'], 'and an empty team, but not one whose people are elsewhere');
  assert.deepEqual(scope('Tech', 'Product'), ['12356', '1234568']);
  assert.deepEqual(scope('No directorate'), ['7', '7']);
});

// ---------- managers ----------

const MHEAD = 'First name,Last name,Member ID,Employment start date,Termination date,Job title,Location,Primary manager';
const mhr = (...rows) => readHR(parseCSV([MHEAD, ...rows].join('\n')));
const person = (first, last, id, mgr, end = 'N/A') => `${first},${last},${id},01/02/2020,${end},Engineer,QLD - Brisbane,${mgr}`;
// Ann > (team) > Bo, Cy; Ann > Dee > Ed; Ann > open seat > Flo. In HR Bo, Ed and Flo report to Ann, and Cy to Dee.
const ORG = 'PersonID,SupervisorID,Name,Job Title,Hiring,HR ID\n1,,Ann,CTO,,10\n2,1,(TEAM),Core,,\n3,2,Bo Li,Engineer,,11\n4,2,Cy Wu,Engineer,,12\n' +
  '5,1,Dee Fox,Lead,,13\n6,5,Ed Ray,Engineer,,14\n7,1,Vacant,Lead,Yes,\n8,7,Flo Kay,Engineer,,15\n';
const STAFF = [person('Annabel', 'Moss', 10, 'Zed Out'), person('Bo', 'Li', 11, 'Annabel Moss'), person('Cy', 'Wu', 12, 'Dee Fox'), person('Dee', 'Fox', 13, 'Annabel Moss'),
  person('Ed', 'Ray', 14, 'Annabel Moss'), person('Flo', 'Kay', 15, 'Annabel  Moss'), person('Zed', 'Out', 16, '')];
const withManagers = (staff = STAFF) => {
  const doc = toDoc(ORG, 'test.csv'), { people } = mhr(...staff), by = Object.fromEntries(people.map(r => [r.id, r]));
  applyHR(doc, { links: matchHR(doc, people, TODAY).map(m => ({ id: m.id, r: by[m.hr], ch: [] })) });
  return doc;
};
const kinds = doc => Object.fromEntries(Object.entries(mgrCheck(doc)).map(([id, m]) => [id, m.kind]));

test('managers are matched to their HR record by name, preferring someone who still works here', () => {
  const { people, warn } = mhr(person('Al', 'Oh', 1, 'Kim Lo'), person('Kim', 'Lo', 2, '', '01/02/2021'), person('Kim', 'Lo', 3, ''));
  assert.deepEqual([people[0].hrMgr, people[0].hrMgrId], ['Kim Lo', '3']);
  assert.deepEqual(warn, []);
});

test('a manager name that fits two people, or nobody, is reported and not checked', () => {
  const { people, warn } = mhr(person('Al', 'Oh', 1, 'Kim Lo'), person('Bo', 'Li', 2, 'No One'), person('Kim', 'Lo', 3, ''), person('Kim', 'Lo', 4, ''));
  assert.deepEqual(people.slice(0, 2).map(r => r.hrMgrId), ['', '']);
  assert.match(warn.join(), /not checked: Kim Lo, No One/);
});

test('the manager on the chart is compared with the one in HR, looking past teams', () => {
  const doc = withManagers();
  assert.deepEqual(kinds(doc), { 1: 'same', 3: 'same', 4: 'other', 5: 'same', 6: 'higher', 8: 'vacant' });
  assert.deepEqual(Object.values(mgrCheck(doc)).filter(m => m.differs).length, 3);
});

test('moving someone on the chart updates the check, and never the other way round', () => {
  const doc = withManagers();
  move(doc, '4', '5'); move(doc, '3', '5');
  assert.deepEqual([kinds(doc)[4], kinds(doc)[3]], ['same', 'higher']);
  const sup = Object.values(doc.nodes).map(n => n.sup);
  applyHR(doc, { links: [{ id: '3', r: mhr(...STAFF).people[1], ch: [{ f: 'hrMgr', to: 'Annabel Moss' }] }] });
  assert.deepEqual(Object.values(doc.nodes).map(n => n.sup), sup);
});

test('reporting lines follow HR, not the chart, and keep a manager who is not on it', () => {
  const doc = withManagers();
  assert.deepEqual(hrLines(doc), { tops: [{ id: '', name: 'Zed Out', known: true, kids: ['1'], n: 6 }], kids: { 1: ['3', '5', '6', '8'], 5: ['4'] }, none: [], open: ['7'] });
  move(doc, '4', '3');
  assert.deepEqual(hrLines(doc).kids, { 1: ['3', '5', '6', '8'], 5: ['4'] });
});

test('reporting lines can be cut down to some directorates and the managers above them', () => {
  const doc = withManagers(); doc.nodes['4'].hrDir = 'Sales'; ['1', '3', '5', '6', '8'].forEach(id => { doc.nodes[id].hrDir = 'Tech'; });
  const { line } = scopeOf(doc, seatDirs(doc), new Set(['Sales']));   // Cy Wu, under Dee Fox in HR
  assert.deepEqual([...line].sort(), ['1', '4', '5']);
  const L = hrLines(doc, line);
  assert.deepEqual([L.tops, L.kids, L.none], [[{ id: '', name: 'Zed Out', known: true, kids: ['1'], n: 3 }], { 1: ['5'], 5: ['4'] }, []]);
});

test('one person and everyone under them, with nobody above', () => {
  const doc = withManagers(), dirs = seatDirs(doc), none = new Set(), ids = s => [...s].sort().join('');
  const dee = scopeOf(doc, dirs, none, '5');   // Dee Fox > Ed Ray, who reports to Ann in HR
  assert.deepEqual([ids(dee.in), ids(dee.shown), ids(dee.line)], ['56', '56', '156'], 'and in HR, a manager outside them, but no further');
  assert.deepEqual(hrLines(doc, dee.line).tops, [{ id: '', name: 'Zed Out', known: true, kids: ['1'], n: 3 }], 'someone who is not on the chart is still named');
  const core = scopeOf(doc, dirs, none, '2');
  assert.deepEqual([ids(core.in), ids(core.shown)], ['34', '234'], 'a team can be picked too');
  doc.nodes['6'].hrMgrId = '13';
  assert.deepEqual(hrLines(doc, scopeOf(doc, dirs, none, '5').line).tops, [{ id: '5', kids: ['6'], n: 1 }], 'whoever Dee Fox reports to is left out');
  doc.nodes['4'].hrDir = 'Sales'; doc.nodes['6'].hrDir = 'Sales';
  const both = scopeOf(doc, seatDirs(doc), new Set(['Sales']), '2');
  assert.deepEqual([ids(both.in), ids(both.shown)], ['4', '24'], 'with a directorate, both have to fit');
  assert.equal(scopeOf(doc, seatDirs(doc), new Set(['Sales']), '3').in.size, 0);
});

test('people without a manager in HR are listed apart, unless they manage someone', () => {
  const doc = withManagers(); doc.nodes['1'].hrMgr = doc.nodes['1'].hrMgrId = '';
  ['3', '8'].forEach(id => { doc.nodes[id].hrMgr = doc.nodes[id].hrMgrId = ''; });
  Object.assign(doc.nodes['6'], { hrMgr: 'No One', hrMgrId: '' });
  const { tops, none } = hrLines(doc);
  assert.deepEqual(tops, [{ id: '1', kids: ['5'], n: 2 }, { id: '', name: 'No One', known: false, kids: ['6'], n: 1 }]);
  assert.deepEqual(none, ['3', '8']);
  const before = hrLines(chart());
  assert.deepEqual([before.tops, before.none, before.open], [[], ['1', '2', '3', '5'], ['4']]);
});

test('people who manage each other, or themselves, in HR are still each drawn once', () => {
  const doc = withManagers();
  Object.assign(doc.nodes['1'], { hrMgr: 'Dee Fox', hrMgrId: '13' }); Object.assign(doc.nodes['8'], { hrMgr: 'Flo Kay', hrMgrId: '15' });
  const { tops, kids, none } = hrLines(doc);
  assert.deepEqual(tops, [{ id: '1', kids: ['3', '5', '6'], n: 4 }]);
  assert.deepEqual([kids, none], [{ 1: ['3', '5', '6'], 5: ['4'] }, ['8']]);
});

test('a new manager in HR is offered as a change, and their ID goes with it', () => {
  const doc = withManagers(), r = mhr(...STAFF.map((x, i) => i === 1 ? person('Bo', 'Li', 11, 'Dee Fox') : x)).people[1];
  const ch = hrChanges(doc.nodes['3'], r).filter(c => c.f === 'hrMgr');
  assert.deepEqual(ch.map(c => [c.from, c.to]), [['Annabel Moss', 'Dee Fox']]);
  applyHR(doc, { links: [{ id: '3', r, ch }] });
  assert.equal(doc.nodes['3'].hrMgrId, '13');
  const back = toDoc(toCSV(doc), 'test.csv').nodes['3'];
  assert.deepEqual([back.hrMgr, back.hrMgrId], ['Dee Fox', '13']);
});

test('a change that is not accepted leaves both the name and the ID alone', () => {
  const doc = withManagers(), r = mhr(...STAFF.map((x, i) => i === 1 ? person('Bo', 'Li', 11, 'Dee Fox') : x)).people[1];
  applyHR(doc, { links: [{ id: '3', r, ch: [] }] });
  assert.deepEqual([doc.nodes['3'].hrMgr, doc.nodes['3'].hrMgrId], ['Annabel Moss', '10']);
});

test('an extract without managers leaves them alone, and nobody is flagged before the first update', () => {
  assert.deepEqual(mgrCheck(chart()), {});
  const doc = withManagers(), r = readHR(parseCSV(MHEAD.replace(',Primary manager', '') + '\nBo,Li,11,01/02/2020,N/A,Engineer,QLD - Brisbane\n')).people[0];
  assert.deepEqual(hrChanges(doc.nodes['3'], r).map(c => c.f).includes('hrMgr'), false);
});

test('a newcomer can be added under their manager', () => {
  const doc = withManagers(), { people } = mhr(...STAFF, person('Gus', 'Orr', 17, 'Dee Fox'));
  applyHR(doc, { add: [{ r: people.at(-1), to: 'under:5' }] });
  const id = doc.nodes['5'].kids.at(-1);
  assert.deepEqual([doc.nodes[id].person, doc.nodes[id].hr, kinds(doc)[id]], ['Gus Orr', '17', 'same']);
});

// Adds everyone in the file who is not on the chart, placed by what place says of them, or under their manager.
const addAll = (staff, place) => {
  const doc = toDoc(ORG, 'test.csv'), { people } = mhr(...staff), by = Object.fromEntries(people.map(r => [r.id, r]));
  const links = matchHR(doc, people, TODAY).filter(m => m.hr).map(m => ({ id: m.id, r: by[m.hr], ch: [] })), on = new Set(links.map(l => l.r.id));
  const list = people.filter(r => !on.has(r.id)), add = hrPlaces(doc, list, place || Object.fromEntries(list.map(r => [r.id, 'mgr'])), links);
  applyHR(doc, { links, add: add.filter(j => j.to) });
  const N = doc.nodes, boss = n => !n.sup ? '' : N[n.sup].type === 'team' ? N[n.sup].title : N[n.sup].person;
  return { doc, to: Object.fromEntries(add.map(j => [j.r.name, j.to])), boss: Object.fromEntries(Object.values(N).filter(n => n.type !== 'team').map(n => [n.person, boss(n)])) };
};

test('everyone can be added at once, under managers who are being added too', () => {
  // Listed before their managers. Zed Out runs the company, above Ann, who is at the top of the chart.
  const { doc, to, boss } = addAll([person('Tia', 'Low', 21, 'Sam Mid'), person('Sam', 'Mid', 20, 'Zed Out'), person('Gus', 'Orr', 17, 'Dee Fox'), person('Lone', 'Ly', 22, ''), ...STAFF]);
  assert.deepEqual(to, { 'Tia Low': 'with', 'Sam Mid': 'with', 'Gus Orr': 'under:5', 'Lone Ly': 'new', 'Zed Out': 'top' });
  assert.deepEqual([boss['Tia Low'], boss['Sam Mid'], boss['Gus Orr'], boss['Lone Ly'], boss['Zed Out'], boss.Ann], ['Sam Mid', 'Zed Out', 'Dee Fox', 'New from HR', '', 'Zed Out']);
  assert.deepEqual([boss['Bo Li'], boss['Cy Wu'], boss['Dee Fox'], boss['Ed Ray'], boss['Flo Kay']], ['Core', 'Core', 'Ann', 'Dee Fox', 'Vacant'], 'nobody else moves');
  assert.equal(doc.roots.length, 1);
});

test('the whole line above the chart is added, and only as far as it is chosen', () => {
  const staff = [...STAFF.slice(0, -1), person('Zed', 'Out', 16, 'Vi Top'), person('Vi', 'Top', 18, '')];
  const all = addAll(staff);
  assert.deepEqual([all.to, all.boss['Vi Top'], all.boss['Zed Out'], all.boss.Ann], [{ 'Zed Out': 'with', 'Vi Top': 'top' }, '', 'Vi Top', 'Zed Out']);
  const one = addAll(staff, { 16: 'mgr' });
  assert.deepEqual([one.to, one.boss['Zed Out'], one.boss.Ann], [{ 'Zed Out': 'top', 'Vi Top': '' }, '', 'Zed Out']);
  const later = addAll(staff, { 16: 'new' });
  assert.deepEqual([later.boss['Zed Out'], later.boss.Ann], ['New from HR', ''], 'a seat to place later moves nobody');
});

test('a manager left off the chart, or two who manage each other, still leaves everyone with a seat', () => {
  const pair = [person('Al', 'Oh', 21, 'Kim Lo'), person('Kim', 'Lo', 20, 'Al Oh'), person('Self', 'Made', 23, 'Self Made')], { boss } = addAll([...STAFF.slice(0, -1), ...pair]);
  assert.deepEqual([boss['Al Oh'], boss['Kim Lo'], boss['Self Made']], ['Kim Lo', 'New from HR', 'New from HR']);
  assert.deepEqual(addAll([...STAFF.slice(0, -1), ...pair], { 21: 'mgr' }).to, { 'Al Oh': 'new', 'Kim Lo': '', 'Self Made': '' });
  // A manager put in an open seat takes their people with them.
  assert.deepEqual(addAll([...STAFF.slice(0, -1), ...pair], { 20: '7', 21: 'mgr' }).boss['Al Oh'], 'Kim Lo');
});

test('the Employment Hero link uses the HR ID, and only a number makes a link', () => {
  assert.match(ehUrl('100'), /^https:\/\/secure\.employmenthero\.com\/app\/v2\/organisations\/\d+\/employee_files\/100$/);
  assert.deepEqual(['', undefined, 'x1', '1/../2'].map(ehUrl), ['', '', '', '']);
});

const PHEAD = MHEAD + ',Probation end date';
const prob = (id, end) => readHR(parseCSV(`${PHEAD}\nBo,Li,${id},01/02/2020,N/A,Engineer,QLD - Brisbane,,${end}\n`)).people[0];

test('on probation runs from the start date to the end of the last day', () => {
  const p = { startISO: '2026-07-01', probISO: '2026-12-22', endISO: '' };
  assert.equal(onProbation(p, TODAY), true);
  assert.equal(onProbation(p, '2026-12-23'), false);
  assert.equal(onProbation(p, '2026-06-30'), false);
  assert.equal(onProbation({ ...p, endISO: '2026-12-21' }, TODAY), false);
  assert.equal(onProbation({ ...p, probISO: '' }, TODAY), false);
  assert.equal(onProbation({ ...p, startISO: '' }, TODAY), true);
});

test('the 3-month date is counted the way HR counts six: to the day before, and never past the end of a short month', () => {
  for (const [start, at] of [['2026-10-01', '2026-12-31'], ['2026-11-16', '2027-02-15'], ['2026-11-30', '2027-02-27'], ['2027-11-30', '2028-02-28'], ['2026-08-31', '2026-11-29'], ['', '']]) assert.equal(threeMonths(start), at, start);
  const doc = withManagers(), at = id => derive(doc).info[id].prob3ISO; Object.assign(doc.nodes['3'], { start: '2026-10-01', hrProb: '2027-03-31' });
  assert.equal(at('3'), '2026-12-31');
  doc.nodes['3'].hrProb = ''; assert.equal(at('3'), '', 'not without a probation date in HR');
});

test('the probation date is filled in quietly, saved, and a later change is offered', () => {
  const doc = withManagers(), r = prob(11, '06/06/2027');
  assert.equal(r.hrProb, '2027-06-06');
  assert.equal(hrChanges(doc.nodes['3'], r).some(c => c.f === 'hrProb'), false);
  applyHR(doc, { links: [{ id: '3', r, ch: [] }] });
  assert.equal(toDoc(toCSV(doc), 'test.csv').nodes['3'].hrProb, '2027-06-06');
  const later = prob(11, '06/09/2027'), ch = hrChanges(doc.nodes['3'], later).filter(c => c.f === 'hrProb');
  assert.deepEqual(ch.map(c => [c.from, c.to, c.on]), [['2027-06-06', '2027-09-06', true]]);
  applyHR(doc, { links: [{ id: '3', r: later, ch }] });
  assert.equal(doc.nodes['3'].hrProb, '2027-09-06');
});

test('an extract without the probation column leaves the dates alone', () => {
  const doc = withManagers(); doc.nodes['3'].hrProb = '2027-06-06';
  const r = mhr(person('Bo', 'Li', 11, '')).people[0];
  assert.equal('hrProb' in r, false);
  assert.equal(hrChanges(doc.nodes['3'], r).some(c => c.f === 'hrProb'), false);
});

test('the chart knows who is on probation, and an open seat never is', () => {
  const doc = withManagers(), day = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
  Object.assign(doc.nodes['3'], { start: day(-5), hrProb: day(90) });
  Object.assign(doc.nodes['4'], { start: day(5), hrProb: day(90) });
  Object.assign(doc.nodes['7'], { hrProb: day(90) });
  assert.deepEqual(derive(doc).people.filter(p => p.onProb).map(p => p.id), ['3']);
});

// ---------- charts kept by an earlier version ----------

// What the browser kept from a version that did not have these columns yet.
const keptWithout = (doc, gone) => {
  const old = JSON.parse(JSON.stringify(doc)), keys = SIG_KEYS.filter(k => !gone.includes(k));
  gone.forEach(k => { delete old.cols[k]; });
  Object.values(old.nodes).forEach(n => { gone.forEach(k => { delete n[k]; }); old.orig[n.id].sig = keys.map(k => n[k]).join('\u0001'); });
  return old;
};
const NEW_COLS = ['tags', 'start', 'end', ...Object.keys(HR_FIELDS)];

test('a kept chart from before any column was added still shows as unchanged', () => {
  const none = { moved: 0, added: 0, edited: 0, removed: 0 };
  for (const gone of [...NEW_COLS.map(k => [k]), ...NEW_COLS.map((_, i) => NEW_COLS.slice(i))]) {
    const old = keptWithout(chart(), gone);
    upgradeDoc(old);
    assert.deepEqual(changes(old), none, 'without ' + gone.join(', '));
    assert.deepEqual(gone.filter(k => !old.cols[k]), []);
  }
});

test('an edit made before the upgrade is still seen as a change', () => {
  const old = keptWithout(chart(), ['hrProb', 'tags']);
  old.nodes['2'].title = 'Architect';
  upgradeDoc(old);
  assert.equal(changes(old).edited, 1);
});

test('a kept chart that was read with titles under Name is saved the right way round, with its teams marked', () => {
  const old = toDoc('PersonID,SupervisorID,Name,Job Title\n1,,Jess,CTO\n2,1,(TEAM),Mobile\n3,2,Alex,Engineer\n', 't');
  Object.assign(old, { swapped: true }); Object.assign(old.cols, { person: 'Job Title', title: 'Name' }); old.nodes['2'].person = 'Add a description';
  upgradeDoc(old); upgradeDoc(old);
  assert.equal(toCSV(old), 'PersonID,SupervisorID,Name,Job Title\n1,,Jess,CTO\n2,1,(TEAM),Mobile\n3,2,Alex,Engineer\n');
});
