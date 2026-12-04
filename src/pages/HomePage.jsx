import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import DramaCard from '../components/DramaCard.jsx'
import ErrorNotice from '../components/ErrorNotice.jsx'
import contentService from '../services/contentService.js'
import calendarService from '../services/calendarService.js'
import ruleService from '../services/ruleService.js'
import progressService from '../services/progressService.js'
import settingsService from '../services/settingsService.js'
import { findEpisode } from '../utils/episodes.js'
import { formatEpisodeLabel, formatTime } from '../utils/format.js'

/** 首页：300ms 防抖搜索 +「继续观看 / 我在追」+ 加载 / 空 / 错误 / 降级提示。 */
export default function HomePage() {
  const navigate = useNavigate()
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [warnings, setWarnings] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hasSearched, setHasSearched] = useState(false)
  const [localNotice, setLocalNotice] = useState('')
  const [following, setFollowing] = useState(() => progressService.listFollowing())
  const [recent, setRecent] = useState(() => progressService.listRecent(12))
  const [weeklyUpdates, setWeeklyUpdates] = useState(() => calendarService.getUpcoming(7).slice(0, 2))
  const [rememberProgress, setRememberProgress] = useState(() => settingsService.isRememberProgress())

  const requestSeq = useRef(0)
  const lastQuery = useRef('')

  /** 输入停止 300ms 后才更新查询词，避免每敲一个字就请求一次。 */
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(input.trim())
    }, 300)
    return () => clearTimeout(timer)
  }, [input])

  /** 从本地重新读取追剧 / 续看数据，不触发任何网络请求。 */
  const refreshLocal = useCallback(() => {
    setFollowing(progressService.listFollowing())
    setRecent(progressService.listRecent(12))
    setWeeklyUpdates(calendarService.getUpcoming(7).slice(0, 2))
    setRememberProgress(settingsService.isRememberProgress())
  }, [])

  useEffect(() => {
    refreshLocal()
    window.addEventListener('focus', refreshLocal)
    window.addEventListener('storage', refreshLocal)
    return () => {
      window.removeEventListener('focus', refreshLocal)
      window.removeEventListener('storage', refreshLocal)
    }
  }, [refreshLocal])

  const runSearch = useCallback(async (text, force = false) => {
    if (!text) {
      return
    }
    if (text === lastQuery.current && !force) {
      return
    }
    lastQuery.current = text
    const seq = ++requestSeq.current
    setLoading(true)
    setError('')
    setWarnings([])
    setHasSearched(true)

    try {
      const rules = ruleService.list().filter((rule) => rule && rule.enabled !== false)
      if (rules.length === 0) {
        if (seq === requestSeq.current) {
          setItems([])
          setError('请先到「规则」页导入并启用一条规则，再开始搜索。')
        }
        return
      }
      const results = await contentService.search(text, rules)
      if (seq !== requestSeq.current) {
        return
      }
      setItems(results)
      setWarnings(Array.isArray(results.warnings) ? results.warnings : [])
    } catch (searchError) {
      if (seq === requestSeq.current) {
        setItems([])
        setError(searchError.message || '搜索失败，请稍后重试。')
      }
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false)
      }
    }
  }, [])

  // 查询词变化时自动搜索；清空输入时回到引导状态。
  useEffect(() => {
    if (!query) {
      requestSeq.current += 1
      lastQuery.current = ''
      setItems([])
      setWarnings([])
      setError('')
      setLoading(false)
      setHasSearched(false)
      return
    }
    runSearch(query)
  }, [query, runSearch])

  /** 点按钮或按回车时立即搜索，不等 300ms。 */
  function handleSubmit(event) {
    event.preventDefault()
    const text = input.trim()
    if (!text) {
      setQuery('')
      return
    }
    setQuery(text)
    runSearch(text, true)
  }

  /** 打开详情：把剧和规则 id 放进路由 state，刷新时由本地缓存兜底。 */
  function handleOpenDrama(drama) {
    navigate(`/detail/${encodeURIComponent(drama.id)}`, {
      state: { drama, ruleId: drama.ruleId },
    })
  }

  /** 从「我在追」进入详情：优先用标记时存的信息，缺的从搜索缓存补。 */
  function handleOpenFollowing(item) {
    const cached = contentService.getCachedDrama(item.dramaId)
    const drama = {
      ...(cached || {}),
      id: item.dramaId,
      title: item.title || (cached && cached.title) || '未命名剧集',
      coverUrl: item.coverUrl || (cached && cached.coverUrl) || '',
      updateStatus: item.updateStatus || (cached && cached.updateStatus) || '',
    }
    navigate(`/detail/${encodeURIComponent(item.dramaId)}`, {
      state: { drama, ruleId: item.ruleId || (cached && cached.ruleId) || '' },
    })
  }

  /**
   * 继续观看：带着播放上下文直达播放器。
   * 上下文可能来自进度里保存的快照，也可能来自搜索缓存；都没有则退回详情页。
   */
  function handleContinue(entry) {
    setLocalNotice('')
    const cached = contentService.getCachedDrama(entry.dramaId)
    const cachedRule = contentService.getCachedRule(entry.dramaId)
    let source = entry.context

    if (!source || typeof source !== 'object' || !findEpisode(source.seasons, entry.season, entry.episode)) {
      if (cached && findEpisode(cached.seasons, entry.season, entry.episode)) {
        source = {
          dramaId: entry.dramaId,
          ruleId: cachedRule ? cachedRule.id : cached.ruleId || '',
          drama: cached,
          seasons: cached.seasons,
        }
      } else {
        source = null
      }
    }

    if (!source) {
      setLocalNotice('这一集的播放信息已过期，已带你回到详情页，请重新进入。')
      navigate(`/detail/${encodeURIComponent(entry.dramaId)}`)
      return
    }

    const context = {
      ...source,
      dramaId: entry.dramaId,
      ruleId: source.ruleId || (cachedRule ? cachedRule.id : ''),
      drama: source.drama || cached,
      seasons: source.seasons,
      episode: findEpisode(source.seasons, entry.season, entry.episode),
    }
    contentService.savePlaybackContext(context)
    navigate(`/play/${encodeURIComponent(entry.dramaId)}/${entry.season}/${entry.episode}`, {
      state: context,
    })
  }

  function handleRetry() {
    const text = input.trim()
    if (text) {
      runSearch(text, true)
    }
  }

  const recentMap = useMemo(() => new Map(recent.map((item) => [item.dramaId, item])), [recent])
  const showLibrary = query === ''

  return (
    <div className="page home-page">
      <header className="page-header">
        <h1>找剧集</h1>
        <p className="page-subtitle">规则由你自带，搜索结果会标注年份 / 地区 / 版本方便区分同名剧。</p>
      </header>

      <form className="search-form" onSubmit={handleSubmit} role="search">
        <div className="search-input-wrap">
          <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10.5 3a7.5 7.5 0 1 0 4.55 13.46l4.24 4.25 1.42-1.42-4.25-4.24A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
          </svg>
          <input
            className="search-input"
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="输入剧名，比如 The Office"
            aria-label="搜索剧集"
            autoComplete="off"
          />
        </div>
        <button className="btn btn-primary search-button" type="submit" disabled={!input.trim()}>
          搜索
        </button>
      </form>

      {localNotice ? <p className="message message-info" role="status">{localNotice}</p> : null}

      {error ? <ErrorNotice message={error} onRetry={handleRetry} /> : null}

      {warnings.length > 0 ? (
        <div className="warning-list" role="status">
          {warnings.map((warning) => (
            <p className="warning-item" key={warning}>{warning}</p>
          ))}
        </div>
      ) : null}

      {showLibrary ? (
        <section className="home-section">
          <div className="home-section-header">
            <h2>继续观看</h2>
            <span className="section-hint">
              {rememberProgress ? '点卡片回到上次那一分钟' : '已关闭播放记忆，将从头播放'}
            </span>
          </div>
          {recent.length > 0 ? (
            <div className="continue-grid">
              {recent.map((entry) => (
                <button
                  type="button"
                  className="continue-card"
                  key={entry.dramaId}
                  onClick={() => handleContinue(entry)}
                  aria-label={`继续观看《${entry.title || entry.dramaId}》`}
                >
                  <div className="continue-cover">
                    {entry.coverUrl ? (
                      <img src={entry.coverUrl} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span aria-hidden="true">{(entry.title || entry.dramaId).slice(0, 1)}</span>
                    )}
                  </div>
                  <div className="continue-info">
                    <span className="continue-title" title={entry.title}>{entry.title || '未命名剧集'}</span>
                    <span className="continue-meta">
                      {formatEpisodeLabel(entry.season, entry.episode)} ·{' '}
                      {entry.completed ? '已看完' : `${formatTime(entry.positionSeconds)} / ${formatTime(entry.durationSeconds)}`}
                    </span>
                    <span className="continue-bar" aria-hidden="true">
                      <i style={{ width: `${entry.percent || 0}%` }} />
                    </span>
                  </div>
                  <span className="continue-play" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" /></svg>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-state empty-compact">
              <p className="empty-title">还没有观看记录</p>
              <p>看一集之后，这里会帮你记住看到哪里，随时一键续看。</p>
            </div>
          )}
        </section>
      ) : null}

      {showLibrary && weeklyUpdates.length > 0 ? (
        <section className="home-section weekly-section">
          <div className="home-section-header">
            <h2>本周更新</h2>
            <span className="section-hint">未来 7 天 · 本机日程</span>
          </div>
          <button
            type="button"
            className="weekly-card"
            onClick={() => navigate('/calendar')}
            aria-label="查看完整更新日程"
          >
            <span className="weekly-rows">
              {weeklyUpdates.map((item) => (
                <span className="weekly-row" key={item.id}>
                  <span className="weekly-day">{item.dayLabel}</span>
                  <span className="weekly-title" title={item.title}>{item.title}</span>
                  <span className="weekly-time">{item.timeLabel}</span>
                </span>
              ))}
            </span>
            <span className="weekly-more">查看完整日程 →</span>
          </button>
        </section>
      ) : null}

      {showLibrary ? (
        <section className="home-section">
          <div className="home-section-header">
            <h2>我在追</h2>
            <span className="section-hint">{following.length > 0 ? `${following.length} 部剧` : '在详情页点「我在追」即可收藏'}</span>
          </div>
          {following.length > 0 ? (
            <div className="drama-grid">
              {following.map((item) => {
                const cached = contentService.getCachedDrama(item.dramaId)
                const progress = recentMap.get(item.dramaId) || null
                const drama = {
                  ...(cached || {}),
                  id: item.dramaId,
                  title: item.title || (cached && cached.title) || '未命名剧集',
                  coverUrl: item.coverUrl || (cached && cached.coverUrl) || '',
                  year: item.year || (cached && cached.year) || 0,
                  region: item.region || (cached && cached.region) || '',
                  version: item.version || (cached && cached.version) || '',
                  updateStatus: item.updateStatus || (cached && cached.updateStatus) || '',
                  ruleId: item.ruleId || (cached && cached.ruleId) || '',
                }
                return (
                  <DramaCard
                    key={item.dramaId}
                    drama={drama}
                    progress={progress}
                    onClick={handleOpenFollowing}
                  />
                )
              })}
            </div>
          ) : (
            <div className="empty-state empty-compact">
              <p className="empty-title">还没有在追的剧</p>
              <p>搜到剧后进入详情页，点一下「我在追」，它就会出现在这里。</p>
            </div>
          )}
        </section>
      ) : null}

      {hasSearched && !error ? (
        <div className="results-header">
          <h2>搜索结果</h2>
          <span className="results-count">
            {loading ? '正在搜索…' : items.length > 0 ? `${items.length} 部剧` : '暂无结果'}
          </span>
        </div>
      ) : null}

      {loading ? (
        <div className="drama-grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div className="skeleton-card" key={index}>
              <div className="skeleton-cover skeleton-shimmer" />
              <div className="skeleton-line skeleton-shimmer" />
              <div className="skeleton-line skeleton-line-short skeleton-shimmer" />
            </div>
          ))}
        </div>
      ) : null}

      {!loading && items.length > 0 ? (
        <div className="drama-grid">
          {items.map((drama) => (
            <DramaCard key={drama.id} drama={drama} onClick={handleOpenDrama} />
          ))}
        </div>
      ) : null}

      {!loading && hasSearched && !error && items.length === 0 ? (
        <div className="empty-state">
          <p className="empty-title">没有找到相关剧集，请检查规则</p>
          <p>可以换个关键词试试，或者到「规则」页确认规则已启用、选择器仍然有效。</p>
        </div>
      ) : null}

      {!hasSearched && showLibrary && following.length === 0 && recent.length === 0 ? (
        <div className="empty-state home-guide">
          <p className="empty-title">从一条规则开始</p>
          <p>先到「规则」页载入示例规则，再改成你自己的站点；回到这里输入剧名即可搜索。</p>
          <p className="guide-note">本应用不内置任何站点或片源。</p>
        </div>
      ) : null}
    </div>
  )
}
