import React, { useEffect, useId, useRef, useState } from 'react'
import { SUBTITLE_DISCLAIMER } from '../services/subtitleService.js'
import { describeAddDisabled } from '../utils/controlHints.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'
import { announceStatus } from '../utils/announcer.js'

/**
 * 播放器字幕控件：一个「字幕」按钮展开轨道列表与手动添加表单。
 * 只负责交互与展示，持久化与安全校验都在 subtitleService 里。
 */
export default function SubtitleControls({
  tracks = [],
  selectedUrl = '',
  currentLabel = '关闭',
  manualUrls = [],
  onSelect = () => {},
  onAdd = () => ({ ok: false, message: '添加失败，请重试。' }),
  onRemove = () => ({ ok: false, message: '删除失败，请重试。' }),
}) {
  const [open, setOpen] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const [inputError, setInputError] = useState('')
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const inputId = useId()
  const inputErrorId = useId()
  const addHintId = useId()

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

  function handleSubmit(event) {
    event.preventDefault()
    const raw = inputValue.trim()
    const checked = validateMediaUrl(raw)
    if (!checked.ok) {
      setInputError(checked.message)
      announceStatus(checked.message)
      return
    }
    const result = onAdd(checked.url) || { ok: false, message: '添加失败，请重试。' }
    if (!result.ok) {
      // 错误文案由本组件就地显示；读屏由播放器统一播报，避免同一区域连写两次丢前一句。
      setInputError(result.message)
      return
    }
    setInputValue('')
    setInputError('')
  }

  const addHint = describeAddDisabled(inputValue)

  return (
    <div className="player-subtitle" ref={rootRef}>
      <div className="player-extra-group">
        <button
          ref={triggerRef}
          type="button"
          className="btn btn-small player-subtitle-trigger"
          aria-label={`字幕设置，当前${currentLabel}`}
          aria-expanded={open}
          aria-haspopup="true"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="player-subtitle-icon" aria-hidden="true">CC</span>
          <span>字幕：{currentLabel}</span>
        </button>
      </div>

      {open ? (
        <div className="player-popover panel" role="group" aria-label="字幕轨道与手动地址">
          <div className="player-popover-head">
            <strong>字幕轨道</strong>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                setOpen(false)
                if (triggerRef.current) {
                  triggerRef.current.focus()
                }
              }}
            >
              收起
            </button>
          </div>

          <ul className="player-track-list" aria-label="选择字幕轨道">
            <li>
              <button
                type="button"
                className={`player-track-option${selectedUrl === '' ? ' is-active' : ''}`}
                aria-pressed={selectedUrl === ''}
                onClick={() => onSelect('')}
              >
                <span>关闭</span>
                <span className="player-track-meta">不使用字幕</span>
              </button>
            </li>
            {tracks.length === 0 ? (
              <li className="player-track-empty">还没有字幕轨道。可在下方粘贴直链添加。</li>
            ) : null}
            {tracks.map((track) => (
              <li key={track.id}>
                <button
                  type="button"
                  className={`player-track-option${selectedUrl === track.url ? ' is-active' : ''}`}
                  aria-pressed={selectedUrl === track.url}
                  title={track.url}
                  onClick={() => onSelect(track.url)}
                >
                  <span>{track.label}</span>
                  <span className="player-track-meta">
                    {[track.lang || '未标注语言', track.source === 'manual' ? '手动添加' : '规则提供'].join(' · ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <form className="player-add-form" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor={inputId}>手动添加字幕地址</label>
            <input
              id={inputId}
              className="text-input"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴字幕直链，如 https://…/subtitle.vtt"
              value={inputValue}
              aria-invalid={Boolean(inputError)}
              aria-describedby={inputError ? inputErrorId : undefined}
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
              aria-describedby={addHint ? addHintId : undefined}
              title={addHint || undefined}
            >
              添加
            </button>
          </form>
          {addHint ? <p id={addHintId} className="sr-only">{addHint}</p> : null}
          {/* 校验错误已由全局 live region 播报；这里只作就地显示 + aria-describedby，避免同一句读两遍。 */}
          {inputError ? <p className="player-add-error" id={inputErrorId}>{inputError}</p> : null}

          {manualUrls.length > 0 ? (
            <ul className="player-manage-list" aria-label="已添加的字幕地址">
              {manualUrls.map((url) => (
                <li className="player-manage-row" key={url}>
                  <span className="player-manage-url" title={url}>{url}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    aria-label={`删除字幕地址 ${url}`}
                    onClick={() => onRemove(url)}
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <p className="player-popover-hint">{SUBTITLE_DISCLAIMER}</p>
        </div>
      ) : null}
    </div>
  )
}
