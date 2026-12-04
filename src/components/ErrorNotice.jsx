import React from 'react'
import { Link } from 'react-router-dom'

/**
 * 统一的中文错误提示条。
 * 所有页面共用这一处实现，保证失败信息可读、可重试，绝不留白屏。
 */
export default function ErrorNotice({
  message,
  onRetry = null,
  retryLabel = '重试',
  to = '',
  toLabel = '返回首页',
}) {
  const text = typeof message === 'string' && message.trim() ? message.trim() : '操作失败，请稍后重试。'

  return (
    <div className="message message-error error-banner" role="alert">
      <span>{text}</span>
      <span className="error-actions">
        {typeof onRetry === 'function' ? (
          <button type="button" className="btn btn-small btn-ghost" onClick={onRetry}>
            {retryLabel}
          </button>
        ) : null}
        {typeof to === 'string' && to ? (
          <Link className="btn btn-small btn-ghost" to={to}>
            {toLabel}
          </Link>
        ) : null}
      </span>
    </div>
  )
}
