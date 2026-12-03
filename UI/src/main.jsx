import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted fonts, no font CDN. Public Sans: headings and text.
// IBM Plex Mono: data (class numbers, dates, units).
import '@fontsource-variable/public-sans/index.css'
import '@fontsource-variable/public-sans/wght-italic.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
