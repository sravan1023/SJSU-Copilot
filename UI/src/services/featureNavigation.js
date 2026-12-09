export const FEATURE_PAGES = {
  degree: { path: '/degree-progress', capability: 'degreeProgress' },
  'intern-alerts': { path: '/intern-alerts', capability: 'internAlerts' },
  resume: { path: '/resume', capability: 'resume' },
};

const BOOKMARK_KEY = 'sjsuss-feature-bookmark';

export function featurePageAt(path) {
  return Object.keys(FEATURE_PAGES).find(page => FEATURE_PAGES[page].path === path.replace(/\/$/, ''));
}

export function initialFeaturePage() {
  const { pathname } = window.location;
  const directPage = featurePageAt(pathname);
  if (directPage || pathname !== '/') return directPage;
  try {
    return featurePageAt(sessionStorage.getItem(BOOKMARK_KEY) || '');
  } catch {
    return undefined;
  }
}

export function rememberFeatureBookmark() {
  const { pathname } = window.location;
  if (!featurePageAt(pathname)) return;
  try { sessionStorage.setItem(BOOKMARK_KEY, pathname); } catch { /* storage unavailable */ }
}

export function clearFeatureBookmark() {
  try { sessionStorage.removeItem(BOOKMARK_KEY); } catch { /* storage unavailable */ }
}

export function updateFeaturePath(page, replace = false) {
  const url = new URL(window.location.href);
  const destination = FEATURE_PAGES[page]?.path || (featurePageAt(url.pathname) ? '/' : null);
  if (!destination || destination === url.pathname) return;
  url.pathname = destination;
  if (replace) window.history.replaceState(window.history.state, '', url);
  else window.history.pushState(null, '', url);
}
