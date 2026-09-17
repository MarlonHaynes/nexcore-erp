import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // In development the browser only talks to Vite (localhost:5173), which
    // forwards /api to Express. The app and API therefore share one origin, so
    // the httpOnly auth cookie is first-party and no CORS setup is needed.
    // In production a Vercel rewrite plays the same role.
    // API_PROXY_TARGET lets you point the dev client at an API on another port.
    proxy: {
      '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:4000',
    },
  },
})
