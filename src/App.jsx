import React, { Component, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import OnboardingGuide from './components/OnboardingGuide.jsx'
import RouteView from './components/RouteView.jsx'
import { listTemplates } from './services/builtinTemplateService.js'
import { APP_TAGLINE } from './models/schemas.js'
import notificationService from './services/notificationService.js'
import { announceError } from './utils/announcer.js'
import HomePage from './pages/HomePage.jsx'
import CalendarPage from './pages/CalendarPage.jsx'
import DetailPage from './pages/DetailPage.jsx'
import PlayerPage from './pages/PlayerPage.jsx'
import RuleEditorPage from './pages/RuleEditorPage.jsx'
import RuleMarketPage from './pages/RuleMarketPage.jsx'
import RulesPage from './pages/RulesPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import settingsService from './services/settingsService.js'

/**
 * 全局错误兜底：任何页面渲染出错都显示中文提示，绝不留白屏。
 * 路由切换时自动复位，避免一次报错把后续所有页面都挡住。
 */
class AppErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    // 只展示固定中文文案，不把可能带英文的底层错误抛给用户。
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.warn('页面渲染出错：', error, info)
    // 兜底页用唯一的 assertive live region 播报，不额外放 role="alert"
    announceError('页面暂时无法显示，你的规则和观看记录都还在，可以重新加载或返回首页重试。')
  }

  componentDidUpdate(previousProps) {
    if (this.state.hasError && previousProps.routeKey !== this.props.routeKey) {
      this.setState({ hasError: false })
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-fallback" role="group" aria-label="页面暂时无法显示">
          <h1>页面暂时无法显示</h1>
          <p>可能是本地数据损坏或网络异常。你的规则和观看记录都还在，可以重新加载或返回首页重试。</p>
          <div className="error-actions is-centered">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              重新加载
            </button>
            <Link className="btn btn-secondary" to="/">返回首页</Link>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// 详情页与播放页从搜索结果进入，底部放四个主入口。
const NAV_ITEMS = [
  { to: '/', label: '首页', end: true },
  { to: '/calendar', label: '日程', end: false },
  { to: '/rules', label: '规则', end: false },
  { to: '/settings', label: '设置', end: false },
]

export default function App() {
  const location = useLocation()
  const navigationType = useNavigationType()
  // RRD 首次加载也返回 POP；首屏应按 PUSH 处理（带位移入场、滚顶），只有真正的后退才纯淡入。
  const initialNavRef = useRef(true)
  const effectiveNavType = initialNavRef.current ? 'PUSH' : navigationType
  useEffect(() => {
    initialNavRef.current = false
  }, [])

  // 首次启动引导：只对没有任何本地数据的大白用户展示一次。
  // 模板读取是同步的静态数据，量很小，不会阻塞首屏交互。
  const [showOnboarding, setShowOnboarding] = useState(() => settingsService.shouldShowOnboarding())
  const [guideState] = useState(() => listTemplates())

  // 深色是默认主题；页面加载与本地设置变化时都同步到根节点。
  useEffect(() => {
    function applyTheme() {
      try {
        const settings = settingsService.getSettings()
        document.documentElement.dataset.theme = settings.theme === 'light' ? 'light' : 'dark'
      } catch (error) {
        document.documentElement.dataset.theme = 'dark'
      }
    }

    applyTheme()
    window.addEventListener('storage', applyTheme)
    window.addEventListener('focus', applyTheme)
    return () => {
      window.removeEventListener('storage', applyTheme)
      window.removeEventListener('focus', applyTheme)
    }
  }, [])

  // 应用打开时检查当天更新：只在已授权的情况下发本地通知，绝不主动申请权限。
  useEffect(() => {
    try {
      notificationService.notifyOnAppOpen()
    } catch (error) {
      console.warn('本地更新提醒跳过：', error)
    }
  }, [])

  return (
    <>
      {/* 全站两块隐藏 live region：放在错误边界之外，兜底页触发时依然可播报 */}
      <div id="app-live-polite" className="sr-only" aria-live="polite" aria-atomic="true" />
      <div id="app-live-assertive" className="sr-only" role="alert" aria-live="assertive" aria-atomic="true" />
      <AppErrorBoundary routeKey={location.pathname}>
      <div className="app-shell">
        <header className="app-header">
          <div className="app-brand">
            <span className="app-logo" aria-hidden="true">剧</span>
            <h1 className="app-title">剧集聚合</h1>
          </div>
          <span className="app-tagline">{APP_TAGLINE}</span>
        </header>

        <main className="app-main">
          <RouteView
            key={location.pathname}
            pathname={location.pathname}
            navigationType={effectiveNavType}
          >
          <Routes location={location}>
            <Route path="/" element={<HomePage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/rules" element={<RulesPage />} />
            <Route path="/rules/market" element={<RuleMarketPage />} />
            <Route path="/rules/editor" element={<RuleEditorPage />} />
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
          </RouteView>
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

      {showOnboarding ? (
        <OnboardingGuide
          templates={guideState.templates}
          templateError={guideState.error}
          onDone={() => setShowOnboarding(false)}
        />
      ) : null}
      </AppErrorBoundary>
    </>
  )
}
