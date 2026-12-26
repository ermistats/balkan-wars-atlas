// chrome.mjs: the installed Chrome, driven over the DevTools protocol with nothing but node's own WebSocket and fetch
// (node 22+). Shared by the tools that photograph or measure the app.
//   const c = await launch({width, height, dpr, headful, args});
//   c.send(method, params)   a raw protocol call
//   c.ev(code, timeout)      run the body of an async function in the page, get its value back
//   c.open(url, ready)       load the app and wait until `ready` (a JS expression) is true
//   c.shot(options)          a PNG of the window as Chrome's compositor produced it, base64
//   c.on(method, fn)         listen to a protocol event;  c.errors: exceptions and console errors so far
//   c.close()
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// --name value pairs and bare --flags
export const options = (argv = process.argv.slice(2)) => Object.fromEntries(argv.reduce((a, x, i, all) =>
  (x.startsWith('--') && a.push([x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]), a), []));

const PATHS = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];

export async function launch({width = 1440, height = 900, dpr = 1, headful = false, args = []} = {}){
  const exe = PATHS.find(p => p && existsSync(p));
  if (!exe) throw new Error('Chrome not found: set CHROME to its path');
  const profile = mkdtempSync(join(tmpdir(), 'atlas-chrome-'));
  // port 0: Chrome picks a free one and says so on stderr, so any number of these can run at once
  const proc = spawn(exe, [...(headful ? [] : ['--headless=new']), '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', `--window-size=${width},${height}`,
    ...args, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
  const port = await new Promise((res, rej) => {
    let s = ''; const t = setTimeout(() => rej(new Error('Chrome did not start')), 30000);
    proc.stderr.on('data', d => { s += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(s); if (m){ clearTimeout(t); res(+m[1]); } });
    proc.on('exit', () => rej(new Error('Chrome closed at start')));
  });
  let page = null;
  for (let t = 0; t < 80 && !page; t++){
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === 'page'); } catch {}
    if (!page) await sleep(150);
  }
  if (!page) throw new Error('no page in Chrome');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const wait = new Map(), subs = new Map(), errors = [];
  const on = (m, f) => subs.set(m, [...(subs.get(m) || []), f]);
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)){ const w = wait.get(d.id); wait.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); }
    else if (d.method) (subs.get(d.method) || []).forEach(f => f(d.params));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, {res, rej}); ws.send(JSON.stringify({id: i, method, params})); });
  const ev = async (code, timeout = 120000) => {
    const r = await send('Runtime.evaluate', {expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, timeout});
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 800));
    return r.result.value;
  };
  on('Runtime.exceptionThrown', p => errors.push((p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 300)));
  on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ').slice(0, 300)); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: dpr, mobile: false});
  return {
    send, ev, on, errors, sleep,
    shot: async (o = {}) => (await send('Page.captureScreenshot', {format: 'png', ...o})).data,
    open: async (url, ready = `performance.getEntriesByName('bw:ready').length`) => {
      await send('Page.navigate', {url});
      await ev(`for (let i = 0; i < 900; i++){ try { if (${ready}) return; } catch (_){} await new Promise(r => setTimeout(r, 100)); } throw new Error('the app did not start');`, 100000);
    },
    close: async () => {
      const gone = new Promise(r => proc.on('exit', r));
      ws.close(); proc.kill(); await Promise.race([gone, sleep(3000)]);
      try { rmSync(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}); } catch {}
    },
  };
}
