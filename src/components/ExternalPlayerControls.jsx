import React, { useEffect, useId, useRef, useState } from 'react'
import externalPlayerService, { EXTERNAL_PLAYERS, shouldShowExternalMenu } from '../services/externalPlayerService.js'

/**
 * 播放器「在外部播放器打开」控件：主按钮走系统默认播放器，
 * 旁边的箭头展开 PotPlayer / VLC 协议选项（是否生效取决于本机是否安装）。
 */
export default function ExternalPlayerControls({
  videoUrl = '',
  subtitleUrl = '',
  disabled = false,
  disabledReason = '',
  onMessage = () => {},
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const moreRef = useRef(null)
  const hintId = useId()

  useEffect(() => {
    if (!open || disabled) {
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
        if (moreRef.current) {
          moreRef.current.focus()
        }
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, disabled])

  // 控件被禁用时真正复位菜单，恢复可用后不会弹出上一次留下的旧选项。
  useEffect(() => {
    if (disabled && open) {
      setOpen(false)
    }
  }, [disabled, open])

  const menuVisible = shouldShowExternalMenu(open, disabled)

  function handleOpen(mode) {
    const result = externalPlayerService.openExternally(videoUrl, mode, subtitleUrl)
    onMessage(result.message, result.ok)
    setOpen(false)
  }

  return (
    <div className="player-external" ref={rootRef}>
      <div className="player-extra-group">
        <button
          type="button"
          className="btn btn-small player-external-trigger"
          title="将使用本机默认播放器打开该视频地址"
          aria-label="在外部播放器打开"
          aria-describedby={disabled && disabledReason ? hintId : undefined}
          disabled={disabled}
          onClick={() => handleOpen('default')}
        >
          外部播放
        </button>
        <button
          ref={moreRef}
          type="button"
          className="btn btn-small player-external-more"
          aria-label="选择外部播放器"
          aria-expanded={menuVisible}
          aria-haspopup="true"
          aria-describedby={disabled && disabledReason ? hintId : undefined}
          disabled={disabled}
          onClick={() => setOpen((value) => !value)}
        >
          <span aria-hidden="true">▾</span>
        </button>
      </div>

      {menuVisible ? (
        <div className="player-popover panel player-external-menu" role="group" aria-label="选择外部播放器">
          <div className="player-popover-head">
            <strong>打开方式</strong>
          </div>
          <ul className="player-track-list" aria-label="外部播放器列表">
            {EXTERNAL_PLAYERS.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  className="player-track-option"
                  title={player.hint}
                  onClick={() => handleOpen(player.id)}
                >
                  <span>{player.label}</span>
                  <span className="player-track-meta">{player.id === 'default' ? '推荐' : '需本机安装'}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="player-popover-hint">
            协议链接需要本机安装对应播放器，未安装时不会播放；应用不联网下载，也不上传你的播放地址。
          </p>
        </div>
      ) : null}

      {disabled && disabledReason ? <span id={hintId} className="player-extra-hint">{disabledReason}</span> : null}
    </div>
  )
}
