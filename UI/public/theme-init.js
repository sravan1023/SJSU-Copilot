// Runs before first paint (loaded by index.html), so a dark page doesn't flash
// white. Mirrors the theme logic in App.jsx; keep the key in step with THEME_KEY.
try {
  var t = localStorage.getItem('copilot-theme');
  if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
} catch {
  // Storage blocked: start light; App.jsx applies the theme once it loads.
}
