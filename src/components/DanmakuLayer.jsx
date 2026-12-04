import React, { useEffect, useMemo, useRef } from 'react'
import { createDefaultDanmakuSettings, filterDanmakuItems } from '../services/danmakuService.js'

/**
 * 视频上方的弹幕叠加层：绝对定位、pointer-events:none，不阻挡视频点击。
 *
 * 生命周期策略：
 * - 只按 currentTime（播放器已有的一秒一次状态）筛选时间窗，不逐帧 setState；
 * - 滚动 / 淡入淡出交给 CSS animation，暂停时通过 class 冻结动画；
 * - seek 时由父组件递增 epoch，这里清空动画延迟并重新挂载全部弹幕。
 */

/** 一条弹幕从出现到离开的显示窗口（秒），与 CSS animation-duration 一致。 */
const LIFETIME_SECONDS = 8
/** 滚动弹幕的轨道数，按 id 稳定分道，避免每秒重排造成跳位。 */
const LANE_COUNT = 6

const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** 把弹幕 id 稳定映射到一条轨道，相同弹幕永不换道。 */
function hashToLane(text) {
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0
  }
  return hash % LANE_COUNT
}

export default function DanmakuLayer({
  items = [],
  settings,
  playing = false,
  currentTime = 0,
  epoch = 0,
}) {
  const config = settings || createDefaultDanmakuSettings()
  /** key = 弹幕 id + epoch；记录首次进入窗口时的动画延迟，后续渲染不再重算。 */
  const delayMapRef = useRef(new Map())

  // seek / 切集后旧动画全部失效，重新计算时间窗
  useEffect(() => {
    delayMapRef.current.clear()
  }, [epoch])

  const visible = useMemo(() => {
    if (!config.enabled) {
      return []
    }
    const source = Array.isArray(items) ? items : []
    const cleaned = filterDanmakuItems(source, config)
    const now = Math.max(0, Number(currentTime) || 0)
    const active = cleaned.filter((item) => item.time <= now + 0.001 && now - item.time < LIFETIME_SECONDS)
    const limited = active.length > config.maxCount ? active.slice(-config.maxCount) : active
    return limited.map((item) => {
      const renderKey = `${item.id || `${item.time}::${item.text}`}::${epoch}`
      let delay = delayMapRef.current.get(renderKey)
      if (typeof delay !== 'number') {
        delay = -Math.max(0, now - item.time)
        delayMapRef.current.set(renderKey, delay)
      }
      return { ...item, renderKey, delay, lane: hashToLane(String(item.id || item.text)) }
    })
  }, [items, config.enabled, config.maxCount, config.blockedKeywords, currentTime, epoch])

  if (!config.enabled) {
    return null
  }

  const layerStyle = {
    '--danmaku-opacity': config.opacity,
    '--danmaku-size': `${config.fontSize}px`,
    '--danmaku-duration': `${LIFETIME_SECONDS}s`,
  }
  const layerClass = [
    'player-danmaku-layer',
    `area-${config.area}`,
    playing ? '' : 'is-paused',
    REDUCED_MOTION ? 'is-static' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={layerClass} style={layerStyle} aria-hidden="true">
      {visible.map((item) => {
        const offset = 4 + item.lane * 12
        const style = {
          '--danmaku-delay': `${item.delay.toFixed(2)}s`,
          color: item.color || undefined,
        }
        if (config.area === 'bottom') {
          style.bottom = `${offset}%`
        } else {
          style.top = `${offset}%`
        }
        return (
          <span key={item.renderKey} className="player-danmaku-item" style={style}>
            {item.text}
          </span>
        )
      })}
    </div>
  )
}
