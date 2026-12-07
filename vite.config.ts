import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API is the Python server in /backend (the same one the Pi runs).
// Start it with `npm run api`, then `npm run dev`; /api is forwarded to it.
const API = process.env.BA_API ?? 'http://127.0.0.1:8081'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': { target: API, changeOrigin: false } } },
  preview: { proxy: { '/api': { target: API, changeOrigin: false } } },
})
