import React, { Component, useEffect } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import HomePage from './pages/HomePage.jsx'
import DetailPage from './pages/DetailPage.jsx'
import PlayerPage from './pages/PlayerPage.jsx'
import RulesPage from './pages/RulesPage.jsx'
import storage from './services/storage.js'
import { STORAGE_KEYS } from './models/schemas.js'

/**
 * 全局错误兜底：任何页面渲染出错都显示中文提示，绝不留白屏。
 */
class AppErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.warn('页面渲染出错：', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-fallback">
          <h1>页面加载失败</h1>
          <p>别担心，你的本地数据还在。可以点下面的按钮重新加载。</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            重新加载
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

/** 设置页仍是 T4 占位；这里保留中文提示而不是空白。 */
function SettingsPage() {
  return (
    <div className="page placeholder-page">
      <header className="page-header">
        <h1>设置</h1>
        <p className="page-subtitle">播放记忆与免责声明（后续任务实现）</p>
      </header>
      <div className="empty-state">
        <p>这个页面还在搭建中，马上就来。</p>
        <p>本应用不托管、不分发任何内容，仅提供规则解析与本地播放管理。</p>
      </div>
    </div>
  )
}

// 详情页与播放页从搜索结果进入，底部只放三个主入口。
const NAV_ITEMS = [
  { to: '/', label: '首页', end: true },
  { to: '/rules', label: '规则', end: false },
  { to: '/settings', label: '设置', end: false },
]

export default function App() {
  // 深色是默认主题；设置页以后可切换，这里先读取本地值。
  useEffect(() => {
    try {
      const settings = storage.get(STORAGE_KEYS.SETTINGS, { theme: 'dark' })
      const theme = settings && settings.theme === 'light' ? 'light' : 'dark'
      document.documentElement.dataset.theme = theme
    } catch (error) {
      document.documentElement.dataset.theme = 'dark'
    }
  }, [])

  return (
    <AppErrorBoundary>
      <div className="app-shell">
        <header className="app-header">
          <div className="app-brand">
            <span className="app-logo" aria-hidden="true">剧</span>
            <h1 className="app-title">剧集聚合</h1>
          </div>
          <span className="app-tagline">自带规则 · 不带片源</span>
        </header>

        <main className="app-main">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/rules" element={<RulesPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/detail/:id" element={<DetailPage />} />
            <Route path="/play/:dramaId/:season/:episode" element={<PlayerPage />} />
            <Route
              path="*"
              element={
                <div className="page">
                  <div className="empty-state">
                    <p className="empty-title">页面不存在</p>
                    <p><NavLink to="/">返回首页</NavLink> 换个地址试试吧。</p>
                  </div>
                </div>
              }
            />
          </Routes>
        </main>

        <nav className="bottom-nav" aria-label="底部导航">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </AppErrorBoundary>
  )
}
