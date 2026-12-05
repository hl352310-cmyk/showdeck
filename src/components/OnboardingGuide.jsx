import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  APP_TAGLINE,
  BUILTIN_RULES_DISCLAIMER_TEXT,
  DISCLAIMER_TEXT,
  MAX_RULES,
  ONBOARDING_BEGINNER_SUMMARY,
  ONBOARDING_BEGINNER_TITLE,
  ONBOARDING_CTA_BEGINNER,
  ONBOARDING_CTA_EDITOR,
  ONBOARDING_CTA_EXISTING,
  ONBOARDING_EDITOR_HINT,
  ONBOARDING_EXISTING_HINT,
  ONBOARDING_NO_RULE_HINT,
  ONBOARDING_PATHS_LABEL,
  ONBOARDING_SELECTOR_CHEATSHEET,
  ONBOARDING_STEPS,
  ONBOARDING_STEPS_LABEL,
  ONBOARDING_TEMPLATE_WARNING,
} from '../models/schemas.js'
import { enableTemplate } from '../services/builtinTemplateService.js'
import ruleService from '../services/ruleService.js'
import settingsService from '../services/settingsService.js'
import { announceError } from '../utils/announcer.js'
import { describeOnboardingSubmitDisabled } from '../utils/controlHints.js'
import TemplatePreview from './TemplatePreview.jsx'

/** 三步图的线性图标：纯 SVG，不引用任何图片或站点标识。 */
function StepIcon({ kind = 0 }) {
  if (kind === 0) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
        <path d="M14 3.5V8h4" />
        <path d="M9 12h6M9 15.5h6M9 19h3" />
      </svg>
    )
  }
  if (kind === 1) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
        <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.5" />
      <path d="m10 8.5 6 3.5-6 3.5v-7Z" />
    </svg>
  )
}

/**
 * 首次启动引导：先知情、再选择。
 * 默认全部不勾选；不勾选也能进入应用。只有用户主动勾选才复制模板为普通规则。
 * 模板统一使用 example.com 占位域名，勾选后立即提示不能用于真实搜索。
 */
