// Skills and cross-functional teams.
const test = require('node:test');
const assert = require('node:assert/strict');
const { toSkills, setSkill, editSkill, skillChanges, blankXF, xfSig, xfChanges, setMember, toXF, xfTables, toDoc } = require('./core');

const table = rows => ({ head: ['PersonID', 'Skill Group', 'Skill', 'Detail'], rows });
const row = (PersonID, Skill, group = 'Dev', Detail = '') => ({ PersonID, 'Skill Group': group, Skill, Detail });

// ---------- skills ----------

test('a skill listed twice for the same person is counted once', () => {
  const sk = toSkills(table([row('4', 'SQL'), row('4', 'SQL'), row('6', 'SQL')]));
  assert.equal(sk.rows.length, 2);
});

test('a skill nobody holds yet is still listed', () => {
  const sk = toSkills(table([row('', 'Rust')]));
  assert.equal(sk.rows.length, 0);
  assert.equal(sk.groups.Rust, 'Dev');
});

test('a skills file without PersonID and Skill columns is refused', () => {
  assert.throws(() => toSkills({ head: ['Name', 'Skill'], rows: [] }), /PersonID and Skill/);
});

test('renaming a skill onto an existing one merges them', () => {
  const sk = toSkills(table([row('4', 'SQL'), row('4', 'Postgres', 'Dev', 'v16')]));
  editSkill(sk, 'Postgres', 'SQL', 'Dev');
  assert.deepEqual(sk.rows, [{ id: '4', skill: 'SQL', detail: 'v16' }]);
  assert.equal('Postgres' in sk.groups, false);
});

test('adding and removing skills is counted as changes', () => {
  const sk = toSkills(table([row('4', 'SQL')]));
  assert.equal(skillChanges(sk), 0);
  setSkill(sk, '6', 'SQL', true);
  setSkill(sk, '4', 'SQL', false);
  assert.equal(skillChanges(sk), 2);
});

// ---------- cross-functional teams ----------

test('changing someone\'s allocation is one change', () => {
  const xf = blankXF();
  setMember(xf, '4', 'Squad', true, { pct: 100 });
  const ref = xfSig(xf);
  setMember(xf, '4', 'Squad', true, { pct: 50 });
  assert.equal(xfChanges(xf, ref), 1);
  assert.equal(xf.rows.length, 1);
});

test('memberships are read from the workbook sheets', () => {
  const doc = toDoc('PersonID,SupervisorID,Name,Job Title\n1,,Jess,CTO\n2,1,Alex,Engineer\n3,1,Kim,Engineer\n');
  const teams = { head: ['Team', 'Group', 'Purpose'], rows: [{ Team: 'Squad', Group: 'Delivery', Purpose: '' }] };
  const members = { head: ['PersonID', 'Team', 'Role', 'Allocation %'], rows: [
    { PersonID: '2', Team: 'Squad', Role: 'Dev', 'Allocation %': '50%' },
    { PersonID: '3', Team: 'Guild', Role: '', 'Allocation %': '' },     // a team named only here is added
    { PersonID: '99', Team: 'Squad', Role: '', 'Allocation %': '' },    // not on the chart, so skipped
  ] };
  toXF(teams, members, doc);
  assert.deepEqual(doc.xf.teams.map(t => t.name), ['Squad', 'Guild']);
  assert.deepEqual(doc.xf.rows.map(r => [r.id, r.team, r.pct]), [['2', 'Squad', 50], ['3', 'Guild', 100]]);
});

test('cross-functional sheets round-trip, and rows an older workbook kept for a scenario are left out', () => {
  const doc = toDoc('PersonID,SupervisorID,Name,Job Title\n1,,Jess,CTO\n2,1,Alex,Engineer\n');
  toXF({ head: ['Scenario', 'Team', 'Group', 'Purpose'], rows: [
    { Scenario: 'Baseline', Team: 'Squad', Group: 'Delivery', Purpose: 'Ship' }, { Scenario: 'Option A', Team: 'Other', Group: '', Purpose: '' }] },
  { head: ['Scenario', 'PersonID', 'Team', 'Role', 'Allocation %'], rows: [
    { Scenario: 'Baseline', PersonID: '2', Team: 'Squad', Role: 'Dev', 'Allocation %': '50' }, { Scenario: 'Option A', PersonID: '1', Team: 'Squad', Role: '', 'Allocation %': '' }] }, doc);
  assert.deepEqual(xfTables(doc), {
    teams: { head: ['Team', 'Group', 'Purpose'], rows: [['Squad', 'Delivery', 'Ship']] },
    members: { head: ['PersonID', 'Name', 'Team', 'Role', 'Allocation %'], rows: [['2', 'Alex', 'Squad', 'Dev', '50']] },
  });
});
