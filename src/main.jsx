import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import settingsService from './services/settingsService.js'
import './styles.css'

// 首屏前先应用主题，避免深浅主题切换时闪一下默认色。
try {
  document.documentElement.dataset.theme = settingsService.getSettings().theme
} catch (error) {
  document.documentElement.dataset.theme = 'dark'
}

// 应用入口：给整站套一层路由容器，再挂载到 index.html 的 #root 上。
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
