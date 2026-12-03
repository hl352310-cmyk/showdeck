import React, { Component } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import RulesPage from './pages/RulesPage.jsx'

/**
 * 全局错误兜底：任何页面渲染出错都显示中文提示，绝不留白屏。
 * T4 会把它扩展成更完整的错误提示组件，这里先保证「能用」。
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
            onClick={() => this.setState({ hasError: false })}
          >
            重新加载
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * T0 阶段的空页面占位组件。
 * T2/T3/T4 会逐步把首页、详情、播放、设置替换成真实页面。
 */
function PlaceholderPage({ title, description }) {
  return (
    <div className="page placeholder-page">
      <header className="page-header">
        <h1>{title}</h1>
        <p className="page-subtitle">{description}</p>
      </header>
      <div className="empty-state">
        <p>这个页面还在搭建中，马上就来。</p>
        <p>你可以先到「规则」页导入一条自己的规则。</p>
      </div>
    </div>
  )
}

function HomePage() {
  return <PlaceholderPage title="首页" description="搜索与剧集目录（后续任务实现）" />
}

function DetailPage() {
  return <PlaceholderPage title="剧集详情" description="剧 → 季 → 集（后续任务实现）" />
}

function PlayerPage() {
  return <PlaceholderPage title="播放器" description="本地播放与进度记忆（后续任务实现）" />
}

function SettingsPage() {
  return <PlaceholderPage title="设置" description="播放记忆与免责声明（后续任务实现）" />
}

// 底部导航：先放首页 / 规则 / 设置三项，详情页与播放页后续从按钮进入。
const NAV_ITEMS = [
  { to: '/', label: '首页', end: true },
  { to: '/rules', label: '规则', end: false },
  { to: '/settings', label: '设置', end: false },
]

export default function App() {
  return (
    <AppErrorBoundary>
      <div className="app-shell">
        <header className="app-header">
          <h1 className="app-title">剧集聚合</h1>
          <span className="app-tagline">自带规则，不带片源</span>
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
              element={<PlaceholderPage title="页面不存在" description="换个地址试试吧。" />}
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
