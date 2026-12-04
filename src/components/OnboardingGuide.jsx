import React, { useMemo, useRef, useState } from 'react'
import { BUILTIN_RULES_DISCLAIMER_TEXT, DISCLAIMER_TEXT, MAX_RULES } from '../models/schemas.js'
import { enableTemplate } from '../services/builtinTemplateService.js'
import ruleService from '../services/ruleService.js'
import settingsService from '../services/settingsService.js'
import TemplatePreview from './TemplatePreview.jsx'

/**
 * 首次启动引导：先知情、再选择。
 * 默认全部不勾选；不勾选也能进入应用。只有用户主动勾选才复制模板为普通规则。
 */
export default function OnboardingGuide({ templates = [], templateError = '', onDone = () => {} }) {
  const [selectedIds, setSelectedIds] = useState([])
  const [preview, setPreview] = useState(null)
  const [showFullDisclaimer, setShowFullDisclaimer] = useState(false)
  const [message, setMessage] = useState({ type: 'info', text: '' })
  const [importFailed, setImportFailed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  const selectedTemplates = useMemo(
    () => templates.filter((template) => selectedIds.includes(template.id)),
    [templates, selectedIds],
  )

  /** 勾选/取消勾选，默认全不勾选。 */
  function toggleSelect(id) {
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    )
  }

  /**
   * 进入应用：逐条启用被勾选的模板。
   * 任何导入失败都只显示中文提示，不阻塞进入应用，也不静默重试造成重复导入。
   */
  function handleEnter() {
    // ref 同步拦截连点，避免同一批模板被并发导入两次
    if (submittingRef.current) {
      return
    }
    submittingRef.current = true
    setSubmitting(true)

    const errors = []
    try {
      const existingCount = ruleService.list().length
      if (selectedTemplates.length + existingCount > MAX_RULES) {
        // 先算容量，避免「前几条成功、最后一条失败」的半截导入
        errors.push(
          `最多只能保存 ${MAX_RULES} 条规则，当前已有 ${existingCount} 条，本次没有导入任何模板。` +
            '请先进入应用删除不需要的规则，再到「规则」页启用。',
        )
      } else {
        for (const template of selectedTemplates) {
          try {
            enableTemplate(template)
          } catch (error) {
            errors.push(`「${template.name}」启用失败：${error.message || '请稍后重试。'}`)
          }
        }
      }
    } catch (error) {
      errors.push(`读取现有规则失败：${error.message || '请稍后重试。'}`)
    }

    try {
      settingsService.completeOnboarding()
    } catch (error) {
      // 存储不可用时只记本地日志，仍然允许用户进入应用
      console.warn('首次引导标记保存失败：', error)
    }

    submittingRef.current = false
    setSubmitting(false)

    if (errors.length > 0) {
      setImportFailed(true)
      setMessage({
        type: 'error',
        text: `${errors.join(' ')} 你可以直接进入应用，稍后在「规则」页重试。`,
      })
      return
    }
    onDone()
  }

  return (
    <div className="onboarding-overlay">
      <div
        className="onboarding-card"
        role="dialog"
        aria-modal="true"
        aria-hidden={preview ? 'true' : undefined}
        aria-labelledby="onboarding-title"
      >
        <header className="onboarding-header">
          <span className="onboarding-logo" aria-hidden="true">剧</span>
          <h1 id="onboarding-title">欢迎使用 剧集聚合</h1>
          <p className="onboarding-tagline">自带规则 · 不带片源</p>
        </header>

        <div className="disclaimer-banner" role="note">
          {BUILTIN_RULES_DISCLAIMER_TEXT}
        </div>

        <p className="onboarding-desc">
          选择要添加的模板（可不选，稍后在「规则」页添加）。默认全部不勾选；只有你主动勾选并点击
          「进入应用」，才会把模板复制成一条可编辑的普通规则。
        </p>

        {templateError ? (
          <p className="message message-error" role="alert">
            {templateError}
          </p>
        ) : null}

        {templates.length === 0 ? (
          <div className="empty-state empty-compact">
            <p>当前没有可用的内置模板。</p>
            <p>你仍可进入应用，在「规则」页自行导入规则。</p>
          </div>
        ) : (
          <ul className="template-list">
            {templates.map((template) => (
              <li className="template-option" key={template.id}>
                <label className="template-check">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(template.id)}
                    onChange={() => toggleSelect(template.id)}
                  />
                  <span className="template-option-text">
                    <strong>{template.name}</strong>
                    <span>{template.description}</span>
                  </span>
                </label>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => setPreview(template)}
                >
                  预览
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="onboarding-extra">
          <button
            type="button"
            className="onboarding-link"
            aria-expanded={showFullDisclaimer}
            onClick={() => setShowFullDisclaimer((visible) => !visible)}
          >
            {showFullDisclaimer ? '收起完整免责声明' : '查看完整免责声明'}
          </button>
          {showFullDisclaimer ? (
            <div className="onboarding-disclaimer-full">
              <p>{DISCLAIMER_TEXT}</p>
              <p>{BUILTIN_RULES_DISCLAIMER_TEXT}</p>
            </div>
          ) : null}
        </div>

        {message.text ? (
          <p className={`message message-${message.type}`} role="alert">
            {message.text}
          </p>
        ) : null}

        <footer className="onboarding-footer">
          <span className="onboarding-hint">
            {selectedTemplates.length === 0
              ? '未勾选任何模板，进入应用后搜索行为与之前一致。'
              : `已选择 ${selectedTemplates.length} 条模板。`}
          </span>
          <div className="onboarding-actions">
            {importFailed ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onDone}
                disabled={submitting}
              >
                直接进入应用
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleEnter}
                disabled={submitting}
              >
                进入应用 →
              </button>
            )}
          </div>
        </footer>
      </div>

      {preview ? (
        <TemplatePreview template={preview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  )
}
