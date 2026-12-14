import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installInputModality } from './lib/inputModality'
import { subscribePastSessionsChanged } from './stores/pastSessionsStore'

// Before the first render: the first click must already count as a pointer press.
installInputModality()
// For the window's life: an open Past page lists again on every Past sessions change.
subscribePastSessionsChanged()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
