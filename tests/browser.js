// Opens index.html in a hidden Edge or Chrome that is already installed, over the DevTools protocol, so nothing has to be
// added to the repo. It uses its own empty profile and has no network. Set BROWSER to use another Chromium.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PLACES = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(what, fn, ms = 15000) {
  for (const end = Date.now() + ms; ;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Gave up waiting for ' + what); await sleep(50); }
}

// -> {run(fn, ...args): runs fn in the page and returns its result, press(...keys): real key presses, such as 'a', 'Enter',
// 'Ctrl+f' or 'Shift+1', size(w, h), reload(), errors, close()}
async function openPage(file = path.join(__dirname, '..', 'index.html')) {
  const exe = PLACES.find(p => p && fs.existsSync(p));
  if (!exe) throw new Error('No Edge or Chrome found. Set BROWSER to the path of one.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'orgcharter-test-'));
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--disable-extensions', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise(r => proc.once('exit', r));
  let ws;
  const close = async () => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
    await Promise.race([gone, sleep(3000)]); if (proc.exitCode === null) proc.kill();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  };
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await until('the browser to start', () => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').split('\n')[0]);
    const page = await until('a page', async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'));
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('Could not connect to the browser')); });
    const waiting = {}, errors = []; let id = 0;
    ws.onmessage = ({ data }) => { const m = JSON.parse(data), p = m.params;
      if (waiting[m.id]) { const [ok, no] = waiting[m.id]; delete waiting[m.id]; m.error ? no(new Error(m.error.message)) : ok(m.result); }
      if (m.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')); };
    const send = (method, params = {}) => new Promise((ok, no) => { waiting[++id] = [ok, no]; ws.send(JSON.stringify({ id, method, params })); });
    const run = async (fn, ...args) => {
      const r = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const NAMED = { Backspace: 8, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 }, SHIFTED = { 1: '!', 2: '@', 3: '#', 4: '$', '/': '?' };
    const press = async (...keys) => { for (const combo of keys) {
      const parts = combo.split('+'), base = parts.pop(), ctrl = parts.includes('Ctrl'), shift = parts.includes('Shift'), key = shift && SHIFTED[base] || base;
      const code = NAMED[base] ? base : /\d/.test(base) ? 'Digit' + base : base === '/' ? 'Slash' : 'Key' + base.toUpperCase(), vk = NAMED[base] || (base === '/' ? 191 : base.toUpperCase().charCodeAt(0));
      const text = ctrl ? undefined : base === 'Enter' ? '\r' : NAMED[base] ? undefined : key, ev = { key, code, windowsVirtualKeyCode: vk, modifiers: (parts.includes('Alt') ? 1 : 0) + (ctrl ? 2 : 0) + (shift ? 8 : 0) };
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...ev, text }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...ev }); } };
    // Marks the page being left, so that one is never taken for the new one.
    const go = async (method, params) => {
      await run(() => { window.leaving = true; }); await send(method, params);
      await until('the page to load', () => run(() => !window.leaving && location.protocol === 'file:' && document.readyState === 'complete').catch(() => false));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await go('Page.navigate', { url: pathToFileURL(file).href });
    return { run, press, errors, close, reload: () => go('Page.reload'), size: (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }) };
  } catch (e) { await close(); throw e; }
}
module.exports = { openPage, until };
