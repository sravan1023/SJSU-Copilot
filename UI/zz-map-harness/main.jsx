import { createRoot } from 'react-dom/client';
import * as maplibregl from 'maplibre-gl';
import '../src/index.css';
import CampusMapPage from '../src/campusMap/CampusMapPage';
import { primeGuestToken } from '../src/services/authToken';
const g = await fetch('http://localhost:8000/api/guest/session', { method: 'POST' }).then((r) => r.json()).catch(() => null);
if (g) primeGuestToken(g.access_token || g.token, g.expires_in || 3600);

const qs = new URLSearchParams(location.search);
if (qs.get('dark')) document.documentElement.classList.add('dark');
if (qs.get('mode')) localStorage.setItem('sjsu-copilot-map-mode', qs.get('mode'));
else localStorage.removeItem('sjsu-copilot-map-mode');
if (qs.get('ground')) localStorage.setItem('sjsu-copilot-map-ground', qs.get('ground'));
else localStorage.removeItem('sjsu-copilot-map-ground');
const log = [];
const pre = document.createElement('pre');
pre.id = 'harness-log';
const put = (s) => { log.push(s); pre.textContent = log.join('\n'); };
window.addEventListener('error', (e) => put('window error: ' + e.message));
window.addEventListener('unhandledrejection', (e) => put('rejection: ' + (e.reason?.message || e.reason)));
const of = window.fetch; window.fetch = (u, o) => { const url = String(u?.url || u); put('fetch ' + url.slice(0, 90)); return of(u, o).then((r) => { put('  -> ' + r.status + ' ' + url.slice(0, 60)); return r; }, (e) => { put('  !! ' + e.message + ' ' + url.slice(0, 60)); throw e; }); };
const OW = window.Worker; window.Worker = function (u, o) { put('Worker ' + String(u).slice(0, 120) + ' ' + JSON.stringify(o)); const w = new OW(u, o); w.addEventListener('error', (e) => put('worker error: ' + (e.message || 'no message'))); return w; };
put('workerUrl: ' + maplibregl.getWorkerUrl());
const fire = maplibregl.Map.prototype.fire;
maplibregl.Map.prototype.fire = function (ev, ...rest) {
  const t = typeof ev === 'string' ? ev : ev?.type;
  if (['load', 'style.load', 'error', 'idle'].includes(t)) {
    put(`${Math.round(performance.now())}ms ${t}${t === 'error' ? ': ' + (ev.error?.message || ev.error) : ''}` +
      (t === 'idle' ? ` pitch=${this.getPitch().toFixed(0)} zoom=${this.getZoom().toFixed(2)} aerial=${this.getLayer('campus-aerial') ? this.getLayoutProperty('campus-aerial', 'visibility') ?? 'visible' : 'none'} attrib=${(document.querySelector('.maplibregl-ctrl-attrib-inner')?.textContent || '').slice(0, 260)} layer3d=${this.getLayer('campus-3d-buildings') ? this.getLayoutProperty('campus-3d-buildings', 'visibility') ?? 'visible' : 'none'}` : ''));
  }
  return fire.call(this, ev, ...rest);
};
document.body.appendChild(pre);
createRoot(document.getElementById('root')).render(
  <CampusMapPage focusCode={qs.get('focus')} showFood onBack={() => {}} />,
);
