import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // Relative paths so the same build works on the laptop and inside the Android app.
  base: './',
  server: { host: true }, // reachable from a phone on the same Wi-Fi
})
