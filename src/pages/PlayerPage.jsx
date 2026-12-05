import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import ErrorNotice from '../components/ErrorNotice.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import SubtitleControls from '../components/SubtitleControls.jsx'
import ExternalPlayerControls from '../components/ExternalPlayerControls.jsx'
import DanmakuControls from '../components/DanmakuControls.jsx'
import DanmakuLayer from '../components/DanmakuLayer.jsx'
import { announceStatus } from '../utils/announcer.js'
import contentService from '../services/contentService.js'
import ruleService from '../services/ruleService.js'
import progressService from '../services/progressService.js'
import subtitleService from '../services/subtitleService.js'
import danmakuService from '../services/danmakuService.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'
import { buildProgressKey } from '../models/schemas.js'
import { findEpisode, flattenEpisodes } from '../utils/episodes.js'
import { formatTime } from '../utils/format.js'
import { shouldHandlePlayerShortcut } from '../utils/playerShortcuts.js'
import { describeSourceSwitch } from '../utils/playerSources.js'
import {
  describeEpisodeNavDisabled,
  describePlayerControlsDisabled,
  describeSeekDisabled,
} from '../utils/controlHints.js'
import { canAutoHideControls } from '../utils/playerControls.js'
import { buildResumeNotice, resolveResumePosition } from '../utils/playbackResume.js'
import {
  clampVolume,
  resolveMuteToggle,
  resolveVolumeDelta,
  resolveVolumeInput,
} from '../utils/playerVolume.js'
import {
  PLAYER_SPEEDS,
  readPlayerPreferences,
  savePlayerPreferences,
} from '../utils/playerPreferences.js'

/** 精确指针设备才启用 hover 时间预览；触摸设备不显示。 */
const FINE_POINTER =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: fine)').matches

const REDUCE_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const COARSE_POINTER =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches

/** 控件自动隐藏：触摸设备 3500ms，其余 2500ms；reduced-motion 下不隐藏。 */
const IDLE_MS = COARSE_POINTER ? 3500 : 2500