export default function OnboardingGuide({ templates = [], templateError = '', onDone = () => {} }) {
  const navigate = useNavigate()
  const [selectedIds, setSelectedIds] = useState([])
  const [preview, setPreview] = useState(null)
  const [showFullDisclaimer, setShowFullDisclaimer] = useState(false)
  const [showBeginner, setShowBeginner] = useState(false)
  const [message, setMessage] = useState({ type: 'info', text: '' })
  const [importFailed, setImportFailed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const dialogRef = useRef(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  // 错误统一交给全局唯一的 assertive live region 播报，这里不再加 role="alert"。
  useEffect(() => {
    if (templateError) {
      announceError(templateError)
    }
  }, [templateError])

  useEffect(() => {
    if (message.type === 'error' && message.text) {
      announceError(message.text)
    }
  }, [message.type, message.text])

  const selectedTemplates = useMemo(
    () => templates.filter((template) => selectedIds.includes(template.id)),
    [templates, selectedIds],
  )

  /**
   * 引导弹窗焦点锁与 Esc（复用 TemplatePreview.jsx 的模式）。
   * 预览弹窗打开时让位给预览自己的焦点锁，避免两层 keydown 相互抢焦点。
   */
  useEffect(() => {
    if (preview) {
      return undefined
    }
    const focusable = dialogRef.current
      ? Array.from(
          dialogRef.current.querySelectorAll(
            'button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        )
      : []
    if (focusable.length > 0) {
      focusable[0].focus({ preventScroll: true })
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onDoneRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) {
        return
      }
      const items = Array.from(
        dialogRef.current.querySelectorAll(
          'button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (items.length === 0) {
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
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
    }
  }, [preview])

  /**
   * 关闭后焦点归还：优先回到打开前的触发元素；首次启动没有触发元素（activeElement 为 body）
   * 时退回到主内容区第一个可聚焦元素，绝不让焦点滞留 body。
   */
  useEffect(() => {
    const trigger = document.activeElement
    return () => {
      const fallback = document.querySelector(
        '.app-main input:not([disabled]), .app-main button:not([disabled]), .app-main a[href], .app-main [tabindex]:not([tabindex="-1"])',
      )
      const target =
        trigger && trigger !== document.body && document.contains(trigger) ? trigger : fallback
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true })
      }
    }
  }, [])

  /** 勾选/取消勾选，默认全不勾选。 */
  function toggleSelect(id) {
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    )
  }

  /**
   * 结束引导并跳转到指定页面。
   * 无论从哪个 CTA 离开，都先写「引导已完成」，避免返回首页时重复弹出。
   */
  function finishAndNavigate(path, state) {
    if (submittingRef.current) {
      return
    }
    submittingRef.current = true
    setSubmitting(true)
    try {
      settingsService.completeOnboarding()
    } catch (error) {
      console.warn('首次引导标记保存失败：', error)
    }
    navigate(path, { state })
    onDoneRef.current()
  }

  /**
   * 进入应用：逐条启用被勾选的模板。
   * 任何导入失败都只显示中文提示，不阻塞进入应用，也不静默重试造成重复导入。
   */
  function handleEnter() {
    if (submittingRef.current) {
      return
    }
    submittingRef.current = true
    setSubmitting(true)

    const errors = []
    try {
      const existingCount = ruleService.list().length
      if (selectedTemplates.length + existingCount > MAX_RULES) {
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

  const submitHint = describeOnboardingSubmitDisabled(submitting)

  return (
    <div className="onboarding-overlay">
      <div
        ref={dialogRef}
        className="onboarding-card"
        role="dialog"
        aria-modal="true"
        aria-hidden={preview ? 'true' : undefined}
        aria-labelledby="onboarding-title"
      >
        <header className="onboarding-header">
          <span className="onboarding-logo" aria-hidden="true">剧</span>
          <h1 id="onboarding-title">欢迎使用 剧集聚合</h1>
          <p className="onboarding-tagline">{APP_TAGLINE}</p>
        </header>

        <div className="disclaimer-banner" role="note">
          {BUILTIN_RULES_DISCLAIMER_TEXT}
        </div>
        <span id="onboarding-submitting-hint" className="sr-only">{submitHint}</span>

        <ol className="onboarding-steps" aria-label={ONBOARDING_STEPS_LABEL}>
          {ONBOARDING_STEPS.map((step, index) => (
            <li className="onboarding-step" key={step.title}>
              <span className="onboarding-step-icon" aria-hidden="true">
                <StepIcon kind={index} />
              </span>
              <span className="onboarding-step-index" aria-hidden="true">{index + 1}</span>
              <span className="onboarding-step-text">
                <strong>{step.title}</strong>
                <span className="onboarding-step-detail">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>

        <p className="onboarding-desc">
          选择要添加的模板（可不选，稍后在「规则」页添加）。默认全部不勾选；只有你主动勾选并点击
          「进入应用」，才会把模板复制成一条可编辑的普通规则。
        </p>
        <p className="onboarding-no-rule-hint" role="note">{ONBOARDING_NO_RULE_HINT}</p>

        {templateError ? (
          <p className="message message-error" role="group">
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
              <li
                className={`template-option${selectedIds.includes(template.id) ? ' is-placeholder-selected' : ''}`}
                key={template.id}
              >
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

        {selectedTemplates.length > 0 ? (
          <p className="onboarding-template-warning" role="note">
            {ONBOARDING_TEMPLATE_WARNING}
          </p>
        ) : null}

        <div className="onboarding-extra">
          <button
            type="button"
            className="onboarding-link"
            aria-expanded={showBeginner}
            aria-controls="onboarding-beginner"
            onClick={() => setShowBeginner((visible) => !visible)}
          >
            {showBeginner ? `收起${ONBOARDING_BEGINNER_TITLE}` : ONBOARDING_BEGINNER_TITLE}
          </button>
          {showBeginner ? (
            <section className="onboarding-beginner" id="onboarding-beginner" aria-label={ONBOARDING_BEGINNER_TITLE}>
              <p>{ONBOARDING_BEGINNER_SUMMARY}</p>
              <dl className="onboarding-cheat">
                {ONBOARDING_SELECTOR_CHEATSHEET.map((item) => (
                  <div className="onboarding-cheat-row" key={item.token}>
                    <dt><code>{item.token}</code></dt>
                    <dd>{item.meaning}</dd>
                  </div>
                ))}
              </dl>
              <p className="onboarding-editor-hint">{ONBOARDING_EDITOR_HINT}</p>
              <button
                type="button"
                className="btn btn-small"
                disabled={submitting}
                aria-describedby={submitHint ? 'onboarding-submitting-hint' : undefined}
                title={submitHint || undefined}
                onClick={() => finishAndNavigate('/rules/editor')}
              >
                {ONBOARDING_CTA_EDITOR}
              </button>
            </section>
          ) : null}
        </div>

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
          <p className={`message message-${message.type}`} role="status">
            {message.text}
          </p>
        ) : null}

        <div className="onboarding-paths" role="group" aria-label={ONBOARDING_PATHS_LABEL}>
          <button
            type="button"
            className="btn btn-small btn-secondary"
            disabled={submitting}
                aria-describedby={submitHint ? 'onboarding-submitting-hint' : undefined}
                title={submitHint || undefined}
            onClick={() => finishAndNavigate('/rules', { focusRuleJson: true })}
          >
            {ONBOARDING_CTA_EXISTING} →
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            disabled={submitting}
                aria-describedby={submitHint ? 'onboarding-submitting-hint' : undefined}
                title={submitHint || undefined}
            aria-expanded={showBeginner}
            onClick={() => setShowBeginner(true)}
          >
            {ONBOARDING_CTA_BEGINNER} →
          </button>
          <span className="onboarding-path-hint">{ONBOARDING_EXISTING_HINT}</span>
        </div>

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
                aria-describedby={submitHint ? 'onboarding-submitting-hint' : undefined}
                title={submitHint || undefined}
              >
                直接进入应用
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleEnter}
                disabled={submitting}
                aria-describedby={submitHint ? 'onboarding-submitting-hint' : undefined}
                title={submitHint || undefined}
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
