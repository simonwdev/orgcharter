// A smoke test of the whole page in a real browser: every tab and view draws without errors, spills or overlaps, and the
// main round trip (load, update from HR, save, reopen) works.
const test = require('node:test');
const assert = require('node:assert/strict');
const { openPage, until } = require('./browser');
const { workbook, hrCSV, people } = require('./sample');

// Runs in the page. What is drawn wrongly right now, as a list of messages.
function faults() {
  const out = [], seen = e => e.checkVisibility(), name = e => (e.id ? '#' + e.id : '.' + [...e.classList].join('.')) + ` "${e.textContent.trim().slice(0, 40)}"`;
  const box = e => e.getBoundingClientRect();
  document.querySelectorAll('#canvas .card').forEach(c => { if (!seen(c)) return; const b = box(c);
    c.querySelectorAll('.nm,.ti,.tag,.nt').forEach(e => { const r = box(e); if (r.right > b.right + 1 || r.left < b.left - 1 || r.bottom > b.bottom + 1) out.push(`${name(e)} spills out of card ${name(c)}`); }); });
  const cards = [...document.querySelectorAll('#canvas .card')].filter(seen).map(e => [e, box(e)]);
  cards.forEach(([a, r], i) => cards.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) out.push(`card ${name(a)} overlaps ${name(b)}`); }));
  const panels = ['#chartbar', '#selbar', '#skpanel', '#rolekey', '#zoombox'].map(s => document.querySelector(s)).filter(e => e && seen(e)).map(e => [e.id, box(e)]);
  panels.forEach(([a, r], i) => { if (r.left < 0 || r.right > innerWidth) out.push(`#${a} runs off the window`);
    panels.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) out.push(`#${a} covers #${b}`); }); });
  const side = document.querySelector('#skpanel');
  if (seen(side)) { const s = box(side), v = box(document.querySelector('#vp')), all = box(document.querySelector('#chartrow'));
    if (s.right !== all.right || s.bottom !== all.bottom || (innerWidth > 700 && (s.top !== all.top || s.left !== v.right))) out.push('the side panel does not fill the side of the chart');
    if (side.scrollWidth > side.clientWidth) out.push('the side panel is wider than its box'); }
  document.querySelectorAll('.tbl').forEach(e => { if (seen(e) && innerWidth >= 1700 && e.scrollWidth > e.clientWidth + 1) out.push(`a table needs ${e.scrollWidth}px and has ${e.clientWidth}px: ${name(e)}`); });
  const bar = document.querySelector('header'), items = [...bar.querySelectorAll(':scope>:not(#tools),#tools>*')].filter(e => seen(e) && e.offsetWidth).map(e => [e, box(e)]);
  if (innerWidth >= 1000 && items.some(([, r]) => r.top > items[0][1].bottom)) out.push('the header wraps');
  items.forEach(([e, r], i) => { if (i && r.left < items[i - 1][1].right - 1 && r.top < items[i - 1][1].bottom) out.push(`${name(e)} overlaps what is before it in the header`); });
  if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
  return [...new Set(out)];
}
const click = sel => { const e = document.querySelector(sel); if (!e) throw new Error('Nothing to click: ' + sel); e.click(); };
const $text = sel => document.querySelector(sel).textContent;

