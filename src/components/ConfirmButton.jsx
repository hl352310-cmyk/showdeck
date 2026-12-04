import React, { useEffect, useRef, useState } from 'react'

/**
 * 行内两步删除确认：点「删除」后原地变成「确认删除？[确认] [取消]」。
 *
 * - 默认焦点在「取消」，按 Esc 取消，不触发删除；
 * - 文案点名删除对象，日程页与规则页共用同一口径；
 * - 取消后焦点回到触发按钮，键盘用户不会丢失位置。
 */
export default function ConfirmButton({
  label = '删除',
  message = '确认删除？',
  confirmLabel = '确认删除',
  cancelLabel = '取消',
  onConfirm = () => {},
  className = '',
  ariaLabel = '',
}) {
  const [confirming, setConfirming] = useState(false)
  const triggerRef = useRef(null)
  const cancelRef = useRef(null)
  const shouldRestoreFocusRef = useRef(false)

  useEffect(() => {
    if (confirming && cancelRef.current) {
      cancelRef.current.focus({ preventScroll: true })
      return
    }
    // setState 是异步的：必须在 confirm 分支真正卸载、trigger 重新挂载后再恢复焦点。
    if (!confirming && shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus({ preventScroll: true })
      }
    }
  }, [confirming])

  function cancel() {
    shouldRestoreFocusRef.current = true
    setConfirming(false)
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
  }

  if (!confirming) {
    return (
      <button
        ref={triggerRef}
        type="button"
        className={`btn btn-small btn-danger ${className}`.trim()}
        onClick={() => setConfirming(true)}
        aria-label={ariaLabel || label}
      >
        {label}
      </button>
    )
  }

  return (
    <span className="confirm-inline" role="group" aria-label={message} onKeyDown={handleKeyDown}>
      <span className="confirm-inline-text">{message}</span>
      <button
        type="button"
        className="btn btn-small btn-danger"
        onClick={() => {
          setConfirming(false)
          onConfirm()
        }}
      >
        {confirmLabel}
      </button>
      <button ref={cancelRef} type="button" className="btn btn-small" onClick={cancel}>
        {cancelLabel}
      </button>
    </span>
  )
}
