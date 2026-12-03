import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 前端跑在 5173，本地后端跑在 3000。
// 把 /api 请求转发到后端，浏览器就只跟 5173 打交道，避免跨域问题。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
