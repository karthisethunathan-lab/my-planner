import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { initCrashTelemetry, ErrorBoundary } from './services/crashTelemetry'

// Initialize in-app uncaught exception telemetry
initCrashTelemetry()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
