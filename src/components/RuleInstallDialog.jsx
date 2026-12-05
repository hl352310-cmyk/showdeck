import React, { useEffect, useId, useRef, useState } from 'react'
import { RULE_REPOSITORY_DISCLAIMER_TEXT } from '../models/schemas.js'
import { announceError } from '../utils/announcer.js'
import { describeInstallBusyDisabled } from '../utils/controlHints.js'
import { countSelectorGroups, describeConfirmDisabled, safeLinkHref } from '../utils/ruleMarket.js'

/**
 * 规则安装 / 更新确认层。
 *
 * 焦点锁、Esc 关闭、遮罩关闭与关闭后还焦点，沿用 TemplatePreview.jsx 的模式：
 * 用 ref 保存回调，避免父组件每次渲染重新绑定键盘事件；
 * 弹层默认不勾选，用户必须逐条确认后才允许写入。
 */
export default function RuleInstallDialog({
  mode = 'install',
  item = null,
  onClose = () => {},
  onConfirm = async () => {},
}) {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(false)
  const errorId = useId()
  const confirmHintId = useId()
  const busyHintId = useId()
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isOpen = Boolean(item)
  const isUpdate = mode === 'update'

  onCloseRef.current = onClose
  busyRef.current = busy

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }
    const previousFocus = document.activeElement
    if (closeRef.current) {
      closeRef.current.focus({ preventScroll: true })
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        // 写入过程中不允许 Esc 逃逸，错误信息必须留在弹层里给用户看到
        if (busyRef.current) {
          return
        }
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) {
        return
      }
      const focusable = Array.from(
        dialogRef.current.querySelectorAll(
          'button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (focusable.length === 0) {
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [isOpen])

  // 切换规则或安装 / 更新模式时，确认勾选与错误必须重置
  useEffect(() => {
    setAcknowledged(false)
    setError('')
    setBusy(false)
  }, [item && item.key, mode])

  if (!item) {
    return null
  }

  const groupCount = countSelectorGroups(item.selectors)
  const confirmLabel = isUpdate ? '确认更新' : '确认安装'
  const confirmHint = describeConfirmDisabled(acknowledged, busy, isUpdate)
  const busyHint = describeInstallBusyDisabled(busy, isUpdate)
  const confirmDescribedBy = [error ? errorId : '', confirmHint ? confirmHintId : '']
    .filter(Boolean)
    .join(' ')

  function handleBackdropMouseDown(event) {
    if (event.target === event.currentTarget && !busy) {
      onClose()
    }
  }

  async function handleConfirm() {
    if (!acknowledged || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm()
      onClose()
    } catch (caught) {
      const text = caught && caught.message
        ? caught.message
        : (isUpdate ? '更新失败，请稍后重试。' : '安装失败，请稍后重试。')
      setError(text)
      announceError(text)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="overlay preview-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        className="panel preview-dialog market-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-dialog-title"
        aria-describedby={error ? `market-dialog-notice ${errorId}` : 'market-dialog-notice'}
      >
        <div className="preview-head">
          <div className="preview-head-text">
            <h2 id="market-dialog-title">{isUpdate ? '确认更新规则' : '确认安装规则'}</h2>
            <p className="preview-subtitle">
              {isUpdate
                ? '只更新规则内容，不改变启用状态与观看记录'
                : '逐条确认后再写入本地，安装后默认停用'}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-small"
            onClick={onClose}
            disabled={busy}
            aria-describedby={busyHint ? busyHintId : undefined}
            title={busyHint || undefined}
          >
            关闭
          </button>
        </div>

        <div className="preview-body">
          <div className="preview-info-row">
            <span className="preview-label">名称</span>
            <span className="preview-value">{item.name}</span>
          </div>
          <div className="preview-info-row">
            <span className="preview-label">站点</span>
            <span className="preview-value">{item.siteUrl || item.siteHost}</span>
          </div>
          <div className="preview-info-row">
            <span className="preview-label">版本</span>
            <span className="preview-value">{item.version}</span>
          </div>
          <div className="preview-info-row">
            <span className="preview-label">选择器组数</span>
            <span className="preview-value">{groupCount} 组</span>
          </div>
          <div className="preview-info-row">
            <span className="preview-label">原始 URL</span>
            <span className="preview-value">
              {safeLinkHref(item.repoUrl) ? (
                <a href={safeLinkHref(item.repoUrl)} target="_blank" rel="noopener noreferrer">
                  {item.repoUrl}
                </a>
              ) : (
                <span>{item.repoUrl || '未提供'}</span>
              )}
            </span>
          </div>

          <div className="disclaimer-banner preview-notice" id="market-dialog-notice" role="note">
            规则只影响搜索与解析，应用不内置片源。{RULE_REPOSITORY_DISCLAIMER_TEXT}
          </div>

          <label className="market-dialog-check">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={busy}
              aria-describedby={busyHint ? busyHintId : undefined}
              title={busyHint || undefined}
            />
            <span>
              {isUpdate
                ? '我已了解：只更新规则内容，不改变启用状态与观看记录。'
                : `我已查看「${item.name}」的名称、站点与版本，确认安装。`}
            </span>
          </label>

          {error ? (
            <p id={errorId} className="message message-error market-dialog-error" role="status">
              {error}
            </p>
          ) : null}

          {confirmHint ? <p id={confirmHintId} className="sr-only">{confirmHint}</p> : null}
          {busyHint ? <p id={busyHintId} className="sr-only">{busyHint}</p> : null}

          <div className="market-dialog-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleConfirm}
              disabled={Boolean(confirmHint)}
              aria-describedby={confirmDescribedBy || undefined}
              title={confirmHint || undefined}
            >
              {busy ? (isUpdate ? '正在更新…' : '正在安装…') : confirmLabel}
            </button>
            <button
              type="button"
              className="btn"
              onClick={onClose}
              disabled={busy}
              aria-describedby={busyHint ? busyHintId : undefined}
              title={busyHint || undefined}
            >
              取消
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
