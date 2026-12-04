import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

/** 成功 / 信息消息展示时长，与方案 --toast-duration 同值。 */
const AUTO_DISMISS_MS = 5000
/** 淡出时长，与 styles.css 的 --duration-quick 同值。 */
const FADE_MS = 120

/**
 * 统一的中文状态消息 / 空态组件。
 *
 * - variant='empty'：空状态，标题 font-card、说明 font-caption，附一个主 CTA + 最多一个次级链接；
 * - variant='info'|'success'|'warning'：普通提示，success/info 5s 后淡出，warning 常驻；
 * - 错误不走这里，统一由 ErrorNotice 负责（全站唯一 assertive 播报源）。
 *
 * action 形如 { label, onClick } 或 { label, to }，主按钮动词开头。
 */
export default function StatusMessage({
  variant = 'info',
  title = '',
  description = '',
  primary = null,
  secondary = null,
  compact = false,
  autoDismiss = false,
  autoFocus = false,
  className = '',
  children = null,
}) {
  const [leaving, setLeaving] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const primaryRef = useRef(null)

  const isEmpty = variant === 'empty'
  const contentKey = `${variant}|${title}|${description}`

  // 文案变化视为新消息：重新出现并重新计时。
  useEffect(() => {
    setDismissed(false)
    setLeaving(false)
  }, [contentKey])

  useEffect(() => {
    if (!autoDismiss || isEmpty || variant === 'warning' || dismissed) {
      return undefined
    }
    const fadeTimer = window.setTimeout(() => setLeaving(true), AUTO_DISMISS_MS)
    const hideTimer = window.setTimeout(() => setDismissed(true), AUTO_DISMISS_MS + FADE_MS)
    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(hideTimer)
    }
  }, [autoDismiss, isEmpty, variant, contentKey, dismissed])

  /*
   * 空态主 CTA / 阻断错误恢复按钮获得焦点，键盘用户不会“迷路”。
   * 依赖必须稳定：primary 是调用方每次 render 新建的对象字面量，若放进依赖数组，
   * 父组件任何一次 re-render 都会重跑 effect 抢走焦点（引导弹窗打开时会把焦点抢到背景 CTA）。
   * 同时显式避让已打开的 modal，背景组件绝不与弹窗焦点锁抗衡。
   */
  useEffect(() => {
    if (!autoFocus) {
      return
    }
    const node = primaryRef.current
    if (!node || typeof node.focus !== 'function') {
      return
    }
    const modal = document.querySelector('[role="dialog"][aria-modal="true"]')
    if (modal && !modal.contains(node)) {
      return
    }
    node.focus({ preventScroll: true })
  }, [autoFocus, contentKey])

  if (dismissed) {
    return null
  }

  const containerClass = isEmpty
    ? `empty-state${compact ? ' empty-compact' : ''}`
    : `message message-${variant}`
  const classes = [containerClass, leaving ? 'is-leaving' : '', className]
    .filter(Boolean)
    .join(' ')

  const primaryButton = primary ? (
    primary.to ? (
      <Link
        ref={primaryRef}
        className="btn btn-small btn-primary"
        to={primary.to}
        onClick={primary.onClick}
      >
        {primary.label}
      </Link>
    ) : (
      <button
        ref={primaryRef}
        type="button"
        className="btn btn-small btn-primary"
        onClick={primary.onClick}
      >
        {primary.label}
      </button>
    )
  ) : null

  const secondaryButton = secondary ? (
    secondary.to ? (
      <Link className="btn btn-small btn-ghost" to={secondary.to} onClick={secondary.onClick}>
        {secondary.label}
      </Link>
    ) : (
      <button type="button" className="btn btn-small btn-ghost" onClick={secondary.onClick}>
        {secondary.label}
      </button>
    )
  ) : null

  return (
    <div className={classes} role={isEmpty ? 'group' : 'status'}>
      {title ? <p className={isEmpty ? 'empty-title' : ''}>{title}</p> : null}
      {description ? <p className={isEmpty ? 'status-description' : ''}>{description}</p> : null}
      {children}
      {primary || secondary ? (
        <div className="status-actions">
          {primaryButton}
          {secondaryButton}
        </div>
      ) : null}
    </div>
  )
}
