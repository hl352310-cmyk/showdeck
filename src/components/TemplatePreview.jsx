import React, { useEffect, useRef } from 'react'
import { PLACEHOLDER_SITE_URL } from '../data/builtinTemplates.js'
import { BUILTIN_RULES_DISCLAIMER_TEXT } from '../models/schemas.js'
import { toRuleData } from '../services/builtinTemplateService.js'

/** 字段组的中文名称，用于只读预览里的说明。 */
const FIELD_LABELS = {
  search: '搜索（search）',
  detail: '详情（detail）',
  play: '播放（play）',
}

/**
 * 模板预览弹窗：只读展示用途、字段说明与规则 JSON。
 * 首次启动引导和规则页共用这一个组件，避免两处口径漂移。
 */
export default function TemplatePreview({ template = null, onClose = () => {} }) {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const isOpen = Boolean(template)

  /**
   * Esc / 遮罩关闭，Tab 焦点锁在弹窗内；关闭后把焦点还给触发按钮。
   * 用 ref 保存回调，避免 onClose 每次渲染变化就重复绑定键盘事件。
   */
  useEffect(() => {
    if (!isOpen) {
      return undefined
    }
    const previousFocus = document.activeElement
    if (closeRef.current) {
      closeRef.current.focus()
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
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
        previousFocus.focus()
      }
    }
  }, [isOpen])

  if (!template) {
    return null
  }

  const fieldNotes = template.fieldNotes || {}
  // 预览与启用共用同一转换函数：只展示会被保存的 Rule 字段，不含界面用字段
  const jsonText = JSON.stringify(toRuleData(template), null, 2)

  function handleBackdropMouseDown(event) {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  return (
    <div className="overlay preview-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        className="panel preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-title"
      >
        <div className="preview-head">
          <div className="preview-head-text">
            <h2 id="preview-title">预览：{template.name}</h2>
            <p className="preview-subtitle">只读查看 · 随应用附带 · 不含真实站点</p>
          </div>
          <button ref={closeRef} type="button" className="btn btn-small" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="preview-body">
          <div className="preview-info-row">
            <span className="preview-label">站点地址</span>
            <span className="preview-value">
              {template.siteUrl || PLACEHOLDER_SITE_URL}（占位示例）
            </span>
          </div>

          {template.description ? (
            <div className="preview-info-row">
              <span className="preview-label">用途说明</span>
              <span className="preview-value">{template.description}</span>
            </div>
          ) : null}

          <div className="preview-fields">
            {['search', 'detail', 'play'].map((group) => (
              <div className="preview-field" key={group}>
                <strong>{FIELD_LABELS[group]}</strong>
                <p>{fieldNotes[group] || '这组选择器用于描述页面的对应结构。'}</p>
              </div>
            ))}
          </div>

          <div className="disclaimer-banner preview-notice" role="note">
            {BUILTIN_RULES_DISCLAIMER_TEXT}
          </div>

          <p className="preview-tip">请填入你有权限访问的站点，并遵守当地法律与目标站点服务条款。</p>

          <div className="preview-json-wrap">
            <div className="preview-json-title">
              规则 JSON（只读 · 即启用后保存的内容，id 由应用自动生成）
            </div>
            <pre className="preview-json" tabIndex={0} aria-label="只读规则 JSON">
              {jsonText}
            </pre>
          </div>
        </div>
      </div>
    </div>
  )
}
