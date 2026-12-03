import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import contentService from '../services/contentService.js'
import ruleService from '../services/ruleService.js'
import storage from '../services/storage.js'
import { buildProgressKey, nowIso, STORAGE_KEYS } from '../models/schemas.js'

/** 把秒数格式化成 mm:ss / h:mm:ss。 */
function formatTime(seconds) {
  const value = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  const secs = value % 60
  const pad = (num) => String(num).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`
}

/** 播放器：原生 video + 自定义播放/暂停、进度条、上下集；退出/切集保存秒数进度。 */
export default function PlayerPage() {
  const params = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const passed = location.state || {}

  const dramaId = params.dramaId || ''
  const seasonNumber = Number(params.season) || 1
  const episodeNumber = Number(params.episode) || 1

  const context = useMemo(() => {
    if (passed.drama && passed.episode) {
      return passed
    }
    return contentService.loadPlaybackContext() || null
  }, [passed])

  const drama = context && context.drama ? context.drama : contentService.getCachedDrama(dramaId)
  const rule = useMemo(() => {
    const wantedId = (context && context.ruleId) || (drama && drama.ruleId) || ''
    const known = ruleService.list()
    return known.find((item) => item.id === wantedId) || (drama ? contentService.getCachedRule(drama.id) : null) || null
  }, [context, drama])

  /** 所有分集拍平，方便上一集 / 下一集跨季跳转。 */
  const flatEpisodes = useMemo(() => {
    const list = []
    const source = (context && context.seasons) || (drama && drama.seasons) || []
    source.forEach((season) => {
      const episodes = Array.isArray(season.episodes) ? season.episodes : []
      episodes.forEach((episode) => {
        list.push({ ...episode, season: season.index || 1 })
      })
    })
    return list
  }, [context, drama])

  const currentIndex = flatEpisodes.findIndex(
    (episode) => episode.season === seasonNumber && episode.index === episodeNumber,
  )
  const currentEpisode =
    currentIndex >= 0
      ? flatEpisodes[currentIndex]
      : context && context.episode && context.episode.index === episodeNumber
        ? { ...context.episode, season: seasonNumber }
        : null

  const progressKey = buildProgressKey(dramaId, seasonNumber, episodeNumber)
  const videoRef = useRef(null)
  const positionRef = useRef(0)
  const durationRef = useRef(0)
  const lastRenderedSecond = useRef(-1)
  const savedProgressRef = useRef(null)
  const persistRef = useRef(null)

  const [playUrl, setPlayUrl] = useState('')
  const [loading, setLoading] = useState(Boolean(currentEpisode && rule))
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [notice, setNotice] = useState('')

  /** 读取该集已存进度（单位秒）。 */
  useEffect(() => {
    try {
      const all = storage.get(STORAGE_KEYS.PROGRESS, {})
      const value = all && typeof all === 'object' && !Array.isArray(all) ? all[progressKey] : null
      savedProgressRef.current = value && typeof value === 'object' ? value : null
    } catch (storageError) {
      savedProgressRef.current = null
    }
  }, [progressKey])

  /** 保存进度：只在暂停 / 切集 / 离开时调用，绝不每秒写 localStorage。 */
  function persistProgress() {
    const position = Math.max(0, Math.floor(positionRef.current || 0))
    const total = Math.max(0, Math.floor(durationRef.current || 0))
    if (!dramaId || position <= 0) {
      return true
    }
    try {
      const all = storage.get(STORAGE_KEYS.PROGRESS, {})
      const map = all && typeof all === 'object' && !Array.isArray(all) ? all : {}
      map[progressKey] = {
        key: progressKey,
        dramaId,
        season: seasonNumber,
        episode: episodeNumber,
        positionSeconds: position,
        durationSeconds: total,
        updatedAt: nowIso(),
      }
      return storage.set(STORAGE_KEYS.PROGRESS, map)
    } catch (storageError) {
      console.warn('保存观看进度失败：', storageError)
      return false
    }
  }

  // 始终让 cleanup 调用「当前这一集」的保存函数，避免切集后写错进度键。
  persistRef.current = persistProgress

  // 关闭页面 / 卸载组件时保存最后位置。
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (persistRef.current) {
        persistRef.current()
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (persistRef.current) {
        persistRef.current()
      }
    }
  }, [])

  /** 解析播放直链。 */
  useEffect(() => {
    let active = true
    setPlayUrl('')
    setError('')
    setNotice('')
    positionRef.current = 0
    durationRef.current = 0
    setCurrentTime(0)
    setDuration(0)
    lastRenderedSecond.current = -1

    if (!currentEpisode || !currentEpisode.detailUrl) {
      setError('这一集没有播放地址，请返回详情页检查规则。')
      setLoading(false)
      return () => {
        active = false
      }
    }
    if (!rule) {
      setError('没有找到对应的规则，请到「规则」页导入并启用规则。')
      setLoading(false)
      return () => {
        active = false
      }
    }

    setLoading(true)
    contentService
      .resolvePlayUrl(currentEpisode, rule)
      .then((url) => {
        if (!active) {
          return
        }
        setPlayUrl(url)
        setLoading(false)
      })
      .catch((playError) => {
        if (!active) {
          return
        }
        setError(playError.message || '解析播放地址失败，请稍后重试。')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [currentEpisode && currentEpisode.detailUrl, rule && rule.id])

  function handleLoadedMetadata(event) {
    const video = event.currentTarget
    const total = Number(video.duration) || 0
    durationRef.current = total
    setDuration(total)
    const saved = savedProgressRef.current
    if (saved && Number(saved.positionSeconds) > 0 && Number(saved.positionSeconds) < total - 5) {
      try {
        video.currentTime = Number(saved.positionSeconds)
        positionRef.current = Number(saved.positionSeconds)
        setCurrentTime(Math.floor(Number(saved.positionSeconds)))
        setNotice(`已从第 ${Math.floor(Number(saved.positionSeconds) / 60)} 分钟继续播放。`)
      } catch (seekError) {
        // 某些浏览器在 metadata 阶段还不允许 seek，忽略即可，不影响播放。
      }
    }
  }

  function handleTimeUpdate(event) {
    const value = Number(event.currentTarget.currentTime) || 0
    positionRef.current = value
    const second = Math.floor(value)
    if (second !== lastRenderedSecond.current) {
      lastRenderedSecond.current = second
      setCurrentTime(second)
    }
  }

  function togglePlay() {
    const video = videoRef.current
    if (!video || !playUrl) {
      return
    }
    if (video.paused) {
      video.play().catch(() => {
        setError('浏览器阻止了播放，请再点一次播放按钮。')
      })
    } else {
      video.pause()
      persistProgress()
    }
  }

  function handleSeek(event) {
    const video = videoRef.current
    if (!video || !duration) {
      return
    }
    const value = Number(event.target.value) || 0
    try {
      video.currentTime = value
      positionRef.current = value
      setCurrentTime(Math.floor(value))
    } catch (seekError) {
      setNotice('当前视频还不支持拖动进度。')
    }
  }

  /** 切集前先保存当前集的秒数，再带着新上下文跳转。 */
  function switchEpisode(offset) {
    const target = flatEpisodes[currentIndex + offset]
    if (!target) {
      return
    }
    persistProgress()
    const nextContext = {
      ...(context || {}),
      dramaId,
      ruleId: rule ? rule.id : '',
      drama,
      seasons: (context && context.seasons) || (drama && drama.seasons) || [],
      episode: target,
    }
    contentService.savePlaybackContext(nextContext)
    navigate(`/play/${encodeURIComponent(dramaId)}/${target.season || seasonNumber}/${target.index}`, {
      state: nextContext,
    })
  }

  function toggleFullscreen() {
    const stage = videoRef.current && videoRef.current.parentElement
    if (!stage) {
      return
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    } else if (typeof stage.requestFullscreen === 'function') {
      stage.requestFullscreen().catch(() => {})
    }
  }

  const title = drama ? drama.title : '播放器'
  const canPrev = currentIndex > 0
  const canNext = currentIndex >= 0 && currentIndex < flatEpisodes.length - 1
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  return (
    <div className="page player-page">
      <div className="player-topline">
        <Link className="btn btn-ghost back-link" to={`/detail/${encodeURIComponent(dramaId)}`}>← 返回详情</Link>
        <span className="player-title" title={title}>{title}</span>
      </div>

      <div className="player-stage">
        {playUrl ? (
          <video
            ref={videoRef}
            className="player-video"
            src={playUrl}
            preload="metadata"
            playsInline
            onClick={togglePlay}
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={handleTimeUpdate}
            onDurationChange={(event) => {
              const total = Number(event.currentTarget.duration) || 0
              durationRef.current = total
              setDuration(total)
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => {
              setPlaying(false)
              persistProgress()
            }}
            onEnded={() => {
              setPlaying(false)
              persistProgress()
            }}
            onError={() => setError('视频加载失败，请检查播放地址是否可访问或规则是否过期。')}
          />
        ) : (
          <div className="player-placeholder">
            {loading ? (
              <div className="player-spinner" aria-label="正在解析播放地址" />
            ) : (
              <p>等待播放地址</p>
            )}
          </div>
        )}
      </div>

      {error ? (
        <div className="message message-error error-banner" role="alert">
          <span>{error}</span>
          <Link className="btn btn-small btn-ghost" to={`/detail/${encodeURIComponent(dramaId)}`}>返回详情</Link>
        </div>
      ) : null}
      {notice && !error ? <p className="message message-info inline-notice" role="status">{notice}</p> : null}

      <div className="player-controls panel">
        <div className="player-control-row">
          <button
            type="button"
            className="player-button player-play-button"
            onClick={togglePlay}
            disabled={!playUrl}
            aria-label={playing ? '暂停' : '播放'}
          >
            {playing ? (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zm8 0h4v16h-4z" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
            )}
          </button>
          <input
            className="player-range"
            type="range"
            min="0"
            max={duration > 0 ? Math.floor(duration) : 0}
            value={Math.min(currentTime, duration > 0 ? Math.floor(duration) : 0)}
            onChange={handleSeek}
            disabled={!playUrl || duration <= 0}
            style={{ '--progress': `${progressPercent}%` }}
            aria-label="播放进度"
          />
          <span className="player-time">{formatTime(currentTime)} / {formatTime(duration)}</span>
          <button type="button" className="player-button" onClick={toggleFullscreen} disabled={!playUrl} aria-label="全屏">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z" /></svg>
          </button>
        </div>
        <div className="player-nav">
          <button type="button" className="btn btn-secondary" onClick={() => switchEpisode(-1)} disabled={!canPrev}>
            上一集
          </button>
          <span className="player-episode-label">
            第 {seasonNumber} 季 · 第 {episodeNumber} 集
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => switchEpisode(1)} disabled={!canNext}>
            下一集
          </button>
        </div>
      </div>
    </div>
  )
}
