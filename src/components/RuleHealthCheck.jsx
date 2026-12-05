import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RULE_HEALTH_BADGE_FAIL,
  RULE_HEALTH_BADGE_PASS,
  RULE_HEALTH_BADGE_PENDING,
  RULE_HEALTH_BADGE_RUNNING,
  RULE_HEALTH_BUSY,
  RULE_HEALTH_CLOSE,
  RULE_HEALTH_EDIT,
  RULE_HEALTH_FIELD_LABEL,
  RULE_HEALTH_FIELD_PLACEHOLDER,
  RULE_HEALTH_IDLE_DETAIL,
  RULE_HEALTH_KEYWORD_HINT,
  RULE_HEALTH_LABELS,
  RULE_HEALTH_PANEL_LABEL,
  RULE_HEALTH_REASON,
  RULE_HEALTH_RESULT_LABEL,
  RULE_HEALTH_RUNNING,
  RULE_HEALTH_SKIPPED_DETAIL,
  RULE_HEALTH_START,
  RULE_HEALTH_SUGGEST_PREFIX,
  RULE_HEALTH_SUGGEST_SUFFIX,
} from '../models/schemas.js'
import ruleDiagnosisService from '../services/ruleDiagnosisService.js'
import { announceStatus } from '../utils/announcer.js'
import { describeHealthInputDisabled, describeHealthStartDisabled } from '../utils/controlHints.js'

/** 逐段展示的固定顺序；结论由服务层按实际执行结果提供。 */
const STAGES = [
  { stage: 'search', label: RULE_HEALTH_LABELS.search },
  { stage: 'detail', label: RULE_HEALTH_LABELS.detail },
  { stage: 'play', label: RULE_HEALTH_LABELS.play },
]

/**
 * 规则体检面板：用户主动输入关键词后，逐段展示搜索 / 详情 / 播放的中文结论。
 * 面板只在内存中保存本次结论；不修改规则、不写存储、不保存关键词。
 */
export default function RuleHealthCheck({ rule, onClose = () => {}, onResult = () => {} }) {
  const navigate = useNavigate()
  const [keyword, setKeyword] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const ruleId = rule && typeof rule.id === 'string' ? rule.id : ''

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  /**
   * 发起一次体检。ref 与 state 双重锁避免重复点击；
   * 过期请求（服务层 reqToken 判 stale 返回 null）直接丢弃。
   */
  async function handleStart() {
    if (busyRef.current || !rule) {
      return
    }
    if (keyword.trim() === '') {
      setProgress(RULE_HEALTH_KEYWORD_HINT)
      return
    }
    busyRef.current = true
    setBusy(true)
    setResult(null)
    setProgress(RULE_HEALTH_RUNNING)
    try {
      const final = await ruleDiagnosisService.diagnose(rule, keyword)
      if (!mountedRef.current || final === null) {
        return
      }
      setResult(final)
      setProgress(final.ok ? final.detail : `${final.title}：${final.detail}`)
      announceStatus(
        `${RULE_HEALTH_PANEL_LABEL}${final.ok ? RULE_HEALTH_BADGE_PASS : RULE_HEALTH_BADGE_FAIL}：${final.detail}`,
      )
      onResult(ruleId, final)
    } finally {
      if (mountedRef.current) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }

  /** 跳回规则列表并聚焦这条规则的编辑框；把建议字段一并带过去供用户参考。 */
  function handleEdit(fixTarget) {
    navigate('/rules', { state: { focusRuleId: ruleId, fixTarget: fixTarget || '' } })
  }

  const startHint = describeHealthStartDisabled(busy, keyword)
  const inputHint = describeHealthInputDisabled(busy)

  return (
    <section className="health-panel" aria-label={`${RULE_HEALTH_PANEL_LABEL}：${rule && rule.name ? rule.name : ''}`}>
      <div className="health-panel-head">
        <strong>{RULE_HEALTH_RESULT_LABEL}</strong>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>
          {RULE_HEALTH_CLOSE}
        </button>
      </div>

      <p className="health-panel-note" role="note">
        {RULE_HEALTH_KEYWORD_HINT}
      </p>

      <div className="health-search-row">
        <label className="field-label" htmlFor={`health-keyword-${ruleId || 'unknown'}`}>
          {RULE_HEALTH_FIELD_LABEL}
        </label>
        <input
          id={`health-keyword-${ruleId || 'unknown'}`}
          className="text-input health-keyword"
          type="text"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              handleStart()
            }
          }}
          placeholder={RULE_HEALTH_FIELD_PLACEHOLDER}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          aria-describedby={inputHint ? `health-input-hint-${ruleId || 'unknown'}` : undefined}
          title={inputHint || undefined}
        />
        <button
          type="button"
          className="btn btn-small btn-primary"
          onClick={handleStart}
          disabled={Boolean(startHint)}
          aria-describedby={startHint ? `health-start-hint-${ruleId || 'unknown'}` : undefined}
          title={startHint || undefined}
        >
          {busy ? RULE_HEALTH_BUSY : RULE_HEALTH_START}
        </button>
      </div>
      <span id={`health-start-hint-${ruleId || 'unknown'}`} className="sr-only">{startHint}</span>
      {inputHint ? <span id={`health-input-hint-${ruleId || 'unknown'}`} className="sr-only">{inputHint}</span> : null}

      {/* 全站 polite 区域负责播报完成结论；这里播报逐段进展。 */}
      <p className="health-live sr-only" aria-live="polite" aria-atomic="true">{progress}</p>

      <ol className="health-stages" aria-busy={busy}>
        {STAGES.map(({ stage, label }) => {
          const item = result && Array.isArray(result.stages)
            ? result.stages.find((entry) => entry && entry.stage === stage)
            : null
          const state = item ? (item.ok ? 'ok' : 'fail') : 'idle'
          const detail = item
            ? item.detail
            : result
              ? RULE_HEALTH_SKIPPED_DETAIL
              : RULE_HEALTH_IDLE_DETAIL
          const badge = item
            ? (item.ok ? RULE_HEALTH_BADGE_PASS : RULE_HEALTH_BADGE_FAIL)
            : busy
              ? RULE_HEALTH_BADGE_RUNNING
              : RULE_HEALTH_BADGE_PENDING
          return (
            <li className={`health-stage is-${state}`} key={stage}>
              <div className="health-stage-head">
                <strong>{label}</strong>
                <span className="health-badge">{badge}</span>
              </div>
              <p className="health-stage-detail">{detail}</p>
              {item && !item.ok && item.fixHint ? (
                <div className="health-reason">
                  <p>
                    {RULE_HEALTH_REASON}
                    {item.fixHint}
                    {item.fixTarget
                      ? `${RULE_HEALTH_SUGGEST_PREFIX}${item.fixTarget}${RULE_HEALTH_SUGGEST_SUFFIX}`
                      : ''}
                  </p>
                  <button type="button" className="btn btn-small" onClick={() => handleEdit(item.fixTarget)}>
                    {RULE_HEALTH_EDIT}
                  </button>
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
