// Run from UI/. Set CHROME_PATH to use a different Chrome installation.
// The real Degree Progress page runs against a loopback profile API.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const studentId = '9a2cb3d8-8e80-4a8f-9fce-854b126047c1';
const preview = process.argv.includes('--preview');
let details = {
  degree_progress: {
    version: 1,
    choices: { plan: 'project' },
    load: 3,
    updated_at: new Date().toISOString().slice(0, 10),
    courses: Object.fromEntries([
      'CMPE 252', 'CMPE 257', 'ISE 201', 'CMPE 294', 'CMPE 258', 'CMPE 256',
      'CMPE 260', 'CMPE 295A', 'CMPE 255', 'CMPE 259', 'CMPE 295B',
    ].map(code => [code, code === 'CMPE 295B' || (preview && code === 'CMPE 257') ? 'taking' : 'done'])),
  },
};
const api = createHttpServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.end();
  if (!req.url.startsWith('/rest/v1/profile_audience_details')) {
    res.statusCode = 404;
    return res.end('{}');
  }
  if (req.method === 'POST') {
    const body = [];
    for await (const chunk of req) body.push(chunk);
    details = JSON.parse(Buffer.concat(body)).details;
    return res.end('{}');
  }
  return res.end(JSON.stringify([{ details }]));
});

