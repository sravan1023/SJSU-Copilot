// Temporary: drive headless Chrome over CDP against the harness; print console,
// exceptions, failed requests, the harness log, and save a screenshot.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2];
const Q = process.argv[3] || '';
const SIZE = (process.argv[4] || '1280,800').split(',').map(Number);
const NAME = process.argv[5] || 'shot';
const WAIT = Number(process.argv[6] || 15000);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const server = await createServer({ configFile: path.resolve('vite.config.js'), server: { port: 5179, strictPort: true, host: 'localhost' }, logLevel: 'error' });
await server.listen();

const chrome = spawn(CHROME, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars',
  '--remote-debugging-port=9333', `--user-data-dir=${OUT}/profile-cdp`, `--window-size=${SIZE.join(',')}`, 'about:blank',
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try {
    const list = await (await fetch('http://127.0.0.1:9333/json')).json();
    target = list.find((t) => t.type === 'page');
  } catch { /* not up yet */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
const out = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result ?? msg.error); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (!/vite\]|React DevTools/.test(text)) out.push(`console.${msg.params.type}: ${text.slice(0, 300)}`);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    out.push(`EXCEPTION: ${(d.exception?.description || d.text).slice(0, 400)}`);
  } else if (msg.method === 'Network.loadingFailed') {
    out.push(`NET FAIL: ${msg.params.errorText} ${msg.params.type} ${(reqs.get(msg.params.requestId) || '').slice(0, 120)}`);
  } else if (msg.method === 'Network.requestWillBeSent') {
    reqs.set(msg.params.requestId, msg.params.request.url);
  } else if (msg.method === 'Network.responseReceived') {
    const u = msg.params.response.url;
    if (/openfreemap|worker|maplibre/.test(u)) out.push(`NET ${msg.params.response.status} ${u.slice(0, 120)}`);
  }
});
const reqs = new Map();
await send('Runtime.enable');
await send('Network.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: SIZE[0], height: SIZE[1], deviceScaleFactor: 1, mobile: SIZE[0] < 600 });
await send('Page.navigate', { url: `http://localhost:5179/zz-map-harness/index.html${Q}` });
await sleep(WAIT);
if (process.argv[7] === 'food') {
  await send('Runtime.evaluate', { expression: "document.getElementById('map-tab-food').click()" });
  await sleep(8000);
  const panel = await send('Runtime.evaluate', { expression: "document.getElementById('map-panel')?.innerText.slice(0, 600) + '\\n[food pins on map: ' + document.querySelectorAll('.food-pin').length + ', hidden: ' + document.querySelectorAll('.food-pin.is-hidden').length + ']'", returnByValue: true });
  console.log('--- food panel\n' + panel?.result?.value);
}
const logRes = await send('Runtime.evaluate', { expression: "document.getElementById('harness-log')?.textContent || ''", returnByValue: true });
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(`${OUT}/${NAME}.png`, Buffer.from(shot.data, 'base64'));
console.log('--- harness log\n' + logRes?.result?.value);
console.log('--- console/network\n' + out.slice(0, 60).join('\n'));
ws.close();
chrome.kill();
await server.close();
process.exit(0);