test('the page draws and works in a browser', async t => {
  const page = await openPage(process.env.PAGE); t.after(page.close);
  const status = () => page.run($text, '#status'), clean = async where => assert.deepEqual([...await page.run(faults), ...page.errors], [], where);
  const load = (name, bytes) => page.run((name, b64) => {
    const dt = new DataTransfer(), input = document.querySelector('#file');
    dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name)); input.files = dt.files; input.dispatchEvent(new Event('change'));
  }, name, Buffer.from(bytes).toString('base64'));
  const loaded = name => until(name + ' to load', async () => (await status()).startsWith(name + ' · no changes'));

  await page.size(1200, 900);
  await t.test('only a workbook opens a chart', async () => {
    const said = async (name, text, msg) => { await load(name, Buffer.from(text)); await until('a message about ' + name, async () => msg.test(await page.run($text, '#droperr'))); assert.equal(await page.run(() => document.querySelector('#app').checkVisibility()), false); };
    await said('chart.csv', 'PersonID,SupervisorID,Name,Job Title\n1,,Jess,CTO\n', /chart\.csv: the chart opens from an Excel workbook/);
    await said('skills.csv', 'PersonID,Skill\n100,Go\n', /skills\.csv: open the workbook first/);
    await said('other.csv', 'A,B\n1,2\n', /other\.csv: it has neither/);
    assert.deepEqual(page.errors, []);
  });
  await load('sample.xlsx', await workbook().arrayBuffer()); await loaded('sample.xlsx');

  await t.test('the views that follow HR say what they need before the first update', async () => {
    for (const view of ['hr', 'dir']) { await page.run(click, `[data-view=${view}]`); assert.match(await page.run($text, '#canvas'), /^No (HR reporting lines|directorates) yet.*Update from HR/); }
    await page.run(click, '[data-view=org]');
  });

  await t.test('a skills file replaces the skills', async () => {
    await load('skills.csv', Buffer.from('PersonID,Skill\n100,Juggling\n'));
    await page.run(click, '#tabs [data-tab=skills]'); await until('the skills', async () => /Juggling/.test(await page.run($text, '#skills')));
    assert.doesNotMatch(await page.run($text, '#skills'), /Premier/);
    await load('sample.xlsx', await workbook().arrayBuffer()); await loaded('sample.xlsx');
  });

  await t.test('an HR update applies', async () => {
    await load('hr.csv', hrCSV);
    await until('the HR dialog', () => page.run(() => document.querySelector('#hrdlg').open));
    assert.deepEqual(page.errors, []);
    await page.run(click, '#hrok');
    await until('the update', async () => !(await status()).includes('no changes'));
  });

  await t.test('everyone in HR can be added at once, and taken back', async () => {
    const seats = () => page.run(() => document.querySelectorAll('#canvas .card').length), before = [await seats(), await status()];
    const offered = () => page.run(() => [...document.querySelectorAll('[data-g=join] .who b')].map(e => e.textContent)), placed = () => page.run(() => [...document.querySelectorAll('[data-hrplace]')].map(s => s.selectedOptions[0].textContent));
    await page.run(click, '[data-view=org]'); before[0] = await seats();
    await load('hr.csv', hrCSV); await until('the HR dialog', () => page.run(() => document.querySelector('#hrdlg').open));
    assert.deepEqual(await offered(), ['Nia Newcomer']); assert.match(await page.run($text, '#hrall'), /including 3 people/);
    await page.run(click, '#hrevery'); assert.deepEqual(await offered(), ['Nia Newcomer', 'Cass Chief', 'Otto Other', 'Pia Other']);
    await page.run(click, '[data-hrput=mgr]');
    assert.deepEqual(await placed(), ['Add under Zoe Head, their manager in HR', 'Add at the top of the chart', 'Add under Pia Other, their manager in HR', 'Add under Cass Chief, their manager in HR']);
    assert.match(await page.run($text, '#hrcount'), /4 changes/);
    await page.run(click, '#hrevery'); assert.match(await page.run($text, '#hrcount'), /1 change$/, 'only those listed are added'); await page.run(click, '#hrevery');
    await page.run(click, '[data-hrput=""]'); assert.deepEqual([...new Set(await placed())], ['Leave off the chart']);
    await page.run(click, '[data-hrput=mgr]'); await page.run(click, '#hrok');
    await until('four more seats', async () => await seats() === before[0] + 4); await clean('everyone added');
    await page.run(click, '#undo'); await until('the chart as it was', async () => await seats() === before[0]); assert.equal(await status(), before[1]);
  });

  for (const [w, h] of [[1000, 800], [1200, 900], [1700, 1000]]) {
    await page.size(w, h);
    for (const view of ['org', 'logical', 'hr', 'dir']) await t.test(`${view} view at ${w}px`, async () => {
      await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, `[data-view=${view}]`);
      assert.ok(await page.run(() => document.querySelectorAll('#canvas .card').length) > 0);
      if (view === 'hr' || view === 'dir') assert.ok(await page.run(() => document.querySelector('#canvas').offsetWidth) < 4000, 'the views that follow HR wrap into rows');
      await clean('nothing selected');
      // Fonts come from the network, which the test has none of, so a long name in a small window stands in for wider text.
      await page.run(() => { const c = document.querySelector('#canvas .card[data-id="116"]') || document.querySelector('#canvas .card'); const o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 }; ['pointerdown', 'pointerup', 'click'].forEach(k => c.dispatchEvent(new PointerEvent(k, o))); });
      assert.equal(await page.run(() => document.querySelector('#skpanel').checkVisibility() && document.querySelector('#selbar').checkVisibility()), true, 'a person can be selected');
      await clean('someone selected');
    });
    for (const tab of ['head', 'people', 'skills']) await t.test(`${tab} tab at ${w}px`, async () => {
      await page.run(click, `#tabs [data-tab=${tab}]`); await clean(tab);
    });
  }

  for (const [w, h] of [[1000, 800], [600, 800]]) await t.test(`the side panel makes room for itself at ${w}px, and closes`, async () => {
    await page.size(w, h); await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=org]');
    await page.run(() => { if (document.querySelector('#skclose')) document.querySelector('#skclose').click(); document.querySelector('#zfit').click(); });
    const shut = () => page.run(() => [document.querySelector('#skpanel').checkVisibility(), document.querySelectorAll('.sel').length, document.querySelector('#vp').offsetWidth]);
    assert.deepEqual(await shut(), [false, 0, w]);
    // The card nearest the edge the panel opens on.
    const id = await page.run(low => { const at = e => e.getBoundingClientRect()[low ? 'bottom' : 'right']; const c = [...document.querySelectorAll('#canvas .card')].sort((a, b) => at(b) - at(a))[0], o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 };
      ['pointerdown', 'pointerup', 'click'].forEach(k => c.dispatchEvent(new PointerEvent(k, o))); return c.dataset.id; }, w <= 700);
    await until('the card to come into view', () => page.run(id => { const c = document.querySelector(`#canvas .card[data-id="${id}"]`).getBoundingClientRect(), v = document.querySelector('#vp').getBoundingClientRect(); return c.right <= v.right && c.left >= v.left && c.bottom <= v.bottom && c.top >= v.top; }, id));
    if (w > 700) await clean('panel open');
    await page.run(click, '#skclose'); assert.deepEqual(await shut(), [false, 0, w]);
  });

  await t.test('the side panel tells you about a person, a team and several people', async () => {
    await page.size(1600, 1000); await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=org]');
    const pick = (id, ctrlKey) => page.run((id, ctrlKey) => { const o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5, ctrlKey }; ['pointerdown', 'pointerup', 'click'].forEach(k => document.querySelector(`#canvas [data-id="${id}"]`).dispatchEvent(new PointerEvent(k, o))); return document.querySelector('#skpanel').innerText; }, id, !!ctrlKey);
    const has = (text, ...parts) => parts.forEach(p => assert.ok(text.includes(p), `"${p}" is missing from:\n${text}`));
    // Someone new, on probation, whose manager in HR is not the one on the chart.
    has(await pick(101), 'Bram Quill', 'Lead Person B', 'Team 2', 'Stream 2', 'Brisbane', '10 days', 'Zoe Head', 'differs from chart', '3 months: ', 'Probation', 'Directorate of Made-up Things 1', 'Stability', 'SQL');
    has(await pick(107), 'Relocating to Brisbane'); await clean('a person');
    has(await pick(11), 'Direct reports', 'Bram Quill', 'Teams', 'Team 2'); await clean('a manager');
    has(await pick(1), 'Starting, leaving or on probation', 'Show all'); await clean('the top of the chart');
    has(await pick(21), 'Members', 'Bram Quill', 'Reports to', 'Lead Person B', 'Role group', 'Location'); await clean('a team');
    await pick(101); has(await pick(102, true), '2 selected', 'Bram Quill', 'Cleo Quill', 'Location'); await clean('two people');
    // A name in the panel goes to that person.
    await pick(101); await page.run(click, '#skpanel [data-go="21"]'); assert.equal(await page.run($text, '#skpanel h4'), 'Team 2');
    await page.run(click, '#skpanel [data-go="101"]'); assert.equal(await page.run($text, '#skpanel h4'), 'Bram Quill');
    await page.run(click, '#skclose');
  });

  await t.test('the HR reporting lines follow HR, and nothing there can be dragged', async () => {
    await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=hr]');
    const drawn = () => page.run(() => [...document.querySelectorAll('#canvas .card[data-id]')].map(c => c.dataset.id).sort());
    const seats = await drawn();
    assert.deepEqual(seats, [...new Set(seats)]); assert.equal(seats.length, people.length + 1 + 4 + 8, 'everyone and every open seat is drawn once');
    // Who a card hangs from: the card at the head of the branch it is in.
    const up = {}; for (const id of [101, 106, 126, 109]) up[id] = await page.run(id => { const c = document.querySelector(`#canvas .card[data-id="${id}"]`), own = c.parentElement.classList.contains('node') ? c.parentElement : c; return own.closest('.kids').parentElement.firstElementChild.querySelector('.nm').lastElementChild.textContent; }, id);
    assert.deepEqual(up, { 101: 'Zoe Head', 106: people[1].name, 126: people[6].name, 109: 'Nia Newcomer' });
    assert.match(await page.run($text, '#canvas [data-id="101"]'), /Plan: Lead Person B/);
    const before = await status();
    await page.run(() => { const at = id => { const r = document.querySelector(`#canvas .card[data-id="${id}"]`).getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }; }, a = document.querySelector('#canvas .card[data-id="106"]'), o = { bubbles: true, button: 0, pointerId: 1 };
      a.dispatchEvent(new PointerEvent('pointerdown', { ...o, ...at(106) })); ['pointermove', 'pointermove', 'pointerup'].forEach(k => a.dispatchEvent(new PointerEvent(k, { ...o, ...at(102) }))); });
    assert.equal(await status(), before); assert.equal(await page.run(() => document.querySelectorAll('.ghost').length), 0);
    await page.run(click, '#collapse'); assert.ok((await drawn()).length < seats.length); await clean('collapsed');
    await page.run(click, '#expand'); assert.deepEqual(await drawn(), seats);
    if (await page.run(() => !!document.querySelector('#skclose'))) await page.run(click, '#skclose');
  });

  // The People table as a list of {column label: text}, in the order shown.
  const listed = () => page.run(() => { const cells = r => [...r.children].map(c => c.textContent.trim()), [head, ...rows] = [...document.querySelectorAll('#p-body tr')].map(cells); return rows.map(r => Object.fromEntries(r.map((v, i) => [head[i], v]))); });
  const pickStatus = async s => { await page.run(click, '#tabs [data-tab=people]'); await page.run(click, `#pstat [data-stat="${s}"]`); };

  await t.test('the browser\'s Back and Forward retrace where you have been', async () => {
    await page.size(1500, 700);
    const at = () => page.run(() => [document.querySelector('#tabs .on').dataset.tab, document.querySelector('#viewsw .on').dataset.view, document.querySelector('#pstat .on')?.dataset.stat, [...document.querySelectorAll('#pstrip .chip')].map(c => c.dataset.val).join(), Math.round(scrollY)]);
    const go = async (way, want) => { await page.run(w => history[w](), way); await until(`${way} to ${want}`, async () => JSON.stringify(await at()) === JSON.stringify(want), 5000); };
    await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=org]'); await page.run(click, '[data-view=hr]');
    const hr = await at(), len = () => page.run(() => history.length);
    await page.run(click, '#tabs [data-tab=people]'); await page.run(click, '#pf-loc [data-val=Brisbane]'); await page.run(click, '#p-body [data-sort=person]');
    await page.run(() => scrollTo(0, 300));
    const people = await at(); assert.deepEqual(people.slice(0, 4), ['people', 'hr', '', 'Brisbane']);
    await page.run(click, '#tabs [data-tab=head]');
    const before = await len(); await page.run(click, '#hctot [data-hc=vacant]'); assert.equal(await len(), before + 1, 'a number clicked on is one step');
    const vacant = await at(); assert.deepEqual(vacant, ['people', 'hr', 'Vacant', '', 0]);
    const names = await listed(); await page.run(click, '#pstat [data-stat=Leaving]');
    await go('back', vacant); assert.deepEqual(await listed(), names);
    await page.run(() => history.back()); await until('Headcount', async () => (await at())[0] === 'head', 3000);
    await go('back', people); assert.match(await page.run($text, '#p-body [data-sort=person]'), /▲/);
    await page.run(() => history.back()); await until('the chart', async () => (await at())[0] === 'chart' && (await at())[1] === hr[1], 3000);
    await page.run(() => history.back()); await until('the plan', async () => (await at())[1] === 'org', 3000); await clean('gone back');
    await page.run(() => history.forward()); await until('the HR lines', async () => (await at())[1] === 'hr', 3000);
    await go('forward', people);
    await page.run(click, '#pstrip .fclear');
  });

  await t.test('the keyboard searches, moves around and opens menus', async () => {
    const at = () => page.run(() => [document.querySelector('#tabs .on').dataset.tab, document.querySelector('#viewsw .on').dataset.view, document.activeElement.id]), sel = () => page.run(() => document.querySelector('#skpanel').checkVisibility() ? document.querySelector('#skpanel h4').textContent : '');
    const type = async word => page.press(...word), menu = () => page.run(() => [...document.querySelectorAll('.pop')].filter(p => p.checkVisibility()).map(p => p.id).join()), focus = () => page.run(() => document.activeElement.textContent.replace('✓', '').trim());
    await page.size(1200, 900); await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=org]'); await page.run(() => document.activeElement.blur());
    for (const [k, tab] of [['2', 'head'], ['3', 'people'], ['4', 'skills'], ['1', 'chart']]) { await page.press(k); assert.equal((await at())[0], tab, k); }
    for (const [k, view] of [['2', 'logical'], ['3', 'hr'], ['4', 'dir'], ['1', 'org']]) { await page.press('2', 'Shift+' + k); assert.deepEqual((await at()).slice(0, 2), ['chart', view], 'Shift+' + k); }
    // Search: from a tab without a box it goes to People, and Enter goes from match to match on the chart.
    await page.press('2', '/'); assert.deepEqual(await at(), ['people', 'org', 'pq']); await type('quill'); assert.equal((await listed()).length, people.filter(p => /Quill/.test(p.name)).length);
    const quills = people.filter(p => /Quill/.test(p.name)).map(p => p.name), seen = [];
    for (let i = 0; i < quills.length; i++) { await page.press('Enter'); assert.deepEqual(await at(), ['chart', 'org', 'hlq']); seen.push(await sel()); }
    assert.deepEqual([...seen].sort(), [...quills].sort(), 'each once'); assert.match(await page.run($text, '#hlcount'), new RegExp(`^${quills.length} of ${quills.length} matches`));
    await page.press('Enter'); assert.equal(await sel(), seen[0], 'and round again'); await page.press('Shift+Enter'); assert.equal(await sel(), seen.at(-1)); await clean('a match');
    await page.press('Escape'); assert.equal(await page.run(() => document.querySelector('#hlq').value + document.activeElement.id), ''); assert.equal(await sel(), seen.at(-1), 'only the search is cleared');
    await page.press('Ctrl+f'); assert.equal((await at())[2], 'hlq'); await type('1n'); assert.equal((await at())[0], 'chart', 'typing is only typing'); await page.press('Escape', 'Escape'); assert.equal(await sel(), '');
    // Menus: arrows move, Enter picks and stays, Escape closes without letting go of the selection.
    await page.press('f'); assert.equal(await menu(), 'dirpop'); assert.match(await focus(), /^All directorates/); await page.press('ArrowDown'); const dir = await focus(); await page.press('Enter');
    assert.notEqual(await page.run($text, '#dirbtn'), 'All directorates ▾'); assert.equal(await focus(), dir); await page.press('ArrowUp', 'Enter', 'Escape'); assert.equal(await page.run($text, '#dirbtn'), 'All directorates ▾');
    assert.deepEqual([await menu(), (await at())[2]], ['', 'dirbtn']);
    await page.press('h'); assert.equal(await menu(), 'hlpop'); const first = await focus(); await page.press('Enter'); assert.equal(await focus(), first, 'the menu is redrawn under it'); await page.press('Enter', 'Escape'); assert.equal(await page.run(() => document.querySelector('#hlstrip').checkVisibility()), false);
    // The list of keys, which other keys leave alone.
    await page.press('2', 'Shift+/'); assert.equal(await page.run(() => document.querySelector('#kdlg').open), true); await clean('the list of keys'); await page.press('3'); assert.equal((await at())[0], 'head'); await page.press('Escape'); assert.equal(await page.run(() => document.querySelector('#kdlg').open), false);
  });

  await t.test('typing a search moves the chart to the match', async () => {
    const card = () => page.run(() => { const c = document.querySelector('#canvas .found'); if (!c) return null; const r = c.getBoundingClientRect(), v = document.querySelector('#vp').getBoundingClientRect();
      return { name: c.querySelector('.nm').textContent.trim(), off: Math.round(Math.hypot((r.left + r.right - v.left - v.right) / 2, (r.top + r.bottom - v.top - v.bottom) / 2)), wide: r.width }; });
    const middle = name => until(name + ' in the middle', async () => { const c = await card(); return c && c.name.includes(name) && c.off < 3; }), open = () => page.run(() => document.querySelector('#skpanel').checkVisibility());
    const shut = () => page.run(() => document.querySelectorAll('#canvas .card[data-id]').length);
    await page.size(1200, 900); await page.run(click, '#tabs [data-tab=chart]');
    for (const view of ['org', 'logical', 'hr', 'dir']) { await page.run(click, `[data-view=${view}]`); await page.run(click, '#zfit'); await page.press('Escape', '/', ...'esme m'); await middle('Esme Marsh');
      assert.equal(await open(), false, 'nobody is selected yet'); assert.equal(await page.run($text, '#hlcount'), '1 of 1 match'); assert.equal(await page.run(() => document.activeElement.id), 'hlq'); await clean('found in ' + view); await page.press('Escape'); }
    // Changing the search moves on, and Enter selects the one it is at.
    await page.run(click, '[data-view=org]'); await page.press('/', ...'zoe'); await middle('Zoe Head'); await page.press('Backspace', 'Backspace', 'Backspace', ...'jude pike'); await middle('Jude Pike');
    await page.press('Enter'); assert.equal(await page.run(() => document.querySelector('#skpanel h4').textContent), 'Jude Pike'); await page.press('Escape', 'Escape');
    // Folded teams open for a match, fold again when the search goes, and stay open once someone is picked.
    await page.run(click, '#collapse'); const few = await shut(); await page.press('/', ...'esme m'); await middle('Esme Marsh'); assert.ok(await shut() > few); await page.press('Escape'); assert.equal(await shut(), few);
    await page.press('/', ...'esme m'); await middle('Esme Marsh'); await page.press('Enter', 'Escape'); assert.ok(await shut() > few); await page.press('Escape'); await page.run(click, '#expand'); await page.run(click, '#zfit');
    // Nothing found, or one letter: the chart stays where it is.
    const where = () => page.run(() => document.querySelector('#canvas').style.transform), was = await where(); for (const q of ['q', 'zzzz']) { await page.press('/', ...q); await new Promise(r => setTimeout(r, 400)); assert.equal(await where(), was, q); await page.press('Escape'); }
  });

  await t.test('arrow keys go from card to card', async () => {
    const sel = () => page.run(() => document.querySelector('#skpanel h4')?.textContent), go = async (...keys) => { await page.press(...keys); return sel(); }, where = () => page.run(() => document.querySelector('#canvas').style.transform);
    const pick = id => page.run(id => { const o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 }; ['pointerdown', 'pointerup', 'click'].forEach(k => document.querySelector(`#canvas [data-id="${id}"]`).dispatchEvent(new PointerEvent(k, o))); }, id);
    await page.press('1', 'Shift+1'); await page.run(() => document.activeElement.blur()); await pick(1);
    assert.equal(await go('ArrowDown'), 'Lead Person A'); assert.equal(await go('ArrowRight'), 'Lead Person B'); assert.equal(await go('ArrowDown'), 'Team 2'); assert.equal(await go('ArrowDown'), 'Vacant'); assert.equal(await go('ArrowDown'), 'Bram Quill');
    assert.equal(await go('ArrowUp', 'ArrowUp', 'ArrowUp'), 'Lead Person B'); assert.equal(await go('ArrowLeft'), 'Lead Person A'); assert.equal(await go('ArrowUp'), 'Zoe Head'); assert.equal(await go('ArrowUp'), 'Zoe Head', 'nobody above');
    assert.equal(await page.run(() => { const c = document.querySelector('#canvas .card.sel').getBoundingClientRect(), v = document.querySelector('#vp').getBoundingClientRect(); return c.left >= v.left && c.right <= v.right && c.top >= v.top && c.bottom <= v.bottom; }), true, 'in view'); await clean('gone to with the arrows');
    const was = await where(); assert.equal(await go('Shift+ArrowLeft'), 'Zoe Head'); assert.notEqual(await where(), was, 'Shift moves the chart');
    for (const [v, there, back] of [['2', 'ArrowUp', 'ArrowDown'], ['3', 'ArrowDown', 'ArrowUp'], ['4', 'ArrowDown', 'ArrowUp']]) {   // they are last in their cross-functional team
      await page.press('Escape', 'Shift+' + v); await pick(101); const from = await sel(); assert.notEqual(await go(there), from, v); assert.equal(await go(back), from, v); }
    // N adds under the person selected, and the letter is not typed into the name.
    await page.press('Escape', 'Shift+1'); await pick(11); const before = await status(); await page.press('n'); assert.equal(await page.run(() => document.querySelector('#dlg').open && document.querySelector('#dlg [name=person]').value), 'Vacant');
    await page.press('Escape'); assert.notEqual(await status(), before); await page.press('Ctrl+z'); assert.equal(await status(), before); if (await page.run(() => !!document.querySelector('#skclose'))) await page.run(click, '#skclose');
  });

  await t.test('picking a directorate narrows every tab, and nothing is lost', async () => {
    const pickDir = d => page.run(click, `#dirpop [data-dir="${d}"]`), one = people[1].dir, inOne = people.filter(p => p.dir === one).map(p => p.name).sort();
    const cards = sel => page.run(sel => [...document.querySelectorAll('#canvas .card' + sel)].map(c => c.querySelector('.nm span:last-child').textContent).sort(), sel);
    await page.size(1200, 900); await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=org]');
    const all = (await cards('')).length, was = await status(), steps = await page.run(() => history.length);
    assert.equal(await page.run($text, '#dirbtn'), 'All directorates ▾');
    await pickDir(one); assert.equal(await page.run($text, '#dirbtn'), one + ' ▾');
    assert.deepEqual(await cards(':not(.ctx)'), inOne); assert.deepEqual(await cards('.ctx'), ['Lead Person B', 'Zoe Head'], 'and who is above them'); await clean('one directorate in the plan');
    for (const view of ['logical', 'hr', 'dir']) { await page.run(click, `[data-view=${view}]`); assert.deepEqual([...new Set(await cards('[data-id]:not(.ctx)'))], inOne, view); await clean('one directorate in ' + view); }
    await page.run(click, '[data-view=org]');
    await page.run(click, '#tabs [data-tab=head]'); assert.match(await page.run($text, '#hctot'), new RegExp(`^${inOne.length} seats`)); await clean('one directorate in Headcount');
    await page.run(click, '#hctot [data-hc=seats]'); assert.deepEqual((await listed()).map(r => r.Name).sort(), inOne, 'a Headcount number keeps to it');
    await page.run(click, '#tabs [data-tab=skills]'); assert.match(await page.run($text, '#skills-body'), /Premier/); await clean('one directorate in Skills');
    // A second one adds to the first, and changing them is not a step of its own.
    await page.run(click, '#tabs [data-tab=people]'); await pickDir(people[2].dir); assert.equal(await page.run($text, '#dirbtn'), '2 directorates ▾');
    assert.equal((await listed()).length, people.filter(p => [one, people[2].dir].includes(p.dir)).length);
    await page.run(() => history.back()); await until('one directorate again', async () => await page.run($text, '#dirbtn') === one + ' ▾'); await page.run(() => history.forward()); await until('both', async () => /^2 /.test(await page.run($text, '#dirbtn')));
    assert.ok(await page.run(() => history.length) >= steps);
    // Someone who is not shown can still be gone to, which shows everyone; so does nothing else.
    await page.run(click, '#tabs [data-tab=chart]'); await pickDir(people[2].dir);
    await page.run(() => { const c = [...document.querySelectorAll('#canvas .card')].find(c => /Bram Quill/.test(c.textContent)), o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 }; ['pointerdown', 'pointerup', 'click'].forEach(k => c.dispatchEvent(new PointerEvent(k, o))); });
    await page.run(click, '#skpanel [data-go="11"]'); assert.equal(await page.run($text, '#skpanel h4'), 'Lead Person B'); assert.equal(await page.run($text, '#dirbtn'), one + ' ▾', 'already on the chart, above them');
    const other = await page.run(() => [...document.querySelectorAll('#skpanel [data-go]')].map(b => b.dataset.go).find(id => !document.querySelector(`#canvas [data-id="${id}"]`)));
    await page.run(click, `#skpanel [data-go="${other}"]`); assert.equal(await page.run($text, '#dirbtn'), 'All directorates ▾');
    assert.equal((await cards('')).length, all); assert.equal(await status(), was); await page.run(click, '#skclose');
  });

  await t.test('one person and their reports can be shown alone, on every tab', async () => {
    const cards = sel => page.run(sel => [...document.querySelectorAll('#canvas .card[data-id]' + sel)].map(c => c.dataset.id).sort((a, b) => a - b), sel), btn = () => page.run($text, '#treebtn');
    const under = [11, 31, 35, ...people.flatMap((p, i) => p.stream === 1 ? [100 + i] : [])].sort((a, b) => a - b).map(String);   // Lead Person B, their open seats and their people
    await page.size(1200, 900); await page.press('1', 'Shift+1'); await page.run(() => document.activeElement.blur());
    const all = (await cards('')).length, was = await status(); assert.equal(await btn(), 'Everyone ▾');
    // From the list: typing narrows it, Enter takes the first.
    await page.press('p'); assert.equal(await page.run(() => document.activeElement.id), 'treeq'); assert.deepEqual(await page.run(() => [...document.querySelectorAll('#treelist .ol')].slice(0, 3).map(e => e.firstChild.textContent)), ['Everyone', 'Zoe Head', 'Lead Person A']); await clean('the list of managers');
    await page.press(...'person', 'ArrowDown', 'ArrowDown', 'Enter'); assert.equal(await btn(), 'Lead Person B + reports ▾');
    assert.deepEqual(await cards(''), under, 'nobody above them'); assert.equal((await cards('.ctx')).length, 0); await clean('one person\'s reports');
    for (const v of ['2', '3', '4']) { await page.press('Shift+' + v); assert.deepEqual([...new Set(await cards(':not(.ctx)'))].sort((a, b) => a - b), under, v); await clean('one person in view ' + v); }
    await page.press('2'); assert.match(await page.run($text, '#hctot'), new RegExp(`^${under.length} seats`)); await page.press('3'); await page.run(() => { const v = document.querySelector('#pvac'); if (v.checked) v.click(); }); assert.equal((await listed()).length, people.filter(p => p.stream === 1).length + 1);
    // With a directorate as well: both have to fit, and the menu counts within the person's reports.
    await page.run(click, `#dirpop [data-dir="${people[1].dir}"]`); assert.deepEqual((await listed()).map(r => r.Name).sort(), people.filter(p => p.stream === 1 && p.dir === people[1].dir).map(p => p.name).sort());
    await page.press('p', ...'person a', 'Enter'); assert.equal((await listed()).length, 0); await page.press('1'); assert.match(await page.run($text, '#canvas'), /^Nobody to show/); await page.run(click, '[data-unscope]');
    assert.equal((await cards('')).length, all); assert.deepEqual([await btn(), await page.run($text, '#dirbtn')], ['Everyone ▾', 'All directorates ▾']);
    // From the chart: T, or the button, on whoever is selected, and again for everyone.
    await page.press('Shift+1'); await page.run(() => { document.activeElement.blur(); const o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 }; ['pointerdown', 'pointerup', 'click'].forEach(k => document.querySelector('#canvas [data-id="21"]').dispatchEvent(new PointerEvent(k, o))); });
    assert.equal(await page.run($text, '#onlytree'), 'Show only these'); await page.press('t'); assert.equal(await btn(), 'Team 2 ▾'); assert.equal(await page.run($text, '#onlytree'), 'Show everyone'); assert.ok(!(await cards('')).includes('11')); await clean('one team');
    await page.press('t'); assert.equal(await btn(), 'Everyone ▾'); await page.press('t', 'Escape', 't'); assert.equal(await btn(), 'Everyone ▾', 'with nothing selected it shows everyone');
    assert.equal((await cards('')).length, all); assert.equal(await status(), was);
  });

  await t.test('the header keeps to one line, with the chart\'s own controls on the chart', async () => {
    const text = () => page.run(() => ['#treebtn .fl', '#dirbtn .fl'].map(s => { const e = document.querySelector(s), c = e.cloneNode(true), w = e => e.getBoundingClientRect().width; c.style.cssText = 'position:absolute;overflow:visible'; e.after(c); const cut = w(c) > w(e) + .05; c.remove(); return cut; }));   // a fraction of a pixel is enough to cut a word
    for (const w of [1000, 1100, 1200, 1400, 1700]) { await page.size(w, 900);
      for (const k of ['1', '2', '3', '4']) { await page.press(k); await clean(`tab ${k} at ${w}px`); }
      assert.deepEqual(await text(), [false, false], `the filters are readable at ${w}px`); }
    // The page's own font is wider than the one here, so the header is squeezed instead: the file's name gives way, not the filters.
    await page.size(1200, 900); await page.press('1'); for (const px of [60, 90]) { await page.run(px => { document.querySelector('header').style.paddingRight = px + 'px'; }, px); assert.deepEqual(await text(), [false, false], `squeezed by ${px}px`); }
    await page.run(() => { document.querySelector('header').style.paddingRight = ''; });
    // The longest names the filters can show.
    await page.press('1', 'Shift+1'); await page.run(click, '#treebtn'); await page.run(click, '#treelist [data-tree="11"]'); await page.run(click, `#dirpop [data-dir="${people[1].dir}"]`);
    for (const w of [1000, 1100, 1200]) { await page.size(w, 900); await clean(`with both filters at ${w}px`); }
    await page.run(click, '#dirpop [data-dir=""]'); await page.run(click, '#treebtn'); await page.run(click, '#treelist [data-tree=""]');
    // Fit leaves the chart clear of the controls, and the menus open inside the window.
    for (const [w, h] of [[1000, 700], [1700, 1000]]) { await page.size(w, h); await page.run(click, '#zfit');
      assert.ok(await page.run(() => document.querySelector('#canvas').getBoundingClientRect().top >= document.querySelector('#chartbar').getBoundingClientRect().bottom), 'the chart starts below the controls');
      for (const b of ['#hlbtn', '[data-pop=viewpop]']) { await page.run(click, b);
        assert.ok(await page.run(() => { const r = document.querySelector('#chartbar .pop:not(.hidden)').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), `${b} at ${w}x${h}`); await page.run(click, b); } }
  });

  await t.test('Headcount compares the streams, and each number lists its seats', async () => {
    await page.size(1500, 950); await page.run(click, '#tabs [data-tab=head]');
    assert.equal(await page.run($text, '#hctot'), '53 seats = 44 filled + 9 vacant · 4 leaving');
    const rows = () => page.run(() => document.querySelectorAll('#hcbody tr').length), shut = await rows();
    await page.run(click, '#hcbody [data-hopen]'); assert.ok(await rows() > shut); await page.run(click, '#hcbody [data-hopen]'); assert.equal(await rows(), shut);
    await page.run(click, '#hcall'); assert.ok(await rows() > shut); await clean('every team shown');
    const nums = await page.run(() => [...document.querySelectorAll('#out [data-hc]')].map(b => [b.dataset.hc, b.dataset.s, b.dataset.t, +b.textContent]));
    assert.ok(nums.some(([, s, t]) => s && t));
    for (const [what, s, t, n] of nums) {
      await page.run(click, '#tabs [data-tab=head]');
      await page.run((...want) => [...document.querySelectorAll('#out [data-hc]')].find(b => [b.dataset.hc, b.dataset.s, b.dataset.t].join('|') === want.join('|')).click(), what, s, t);
      assert.equal((await listed()).length, n, `${what} in ${s || 'every stream'} ${t}`);
    }
    await page.run(click, '#tabs [data-tab=head]'); await page.run(click, '#hcall'); assert.equal(await rows(), shut);
    await page.run(click, '#hctot [data-hc=filled]'); assert.equal((await listed()).length, 44);
  });

  await t.test('each status in People lists as many as it says, and fits', async () => {
    const chips = await page.run(() => [...document.querySelectorAll('#pstat [data-stat]')].map(b => [b.dataset.stat, +b.querySelector('b').textContent]));
    assert.deepEqual(chips.map(c => c[0]).slice(0, 7), ['', 'Vacant', 'Leaving', 'Starting', 'On probation', 'Manager differs from HR', 'Relocating']);
    for (const w of [1000, 1700]) for (const [s, n] of chips) { await page.size(w, 950); await pickStatus(s); assert.equal((await listed()).length, n, s); await clean(`${s || 'Everyone'} at ${w}px`); }
  });

  await t.test('People lists the HR checks', async () => {
    await pickStatus('On probation');
    assert.match(await page.run($text, '#pnote'), new RegExp(`^${people.filter((p, i) => i % 9 === 1).length} people are on probation`));
    const { threeMonths } = require('./core'), p = people[1], [y, m, d] = threeMonths(p.start).split('-').map(Number);
    const said = `${d} ${new Date(y, m - 1).toLocaleString('en-US', { month: 'short' })}${y === new Date().getFullYear() ? '' : ' ' + y}`;
    const row = (await listed()).find(r => r.Name === p.name);
    assert.equal(row['3 months'], said); assert.equal(row['Manager on the chart'], 'Lead Person B'); assert.match(row['Probation ends ▲'], /170 days$/);

    await pickStatus('Leaving'); const ends = async () => (await listed()).map(r => r['Ends ▲'] || r['Ends ▼']);
    assert.ok((await ends()).every(Boolean)); await page.run(click, '#p-body [data-sort=end]'); assert.match(await page.run($text, '#p-body [data-sort=end]'), /▼/); await ends();

    await pickStatus('Manager differs from HR');
    assert.match(await page.run($text, '#pnote'), /different manager here/);
    const differ = await listed(); assert.ok(differ.every(r => r['Manager in HR'] && r['Manager on the chart'] !== r['Manager in HR']));
    // Under an open seat last, as HR cannot be told about them yet.
    const open = differ.map(r => /^Vacant/.test(r['Manager on the chart'])); assert.ok(open.includes(true)); assert.equal(open.lastIndexOf(false) < open.indexOf(true), true);
    const csv = await page.run(async () => {
      let blob; window.showSaveFilePicker = async () => ({ name: 'm.csv', createWritable: async () => ({ write: async b => { blob = b; }, close: async () => {} }) });
      document.querySelector('#m-csv').click(); for (let i = 0; i < 100 && !blob; i++) await new Promise(r => setTimeout(r, 50));
      return blob.text();
    });
    assert.deepEqual(csv.trim().split('\r\n').slice(1).map(l => l.split(',')[1]), differ.map(r => r.Name));
    await pickStatus('');
  });

  await t.test('the saved workbook opens unchanged, and so does the kept session', async () => {
    const lists = async () => { const out = []; for (const s of ['', 'On probation', 'Manager differs from HR', 'Vacant']) { await pickStatus(s); out.push(await page.run($text, '#loc-body')); } await page.run(click, '#tabs [data-tab=head]'); return [...out, await page.run($text, '#out')]; };
    const before = await lists();
    await page.run(click, `#dirpop [data-dir="${people[1].dir}"]`);   // saving is of everyone, whatever is shown
    const b64 = await page.run(async () => {
      let blob; window.showSaveFilePicker = async () => ({ name: 'saved.xlsx', createWritable: async () => ({ write: async b => { blob = b; }, close: async () => {} }) });
      document.querySelector('#export').click();
      for (let i = 0; i < 100 && !blob; i++) await new Promise(r => setTimeout(r, 50));
      return btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), c => String.fromCharCode(c)).join(''));
    });
    await load('again.xlsx', Buffer.from(b64, 'base64')); await loaded('again.xlsx');
    assert.deepEqual(await lists(), before);
    await page.reload();
    assert.match(await status(), /^again\.xlsx · no changes/);
    assert.deepEqual(await lists(), before);
    assert.deepEqual(page.errors, []);
  });
});