/**
 * 播放器：原生 video + 自定义播放/暂停、进度条、全屏、上下集、hover 时间预览与键盘快捷键。
 * 进度只在退出 / 暂停 / 切集 / 播完时写盘；timeupdate 仅更新内存位置。
 * 舞台与控制栏由 .player-frame 包成一体，全屏目标是 frame，控件随视频一起全屏。
 */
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
  // 多来源只在搜索合并后出现；单来源时这里永远是空数组，原有播放链路不变
  const sources = Array.isArray(drama && drama.sources)
    ? drama.sources
    : Array.isArray(context && context.drama && context.drama.sources) ? context.drama.sources : []
  const rule = useMemo(() => {
    const wantedId = (context && context.ruleId) || (drama && drama.ruleId) || ''
    const known = ruleService.list()
    return known.find((item) => item.id === wantedId) || (drama ? contentService.getCachedRule(drama.id) : null) || null
  }, [context, drama])

  /** 所有分集拍平，方便上一集 / 下一集跨季跳转。 */
  const flatEpisodes = useMemo(() => {
    const source = (context && context.seasons) || (drama && drama.seasons) || []
    return flattenEpisodes(source)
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

  const seasons = (context && context.seasons) || (drama && drama.seasons) || []
  const progressKey = buildProgressKey(dramaId, seasonNumber, episodeNumber)
  const videoRef = useRef(null)
  const frameRef = useRef(null)
  const positionRef = useRef(0)
  const durationRef = useRef(0)
  const lastRenderedSecond = useRef(-1)
  const savedProgressRef = useRef(null)
  const persistRef = useRef(null)
  const idleTimerRef = useRef(null)
  const sourceTokenRef = useRef(0)

  // 每次渲染都保存一份「当前集」快照，切集 / 卸载时绝不会写错进度键。
  const currentRef = useRef({})
  currentRef.current = { dramaId, seasonNumber, episodeNumber, rule, drama, seasons, currentEpisode }

  const [playUrl, setPlayUrl] = useState('')
  const [loading, setLoading] = useState(Boolean(currentEpisode && rule))
  const [error, setError] = useState('')
  const [errorKind, setErrorKind] = useState('')
  const [retryToken, setRetryToken] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [notice, setNotice] = useState(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [hoverPreview, setHoverPreview] = useState(null)
  // 切集会按 progressKey 重挂载；从本地偏好恢复，避免音量 / 倍速突然跳回默认。
  const [initialPreferences] = useState(readPlayerPreferences)
  const [muted, setMuted] = useState(initialPreferences.muted)
  const [volume, setVolume] = useState(initialPreferences.volume)
  const [speedIndex, setSpeedIndex] = useState(initialPreferences.speedIndex)
  const [pipAvailable, setPipAvailable] = useState(false)
  const [controlsHidden, setControlsHidden] = useState(false)
  const [switchingSource, setSwitchingSource] = useState(false)
  // 焦点在控件内部时不自动隐藏，避免键盘用户正在按的按钮凭空消失。
  const [controlsFocusWithin, setControlsFocusWithin] = useState(false)

  // P1 第二批：字幕轨。只保存轨道 URL，不保存任何字幕内容。
  const [manualSubtitleUrls, setManualSubtitleUrls] = useState(() => subtitleService.listManualUrls())
  const [selectedSubtitleUrl, setSelectedSubtitleUrl] = useState('')
  const subtitleErrorNotifiedRef = useRef('')

  // P1c 弹幕：用户自带，只在这里编排；安全校验与持久化都在 danmakuService。
  const [danmakuSettings, setDanmakuSettings] = useState(() => danmakuService.getSettings())
  const [danmakuSources, setDanmakuSources] = useState(() =>
    danmakuService.listSources(dramaId, seasonNumber, episodeNumber),
  )
  const [danmakuItems, setDanmakuItems] = useState([])
  const [danmakuStatuses, setDanmakuStatuses] = useState({})
  // seek / 切集时递增，令弹幕层重置动画
  const [danmakuEpoch, setDanmakuEpoch] = useState(0)
  const danmakuLoadTokenRef = useRef(0)

  /** 规则 / 详情里的字幕字段 + 用户手动地址，合并成统一轨道列表。 */
  const subtitleInfo = useMemo(
    () => subtitleService.normalizeSubtitleTracks(currentEpisode, manualSubtitleUrls),
    [currentEpisode, manualSubtitleUrls],
  )
  const subtitleTracks = subtitleInfo.tracks
  const subtitleSignature = subtitleTracks.map((track) => track.url).join('|')
  const selectedTrack = subtitleTracks.find((track) => track.url === selectedSubtitleUrl) || null
  const currentSubtitleLabel = selectedTrack ? selectedTrack.label : '关闭'
  const selectedSubtitleForExternal = selectedTrack && validateMediaUrl(selectedTrack.url).ok ? selectedTrack.url : ''

  /** 保存当前集进度：只在暂停 / 切集 / 离开 / 播完时调用。 */
  function persistCurrent() {
    const snap = currentRef.current
    const position = Math.max(0, Math.floor(positionRef.current || 0))
    const total = Math.max(0, Math.floor(durationRef.current || 0))
    if (!snap.dramaId || (position <= 0 && total <= 0)) {
      return true
    }
    return progressService.save({
      dramaId: snap.dramaId,
      season: snap.seasonNumber,
      episode: snap.episodeNumber,
      positionSeconds: position,
      durationSeconds: total,
      title: snap.drama && snap.drama.title ? snap.drama.title : '',
      coverUrl: snap.drama && snap.drama.coverUrl ? snap.drama.coverUrl : '',
      context: {
        dramaId: snap.dramaId,
        ruleId: snap.rule ? snap.rule.id : '',
        drama: snap.drama,
        seasons: snap.seasons,
        episode: snap.currentEpisode,
      },
    })
  }

  // cleanup 永远调用「当前这一集」的保存函数。
  persistRef.current = persistCurrent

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

  /** 读取该集已存进度；关闭「记住播放进度」时 progressService 返回 null。 */
  useEffect(() => {
    savedProgressRef.current = progressService.get(progressKey)
  }, [progressKey])

  /** 解析播放直链。retryToken 变化时重试，不自动循环重试。 */
  useEffect(() => {
    let active = true
    setPlayUrl('')
    setError('')
    setErrorKind('')
    setNotice(null)
    positionRef.current = 0
    durationRef.current = 0
    setCurrentTime(0)
    setDuration(0)
    lastRenderedSecond.current = -1

    if (!currentEpisode || !currentEpisode.detailUrl) {
      setError('这一集没有播放地址，请返回详情页检查规则。')
      setErrorKind('url')
      setLoading(false)
      return () => {
        active = false
      }
    }
    if (!rule) {
      setError('没有找到对应的规则，请到「规则」页导入并启用规则。')
      setErrorKind('rule')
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
        setErrorKind('parse')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [currentEpisode && currentEpisode.detailUrl, rule && rule.id, retryToken])

  /** 同步 fullscreenchange：无论从按钮还是 Esc 退出，状态都跟浏览器一致。 */
  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  // 偏好变化即写本地；下次进播放页或切集后沿用同一套听觉设置。
  useEffect(() => {
    savePlayerPreferences({ volume, muted, speedIndex })
  }, [volume, muted, speedIndex])

  // P1：音量 / 静音 / 倍速同步到原生 video 元素
  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    video.volume = clampVolume(volume)
    video.muted = muted
    video.playbackRate = PLAYER_SPEEDS[speedIndex]
  }, [volume, muted, speedIndex, playUrl])

  // P1：画中画能力检测（仅能力检测，不主动进入）
  useEffect(() => {
    setPipAvailable(Boolean(playUrl && document.pictureInPictureEnabled))
  }, [playUrl])

  /**
   * 原生 track 的 mode 默认是 disabled；React 里 src 变化靠 key 重挂载，
   * 挂载后再把选中的那条设为 showing，其余保持 disabled。
   */
  function applyTrackModes() {
    const video = videoRef.current
    if (!video || !video.textTracks) {
      return
    }
    for (let index = 0; index < video.textTracks.length; index += 1) {
      const nativeTrack = video.textTracks[index]
      const matched = subtitleTracks[index] && subtitleTracks[index].url === selectedSubtitleUrl
      const wanted = matched ? 'showing' : 'disabled'
      if (nativeTrack.mode !== wanted) {
        try {
          nativeTrack.mode = wanted
        } catch (modeError) {
          // 资源未就绪时个别浏览器会拒绝设置，loadedmetadata 时会再试一次
        }
      }
    }
  }

  /** 切集或轨道列表变化时读取该集选择；URL 失效则回退「关闭」并给中文提示。 */
  useEffect(() => {
    const savedUrl = subtitleService.getSelection(dramaId, seasonNumber, episodeNumber)
    const exists = savedUrl ? subtitleTracks.some((track) => track.url === savedUrl) : false
    const parts = []
    if (savedUrl && !exists) {
      parts.push('上次选择的字幕已不可用，已切换为关闭。')
    }
    if (subtitleInfo.rejected > 0) {
      parts.push(`已忽略 ${subtitleInfo.rejected} 条不安全的字幕地址。`)
    }
    setSelectedSubtitleUrl(exists ? savedUrl : '')
    if (parts.length > 0) {
      const text = parts.join('')
      setNotice({ text, fromStart: false })
      announceStatus(text)
    }
  }, [progressKey, subtitleSignature])

  /** src / 选中项变化后重新同步原生 textTracks。 */
  useEffect(() => {
    applyTrackModes()
  }, [selectedSubtitleUrl, subtitleSignature, playUrl])

  // P1：播放中且指针静止后淡出控件；暂停 / 结束 / 错误 / 焦点在内 / reduce 下不隐藏
  useEffect(() => {
    if (!canAutoHideControls({
      focusWithin: controlsFocusWithin,
      playing,
      error,
      playUrl,
      reduceMotion: REDUCE_MOTION,
    })) {
      setControlsHidden(false)
      return undefined
    }
    idleTimerRef.current = window.setTimeout(() => setControlsHidden(true), IDLE_MS)
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current)
        idleTimerRef.current = null
      }
    }
  }, [controlsFocusWithin, playing, error, playUrl])

  /** 指针移动 / 键盘 / 焦点变化时立即唤出控件并重新计时。 */
  const wakeControls = useCallback(() => {
    setControlsHidden(false)
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
    if (!canAutoHideControls({
      focusWithin: controlsFocusWithin,
      playing,
      error,
      playUrl,
      reduceMotion: REDUCE_MOTION,
    })) {
      return
    }
    idleTimerRef.current = window.setTimeout(() => setControlsHidden(true), IDLE_MS)
  }, [controlsFocusWithin, playing, error, playUrl])

  /** 焦点进入 / 离开控件区：进入时立即唤出并暂停隐藏计时。 */
  function handleControlsFocus() {
    setControlsFocusWithin(true)
    wakeControls()
  }

  function handleControlsBlur(event) {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return
    }
    setControlsFocusWithin(false)
  }

  // 音量三条入口共用同一套状态规则，避免「静音了却还能调出声音」或「取消静音仍无声」。
  const toggleMute = useCallback(() => {
    const next = resolveMuteToggle(volume, muted)
    setVolume(next.volume)
    setMuted(next.muted)
  }, [volume, muted])

  const adjustVolume = useCallback((delta) => {
    const next = resolveVolumeDelta(volume, muted, delta)
    setVolume(next.volume)
    setMuted(next.muted)
  }, [volume, muted])

  function handleLoadedMetadata(event) {
    const video = event.currentTarget
    const total = Number(video.duration) || 0
    durationRef.current = total
    setDuration(total)
    // 部分浏览器在 metadata 阶段才填充 textTracks，这里再同步一次字幕模式
    applyTrackModes()
    const saved = savedProgressRef.current
    const resumeAt = resolveResumePosition(saved, total)
    if (resumeAt > 0) {
      try {
        video.currentTime = resumeAt
        positionRef.current = resumeAt
        setCurrentTime(resumeAt)
        const text = buildResumeNotice(resumeAt)
        setNotice({ text, fromStart: true })
        announceStatus(text)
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

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video || !playUrl) {
      return
    }
    if (video.paused) {
      video.play().catch(() => {
        setError('浏览器阻止了播放，请再点一次播放按钮。')
        setErrorKind('play')
      })
    } else {
      // pause 事件里统一落盘，避免这里再写一次
      video.pause()
    }
  }, [playUrl])

  /** 相对跳转：键盘快捷键使用。 */
  const seekBy = useCallback((seconds) => {
    const video = videoRef.current
    if (!video || !durationRef.current) {
      return
    }
    const next = Math.max(0, Math.min(durationRef.current, (video.currentTime || 0) + seconds))
    try {
      video.currentTime = next
      positionRef.current = next
      setCurrentTime(Math.floor(next))
    } catch (seekError) {
      const text = '当前视频还不支持拖动进度。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
    }
  }, [])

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
      const text = '当前视频还不支持拖动进度。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
    }
  }

  /** hover 时间预览：ratio 由指针在轨道内的相对位置计算。 */
  function handleRangePointerMove(event) {
    if (!FINE_POINTER || !durationRef.current) {
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) {
      return
    }
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    setHoverPreview({
      x: Math.round(ratio * rect.width),
      text: formatTime(Math.floor(ratio * durationRef.current)),
    })
  }

  /** 续看的反向操作：从头播放并重新落盘。 */
  function playFromStart() {
    const video = videoRef.current
    if (!video) {
      return
    }
    try {
      video.currentTime = 0
    } catch (seekError) {
      // 极端情况下不能 seek，仍按 0 秒落盘
    }
    positionRef.current = 0
    setCurrentTime(0)
    savedProgressRef.current = null
    persistCurrent()
    const text = '已从开头播放，本次进度会从第 0 秒开始保存。'
    setNotice({ text, fromStart: false })
    announceStatus(text)
  }

  /**
   * 切集：keyed 重挂载会触发本组件 cleanup 的 persistCurrent()，
   * 因此这里不再手动写盘，避免同一集双重落盘。
   */
  function switchEpisode(offset) {
    const target = flatEpisodes[currentIndex + offset]
    if (!target) {
      return
    }
    // 不清零 positionRef/durationRef：新一集是全新组件实例，ref 天然为 0；
    // 这里若清零，unmount cleanup 的 persistCurrent 会读到 0 而漏存当前集进度。
    const nextContext = {
      ...(context || {}),
      dramaId,
      ruleId: rule ? rule.id : '',
      drama,
      seasons,
      episode: target,
    }
    contentService.savePlaybackContext(nextContext)
    navigate(`/play/${encodeURIComponent(dramaId)}/${target.season || seasonNumber}/${target.index}`, {
      state: nextContext,
      // 连看多集后一次返回直达详情/首页
      replace: true,
    })
  }

  /**
   * 多来源切换：确定用哪条规则解析当前这一集的播放地址。
   * 已在详情页加载过的来源直接复用分集；没加载过的来源先解析一次详情再切换。
   * 只在 sources.length > 1 时出现，单来源播放完全沿用原有链路。
   */
  function handleSwitchSource(source) {
    if (!source || source.ruleId === (context && context.ruleId)) {
      return
    }
    const nextRule =
      ruleService.list().find((item) => item.id === source.ruleId) ||
      contentService.getCachedRules(dramaId).find((item) => item.id === source.ruleId) ||
      null
    if (!nextRule) {
      const text = '没有找到该来源对应的规则，请到「规则」页检查是否已启用。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
      return
    }

    const token = ++sourceTokenRef.current
    setSwitchingSource(true)
    const applySource = (nextSeasons) => {
      if (token !== sourceTokenRef.current) {
        return
      }
      const matchedEpisode = findEpisode(nextSeasons, seasonNumber, episodeNumber)
      if (!matchedEpisode) {
        setSwitchingSource(false)
        const text = '该来源没有对应的分集，已带你回详情页重新选择。'
        setNotice({ text, fromStart: false })
        announceStatus(text)
        navigate(`/detail/${encodeURIComponent(dramaId)}`, {
          state: {
            // 带上目标来源的详情地址与原因，详情页才能加载正确来源并显示中文提示
            drama: drama ? {
              ...drama,
              ruleId: nextRule.id,
              detailUrl: source.detailUrl,
              sourceName: source.ruleName || drama.sourceName,
            } : drama,
            ruleId: nextRule.id,
            from: 'search',
            notice: text,
          },
        })
        return
      }
      const nextEpisode = matchedEpisode
      const nextContext = {
        ...(context || {}),
        dramaId,
        ruleId: nextRule.id,
        drama: drama ? { ...drama, ruleId: nextRule.id } : drama,
        seasons: nextSeasons,
        episode: nextEpisode,
      }
      contentService.savePlaybackContext(nextContext)
      navigate(`/play/${encodeURIComponent(dramaId)}/${seasonNumber}/${episodeNumber}`, {
        state: nextContext,
        replace: true,
      })
      setSwitchingSource(false)
      const text = `已切换到来源「${source.ruleName || '未命名来源'}」，正在解析该来源的播放地址。`
      setNotice({ text, fromStart: false })
      announceStatus(text)
    }

    const cachedDetail = contentService.getCachedSourceDetail(dramaId, nextRule.id)
    if (cachedDetail) {
      applySource(cachedDetail.seasons)
      return
    }
    contentService
      .getDetail({ ...(drama || {}), detailUrl: source.detailUrl, sources }, nextRule)
      .then((fullDrama) => {
        contentService.rememberSourceDetail(dramaId, nextRule.id, fullDrama.seasons)
        applySource(fullDrama.seasons)
      })
      .catch((sourceError) => {
        if (token !== sourceTokenRef.current) {
          return
        }
        setSwitchingSource(false)
        const text = `切换来源失败：${sourceError.message || '请稍后重试。'}`
        setNotice({ text, fromStart: false })
        announceStatus(text)
      })
  }

  /** 全屏目标是 .player-frame，控件随 frame 一起进入全屏。 */
  const toggleFullscreen = useCallback(() => {
    const frame = frameRef.current
    if (!frame) {
      return
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
      return
    }
    if (typeof frame.requestFullscreen !== 'function') {
      const text = '当前浏览器或环境不支持全屏播放，请检查浏览器设置。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
      return
    }
    frame.requestFullscreen().catch(() => {
      const text = '无法进入全屏，请检查浏览器设置后重试。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
    })
  }, [])

  /** 倍速循环：0.75 → 1 → 1.25 → 1.5 → 2 → 0.75。 */
  function cycleSpeed() {
    setSpeedIndex((index) => (index + 1) % PLAYER_SPEEDS.length)
  }

  function handleVolumeInput(event) {
    const next = resolveVolumeInput(event.target.value)
    setVolume(next.volume)
    setMuted(next.muted)
  }

  /** 画中画：能力检测失败时给中文提示，不抛错。 */
  async function togglePip() {
    const video = videoRef.current
    if (!video || !document.pictureInPictureEnabled) {
      const text = '当前浏览器不支持画中画。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
      return
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture()
      } else {
        await video.requestPictureInPicture()
      }
    } catch (pipError) {
      const text = '画中画开启失败，请检查浏览器设置。'
      setNotice({ text, fromStart: false })
      announceStatus(text)
    }
  }

  /** 字幕轨选择：URL 落到 localStorage，原生 mode 同步交给 applyTrackModes。 */
  function handleSelectSubtitle(url) {
    const track = subtitleTracks.find((item) => item.url === url) || null
    const saved = subtitleService.saveSelection(dramaId, seasonNumber, episodeNumber, url)
    setSelectedSubtitleUrl(url)
    const text = !saved
      ? '字幕选择保存失败，本次播放仍会生效。'
      : track ? `已切换到字幕：${track.label}。` : '已关闭字幕。'
    setNotice({ text, fromStart: false })
    announceStatus(text)
  }

  /** 手动添加字幕地址：服务层负责安全校验、去重与 20 条上限。 */
  function handleAddSubtitleUrl(url) {
    const result = subtitleService.addManualUrl(url)
    if (!result.ok) {
      announceStatus(result.message)
      return result
    }
    setManualSubtitleUrls(subtitleService.listManualUrls())
    setSelectedSubtitleUrl(result.url)
    subtitleService.saveSelection(dramaId, seasonNumber, episodeNumber, result.url)
    const text = '已添加字幕地址，正在尝试加载。'
    setNotice({ text, fromStart: false })
    announceStatus(text)
    return result
  }

  /** 删除手动地址；如果正在用它，则同时回退为关闭。 */
  function handleRemoveSubtitleUrl(url) {
    const result = subtitleService.removeManualUrl(url)
    if (!result.ok) {
      announceStatus(result.message)
      return
    }
    setManualSubtitleUrls(subtitleService.listManualUrls())
    if (selectedSubtitleUrl === url) {
      setSelectedSubtitleUrl('')
      subtitleService.saveSelection(dramaId, seasonNumber, episodeNumber, '')
    }
    setNotice({ text: result.message, fromStart: false })
    announceStatus(result.message)
  }

  /** 跨域或地址失效时给一次中文提示，不打断播放。 */
  function handleSubtitleError() {
    if (subtitleErrorNotifiedRef.current === subtitleSignature) {
      return
    }
    subtitleErrorNotifiedRef.current = subtitleSignature
    const text = '字幕加载失败，可能是字幕地址不允许跨域访问或已失效。'
    setNotice({ text, fromStart: false })
    announceStatus(text)
  }

  /** P1c：切集时重置弹幕，读取该集来源；本地内容取内存，远程地址按需读取。 */
  useEffect(() => {
    let active = true
    const token = ++danmakuLoadTokenRef.current
    setDanmakuItems([])
    setDanmakuStatuses({})
    setDanmakuEpoch((value) => value + 1)
    setDanmakuSources(danmakuService.listSources(dramaId, seasonNumber, episodeNumber))
    danmakuService
      .loadEpisodeDanmaku(dramaId, seasonNumber, episodeNumber)
      .then((result) => {
        if (!active || token !== danmakuLoadTokenRef.current) {
          return
        }
        setDanmakuItems(result.items)
        setDanmakuStatuses(result.statuses)
        setDanmakuSources(result.sources)
      })
      .catch(() => {
        // 服务层已处理所有可预期错误；这里只保证异常不会让页面白屏。
      })
    return () => {
      active = false
    }
  }, [progressKey])

  /** P1c：汇总当前集弹幕，用 token 作废旧请求，避免切集后旧结果显示到新集。 */
  function reloadDanmaku() {
    const token = ++danmakuLoadTokenRef.current
    danmakuService
      .loadEpisodeDanmaku(dramaId, seasonNumber, episodeNumber)
      .then((result) => {
        if (token !== danmakuLoadTokenRef.current) {
          return
        }
        setDanmakuItems(result.items)
        setDanmakuStatuses(result.statuses)
        setDanmakuSources(result.sources)
        setDanmakuEpoch((value) => value + 1)
      })
      .catch(() => {
        // 同上：解析失败由服务层返回中文提示，这里不打断播放。
      })
  }

  /** P1c：弹幕开关，结果通过全局 polite live region 播报。 */
  function handleDanmakuToggle(enabled) {
    const result = danmakuService.saveSettings({ enabled })
    if (!result.ok) {
      announceStatus(result.message)
      return
    }
    setDanmakuSettings(result.settings)
    announceStatus(enabled ? '弹幕已开启。' : '弹幕已关闭。')
  }

  /** P1c：透明度 / 字号 / 区域 / 上限 / 屏蔽词，逐项即时生效并写盘。 */
  function handleDanmakuSettings(patch) {
    const result = danmakuService.saveSettings(patch)
    if (!result.ok) {
      announceStatus(result.message)
      return
    }
    setDanmakuSettings(result.settings)
    // 屏蔽词在输入框失焦时静默提交，视觉上没有新按钮反馈；读屏必须补一句确认。
    if (Object.prototype.hasOwnProperty.call(patch || {}, 'blockedKeywords')) {
      const text = patch.blockedKeywords
        ? `已更新弹幕屏蔽词：${patch.blockedKeywords}。`
        : '已清空弹幕屏蔽词。'
      announceStatus(text)
    }
  }

  /** P1c：添加弹幕地址，服务层负责安全校验、去重与 10 条上限。 */
  function handleAddDanmakuUrl(rawUrl) {
    const result = danmakuService.addUrlSource(dramaId, seasonNumber, episodeNumber, rawUrl)
    if (!result.ok) {
      announceStatus(result.message)
      return result
    }
    setDanmakuSources(result.sources)
    announceStatus(result.message)
    reloadDanmaku()
    return result
  }

  /** P1c：导入本地弹幕文件，FileReader 与解析都在服务层，不发网络请求。 */
  async function handleAddDanmakuFile(file) {
    const result = await danmakuService.importLocalFile(dramaId, seasonNumber, episodeNumber, file)
    if (!result.ok) {
      announceStatus(result.message)
      return result
    }
    setDanmakuSources(result.sources)
    announceStatus(result.message)
    reloadDanmaku()
    return result
  }

  /** P1c：删除弹幕源；若是本地文件，同时释放内存内容。 */
  function handleRemoveDanmakuSource(sourceId) {
    const result = danmakuService.removeSource(dramaId, seasonNumber, episodeNumber, sourceId)
    if (!result.ok) {
      announceStatus(result.message)
      return
    }
    setDanmakuSources(result.sources)
    announceStatus(result.message)
    reloadDanmaku()
  }

  /** 外部播放器的中文结果提示。 */
  function handleExternalMessage(text) {
    setNotice({ text, fromStart: false })
    announceStatus(text)
  }

  /** 全局快捷键：焦点在输入控件时完全让位，不劫持打字。 */
  useEffect(() => {
    function handleKeyDown(event) {
      // 按钮 / 链接 / 输入框自己的空格与方向键优先，修饰键组合也不劫持。
      if (!shouldHandlePlayerShortcut(event)) {
        return
      }
      if (!videoRef.current) {
        return
      }
      if (event.key === ' ' || event.key === 'k' || event.key === 'K') {
        event.preventDefault()
        togglePlay()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        seekBy(-5)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        seekBy(5)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        adjustVolume(0.1)
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        adjustVolume(-0.1)
      } else if (event.key === 'm' || event.key === 'M') {
        event.preventDefault()
        toggleMute()
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault()
        toggleFullscreen()
      } else if (event.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {})
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [togglePlay, seekBy, toggleFullscreen, adjustVolume, toggleMute])

  const title = drama ? drama.title : '播放器'
  const canPrev = currentIndex > 0
  const canNext = currentIndex >= 0 && currentIndex < flatEpisodes.length - 1
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
  // P1 浮层进度条只接受 0–1 无单位比值，scaleX 不接受百分比
  const ratio = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0
  const controlsDisabled = !playUrl || Boolean(error)
  const controlsHint = describePlayerControlsDisabled({ loading, error, playUrl })
  const seekHint = describeSeekDisabled(controlsHint, duration)
  const fullscreenHint = playUrl ? '' : '还没有可播放的地址，暂时无法进入全屏。'
  // 外部播放器只接受已解析、已通过安全校验的 http(s) 直链
  const playUrlSafe = validateMediaUrl(playUrl).ok
  const externalDisabled = controlsDisabled || !playUrlSafe
  const externalDisabledReason = controlsDisabled
    ? '当前没有可用的播放地址，无法在外部播放器打开。'
    : '当前播放地址不符合安全要求，已禁止在外部播放器打开。'
  const sourceHint = describeSourceSwitch(switchingSource, sources.length)
  const errorLink = errorKind === 'rule'
    ? { to: '/rules', label: '前往规则页' }
    : {
        to: `/detail/${encodeURIComponent(dramaId)}`,
        label: errorKind === 'video' ? '返回详情换一集' : '返回详情',
      }

  return (
    <div className="page player-page">
      <div className="player-topline">
        <Link className="btn btn-ghost back-link" to={`/detail/${encodeURIComponent(dramaId)}`}>← 返回详情</Link>
        <Link className="btn btn-ghost back-home-link" to="/">← 返回首页</Link>
        <h1 className="player-title" title={title}>{title}</h1>
      </div>

      {sources.length > 1 ? (
        <div
          className="player-source-switch"
          role="group"
          aria-label="切换播放来源"
          aria-busy={switchingSource}
          aria-describedby={sourceHint ? 'player-source-hint' : undefined}
        >
          <span className="player-source-label">播放来源</span>
          {sources.map((source, index) => {
            const active = source.ruleId === (context && context.ruleId)
            return (
              <button
                type="button"
                key={`${source.ruleId || 'rule'}-${source.detailUrl || index}`}
                className={`btn btn-small${active ? ' btn-primary' : ' btn-secondary'}`}
                onClick={() => handleSwitchSource(source)}
                disabled={switchingSource}
                aria-pressed={active}
                aria-describedby={switchingSource ? 'player-source-hint' : undefined}
              >
                {source.ruleName || '未命名来源'}
              </button>
            )
          })}
          <span className="player-source-hint" id="player-source-hint">{sourceHint}</span>
        </div>
      ) : null}

      <div
        className={`player-frame${controlsHidden ? ' controls-hidden' : ''}`}
        ref={frameRef}
        onPointerMove={wakeControls}
        onPointerDown={wakeControls}
        onKeyDown={wakeControls}
        onFocusCapture={handleControlsFocus}
        onBlurCapture={handleControlsBlur}
      >
        <div className="player-stage" aria-busy={loading}>
          {playUrl ? (
            <video
              key={progressKey}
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
              onSeeked={() => setDanmakuEpoch((value) => value + 1)}
              onPause={() => {
                setPlaying(false)
                persistCurrent()
              }}
              onEnded={() => {
                setPlaying(false)
                positionRef.current = durationRef.current
                setCurrentTime(Math.floor(durationRef.current))
                persistCurrent()
              }}
              onError={() => {
                setError('视频加载失败，请返回详情换一集，或检查播放地址是否可访问。')
                setErrorKind('video')
              }}
            >
              {subtitleTracks.map((track, index) => (
                <track
                  key={`${track.url}::${index}`}
                  kind="subtitles"
                  src={track.url}
                  srcLang={track.lang || 'zh'}
                  label={track.label}
                  default={track.url === selectedSubtitleUrl}
                  onError={handleSubtitleError}
                />
              ))}
            </video>
          ) : (
            <div className="player-placeholder" role="status">
              {loading ? (
                <div className="player-spinner" aria-label="正在解析播放地址" />
              ) : (
                <p>等待播放地址</p>
              )}
            </div>
          )}
          {/* P1c：弹幕叠加层在视频上方，pointer-events:none，不影响原有播放交互 */}
          <DanmakuLayer
            items={danmakuItems}
            settings={danmakuSettings}
            playing={playing}
            currentTime={currentTime}
            epoch={danmakuEpoch}
          />
        </div>

        <div className="player-controls panel">
          <span id="player-controls-disabled-hint" className="sr-only">{controlsHint}</span>
          <span id="player-seek-disabled-hint" className="sr-only">{seekHint}</span>
          <span id="player-fullscreen-disabled-hint" className="sr-only">{fullscreenHint}</span>
          <div className="player-control-row">
            <button
              type="button"
              className="player-button player-play-button"
              onClick={togglePlay}
              disabled={controlsDisabled}
              aria-label={playing ? '暂停' : '播放'}
              aria-describedby={controlsHint ? 'player-controls-disabled-hint' : undefined}
              title={controlsHint || undefined}
            >
              {playing ? (
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zm8 0h4v16h-4z" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
              )}
            </button>
            <button
              type="button"
              className="player-button"
              onClick={toggleMute}
              disabled={controlsDisabled}
              aria-label={muted || volume === 0 ? '取消静音' : '静音'}
              aria-describedby={controlsHint ? 'player-controls-disabled-hint' : undefined}
              title={controlsHint || undefined}
              aria-pressed={muted || volume === 0}
            >
              {muted || volume === 0 ? (
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9zm12.5 3 3.5 3.5-1.4 1.4L14 13.4 10.5 17 9 15.6 12.6 12 9 8.4 10.4 7 14 10.6 17.6 7 19 8.4z" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zm-2.5-9v2.1a7 7 0 0 1 0 13.8V21a9 9 0 0 0 0-18z" /></svg>
              )}
            </button>
            <span className="player-volume">
              <input
                className="player-volume-range"
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={muted ? 0 : volume}
                onChange={handleVolumeInput}
                disabled={controlsDisabled}
                aria-label="音量"
                aria-describedby={controlsHint ? 'player-controls-disabled-hint' : undefined}
                title={controlsHint || undefined}
              />
            </span>
            <div className="player-range-wrap" style={{ '--ratio': ratio }}>
              {hoverPreview ? (
                <span className="player-seek-preview" style={{ '--hover-x': `${hoverPreview.x}px` }}>
                  {hoverPreview.text}
                </span>
              ) : null}
              {/* 视觉层：track/fill/thumb；thumb 不进缩放层，避免变形 */}
              <div className="player-range-track" aria-hidden="true" />
              <div className="player-range-fill" aria-hidden="true" />
              <span className="player-range-thumb" aria-hidden="true" />
              {/* 原生 range 保留为透明交互层：拖拽、键盘与 aria 行为不变 */}
              <input
                className="player-range"
                type="range"
                min="0"
                max={duration > 0 ? Math.floor(duration) : 0}
                value={Math.min(currentTime, duration > 0 ? Math.floor(duration) : 0)}
                onChange={handleSeek}
                onPointerMove={handleRangePointerMove}
                onPointerDown={wakeControls}
                onPointerLeave={() => setHoverPreview(null)}
                disabled={controlsDisabled || duration <= 0}
                style={{ '--progress': `${progressPercent}%` }}
                aria-describedby={seekHint ? 'player-seek-disabled-hint' : undefined}
                title={seekHint || undefined}
                aria-label="播放进度"
                aria-valuetext={duration > 0
                  ? `第 ${formatTime(currentTime)}，共 ${formatTime(duration)}`
                  : '暂无可播放进度'}
              />
            </div>
            <span className="player-time">{formatTime(currentTime)} / {formatTime(duration)}</span>
            <button
              type="button"
              className="btn btn-small player-speed"
              onClick={cycleSpeed}
              disabled={controlsDisabled}
              aria-label={`播放速度 ${PLAYER_SPEEDS[speedIndex]} 倍，点击切换`}
              aria-describedby={controlsHint ? 'player-controls-disabled-hint' : undefined}
              title={controlsHint || undefined}
            >
              {PLAYER_SPEEDS[speedIndex]}×
            </button>
            {pipAvailable ? (
              <button
                type="button"
                className="player-button"
                onClick={togglePip}
                disabled={controlsDisabled}
                aria-label="画中画"
                aria-describedby={controlsHint ? 'player-controls-disabled-hint' : undefined}
                title={controlsHint || undefined}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3zm2 2v10h14V7zm7 2h7v6h-7z" /></svg>
              </button>
            ) : null}
            <button
              type="button"
              className="player-button"
              onClick={toggleFullscreen}
              disabled={!playUrl}
              aria-label={isFullscreen ? '退出全屏' : '全屏'}
              aria-describedby={fullscreenHint ? 'player-fullscreen-disabled-hint' : undefined}
              title={fullscreenHint || undefined}
              aria-pressed={isFullscreen}
            >
              {isFullscreen ? (
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h2V6h4V4H4zm12-6h2v4h4v2h-6zm2 10h2v6h-6v-2h4zM4 14h6v6H8v-4H4z" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z" /></svg>
              )}
            </button>
          </div>
          <div className="player-extras">
            <SubtitleControls
              tracks={subtitleTracks}
              selectedUrl={selectedSubtitleUrl}
              currentLabel={currentSubtitleLabel}
              manualUrls={manualSubtitleUrls}
              onSelect={handleSelectSubtitle}
              onAdd={handleAddSubtitleUrl}
              onRemove={handleRemoveSubtitleUrl}
            />
            <ExternalPlayerControls
              videoUrl={playUrl}
              subtitleUrl={selectedSubtitleForExternal}
              disabled={externalDisabled}
              disabledReason={externalDisabledReason}
              onMessage={handleExternalMessage}
            />
            <DanmakuControls
              settings={danmakuSettings}
              sources={danmakuSources}
              sourceStatuses={danmakuStatuses}
              onToggle={handleDanmakuToggle}
              onSettingsChange={handleDanmakuSettings}
              onAddUrl={handleAddDanmakuUrl}
              onAddFile={handleAddDanmakuFile}
              onRemoveSource={handleRemoveDanmakuSource}
            />
          </div>
          <div className="player-nav">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => switchEpisode(-1)}
              disabled={!canPrev}
              aria-describedby={canPrev ? undefined : 'player-prev-hint'}
              title={canPrev ? undefined : '已经是第一集，没有上一集了。'}
            >
              上一集
            </button>
            <span className="player-episode-label">
              第 {seasonNumber} 季 · 第 {episodeNumber} 集
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => switchEpisode(1)}
              disabled={!canNext}
              aria-describedby={canNext ? undefined : 'player-next-hint'}
              title={canNext ? undefined : '已经是最后一集，没有下一集了。'}
            >
              下一集
            </button>
            <span id="player-prev-hint" className="sr-only">{describeEpisodeNavDisabled('prev', canPrev)}</span>
            <span id="player-next-hint" className="sr-only">{describeEpisodeNavDisabled('next', canNext)}</span>
          </div>
        </div>
      </div>

      {error ? (
        <ErrorNotice
          message={error}
          onRetry={errorKind === 'parse' ? () => setRetryToken((value) => value + 1) : null}
          retryLabel="重试解析"
          to={errorLink.to}
          toLabel={errorLink.label}
          autoFocus
        />
      ) : null}

      {notice && !error ? (
        <StatusMessage
          variant="info"
          className="inline-notice"
          description={notice.text}
          primary={notice.fromStart ? { label: '从头播放', onClick: playFromStart } : null}
          autoDismiss
        />
      ) : null}
    </div>
  )
}
