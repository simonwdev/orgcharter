// A made-up workbook and HR extract that between them use every part of the planner. Dates are relative to today, so
// starters, leavers and people on probation stay that way.
const fs = require('node:fs');
const path = require('node:path');
const { isoDay } = require('./core');

const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const from = src.indexOf('/* ---------- writing .xlsx'), to = src.indexOf('/* ---------- reading .xlsx');
if (from < 0 || to < from) throw new Error('index.html has no "writing .xlsx" section');
const writeXlsx = new Function(src.slice(from, to) + '\nreturn writeXlsx;')();

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
const dmy = iso => iso.split('-').reverse().join('/');
const FIRST = ['Ada', 'Bram', 'Cleo', 'Dov', 'Esme', 'Finn', 'Gia', 'Hugo', 'Ines', 'Jude'], LAST = ['Quill', 'Marsh', 'Fennimore-Abernathy', 'Pike'];

// 40 people in 4 streams of 2 teams, in 20 directorates: enough to need more than one row in the Directorate view.
const people = Array.from({ length: 40 }, (_, i) => ({
  hr: 500 + i, name: `${FIRST[i % 10]} ${LAST[i >> 3 & 3]}${i >= 32 ? ' ' + 'ABCDEFGH'[i - 32] : ''}`, stream: i % 4, team: i % 8,
  title: i % 5 ? 'Software Engineer' : 'Principal Quality Engineer, Platform and Integrations',
  start: i % 9 === 1 ? day(-10) : i % 9 === 2 ? day(20) : '2021-03-01', end: i % 11 === 3 ? day(40) : '',
  dir: `Directorate of Made-up Things ${i % 20}`,
}));
const org = [['PersonID', 'SupervisorID', 'Name', 'Job Title', 'Hiring', 'Location', 'Notes', 'Start Date', 'End Date', 'Tags', 'HR ID'], [1, '', 'Zoe Head', 'CTO', '', 'Brisbane', '', '', '', '', 499]];
for (let s = 0; s < 4; s++) org.push([10 + s, 1, s === 3 ? 'Vacant' : `Lead Person ${'ABC'[s]}`, `Engineering Leader [Stream ${s + 1}]`, s === 3 ? 'Yes' : '', 'Hamilton', '', '', '', '', '']);
for (let t = 0; t < 8; t++) org.push([20 + t, 10 + t % 4, '(TEAM)', `Team ${t + 1}`, '', '', '', '', '', '', ''], [30 + t, 20 + t, 'Vacant', 'Software Engineer', 'Yes', 'Brisbane', '', '', '', '', '']);
people.forEach((p, i) => org.push([100 + i, 20 + p.team, p.name, p.title, '', i % 3 ? 'Brisbane' : 'Bundaberg', i % 7 ? '' : 'Relocating to Brisbane', p.start, p.end, i % 6 ? '' : 'Cloud; Working group on naming things and other hard problems', p.hr]));

const strings = rows => rows.map(r => r.map(String));

const workbook = () => writeXlsx([
  { name: 'Org', head: org[0], rows: strings(org.slice(1)), num: [0, 1, 10] },
  { name: 'Skills', head: ['PersonID', 'Skill Group', 'Skill', 'Detail'], rows: strings(people.flatMap((p, i) => [[100 + i, 'Development', i % 2 ? 'SQL' : 'C#', ''], [100 + i, 'Products', 'Premier', i % 4 ? '' : 'since v1']])), num: [0] },
  { name: 'Cross-functional teams', head: ['Team', 'Group', 'Purpose'], rows: [['Stability', 'Run', 'Keep it up'], ['Launch', 'Change', '']] },
  { name: 'Cross-functional members', head: ['PersonID', 'Name', 'Team', 'Role', 'Allocation %'], rows: strings([[100, people[0].name, 'Stability', 'Lead', 60], [100, people[0].name, 'Launch', '', 60], [101, people[1].name, 'Stability', '', 50]]), num: [0, 4] },
]);

// Everyone on the chart but one, and somebody new. Recent starters are on probation. Managers in HR are not the ones on the
// chart: the first few report to Zoe Head and others to them, several levels deep. people[0] is a manager HR has no record
// of, and Nia Newcomer one who is not on the chart. Cass Chief, over Zoe Head, and two of their other people are in directorates
// the chart has nobody from.
const mgrOf = i => i < 5 ? 'Zoe Head' : i > 25 ? people[i - 20].name : i % 5 === 4 ? 'Nia Newcomer' : people[i % 5].name;
const HR = 'First name,Last name,Member ID,Employment start date,Termination date,Job title,Groups,Location,Primary manager,Probation end date';
const hrRow = (name, id, start, end, title, dir, mgr, prob) => [name.split(' ')[0], name.split(' ').slice(1).join(' '), id, dmy(start), end ? dmy(end) : 'N/A', `"${title}"`, `Work Model | DIRECTORATE - ${dir} | STREAM - ${dir}`, 'QLD - Brisbane', mgr, dmy(prob)].join(',');
const hrCSV = [HR, hrRow('Zoe Head', 499, '2019-01-01', '', 'CTO', people[0].dir, 'Cass Chief', '2019-06-01'),
  ...people.slice(1).map((p, i) => hrRow(p.name, p.hr, p.start, p.end, p.title, p.dir, mgrOf(i + 1), p.start > '2021-03-01' ? day(170) : '2021-09-01')),
  hrRow('Nia Newcomer', 900, day(-3), '', 'Software Engineer', people[1].dir, 'Zoe Head', day(177)),
  hrRow('Otto Other', 902, '2020-01-06', '', 'Sales Person', 'Made-up Sales', 'Pia Other', '2020-07-05'), hrRow('Pia Other', 901, '2020-01-06', '', 'Head of Sales', 'Made-up Sales', 'Cass Chief', '2020-07-05'),
  hrRow('Cass Chief', 903, '2018-01-08', '', 'CEO', 'Made-up Office', '', '2018-07-07')].join('\n') + '\n';

module.exports = { workbook, hrCSV, people };
