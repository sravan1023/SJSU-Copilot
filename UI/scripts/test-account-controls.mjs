// Run from UI/. The real Settings UI uses a loopback Auth, database, and API fixture.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const userId = '55555555-5555-4555-8555-555555555555';
const email = 'fixture@sjsu.edu';
const user = {
  id: userId, email, email_confirmed_at: '2026-01-01', created_at: '2026-01-01', last_sign_in_at: '2026-01-02',
  app_metadata: { provider: 'email' }, user_metadata: {},
};
const profile = { id: userId, email, full_name: 'Fixture Student', active_audience: 'student', onboarded_at: '2026-01-01' };
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 }), 'fixture'].join('.');
const session = {
  access_token: token,
  refresh_token: 'fixture-refresh-token',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  expires_in: 3600,
  token_type: 'bearer',
  user,
};
const calls = [];
const chatRequests = [];
const signOutScopes = [];
let profileUnavailable = false;
let purgeCount = 0;
let deleted = false;
let savedMemory = true;
let googleAttempts = 0;
let activeUser = user;
let appOrigin;
const googleUser = { ...user, app_metadata: { provider: 'google', providers: ['google', 'email'] } };
const api = createHttpServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.end();
  const path = req.url.split('?')[0];
  if (path === '/api/memory/features') {
    assert.equal(req.headers.authorization, 'Bearer ' + token);
    return res.end('{"enabled":true,"learning":false,"summaries":false,"recall":false,"import":false}');
  }
  if (path === '/api/memory') {
    assert.equal(req.headers.authorization, 'Bearer ' + token);
    if (req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const data = JSON.parse(Buffer.concat(chunks).toString());
      assert.equal(data.action, 'settings');
      savedMemory = data.saved_memories;
      return res.end('{}');
    }
    return res.end(JSON.stringify({ items: [], settings: { saved_memories: savedMemory }, summaries: [] }));
  }
  if (path === '/api/guest/session') {
    return res.end('{"token":"fixture-guest-token","guest_id":"fixture-guest","expires_in":3600}');
  }
  if (path === '/api/registration/terms') {
    return res.end(JSON.stringify({
      today: '2026-12-01', terms: [],
      this: { term: 'fall-2026', label: 'Fall 2026', loaded: true },
      next: { term: 'spring-2027', label: 'Spring 2027', loaded: false },
    }));
  }
  if (path === '/api/registration/deadlines') {
    const term = new URL(req.url, 'http://127.0.0.1').searchParams.get('term');
    const dates = [
      ['registrar', 'First Day of Instruction', 'Aug. 19', '2026-08-19', '2026-08-19', 'instruction_first_day'],
      ['registrar', 'Grades Finalized', 'Jan. 12', '2027-01-12', '2027-01-12', 'grades_finalized'],
      ['registrar', 'Grades Due from Faculty', 'Dec. 18', '2026-12-18', '2026-12-18', 'grades_due'],
      ['registrar', 'Memorial Day', 'May 25', '2026-05-25', '2026-05-25', 'holiday_memorial_day'],
      ['registrar', 'Independence Day', 'July 3', '2026-07-03', '2026-07-03', 'holiday_independence_day'],
      ['academic', 'Labor Day', 'September 7', '2026-09-07', null, 'holiday_labor_day'],
      ['registrar', 'Martin Luther King, Jr. Day', 'Jan. 18', '2027-01-18', '2027-01-18', 'holiday_mlk_day'],
      ['registrar', 'Graduation application deadline', 'Dec. 15', '2026-12-15', '2026-12-15', 'graduation_application_priority_deadline'],
      ['registrar', 'Final examination period', 'Dec. 9–16', '2026-12-09', '2026-12-16', 'finals_period'],
      ['academic', 'Culminating activities and final exams', 'December 9-11, 14-15', '2026-12-09', '2026-12-15', 'finals_period'],
      ['academic', 'Make-up day', 'December 16', '2026-12-16', '2026-12-16', 'make_up_day'],
    ];
    const snapshot = { source_url: 'https://www.sjsu.edu/registrar/', verified_at: '2026-12-01T00:00:00Z' };
    return res.end(JSON.stringify(term === 'fall-2026' ? {
      term, label: 'Fall 2026', status: 'ok', snapshot, academic_snapshot: snapshot,
      events: dates.map(([category, label_raw, date_raw, start_date, end_date, key]) =>
        ({ category, label_raw, date_raw, start_date, end_date, event_keys: [key] })),
    } : { term, label: 'Spring 2027', status: 'not_loaded', events: [] }));
  }
  if (path === '/api/registration/final-exam') {
    const params = new URL(req.url, 'http://127.0.0.1').searchParams;
    assert.equal(params.get('term'), 'fall-2026');
    assert.equal(params.get('class_number'), '41234');
    return res.end(JSON.stringify({
      status: 'ok', section: { course_key: 'CS 146', section: '01' },
      exam: { status: 'ok', slot: { date: '2026-12-14', start: '12:15', end: '14:30' }, why: 'CS 146 has a common final.' },
    }));
  }
  if (path === '/api/chat') {
    const chunks = [];
    for await (const part of req) chunks.push(part);
    chatRequests.push(JSON.parse(Buffer.concat(chunks)));
    res.setHeader('Content-Type', 'text/event-stream');
    return res.end('data: {"token":"Fixture answer"}\n\ndata: {"done":true}\n\n');
  }
  if (path === '/auth/v1/authorize') {
    const params = new URL(req.url, 'http://127.0.0.1').searchParams;
    assert.equal(params.get('provider'), 'google');
    assert.equal(params.get('hd'), 'sjsu.edu');
    assert.equal(params.get('prompt'), 'select_account');
    assert.equal(params.get('redirect_to'), appOrigin);
    if (++googleAttempts === 1) {
      res.writeHead(302, { Location: appOrigin + '/#error=server_error&error_description=Database+error+saving+new+user' });
    } else {
      activeUser = googleUser;
      const callback = new URLSearchParams({
        access_token: token, refresh_token: session.refresh_token, token_type: 'bearer',
        expires_in: String(session.expires_in), expires_at: String(session.expires_at),
      });
      res.writeHead(302, { Location: appOrigin + '/#' + callback.toString() });
    }
    return res.end();
  }
  if (path.startsWith('/api/account')) {
    assert.equal(req.headers.authorization, 'Bearer ' + token);
    const chunks = [];
    for await (const part of req) chunks.push(part);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    calls.push({ path, method: req.method, data });
    if (path === '/api/account/export') return res.end('{"schema_version":1,"messages":[],"complete":true}\n');
    if (path === '/api/account/chats') {
      if (++purgeCount === 1) {
        res.statusCode = 502;
        return res.end('{"detail":"chat_deletion_unconfirmed"}');
      }
      return res.end('{"deleted_chat_count":2}');
    }
    assert.equal(data.confirm_email, email);
    deleted = true;
    res.statusCode = 204;
    return res.end();
  }
  if (path === '/auth/v1/logout') {
    const scope = new URL(req.url, 'http://localhost').searchParams.get('scope');
    signOutScopes.push(scope);
    if (scope === 'global' && signOutScopes.filter(value => value === 'global').length === 1) {
      res.statusCode = 500;
      return res.end('{"error_code":"unexpected_failure"}');
    }
    if (!deleted) {
      res.statusCode = 204;
      return res.end();
    }
    // Exercise the local storage fallback after Auth failed to answer signOut.
    res.statusCode = 503;
    return res.end('{"error_code":"unexpected_failure"}');
  }
  if (path === '/auth/v1/token') {
    const chunks = [];
    for await (const part of req) chunks.push(part);
    const credentials = JSON.parse(Buffer.concat(chunks));
    assert.equal(credentials.email, email);
    if (credentials.password !== 'synthetic-password') {
      res.statusCode = 400;
      return res.end('{"error_code":"invalid_credentials","msg":"Invalid login credentials"}');
    }
    activeUser = user;
    return res.end(JSON.stringify(session));
  }
  if (path === '/auth/v1/user') return res.end(JSON.stringify(activeUser));
  if (path === '/rest/v1/profiles' && !deleted) {
    if (profileUnavailable) {
      res.statusCode = 503;
      return res.end('{}');
    }
    if (req.method === 'PATCH') {
      const chunks = [];
      for await (const part of req) chunks.push(part);
      Object.assign(profile, JSON.parse(Buffer.concat(chunks).toString()));
    }
    return res.end(JSON.stringify(profile));
  }
  return res.end('[]');
});

