import * as Sentry from '@sentry/react'

// Error reports go to Sentry when VITE_SENTRY_DSN is set at build time (Render: an environment
// variable on the service). Without it, nothing is sent: local development and tests.
const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined

if (dsn) {
  Sentry.init({
    dsn,
    release: import.meta.env.VITE_APP_VERSION as string | undefined,
    integrations: [Sentry.browserTracingIntegration(), Sentry.replayIntegration()],
    tracesSampleRate: 0.2,
    tracePropagationTargets: [/^\/api\//],
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1.0,
  })
}
