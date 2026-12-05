import React, { useEffect, useId, useRef, useState } from 'react'
import {
  DANMAKU_AREAS,
  DANMAKU_DISCLAIMER,
  DANMAKU_COUNT_MAX,
  DANMAKU_COUNT_MIN,
  DANMAKU_OPACITY_MAX,
  DANMAKU_OPACITY_MIN,
  shouldCommitKeywords,
} from '../services/danmakuService.js'
import { describeAddDisabled, describeImportDisabled } from '../utils/controlHints.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'
import { announceStatus } from '../utils/announcer.js'

/**
 * 播放器弹幕控件：一个「弹幕」按钮展开开关、显示设置与弹幕源管理。
 * 交互骨架与 SubtitleControls / ExternalPlayerControls 完全一致：
 * 点空白收起、Esc 收起并归还焦点、aria-haspopup/expanded、focus-visible。
 *
 * 只负责交互与展示；安全校验、持久化、解析都在 danmakuService 里。
 */

const FONT_OPTIONS = [14, 16, 18, 20, 24, 28, 32]
const AREA_LABELS = { scroll: '滚动', top: '顶部', bottom: '底部' }

export default function DanmakuControls({
  settings,
  sources = [],
  sourceStatuses = {},
  onToggle = () => {},
  onSettingsChange = () => {},
  onAddUrl = () => ({ ok: false, message: '添加失败，请重试。' }),
  onAddFile = () => Promise.resolve({ ok: false, message: '导入失败，请重试。' }),
  onRemoveSource = () => {},
}) {
  const config = settings || {}
  const [open, setOpen] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const [inputError, setInputError] = useState('')
  const [fileError, setFileError] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const [keywordDraft, setKeywordDraft] = useState(typeof config.blockedKeywords === 'string' ? config.blockedKeywords : '')
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const fileInputRef = useRef(null)
  // 回车提交后紧跟着失焦时 props 可能还没更新，用本地记录避免重复写同一份屏蔽词。
  const lastCommittedKeywordsRef = useRef(
    typeof config.blockedKeywords === 'string' ? config.blockedKeywords : '',
  )
  const urlId = useId()
  const urlErrorId = useId()
  const urlAddHintId = useId()
  const fileErrorId = useId()
  const fileBusyHintId = useId()
  const disclaimerId = useId()
  const opacityId = useId()
  const fontSizeId = useId()
  const areaId = useId()
  const maxCountId = useId()
  const keywordId = useId()

  // 展开时点空白处收起；Esc 收起并把焦点还给触发按钮。
  useEffect(() => {
    if (!open) {
      return undefined
    }
    function handlePointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        if (triggerRef.current) {
          triggerRef.current.focus()
        }
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  // 外部重置设置时同步屏蔽词草稿，避免输入框显示旧值。
  useEffect(() => {
    const external = typeof config.blockedKeywords === 'string' ? config.blockedKeywords : ''
    setKeywordDraft(external)
    lastCommittedKeywordsRef.current = external
  }, [config.blockedKeywords])

  function close() {
    setOpen(false)
    if (triggerRef.current) {
      triggerRef.current.focus()
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    const raw = inputValue.trim()
    const checked = validateMediaUrl(raw)
    if (!checked.ok) {
      setInputError(checked.message)
      announceStatus(checked.message)
      return
    }
    const result = onAddUrl(checked.url) || { ok: false, message: '添加失败，请重试。' }
    if (!result.ok) {
      // 结果文案就地展示；读屏统一由播放器播报，避免连写两次只听到后一句。
      setInputError(result.message)
      return
    }
    setInputValue('')
    setInputError('')
  }

  async function handleFileChange(event) {
    const file = event.target.files && event.target.files[0]
    // 允许连续导入同一个文件
    event.target.value = ''
    if (!file) {
      return
    }
    setFileBusy(true)
    setFileError('')
    try {
      const result = await onAddFile(file)
      if (!result || !result.ok) {
        setFileError((result && result.message) || '导入失败，请重试。')
      }
      // 成功 / 失败的读屏都由播放器统一处理，这里只管就地反馈。
    } catch (error) {
      setFileError('导入失败，请重试。')
    } finally {
      setFileBusy(false)
    }
  }

  function commitKeywords() {
    const next = keywordDraft.trim()
    // 播放器会带上具体屏蔽词播报，这里不再重复写入同一个 live region。
    if (!shouldCommitKeywords(next, lastCommittedKeywordsRef.current)) {
      return
    }
    lastCommittedKeywordsRef.current = next
    onSettingsChange({ blockedKeywords: next })
  }

  const enabled = Boolean(config.enabled)
  const currentArea = DANMAKU_AREAS.includes(config.area) ? config.area : 'scroll'
  const currentOpacity = typeof config.opacity === 'number' ? config.opacity : 0.85
  const currentFontSize = typeof config.fontSize === 'number' ? config.fontSize : 20
  const currentMaxCount = typeof config.maxCount === 'number' ? config.maxCount : 60
  const importHint = describeImportDisabled(fileBusy)
  const importDescribedBy = [fileError ? fileErrorId : '', importHint ? fileBusyHintId : '']
    .filter(Boolean)
    .join(' ')
  const addHint = describeAddDisabled(inputValue)

  return (
    <div className="player-danmaku" ref={rootRef}>
      <div className="player-extra-group">
        <button
          ref={triggerRef}
          type="button"
          className="btn btn-small player-danmaku-trigger"
          aria-label={`弹幕设置，当前${enabled ? '开启' : '关闭'}`}
          aria-expanded={open}
          aria-haspopup="true"
          aria-describedby={disclaimerId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="player-danmaku-icon" aria-hidden="true">弹</span>
          <span>弹幕：{enabled ? '开' : '关'}</span>
        </button>
      </div>

      {/* 固定合规提示：即使浮层收起也保留在可访问树里 */}
      <p id={disclaimerId} className="sr-only">{DANMAKU_DISCLAIMER}</p>

      {open ? (
        <div className="player-popover panel" role="group" aria-label="弹幕设置与弹幕源">
          <div className="player-popover-head">
            <strong>弹幕</strong>
            <div className="player-danmaku-actions">
              <button
                type="button"
                className="btn btn-small btn-primary"
                aria-pressed={enabled}
                onClick={() => onToggle(!enabled)}
              >
                {enabled ? '关闭弹幕' : '开启弹幕'}
              </button>
              <button type="button" className="btn btn-ghost btn-small" onClick={close}>
                收起
              </button>
            </div>
          </div>

          <div className="player-danmaku-settings">
            <div className="player-danmaku-field">
              <label htmlFor={opacityId}>透明度 {Math.round(currentOpacity * 100)}%</label>
              <input
                id={opacityId}
                type="range"
                min={DANMAKU_OPACITY_MIN}
                max={DANMAKU_OPACITY_MAX}
                step="0.05"
                value={currentOpacity}
                aria-label="弹幕透明度"
                onChange={(event) => onSettingsChange({ opacity: Number(event.target.value) })}
              />
            </div>
            <div className="player-danmaku-field">
              <label htmlFor={fontSizeId}>字号</label>
              <select
                id={fontSizeId}
                className="select-input"
                aria-label="弹幕字号"
                value={currentFontSize}
                onChange={(event) => onSettingsChange({ fontSize: Number(event.target.value) })}
              >
                {FONT_OPTIONS.map((size) => (
                  <option key={size} value={size}>{size}px</option>
                ))}
              </select>
            </div>
            <div className="player-danmaku-field">
              <label htmlFor={areaId}>显示区域</label>
              <select
                id={areaId}
                className="select-input"
                aria-label="弹幕显示区域"
                value={currentArea}
                onChange={(event) => onSettingsChange({ area: event.target.value })}
              >
                {DANMAKU_AREAS.map((area) => (
                  <option key={area} value={area}>{AREA_LABELS[area]}</option>
                ))}
              </select>
            </div>
            <div className="player-danmaku-field">
              <label htmlFor={maxCountId}>同时显示上限 {currentMaxCount} 条</label>
              <input
                id={maxCountId}
                type="range"
                min={DANMAKU_COUNT_MIN}
                max={DANMAKU_COUNT_MAX}
                step="10"
                value={currentMaxCount}
                aria-label="弹幕同时显示条数上限"
                onChange={(event) => onSettingsChange({ maxCount: Number(event.target.value) })}
              />
            </div>
            <div className="player-danmaku-field player-danmaku-field-wide">
              <label htmlFor={keywordId}>屏蔽关键词（逗号分隔）</label>
              <input
                id={keywordId}
                className="text-input"
                type="text"
                inputMode="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="例如：剧透，广告"
                value={keywordDraft}
                aria-label="弹幕屏蔽关键词，逗号分隔"
                onChange={(event) => setKeywordDraft(event.target.value)}
                onBlur={commitKeywords}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commitKeywords()
                  }
                }}
              />
            </div>
          </div>

          <form className="player-add-form" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor={urlId}>添加弹幕地址</label>
            <input
              id={urlId}
              className="text-input"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴弹幕直链，如 https://…/danmaku.xml"
              value={inputValue}
              aria-invalid={Boolean(inputError)}
              aria-describedby={inputError ? urlErrorId : undefined}
              onChange={(event) => {
                setInputValue(event.target.value)
                if (inputError) {
                  setInputError('')
                }
              }}
            />
            <button
              type="submit"
              className="btn btn-small btn-primary"
              disabled={Boolean(addHint)}
              aria-describedby={addHint ? urlAddHintId : undefined}
              title={addHint || undefined}
            >
              添加
            </button>
          </form>
          {addHint ? <p id={urlAddHintId} className="sr-only">{addHint}</p> : null}
          {/* 校验错误由全局 live region 播报，这里只就地显示并通过 aria-describedby 关联输入框。 */}
          {inputError ? <p className="player-add-error" id={urlErrorId}>{inputError}</p> : null}

          <div className="player-danmaku-file-row">
            <input
              ref={fileInputRef}
              className="sr-only"
              type="file"
              accept=".xml,.json,application/json,text/xml"
              tabIndex={-1}
              aria-label="选择本地弹幕文件"
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="btn btn-small"
              aria-label="导入本地弹幕文件"
              aria-describedby={importDescribedBy || undefined}
              title={importHint || undefined}
              disabled={fileBusy}
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.click()
                }
              }}
            >
              {fileBusy ? '读取中…' : '导入本地文件'}
            </button>
            <span className="player-extra-hint">.xml / .json，仅在本机读取</span>
          </div>
          {importHint ? <p id={fileBusyHintId} className="sr-only">{importHint}</p> : null}
          {/* 导入结果由播放器单点播报，避免与 assertive 错误区竞争读屏。 */}
          {fileError ? <p id={fileErrorId} className="player-add-error">{fileError}</p> : null}

          {sources.length > 0 ? (
            <ul className="player-manage-list" aria-label="已添加的弹幕源">
              {sources.map((source) => {
                const status = sourceStatuses[source.id]
                return (
                  <li key={source.id}>
                    <div className="player-manage-row">
                      <span className="player-manage-url" title={source.kind === 'url' ? source.url : source.name}>
                        {source.kind === 'url' ? source.url : source.name}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        aria-label={`删除弹幕源 ${source.name}`}
                        onClick={() => onRemoveSource(source.id)}
                      >
                        删除
                      </button>
                    </div>
                    {status ? (
                      <span className="player-danmaku-source-status" role="status">{status.message}</span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="player-danmaku-status">还没有弹幕源。添加地址或导入本地文件后即可显示弹幕。</p>
          )}

          <p className="player-popover-hint">{DANMAKU_DISCLAIMER}</p>
        </div>
      ) : null}
    </div>
  )
}
