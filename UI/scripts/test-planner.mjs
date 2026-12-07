// Run from UI/. Set CHROME_PATH when Chrome isn't installed in the default Windows location.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';

const out = await mkdtemp(join(tmpdir(), 'sjsu-planner-'));
const server = await createServer({ envDir: false, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, name) {
  for (let i = 0; i < 160; i++) {
    const value = await fn();
    if (value) return value;
    await delay(125);
  }
  throw new Error('Timed out: ' + name);
}
let chrome, ws, appServer;
try {
  await server.listen();
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0',
    '--user-data-dir=' + join(out, 'profile'), 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  const port = await until(async () => (await readFile(join(out, 'profile', 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'Chrome startup');
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve));
  const pending = new Map(), errors = [], api = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    if (m.method === 'Network.requestWillBeSent' && /\/api\/|supabase\.co/.test(m.params.request.url)) api.push(m.params.request.url);
  });
  let seq = 0;
  const send = async (method, params = {}) => {
    const id = ++seq;
    const reply = new Promise(resolve => pending.set(id, resolve));
    ws.send(JSON.stringify({ id, method, params }));
    const m = await reply;
    if (m.error) throw new Error(JSON.stringify(m.error));
    return m.result;
  };
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const visible = 'Array.from(document.querySelectorAll("button")).filter(b => b.offsetWidth && !b.disabled)';
  const click = (label, attr = false) => until(() => evaluate('(() => {const b=' + visible + '.find(b => ' +
    (attr ? 'b.getAttribute("aria-label")' : 'b.textContent.trim()') + ' === ' + JSON.stringify(label) +
    '); if(b){b.click();return true}})()'), label);
  const check = expression => until(() => evaluate(expression), expression);
  async function search(query) {
    await check('document.querySelector("input[aria-label]")?.offsetWidth');
    await evaluate('(() => {const input=document.querySelector("input[aria-label]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,' + JSON.stringify(query) + ');input.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await click('Search');
  }
  const metrics = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const screenshot = async name => writeFile(join(out, name + '.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: out });
  await metrics(1280, 900); await send('Page.navigate', { url });
  await click('Find classes'); await search('AE 112'); await click('Add AE 112 #47846 to Plan A', true);
  await search('AAS 1'); await click('Add AAS 1 #47831 to Plan A', true); await click('View plan (2) →');
  await check('document.querySelector(".sp-alert")?.textContent.includes("Tue 12:00pm – 1:15pm")');
  await screenshot('desktop');
  await click('Copy to Plan B'); await click('Remove AE 112 47846', true);
  await click('Find classes'); await search('AE 112'); await click('Add AE 112 #50086 to Plan B', true);
  await click('View plan (2) →'); await check('!document.querySelector(".sp-alert")');
  await click('Make preferred'); await click('Compare plans');
  await check('document.querySelector(".sp-compare")?.textContent.includes("1 overlap")');
  await send('Page.reload'); await click('Export Plan B'); await click('Download calendar (.ics)');
  const ics = await until(() => readFile(join(out, 'fall-2026-plan-B.ics'), 'utf8').catch(() => ''), 'calendar download');
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 4);
  assert.match(ics, /DTSTART;TZID=America\/Los_Angeles:20260819T120000/);
  await metrics(390, 844); await check('document.querySelector(".sp-mobile")?.offsetWidth > 0');
  await check('document.documentElement.scrollWidth <= window.innerWidth');
  await click('Find classes');
  await search('AE 112');
  await check('document.querySelector("#reg-panel-classes ul")?.innerText.includes("#50086")');
  await check('document.querySelector("#reg-panel-classes").scrollWidth <= document.querySelector("#reg-panel-classes").clientWidth');
  await screenshot('class-search-phone');
  await click('View plan (2) →');
  await screenshot('phone'); await click('Plan A');
  await check('document.querySelector(".sp-alert")?.textContent.includes("#47846")');
  await click('Deadlines');
  await click('Watch Last Day of Instruction', true);
  await click('Academic calendar');
  await check(`document.querySelector('[aria-label="Watch Last Day of Instruction"]').getAttribute("aria-pressed") === "true"`);
  await click('Watch Culminating Activities & Final Examinations**', true);
  await send('Page.reload'); await click('Watchlist');
  await check('document.querySelectorAll("#reg-panel-watchlist li").length === 2');
  const sources = await evaluate('Array.from(document.querySelectorAll("#reg-panel-watchlist li:first-child a"), a => a.href)');
  assert.equal(sources.length, 2);
  assert.ok(sources.every(url => url.startsWith('https://www.sjsu.edu/')));
  await evaluate('document.querySelectorAll("#reg-panel-watchlist li input")[1].click()');
  await click('Export selected (1)');
  const deadlines = await until(() => readFile(join(out, 'sjsu-watched-deadlines.ics'), 'utf8').catch(() => ''), 'deadline download');
  const unfolded = deadlines.replace(/\r\n /g, '');
  assert.equal(unfolded.match(/BEGIN:VEVENT/g)?.length, 2);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20261209\r\nDTEND;VALUE=DATE:20261212/);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20261214\r\nDTEND;VALUE=DATE:20261216/);
  assert.ok(unfolded.includes('URL:https://www.sjsu.edu/classes/calendar/2026-2027.php'));
  assert.ok(!unfolded.includes('Last Day of Instruction'));
  await check('document.documentElement.scrollWidth <= window.innerWidth');
  await screenshot('watchlist-phone');
  await click('Remove Last Day of Instruction from watchlist', true);
  await check('document.querySelectorAll("#reg-panel-watchlist li").length === 1');
  assert.deepEqual(errors, []); assert.deepEqual(api, []);
  // Exercise the normal app entry and its guest/registration HTTP contracts on loopback.
  const term = { term: 'fall-2026', label: 'Fall 2026', loaded: true };
  const nextTerm = { term: 'spring-2027', label: 'Spring 2027', loaded: true };
  const sample = JSON.parse(await readFile(new URL('../src/registration/planner/sample.json', import.meta.url), 'utf8'));
  const routes = {
    '/api/guest/session': { token: 'test-guest', expires_in: 3600, guest_id: 'planner-browser-test' },
    '/api/registration/terms': { today: '2026-09-01', this: term, next: nextTerm, terms: [term, nextTerm] },
    '/api/registration/deadlines': { ...term, status: 'ok', events: [] },
    '/api/registration/classes': { ...term, status: 'ok', classes: sample.filter(s => s.course_key === 'AE 112'), has_more: false, mysjsu_url: 'https://my.sjsu.edu/' },
  };
  appServer = await createServer({
    envDir: false, cacheDir: join(out, 'app-cache'), server: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://127.0.0.1:54321'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('local-test-key'),
      'import.meta.env.VITE_API_BASE': JSON.stringify('/mock'),
    },
    plugins: [{ name: 'planner-test-api', configureServer(srv) {
      srv.middlewares.use('/mock', (req, res) => {
        const route = req.url.split('?')[0];
        const allowed = route === '/api/guest/session' || req.headers.authorization === 'Bearer test-guest';
        res.writeHead(allowed && routes[route] ? 200 : 403, { 'Content-Type': 'application/json' });
        let payload = routes[route];
        if (route === '/api/registration/deadlines') {
          const t = req.url.includes('spring-2027') ? nextTerm : term;
          const date = t === nextTerm ? '2027-05-17' : '2026-12-07';
          payload = { ...t, status: 'ok', snapshot: { source_url: 'https://www.sjsu.edu/registrar/calendar/' + t.term + '.php' },
            events: [{ category: 'registrar', label_raw: 'Last Day of Instruction', start_date: date, end_date: date, date_raw: date, passed: false }] };
        }
        res.end(JSON.stringify(allowed ? payload : {}));
      });
    } }],
  });
  await appServer.listen();
  await metrics(1280, 900);
  await send('Page.navigate', { url: 'http://127.0.0.1:' + appServer.httpServer.address().port });
  await click('Continue as a guest'); await click('Registration Info'); await click('Schedule Planner');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("[id^=reg-tab-]"), node => node.textContent.trim())'),
    ['Deadlines', 'Watchlist', 'Class search', 'Schedule Planner']);
  await click('Find classes'); await search('AE 112'); await click('Add AE 112 #47846 to Plan A', true);
  assert.equal(await evaluate('document.querySelector("#reg-panel-classes").innerText.includes("Final exam")'), false);
  await click('View plan (1) \u2192');
  await check('document.querySelector(".sp-sections")?.textContent.includes("47846")');
  await click('Deadlines'); await click('Watch Last Day of Instruction', true);
  await check('Boolean(document.querySelector("select[aria-label=Term] option[value=spring-2027]"))');
  await evaluate('(() => { const term = document.querySelector("select[aria-label=Term]"); term.value = "spring-2027"; term.dispatchEvent(new Event("change", { bubbles: true })); })()');
  await click('Watch Last Day of Instruction', true);
  await click('Watchlist');
  await check('document.querySelectorAll("#reg-panel-watchlist li").length === 2');
  assert.match(await evaluate('document.querySelector("#reg-panel-watchlist").innerText'), /Spring 2027/);
  assert.match(await evaluate('document.querySelector("#reg-panel-watchlist").innerText'), /Fall 2026/);
  await screenshot('watchlist-desktop');
  assert.deepEqual(errors, []);
  console.log('PASS: search, second-meeting conflict, copy, swap, comparison, preferred plan, refresh, .ics download and phone layout. Artifacts: ' + out);
} finally {
  ws?.close(); chrome?.kill(); await appServer?.close(); await server.close();
}
