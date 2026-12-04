import React, { useEffect, useRef } from 'react'
import { PLACEHOLDER_SITE_URL } from '../data/builtinTemplates.js'
import { BUILTIN_RULES_DISCLAIMER_TEXT } from '../models/schemas.js'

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
  const closeRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Esc 关闭 + 打开时把焦点放到关闭按钮上；用 ref 保存回调避免每次渲染重复绑定
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    if (closeRef.current) {
      closeRef.current.focus()
    }
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  if (!template) {
    return null
  }

  const fieldNotes = template.fieldNotes || {}
  const jsonText = JSON.stringify(template, null, 2)

  function handleBackdropMouseDown(event) {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  return (
    <div className="overlay preview-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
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
            <div className="preview-json-title">规则 JSON（只读）</div>
            <pre className="preview-json">{jsonText}</pre>
          </div>
        </div>
      </div>
    </div>
  )
}
