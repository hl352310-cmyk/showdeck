import React, { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import ErrorNotice from '../components/ErrorNotice.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import { BUILTIN_RULES_DISCLAIMER_TEXT, DISCLAIMER_TEXT } from '../models/schemas.js'
import settingsService from '../services/settingsService.js'
import { announceStatus } from '../utils/announcer.js'

// 与 styles.css 的 --duration-normal / --theme-fade 同值；修改令牌时必须同步此处。
const THEME_FADE_MS = 220

// 必须是模块级变量：放在组件内 useRef 时，切主题后立刻离开设置页会因卸载清掉 timer，
// 导致 .theme-transitioning 永久残留，此后所有主题切换都带过渡。
let themeTimer = null

/** 设置页：记住播放进度开关 + 主题切换 + 常驻免责声明。 */
export default function SettingsPage() {
  const [settings, setSettings] = useState(() => settingsService.getSettings())
  const [message, setMessage] = useState({ type: 'info', text: '' })

  // 从别的页面返回时同步一次，避免开关显示滞后。
  useEffect(() => {
    setSettings(settingsService.getSettings())
  }, [])

  function applyTheme(theme) {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.theme = theme
    }
  }

  /** 组件卸载时双保险：清掉 timer 并立即摘类，防止类残留。 */
  useEffect(() => () => {
    if (themeTimer !== null) {
      window.clearTimeout(themeTimer)
      themeTimer = null
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.remove('theme-transitioning')
    }
  }, [])

  /** 切换播放记忆；关掉后进度服务立即停止写盘与续看。 */
  function handleToggleRemember() {
    try {
      const next = settingsService.updateSettings({ rememberProgress: !settings.rememberProgress })
      setSettings(next)
      const text = next.rememberProgress
        ? '已开启「记住播放进度」：退出、暂停或切集时会保存观看位置。'
        : '已关闭「记住播放进度」：已有观看记录保留；重新开启后可继续续看，之后不再保存新位置。'
      setMessage({ type: 'success', text })
      announceStatus(text)
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '设置保存失败，请重试。' })
    }
  }

  /**
   * 切换深浅主题：只在设置页挂限时过渡类。
   * 首屏 mount 与跨标签页同步由 App.jsx / main.jsx 直接写 dataset.theme，不挂类，保持瞬时。
   */
  function handleChangeTheme(theme) {
    if (theme === settings.theme) {
      return
    }
    const root = typeof document !== 'undefined' ? document.documentElement : null
    try {
      const next = settingsService.updateSettings({ theme })
      setSettings(next)
      if (root) {
        // 连点先撤旧计时与旧类，强制回流后再挂类，保证每次都从干净状态开始过渡
        if (themeTimer !== null) {
          window.clearTimeout(themeTimer)
          themeTimer = null
        }
        root.classList.remove('theme-transitioning')
        void root.offsetWidth
        root.classList.add('theme-transitioning')
      }
      applyTheme(next.theme)
      if (root) {
        themeTimer = window.setTimeout(() => {
          root.classList.remove('theme-transitioning')
          themeTimer = null
        }, THEME_FADE_MS)
      }
      const text = next.theme === 'dark' ? '已切换到深色主题。' : '已切换到浅色主题。'
      setMessage({ type: 'success', text })
      announceStatus(text)
    } catch (error) {
      // 失败分支必须摘类，否则界面会永久处于过渡态
      if (root) {
        if (themeTimer !== null) {
          window.clearTimeout(themeTimer)
          themeTimer = null
        }
        root.classList.remove('theme-transitioning')
      }
      setMessage({ type: 'error', text: error.message || '主题切换失败，请重试。' })
    }
  }

  return (
    <div className="page settings-page">
      <header className="page-header">
        <h1>设置</h1>
        <p className="page-subtitle">所有设置只保存在这台设备的浏览器里，不会上传。</p>
      </header>

      <section className="panel settings-panel">
        <h2>播放</h2>
        <div className="setting-row">
          <div className="setting-text">
            <div className="setting-title">记住播放进度</div>
            <p className="setting-desc">
              开启后，退出、暂停或切换剧集时会记住看到第几季第几集第几分钟，首页可一键续看。
            </p>
          </div>
          <button
            type="button"
            className="setting-switch"
            role="switch"
            aria-checked={settings.rememberProgress}
            aria-label="记住播放进度"
            onClick={handleToggleRemember}
          />
        </div>
        <p className={`setting-state ${settings.rememberProgress ? 'is-on' : 'is-off'}`}>
          {settings.rememberProgress ? '当前：已开启' : '当前：已关闭（不会保存或续看）'}
        </p>
      </section>

      <section className="panel settings-panel">
        <h2>更新提醒</h2>
        <div className="setting-row">
          <div className="setting-text">
            <div className="setting-title">本周更新与本地通知</div>
            <p className="setting-desc">
              在「日程」页记录周更时间并开启提醒。通知需要你主动授权，只在应用打开时提示当天更新，不联网、不后台运行。
            </p>
          </div>
          <NavLink to="/calendar" className="btn btn-small btn-secondary">
            前往日程
          </NavLink>
        </div>
      </section>

      <section className="panel settings-panel">
        <h2>外观</h2>
        <div className="setting-row">
          <div className="setting-text">
            <div className="setting-title">主题</div>
            <p className="setting-desc">深色更适合追剧，浅色更适合白天浏览。</p>
          </div>
          <div className="theme-choice" role="group" aria-label="选择主题">
            <button
              type="button"
              className={`btn btn-small${settings.theme === 'dark' ? ' is-active' : ''}`}
              onClick={() => handleChangeTheme('dark')}
              aria-pressed={settings.theme === 'dark'}
            >
              深色
            </button>
            <button
              type="button"
              className={`btn btn-small${settings.theme === 'light' ? ' is-active' : ''}`}
              onClick={() => handleChangeTheme('light')}
              aria-pressed={settings.theme === 'light'}
            >
              浅色
            </button>
          </div>
        </div>
      </section>

      {message.text && message.type !== 'error' ? (
        <StatusMessage variant={message.type} description={message.text} autoDismiss={message.type !== 'warning'} />
      ) : null}
      {message.type === 'error' && message.text ? (
        <ErrorNotice message={message.text} />
      ) : null}

      <section className="panel settings-panel">
        <h2>关于规则</h2>
        <p className="setting-desc">
          规则可随时在「规则」页导入、编辑、停用或删除；内置模板默认不启用，是否启用由你决定。
        </p>
        <div className="disclaimer-banner settings-disclaimer" role="note">
          <p>{DISCLAIMER_TEXT}</p>
          <p>{BUILTIN_RULES_DISCLAIMER_TEXT}</p>
        </div>
      </section>
    </div>
  )
}
