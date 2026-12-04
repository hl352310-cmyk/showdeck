import React, { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { announceError } from '../utils/announcer.js'

/**
 * 统一的中文错误提示条：原因 + 下一步动作。
 *
 * 全站唯一 role="alert" 是 App.jsx 里的隐藏 assertive live region，
 * 因此这里用 role="group"，由 announceError 负责读屏播报，避免同屏多条 alert 抢占。
 * 错误不自动消失；重试成功后由调用方卸载本组件。
 */
export default function ErrorNotice({
  message,
  onRetry = null,
  retryLabel = '重试',
  to = '',
  toLabel = '返回首页',
  autoFocus = false,
}) {
  const text = typeof message === 'string' && message.trim() ? message.trim() : '操作失败，请稍后重试。'
  const retryRef = useRef(null)
  const linkRef = useRef(null)

  useEffect(() => {
    announceError(text)
  }, [text])

  // 阻断性错误出现时把焦点交给主恢复按钮：优先重试，其次跳转链接。
  useEffect(() => {
    if (!autoFocus) {
      return
    }
    const target = retryRef.current || linkRef.current
    if (target && typeof target.focus === 'function') {
      target.focus({ preventScroll: true })
    }
  }, [autoFocus, text])

  return (
    <div className="message message-error error-banner" role="group" aria-label={`错误提示：${text}`}>
      <span>{text}</span>
      <span className="error-actions">
        {typeof onRetry === 'function' ? (
          <button
            ref={retryRef}
            type="button"
            className="btn btn-small btn-primary"
            onClick={onRetry}
          >
            {retryLabel}
          </button>
        ) : null}
        {typeof to === 'string' && to ? (
          <Link ref={linkRef} className="btn btn-small btn-secondary" to={to}>
            {toLabel}
          </Link>
        ) : null}
      </span>
    </div>
  )
}
