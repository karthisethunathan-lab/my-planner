import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { initCrashTelemetry, ErrorBoundary } from './services/crashTelemetry'
import { Capacitor } from '@capacitor/core'
import { getReferral } from './services/referral'

// Initialize in-app uncaught exception telemetry
initCrashTelemetry()

// Android: read the install referrer at start, so an invite install is reported before sign-in
if (Capacitor.isNativePlatform()) getReferral().catch(() => {})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
