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
    c.querySelectorAll('.nm,.ti,.me,.tag,.nt,.seats').forEach(e => { const r = box(e); if (r.right > b.right + 1 || r.left < b.left - 1 || r.bottom > b.bottom + 1) out.push(`${name(e)} spills out of card ${name(c)}`); }); });
  const cards = [...document.querySelectorAll('#canvas .card')].filter(seen).map(e => [e, box(e)]);
  cards.forEach(([a, r], i) => cards.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) out.push(`card ${name(a)} overlaps ${name(b)}`); }));
  const panels = ['#side', '#zoombox', 'header', '#dock'].map(s => document.querySelector(s)).filter(e => e && seen(e)).map(e => [e.id, box(e)]);
  panels.forEach(([a, r], i) => { if (r.left < 0 || r.right > innerWidth) out.push(`#${a} runs off the window`);
    panels.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) out.push(`#${a} covers #${b}`); }); });
  document.querySelectorAll('#canvas .tn').forEach(e => { if (seen(e) && e.offsetWidth < 70 && e.offsetHeight > 60) out.push(`the name ${name(e)} is squeezed to ${e.offsetWidth}px`); });
  document.querySelectorAll('#canvas .tn').forEach(e => { if (!seen(e) || !e.firstChild) return; const t = document.createRange(); t.selectNodeContents(e);
    e.textContent.split(/\s+/).filter(w => w.length > 3 && w.length < 19).forEach(w => { const i = e.firstChild.textContent.indexOf(w); if (i < 0) return; t.setStart(e.firstChild, i); t.setEnd(e.firstChild, i + w.length); if (t.getClientRects().length > 1) out.push(`the name ${name(e)} breaks inside "${w}"`); }); });
  const side = document.querySelector('#side'); if (seen(side) && side.scrollWidth > side.clientWidth) out.push('the side panel is wider than its box');
  document.querySelectorAll('.tbl,.stbl').forEach(e => { if (seen(e) && innerWidth >= 1700 && e.scrollWidth > e.clientWidth + 1) out.push(`a table needs ${e.scrollWidth}px and has ${e.clientWidth}px: ${name(e)}`); });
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
  await load('sample.xlsx', await workbook().arrayBuffer()); await loaded('sample.xlsx');

  await t.test('an HR update applies', async () => {
    await load('hr.csv', hrCSV);
    await until('the HR dialog', () => page.run(() => document.querySelector('#hrdlg').open));
    assert.deepEqual(page.errors, []);
    await page.run(click, '#hrok');
    await until('the update', async () => !(await status()).includes('no changes'));
  });

  for (const [w, h] of [[1000, 800], [1200, 900], [1700, 1000]]) {
    await page.size(w, h);
    for (const view of ['org', 'logical', 'dir']) await t.test(`${view} view at ${w}px`, async () => {
      await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, `[data-view=${view}]`);
      assert.ok(await page.run(() => document.querySelectorAll('#canvas .card').length) > 0);
      if (view === 'dir') assert.ok(await page.run(() => document.querySelector('#canvas').offsetWidth) < 4000, 'the Directorate view wraps into rows');
      await clean('nothing selected');
      // Fonts come from the network, which the test has none of, so a long name in a small window stands in for wider text.
      for (const id of ['116', '100']) {   // a long name, and long tags
        await page.run(id => { const c = document.querySelector(`#canvas .card[data-id="${id}"]`) || document.querySelector('#canvas .card'); const o = { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 5 }; ['pointerdown', 'pointerup', 'click'].forEach(k => c.dispatchEvent(new PointerEvent(k, o))); }, id);
        assert.equal(await page.run(() => document.querySelector('#skpanel').checkVisibility() && document.querySelector('#selbar').checkVisibility()), true, 'a person can be selected');
        await clean('someone selected');
      }
    });
    for (const tab of ['time', 'head', 'people', 'skills']) await t.test(`${tab} tab at ${w}px`, async () => {
      await page.run(click, `#tabs [data-tab=${tab}]`); await clean(tab);
    });
  }

  // The sample has five people starting in 20 days and four leaving in 40.
  await t.test('the chart, timeline and seat count show the same day', async () => {
    const filled = async () => { const out = [];
      for (const tab of ['chart', 'time', 'head']) out.push(await page.run(tab => { document.querySelector(`#tabs [data-tab=${tab}]`).click();
        const n = s => parseInt(document.querySelector(s).textContent);
        return tab === 'chart' ? [n('#tally'), document.querySelectorAll('#canvas .card:not(.unfilled)').length] : tab === 'time' ? [n('#story'), [...document.querySelectorAll('.ot .ct')].reduce((s, e) => s + parseInt(e.textContent), 0)]
          : [n('#seath'), document.querySelectorAll('#seatbl .seat:not(.hollow)').length]; }, tab));
      assert.equal(new Set(out.flat()).size, 1, JSON.stringify(out)); return out[0][0]; };
    const next = async () => { await page.run(click, '#dock .dnext'); await page.run(() => new Promise(r => requestAnimationFrame(() => setTimeout(r)))); };
    await page.run(click, '#tabs [data-tab=chart]'); await page.run(click, '[data-view=org]');
    const soon = people.filter(p => p.start && new Date(p.start) > new Date()).length, going = people.filter(p => p.end).length, now = await filled();
    assert.ok(soon && going, 'the sample has starters and leavers');
    await next(); assert.equal(await filled(), now + soon); await clean('after the starters');
    await next(); assert.equal(await filled(), now + soon - going);
    await page.run(click, '#tabs [data-tab=chart]'); assert.match(await page.run($text, '#canvas'), /Empty since .*Was /); await clean('after the leavers');
    await page.run(click, '#dock .dprev'); await page.run(click, '#dock .dprev'); await page.run(() => new Promise(r => requestAnimationFrame(() => setTimeout(r))));
    assert.match(await page.run($text, '#dock .dayh'), /^Today/); assert.equal(await filled(), now);
  });

  await t.test('every level shows every seat, and each colouring adds up', async () => {
    await page.run(click, '#tabs [data-tab=chart]');
    const total = +(await page.run($text, '#tally')).match(/of (\d+)/)[1];
    for (const view of ['org', 'logical', 'dir']) { await page.run(click, `[data-view=${view}]`); const left = [];
      for (const level of ['people', 'teams', 'streams']) {
        await page.run(click, `#levels [data-level=${level}]`); await clean(view + ' open to ' + level);
        assert.equal(await page.run(l => document.querySelector(`#levels [data-level=${l}]`).classList.contains('on'), level), true, level + ' is marked');
        const [cards, seats] = await page.run(() => ['#canvas .card', '#canvas .card, #canvas .seats .seat'].map(s => document.querySelectorAll(s).length));
        left.push(cards); if (view === 'org') assert.equal(seats, total, level);
      }
      assert.ok(left[0] > left[1] && left[1] >= left[2], view + ' closes up: ' + left);
      await page.run(click, '#levels [data-level=people]');
    }
    await page.run(click, '[data-view=org]');
    // Each card says what it is twice: the stripe is the colour the key gives, and the fill marks a change.
    for (const theme of ['light', 'dark']) {
      const seen = await page.run(theme => {
        document.documentElement.dataset.theme = theme;
        const css = getComputedStyle, key = Object.fromEntries([...document.querySelectorAll('#rolekey .rk')].map(b => [b.textContent.trim().replace(/\s*\d+$/, ''), css(b.querySelector('.seat,i')).backgroundColor]));
        return { key, cards: [...document.querySelectorAll('#canvas .card')].map(c => ({ text: c.textContent, stripe: css(c).borderLeftColor, fill: css(c).backgroundColor, mono: (c.querySelector('.mono') || {}).title })) };
      }, theme);
      const fills = re => [...new Set(seen.cards.filter(c => re.test(c.text)).map(c => c.fill))];
      const groups = [/Open seat/, /Ends \d/, /Start(s|ed) \d/].map(fills); groups.push([...new Set(seen.cards.filter(c => !/Open seat|Ends \d|Start(s|ed) \d/.test(c.text)).map(c => c.fill))]);
      groups.forEach(g => assert.equal(g.length, 1, theme + ' has one fill for each: ' + JSON.stringify(groups)));
      assert.equal(new Set(groups.flat()).size, 4, theme + ' fills differ: ' + groups);
      for (const c of seen.cards.filter(c => c.mono)) assert.equal(c.stripe, seen.key[c.mono], theme + ' ' + c.text);
    }
    await page.run(() => { delete document.documentElement.dataset.theme; });
    for (const by of ['loc', 'status', 'role']) {
      await page.run(by => { const c = document.querySelector('#colourby'); c.value = by; c.dispatchEvent(new Event('change')); }, by); await clean('coloured by ' + by);
      await page.run(click, '#rolekey button.rk'); assert.match(await page.run($text, '#hlcount'), /^[1-9]\d* of/); await page.run(click, '#hlclear');
    }
  });

  await t.test('Headcount lists the HR checks', async () => {
    assert.match(await page.run($text, '#m-note'), /different manager here/);
    assert.match(await page.run($text, '#p-note'), new RegExp(`^${people.filter((p, i) => i % 9 === 1).length} people are on probation`));
  });

  await t.test('the saved workbook opens unchanged, and so does the kept session', async () => {
    const lists = () => page.run(() => { document.querySelector('#tabs [data-tab=head]').click(); return ['#m-note', '#m-body', '#p-note', '#p-body', '#d-body'].map(s => document.querySelector(s).textContent); });
    const before = await lists();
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