async function until(action, what) {
  for (let attempt = 0; attempt < 160; attempt++) {
    const value = await action();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  throw new Error(what + ' timed out');
}

let vite, chrome, socket;
try {
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  const apiUrl = 'http://127.0.0.1:' + api.address().port;
  vite = await createServer({
    configLoader: 'native',
    envDir: false,
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(apiUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture-public-key'),
      'import.meta.env.VITE_API_BASE': JSON.stringify(apiUrl),
      'import.meta.env.VITE_ENABLE_JOB_FETCHER_SCHEDULER': 'false',
      'import.meta.env.VITE_SUPPORT_EMAIL': JSON.stringify('support@example.test'),
    },
  });
  await vite.listen();
  appOrigin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const url = appOrigin + '/';
  const temp = await mkdtemp(join(tmpdir(), 'sjsu-account-test-'));
  chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + temp, 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
  const startupError = new Promise((_, reject) => chrome.once('error', reject));
  const port = await Promise.race([startupError, until(async () =>
    (await readFile(join(temp, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'Chrome startup')]);
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  const browserErrors = [];
  let sequence = 0;
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === 'Runtime.exceptionThrown') browserErrors.push(reply.params.exceptionDetails.exception?.description);
    const resolve = pending.get(reply.id);
    if (resolve) { pending.delete(reply.id); resolve(reply); }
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
  const button = (text, selector = 'button') =>
    'Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).find(b => b.textContent.trim() === ' + JSON.stringify(text) + ')';
  async function click(text, selector) {
    await until(() => evaluate('(() => { const b = ' + button(text, selector) + '; if (!b || b.disabled) return false; b.click(); return true; })()'), text);
  }
  const shows = text => until(() => evaluate('document.body?.innerText.includes(' + JSON.stringify(text) + ')'), text);
  async function fill(selector, value) {
    await evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  }

  const authKey = 'sb-127-auth-token';
  const planKey = 'sjsu-planner-v1:' + userId + ':fall-2026';
  const deadlineKey = 'sjsu-deadline-v1:' + userId + ':deadline';
  const modeKey = 'sjsuss-chat-mode:' + userId;
  const enterKey = 'sjsuss-enter-to-send:' + userId;
  const suggestionsKey = 'sjsuss-show-suggestions:' + userId;
  const otherModeKey = 'sjsuss-chat-mode:other-account';
  const openSettings = () => until(() => evaluate("(() => { const item = document.querySelector('[aria-label=\"Settings\"]'); item?.click(); return !!item; })()"), 'settings');
  const tabs = () => evaluate("Array.from(document.querySelectorAll('[aria-label=\"Settings sections\"] [role=tab]'), tab => tab.textContent.trim())");
  const choose = (id, value) => evaluate(`(() => {
    const select = document.getElementById(${JSON.stringify(id)});
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const chooseMode = value => choose('default-chat-mode', value);
  const chooseTone = value => choose('style-response_tone', value);
  const selectedMode = () => evaluate("document.querySelector('[aria-label=\"Model\"] [aria-checked=true]')?.textContent.trim()");
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: temp });
  await send('Page.navigate', { url: appOrigin + '/privacy' });
  await shows('Requests and logs');
  assert.equal(await evaluate("document.querySelector('main h1')?.textContent"), 'Privacy');
  assert.equal(await evaluate("document.body.innerText.includes('Continue with Google')"), false);
  await send('Page.navigate', { url });
  await shows('Continue with Google');
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 420, deviceScaleFactor: 1, mobile: false });
  const footerLayout = await evaluate(`(() => {
    const footer = [...document.querySelectorAll('footer')].find(item => item.textContent.trim() === 'Unofficial SJSU service');
    const guest = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === 'Continue as a guest');
    guest.scrollIntoView({ block: 'end' });
    const bounds = footer.getBoundingClientRect();
    return {
      hasGuestNote: document.body.innerText.includes('No account needed.'),
      bottomOffset: Math.round(innerHeight - bounds.bottom),
      guestVisible: guest.getBoundingClientRect().bottom <= bounds.top + 1,
    };
  })()`);
  assert.deepEqual(footerLayout, { hasGuestNote: false, bottomOffset: 0, guestVisible: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`(() => {
    const footer = document.querySelector('footer');
    const bounds = footer.getBoundingClientRect();
    const panel = document.querySelector('main').getBoundingClientRect();
    return bounds.left === panel.left && bounds.left > 0 && bounds.bottom === innerHeight
      && getComputedStyle(footer).textAlign === 'right';
  })()`), true);
  await send('Emulation.clearDeviceMetricsOverride');
  assert.equal(await evaluate(`(() => {
    const elements = [...document.querySelectorAll('button, form')].map(el => el.tagName === 'FORM' ? 'password' : el.textContent.trim());
    return elements.indexOf('password') >= 0
      && elements.indexOf('password') < elements.indexOf('Continue with Google')
      && elements.indexOf('Continue with Google') < elements.indexOf('Continue as a guest')
      && !document.body.innerText.includes('Create an account');
  })()`), true);

  const limitedPages = [
    ['Degree Progress', '/degree-progress'],
    ['Job Board', '/intern-alerts'],
    ['Resume', '/resume'],
  ];
  const sidebarItem = label => evaluate('Boolean(' + button(label, 'nav button') + ')');
  const pathIs = path => until(() => evaluate('location.pathname === ' + JSON.stringify(path)), path);
  await send('Page.navigate', { url: appOrigin + '/degree-progress' });
  await click('Continue with Google');
  await shows('Only @sjsu.edu accounts can sign in');
  assert.equal(await evaluate("!location.href.includes('error_description')"), true);
  await click('Continue with Google');
  const degreePageOpen = () => evaluate("Array.from(document.querySelectorAll('h1')).some(h => h.textContent === 'Degree Progress')");
  await until(degreePageOpen, 'student bookmark after Google sign-in');
  await pathIs('/degree-progress');
  for (const [label] of limitedPages) assert.equal(await sidebarItem(label), true);
  await click('Back to chat');
  await pathIs('/');
  await evaluate('history.back()');
  await until(degreePageOpen, 'student bookmark on browser Back');
  await evaluate('history.forward()');
  await pathIs('/');
  await until(async () => !(await degreePageOpen()), 'chat on browser Forward');
  assert.equal(await sidebarItem('Teaching Calendar'), false);
  assert.equal(await sidebarItem('Teaching Resources'), false);
  await send('Page.navigate', { url: appOrigin + '/teaching-resources' });
  await shows("That page isn't available for your account.");
  await pathIs('/');
  await openSettings();
  await until(async () => (await tabs()).includes('Memory'), 'server-enabled memory tab');
  assert.deepEqual(await tabs(), ['Profile', 'Personalization', 'Memory', 'Data controls', 'Security', 'Help & about']);
  await shows('App role');
  for (const width of [1280, 360]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    const layout = await evaluate(`(() => {
      const list = document.querySelector('[aria-label="Settings sections"]');
      const tops = [...list.children].map(tab => tab.getBoundingClientRect().top);
      const page = list.closest('main');
      return {
        orientation: list.getAttribute('aria-orientation'),
        rows: new Set(tops).size,
        tabOverflow: list.scrollWidth > list.clientWidth,
        pageOverflow: page.scrollWidth > page.clientWidth,
      };
    })()`);
    assert.deepEqual(layout, { orientation: 'horizontal', rows: 1, tabOverflow: width === 360, pageOverflow: false });
  }
  await evaluate("document.getElementById('settings-tab-profile').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End' });
  await shows('About SJSU Student Support');
  assert.equal(await evaluate(`(() => {
    const tab = document.activeElement;
    const bounds = tab.parentElement.getBoundingClientRect();
    const { left, right } = tab.getBoundingClientRect();
    return tab.id === 'settings-tab-help' && left >= bounds.left && right <= bounds.right + 1;
  })()`), true);
  await send('Emulation.clearDeviceMetricsOverride');
  await click('Memory');
  await shows('Saved memories');
  assert.equal(await evaluate("document.body.innerText.includes('Learn from my chats')"), false);
  await evaluate("document.getElementById('saved_memories-label').closest('label').querySelector('input').click()");
  await until(() => evaluate("!document.getElementById('saved_memories-label').closest('label').querySelector('input').checked"), 'saved memory paused');
  assert.equal(savedMemory, false);
  await click('Back to chat');
  await click('Temporary chat');
  await fill('textarea[aria-label="Your question"]', 'Temporary fixture message');
  await until(() => evaluate("(() => { const send = document.querySelector('[aria-label=Send]'); if (!send || send.disabled) return false; send.click(); return true; })()"), 'send temporary message');
  await shows('Fixture answer');
  const tempRequest = chatRequests.pop();
  assert.equal(tempRequest.memory_mode, 'temporary');
  assert.equal('conversation_id' in tempRequest, false);
  assert.equal('memory_operation_id' in tempRequest, false);
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Save to memory\"]') === null"), true);
  await click('New chat');
  await until(() => evaluate("!document.body.innerText.includes('Temporary fixture message')"), 'temporary thread discarded');
  await openSettings();
  await click('Security');
  await shows('Google (SJSU), Email');
  await click('Sign out of all devices');
  await click('Sign out of all devices', 'dialog[open] button');
  await shows('Couldn’t sign out of all devices');
  await click('Sign out of all devices', 'dialog[open] button');
  await shows('Signed out on all devices.');
  assert.deepEqual(signOutScopes, ['global', 'global']);
  await shows('Continue with Google');
  await click('Continue as a guest');
  await until(() => sidebarItem('Notes'), 'guest Notes');
  for (const [label] of limitedPages) assert.equal(await sidebarItem(label), false);
  await openSettings();
  assert.deepEqual(await tabs(), ['Personalization', 'Help & about']);
  await chooseMode('fast');
  assert.equal(await evaluate("document.querySelector('.response-preview').open"), false);
  await click('Answer preview', 'summary');
  await chooseTone('casual');
  await shows("Easy one, it's in MySJSU.");
  await choose('style-response_format', 'bullet-heavy');
  await until(() => evaluate("!!document.querySelector('.preview-answer ol')"), 'preview switches to steps');
  await choose('response-priority', 'safety');
  await until(() => evaluate("document.getElementById('response-priority').value === 'safety'"), 'Caution selected');
  await click('Reset to Auto');
  await until(() => evaluate("document.getElementById('style-response_tone').value === ''"), 'Auto tone');
  assert.equal(await evaluate("document.getElementById('style-response_format').value"), '');
  assert.equal(await evaluate("document.getElementById('response-priority').value"), 'safety');
  await chooseTone('casual');
  await evaluate("document.getElementById('enterToSend').click()");
  await click('Help & about');
  await shows('About SJSU Student Support');
  assert.equal(await evaluate("document.querySelector('a[href^=\"mailto:\"]')?.href.includes('App%20version%3A%20dev')"), true);
  await click('Back to chat');
  await until(async () => (await selectedMode()) === 'Fast', 'guest default Fast');
  await click('Thorough', '[aria-label="Model"] button');
  await fill('textarea[aria-label="Your question"]', 'Guest personalization check');
  await evaluate(`document.querySelector('textarea[aria-label="Your question"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  assert.equal(chatRequests.length, 0);
  await evaluate(`document.querySelector('textarea[aria-label="Your question"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))`);
  await shows('Fixture answer');
  assert.equal(chatRequests[0].behavior.response_tone, 'casual');
  assert.equal(chatRequests[0].model, 'quality');
  assert.equal(await selectedMode(), 'Thorough');
  await click('New chat');
  await until(async () => (await selectedMode()) === 'Fast', 'next guest chat keeps its default');
  await until(() => evaluate("(() => { const logout = document.querySelector('[aria-label=\"End guest session\"]'); logout?.click(); return !!logout; })()"), 'guest sign-out');
  await shows('Continue with Google');
  await click('Continue as a guest');
  await until(async () => (await selectedMode()) === 'Thorough', 'guest choices reset');
  await until(() => evaluate("(() => { const logout = document.querySelector('[aria-label=\"End guest session\"]'); logout?.click(); return !!logout; })()"), 'second guest sign-out');
  await shows('Continue with Google');
  await evaluate(`(() => {
    localStorage.setItem(${JSON.stringify(planKey)}, '{}');
    localStorage.setItem(${JSON.stringify(deadlineKey)}, '{}');
    localStorage.setItem('sjsu-planner-v1:other:fall-2026', '{}');
    localStorage.setItem('copilot-job-fit-v2', '{}');
    localStorage.setItem('copilot-theme', 'light');
    localStorage.setItem(${JSON.stringify(otherModeKey)}, 'quality');
  })()`);
  await fill('#login-email', email.toUpperCase());
  await fill('#login-password', 'incorrect-password');
  await click('Sign in');
  await shows('That email or password didn’t match.');
  await fill('#login-password', 'synthetic-password');
  await click('Sign in');
  try {
    await openSettings();
  } catch (error) {
    console.error(await evaluate('document.body.innerText.slice(0, 350)'), browserErrors);
    throw error;
  }
  await evaluate(`(() => {
    const tab = document.querySelector('#settings-tab-profile');
    tab.focus();
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  })()`);
  await shows('Default answer mode');
  assert.equal(await evaluate("document.activeElement.id"), 'settings-tab-personalization');
  for (const width of [1280, 390, 320]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: width < 768 });
    await send('Emulation.setTouchEmulationEnabled', { enabled: width < 768 });
    const dimensions = await evaluate(`(() => {
      const card = document.querySelector('.response-style-card');
      const styleRows = [...card.querySelectorAll('.preference-row')].map(row => row.getBoundingClientRect());
      const title = document.getElementById('response-style-title').getBoundingClientRect();
      const chat = document.getElementById('chat-settings-title').getBoundingClientRect();
      const rows = document.querySelector('.chat-preference-list').getBoundingClientRect();
      const page = document.querySelector('main');
      const stackedRows = styleRows.length === 5 && styleRows.every((row, index) =>
        row.left === title.left && row.top >= (index ? styleRows[index - 1].bottom : title.bottom));
      const rowsUnderHeading = rows.top >= chat.bottom && Math.abs(rows.left - chat.left) < 1;
      return { stackedRows, rowsUnderHeading, chatBelow: chat.top >= card.getBoundingClientRect().bottom, overflow: page.scrollWidth > page.clientWidth };
    })()`);
    assert.deepEqual(dimensions, { stackedRows: true, rowsUnderHeading: true, chatBelow: true, overflow: false });
    for (const dark of [false, true]) {
      await evaluate('document.documentElement.classList.toggle("dark", ' + dark + ')');
      const palette = await evaluate(`(() => {
        const color = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
        return { card: color('.response-style-card'), question: color('.preview-question') };
      })()`);
      assert.notEqual(palette.card, palette.question);
    }
    await evaluate('document.documentElement.classList.remove("dark")');
    if (width === 390) {
      await click('Answer preview', 'summary');
      assert.equal(await evaluate("document.querySelector('.response-preview').open"), true);
      await click('Answer preview', 'summary');
      assert.equal(await evaluate("document.querySelector('.response-preview').open"), false);
    }
  }
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.clearDeviceMetricsOverride');
  await chooseMode('fast');
  await evaluate("document.getElementById('enterToSend').click()");
  await evaluate("document.getElementById('showSuggestions').click()");
  await click('Back to chat');
  await until(async () => (await selectedMode()) === 'Fast', 'account default Fast');
  assert.equal(await evaluate("!!document.querySelector('#suggestions-heading')"), false);
  await click('Thorough', '[aria-label="Model"] button');
  await until(async () => (await selectedMode()) === 'Thorough', 'per-chat override');
  await click('New chat');
  await until(async () => (await selectedMode()) === 'Fast', 'new chat resets the draft override');
  await send('Page.reload');
  await until(async () => (await selectedMode()) === 'Fast', 'account preference persists after reload');
  await until(() => evaluate("(() => { const logout = document.querySelector('[aria-label=\"Log out\"]'); logout?.click(); return !!logout; })()"), 'local sign-out');
  await shows('Continue with Google');
  assert.equal(signOutScopes.at(-1), 'local');
  await fill('#login-email', email);
  await fill('#login-password', 'synthetic-password');
  await click('Sign in');
  await openSettings();
  await click('Data controls');
  assert.equal(await evaluate(`Boolean(localStorage.getItem(${JSON.stringify(authKey)}))`), true);
  await click('Download account data');
  await shows('Your account data download is ready.');
  const readDownload = (filename) => until(async () => {
    const bytes = await readFile(join(temp, filename), 'utf8').catch(() => '');
    return bytes ? JSON.parse(bytes) : null;
  }, filename);
  assert.equal((await readDownload('sjsu-student-support-data.json')).complete, true);
  await click('Download browser data');
  const browserData = await readDownload('sjsu-student-support-browser-data.json');
  assert.equal(browserData.plans.length, 1);
  assert.deepEqual(browserData.chat_preferences, { mode: 'fast', enterToSend: false, showSuggestions: false });
  await click('Delete all chats');
  await click('Delete all chats', 'dialog[open] button');
  await shows('Chat deletion could not be confirmed');
  await click('Delete all chats', 'dialog[open] button');
  await shows('All chats deleted.');
  const purges = calls.filter(item => item.path === '/api/account/chats');
  assert.equal(purges.length, 2);
  assert.deepEqual(purges[0].data, purges[1].data);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(modeKey)})`), 'fast');

  await click('Delete account');
  assert.equal(await evaluate('(' + button('Permanently delete account', 'dialog[open] button') + ').disabled'), true);
  await fill('#delete-account-email', email);
  await click('Permanently delete account');
  await shows('Your account was deleted.');
  await until(() => evaluate(`localStorage.getItem(${JSON.stringify(authKey)}) === null`), 'local Auth fallback');
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(planKey)}) === null && localStorage.getItem(${JSON.stringify(deadlineKey)}) === null`), true);
  assert.equal(await evaluate("localStorage.getItem('copilot-job-fit-v2') === null"), true);
  assert.equal(await evaluate(`[${[modeKey, enterKey, suggestionsKey].map(key => JSON.stringify(key)).join(',')}].every(key => localStorage.getItem(key) === null)`), true);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(otherModeKey)})`), 'quality');
  assert.equal(await evaluate("Boolean(localStorage.getItem('sjsu-planner-v1:other:fall-2026')) && localStorage.getItem('copilot-theme') === 'light'"), true);
  await send('Page.reload');
  await shows('Sign in');
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Settings\"]')"), false);

  deleted = false;
  profile.onboarded_at = null;
  profileUnavailable = true;
  await send('Page.navigate', { url: appOrigin + '/resume' });
  await shows('Continue with Google');
  await fill('#login-email', email);
  await fill('#login-password', 'synthetic-password');
  await click('Sign in');
  await shows('Couldn’t load your profile.');
  await pathIs('/resume');
  profileUnavailable = false;
  await click('Try again');
  await shows('Which best describes you?');
  assert.equal(await sidebarItem('Resume'), false);
  await evaluate('document.querySelectorAll(\'[role="radio"]\')[1].click()');
  await click('Continue');
  await click('Confirm', 'dialog[open] button');
  await shows("That page isn't available for your account.");
  await pathIs('/');
  assert.equal(profile.active_audience, 'faculty');
  assert.equal(await sidebarItem('Notes'), true);
  for (const [label, path] of limitedPages) {
    await send('Page.navigate', { url: appOrigin + path });
    await shows("That page isn't available for your account.");
    await pathIs('/');
    assert.equal(await sidebarItem(label), false);
  }
  assert.equal(await sidebarItem('Registration Info'), false);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  async function clickSidebar(label) {
    const point = await until(() => evaluate(`(() => {
      const item = ${button(label, 'nav button')};
      if (!item) return null;
      const rect = item.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      return item.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`), label);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  }

  await clickSidebar('Campus Map');
  await shows('Find a building');
  await clickSidebar('Teaching Calendar');
  await pathIs('/teaching-calendar');
  await shows('Grades Due from Faculty');
  await shows('Labor Day');
  await shows('Culminating activities and final exams');
  assert.equal(await evaluate("document.body.innerText.includes('Graduation application deadline')"), false);
  assert.equal(await evaluate("document.body.innerText.includes('Final examination period')"), false);
  assert.equal(await evaluate("/Memorial Day|Independence Day|Martin Luther King/.test(document.body.innerText)"), false);
  await click('Add to my calendar');
  const calendar = await until(() => readFile(join(temp, 'sjsu-teaching-calendar-fall-2026.ics'), 'utf8').catch(() => ''),
    'teaching calendar download');
  assert.match(calendar, /DTSTART;VALUE=DATE:20261209\r?\nDTEND;VALUE=DATE:20261212/);
  assert.match(calendar, /DTSTART;VALUE=DATE:20261214\r?\nDTEND;VALUE=DATE:20261216/);
  assert.match(calendar, /SUMMARY:Grades Due from Faculty/);
  assert.match(calendar, /SUMMARY:Labor Day/);
  assert.doesNotMatch(calendar, /Memorial Day|Independence Day|Martin Luther King/);
  await fill('input[placeholder="e.g. 41234"]', '41234');
  await click('Find final exam');
  await shows('CS 146 has a common final.');
  await shows('12:15 – 2:30 PM');
  await evaluate(`(() => {
    const picker = [...document.querySelectorAll('select')].find(select => select.value === 'fall-2026');
    picker.value = 'spring-2027';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await shows('Teaching dates are unavailable for Spring 2027.');
  await clickSidebar('Campus Map');
  await shows('Find a building');
  await clickSidebar('Teaching Resources');
  await pathIs('/teaching-resources');
  await shows('Affordable course materials');
  assert.equal(await evaluate('document.querySelectorAll(\'[aria-labelledby="teaching-resources-heading"] li a[href^="https://"]\').length'), 6);
  await clickSidebar('Campus Map');
  await shows('Find a building');
  await pathIs('/');
  const errorsBeforeBlockedHistory = browserErrors.length;
  await evaluate(`(() => {
    const deny = () => { throw new DOMException('History is unavailable', 'SecurityError'); };
    history.pushState = deny;
    history.replaceState = deny;
  })()`);
  await clickSidebar('Teaching Calendar');
  await shows('Grades Due from Faculty');
  await clickSidebar('Campus Map');
  await shows('Find a building');
  await clickSidebar('Teaching Resources');
  await shows('Affordable course materials');
  await pathIs('/');
  assert.deepEqual(browserErrors.slice(errorsBeforeBlockedHistory), []);
  console.log('Settings, sign-in, account controls, and role navigation browser checks passed.');
} finally {
  socket?.close();
  chrome?.kill();
  await vite?.close();
  api.close();
}
