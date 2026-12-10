import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { BigScreen } from './BigScreen.tsx'

// ?screen: a read-only projector view with a QR code to join.
const projector = new URLSearchParams(location.search).has('screen')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {projector ? <BigScreen /> : <App />}
  </StrictMode>,
)