async function until(action, description) {
  for (let attempt = 0; attempt < 160; attempt++) {
    const result = await action();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  throw new Error(description + ' timed out');
}

let vite, chrome, socket;
try {
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  const pagePath = '/degree-progress-test';
  const modulePath = '/degree-progress-test-entry.js';
  const fixture = [
    "import React from 'react';",
    "import { createRoot } from 'react-dom/client';",
    "import DegreeProgressPage from '/src/degreeProgress/DegreeProgressPage.jsx';",
    "import '@fontsource-variable/public-sans/index.css';",
    "import '@fontsource/ibm-plex-mono/400.css';",
    "import '/src/index.css';",
    "const props = { user: { id: '" + studentId + "' }, profile: { major: 'MSAI', class_standing: 'Graduate' } };",
    "createRoot(document.querySelector('#root')).render(React.createElement(DegreeProgressPage, props));",
  ].join('\n');
  vite = await createServer({
    envDir: false,
    server: { host: '127.0.0.1', port: preview ? 5186 : 0, strictPort: true },
    logLevel: 'error',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://127.0.0.1:' + api.address().port),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('local-browser-test-key'),
      'import.meta.env.VITE_API_BASE': JSON.stringify('/mock'),
    },
    plugins: [{
      name: 'degree-progress-browser-test',
      configureServer(server) {
        server.middlewares.use(pagePath, async (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(await server.transformIndexHtml(pagePath, '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Degree Progress preview</title></head><body><div id="root"></div><script type="module" src="' + modulePath + '"></script></body></html>'));
        });
      },
      resolveId(id) { if (id === modulePath) return id; },
      load(id) { if (id === modulePath) return fixture; },
    }],
  });
  await vite.listen();
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port + pagePath;
  if (preview) {
    console.log('Degree Progress preview (sample data): ' + url);
    await new Promise(resolve => process.once('SIGINT', resolve));
  } else {
    const profile = await mkdtemp(join(tmpdir(), 'sjsu-degree-test-'));
    chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
      '--headless=new', '--no-first-run', '--remote-debugging-port=0',
      '--user-data-dir=' + profile, 'about:blank',
    ], { windowsHide: true, stdio: 'ignore' });
    const startupError = new Promise((_, reject) => chrome.once('error', reject));
    const port = await Promise.race([startupError, until(async () => {
      const devtools = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
      return devtools.split('\n')[0];
    }, 'Chrome startup')]);
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
    socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });

    const pending = new Map();
    const errors = [];
    let sequence = 0;
    socket.addEventListener('message', ({ data }) => {
      const reply = JSON.parse(data);
      if (reply.method === 'Runtime.exceptionThrown') errors.push(reply.params.exceptionDetails.text);
      const resolve = pending.get(reply.id);
      if (!resolve) return;
      pending.delete(reply.id);
      resolve(reply);
    });
    async function send(method, params = {}) {
      const id = ++sequence;
      const result = new Promise(resolve => pending.set(id, resolve));
      socket.send(JSON.stringify({ id, method, params }));
      const reply = await result;
      if (reply.error) throw new Error(reply.error.message);
      return reply.result;
    }
    async function evaluate(expression) {
      const reply = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
      return reply.result.value;
    }
    const shows = (selector, text) => until(
      () => evaluate('document.querySelector(' + JSON.stringify(selector) + ')?.textContent.includes(' + JSON.stringify(text) + ')'),
      selector + ' showing ' + text,
    );
    async function changeCourse(status) {
      const selector = '#dp-req-core [aria-label="CMPE 257 status"] button';
      const changed = await evaluate('(() => { const button = Array.from(document.querySelectorAll(' + JSON.stringify(selector) + '))'
        + '.find(option => option.textContent.trim() === ' + JSON.stringify(status) + '); button?.click(); return !!button; })()');
      assert.equal(changed, true);
    }

    const headline = '[aria-label="Progress"] p';
    const coreCard = '#dp-req-core';
    const coreSummary = '#dp-toggle-core';
    const secondRequirement = '[aria-label="Requirements"] > li:nth-child(2) button[aria-expanded]';
    async function click(selector) {
      const found = await evaluate('(() => { const button = document.querySelector(' + JSON.stringify(selector) + '); button?.click(); return !!button; })()');
      assert.equal(found, true);
    }
    async function viewport(width, height) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    }
    async function screenshot(name) {
      const { data } = await send('Page.captureScreenshot');
      await writeFile(join(profile, name + '.png'), Buffer.from(data, 'base64'));
    }
    await send('Runtime.enable');
    await send('Page.enable');
    await viewport(1280, 900);
    await send('Page.navigate', { url });
    await shows(headline, '30 of 33 units completed');
    await shows(coreSummary, '9 / 9');
    assert.equal(await evaluate('document.querySelector(' + JSON.stringify(secondRequirement) + ').getAttribute("aria-expanded")'), 'false');
    await changeCourse('Taking');
    await shows(headline, '27 of 33 units completed');
    await shows(headline, '6 in progress');
    await shows(coreSummary, '6 / 9');
    await shows(coreCard, '3 units in progress');
    assert.equal(await evaluate('document.querySelector("#dp-toggle-core").getBoundingClientRect().height === document.querySelector('
      + JSON.stringify(secondRequirement) + ').getBoundingClientRect().height'), true);
    await until(() => details.degree_progress.courses['CMPE 257'] === 'taking', 'Taking status save');
    await screenshot('desktop');
    await viewport(390, 844);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    await screenshot('phone');
    await click(secondRequirement);
    assert.equal(await evaluate('document.querySelector("#dp-req-core").hidden'), true);
    await click(coreSummary);
    assert.equal(await evaluate('document.querySelector("#dp-req-core").hidden'), false);
    const nav = '[aria-label="Degree Progress views"]';
    await click(nav + ' button:nth-child(2)');
    await shows('[aria-label="Next semester"]', 'Every requirement here is covered');
    await click(nav + ' button:first-child');
    await shows(coreCard, '3 units in progress');
    await send('Page.reload');
    await shows(headline, '27 of 33 units completed');
    await shows(coreSummary, '6 / 9');
    assert.equal(await evaluate('document.querySelector(' + JSON.stringify(coreCard) + ').hidden'), false);
    await changeCourse('Done');
    await shows(headline, '30 of 33 units completed');
    await shows(coreSummary, '9 / 9');
    await until(() => details.degree_progress.courses['CMPE 257'] === 'done', 'Done status save');
    assert.deepEqual(errors, []);
    console.log('PASS: totals, accordion, separate plan, save and reload. Screenshots: ' + profile);
  }
} finally {
  socket?.close();
  chrome?.kill();
  await vite?.close();
  api.close();
}
