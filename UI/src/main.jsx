import { createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted fonts, no font CDN. Public Sans: headings and text.
// IBM Plex Mono: data (class numbers, dates, units).
import '@fontsource-variable/public-sans/index.css'
import '@fontsource-variable/public-sans/wght-italic.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './index.css'
const path = window.location.pathname.replace(/\/$/, '');
const demo = path === '/planner-demo'
  || !import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY;
const entry = path === '/privacy'
  ? import('./components/PrivacyPage.jsx')
  : demo ? import('./registration/planner/Demo') : import('./App.jsx');

entry.then(({ default: App }) => createRoot(document.getElementById('root')).render(
  <StrictMode>
     {createElement(App)}
  </StrictMode>,
))
