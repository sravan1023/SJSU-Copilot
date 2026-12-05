// Temporary: serve the harness with Vite and screenshot it with headless Chrome.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import path from 'node:path';

const OUT = process.argv[2];
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ONLY = process.argv[3];
const shots0 = [
  { name: 'desktop-3d', size: '1280,800', q: '' },
  { name: 'desktop-focus-hgh', size: '1280,800', q: '?focus=HGH' },
  { name: 'desktop-2d', size: '1280,800', q: '?mode=2d' },
  { name: 'phone-3d', size: '390,844', q: '' },
  { name: 'desktop-dark', size: '1280,800', q: '?dark=1' },
];
const shots = ONLY ? shots0.filter((s) => s.name === ONLY) : shots0;

const server = await createServer({ configFile: path.resolve('vite.config.js'), server: { port: 5179, strictPort: true, host: 'localhost' }, logLevel: 'error' });
await server.listen();

function run(shot) {
  return new Promise((resolve) => {
    const args = [
      '--headless=new', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--hide-scrollbars', `--window-size=${shot.size}`, '--timeout=25000',
      '--enable-logging=stderr', '--v=0', `--user-data-dir=${OUT}/profile-${shot.name}`,
      process.env.DUMP ? '--dump-dom' : `--screenshot=${OUT}/${shot.name}.png`, `http://localhost:5179/zz-map-harness/index.html${shot.q}`,
    ];
    const p = spawn(CHROME, args);
    let log = '';
    p.stderr.on('data', (d) => { log += d; });
    let dom = '';
    p.stdout.on('data', (d) => { dom += d; });
    const t = setTimeout(() => p.kill(), 90000);
    p.on('exit', () => {
      clearTimeout(t);
      const lines = log.split('\n').filter((l) => /CONSOLE|Uncaught|Error/i.test(l) && !/gpu|viz|dbus|GLES|angle|swiftshader|ContextResult|sandbox/i.test(l));
      const m = /<pre id="harness-log">([\s\S]*?)<\/pre>/.exec(dom);
      if (m) console.log('LOG ' + shot.name + ':\n' + m[1]);
      console.log(`== ${shot.name}\n${lines.slice(0, 15).join('\n') || '(no console errors)'}`);
      resolve();
    });
  });
}

for (const s of shots) await run(s);
await server.close();
