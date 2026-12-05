import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import DramaCard from '../components/DramaCard.jsx'
import ErrorNotice from '../components/ErrorNotice.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import useSkeletonExit from '../utils/useSkeletonExit.js'
import useStaggerReady from '../utils/useStaggerReady.js'
import { announceStatus } from '../utils/announcer.js'
import { buildContinueCardLabel, buildSearchAnnouncement } from '../utils/accessibility.js'
import { clearSearchState, readSearchState, writeSearchState } from '../utils/navigationState.js'
import contentService from '../services/contentService.js'
import calendarService from '../services/calendarService.js'
import ruleService from '../services/ruleService.js'
import progressService from '../services/progressService.js'
import settingsService from '../services/settingsService.js'
import metadataService from '../services/metadataService.js'
import { findEpisode } from '../utils/episodes.js'
import { formatEpisodeLabel, formatTime } from '../utils/format.js'
import { describeSearchDisabled } from '../utils/controlHints.js'

/** 首页：300ms 防抖搜索 +「继续观看 / 我在追」+ 加载 / 空 / 错误 / 降级提示。 */
export default function HomePage() {
  const navigate = useNavigate()
  const location = useLocation()

  // 详情页「相关剧集」跳首页时带 ?q=，优先于 sessionStorage 里的上次搜索。
  const passedQuery = useMemo(() => {
    try {
      return (new URLSearchParams(location.search).get('q') || '').trim()
    } catch (error) {
      return ''
    }
  }, [location.search])

  // keyed 路由切换会卸载首页：从 sessionStorage 恢复输入词、结果集与提示，避免返首页丢搜索。
  const restored = useMemo(() => readSearchState(), [])
  const [input, setInput] = useState(() => passedQuery || (typeof restored.input === 'string' ? restored.input : ''))
  const [query, setQuery] = useState(() => passedQuery || (typeof restored.query === 'string' ? restored.query : ''))
  const [items, setItems] = useState(() => (Array.isArray(restored.items) ? restored.items : []))
  const [warnings, setWarnings] = useState(() => (Array.isArray(restored.warnings) ? restored.warnings : []))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(() => (typeof restored.error === 'string' ? restored.error : ''))
  const [errorHref, setErrorHref] = useState(() => (typeof restored.errorHref === 'string' ? restored.errorHref : ''))
  const [searchDegraded, setSearchDegraded] = useState(() => Boolean(restored.searchDegraded))
  const [hasSearched, setHasSearched] = useState(() => Boolean(restored.hasSearched))
  const [localNotice, setLocalNotice] = useState('')
  const [following, setFollowing] = useState(() => progressService.listFollowing())
  const [recent, setRecent] = useState(() => progressService.listRecent(12))
  const [weeklyUpdates, setWeeklyUpdates] = useState(() => calendarService.getUpcoming(7).slice(0, 2))
  const [rememberProgress, setRememberProgress] = useState(() => settingsService.isRememberProgress())
  // 首页常驻时跨过零点也要刷新「本周更新」的今天 / 明天标记。
  const [todayKey, setTodayKey] = useState(() => new Date().toDateString())

  const requestSeq = useRef(0)
  // 恢复的查询词视为已执行过，避免首页重挂载时重复请求同一批结果。
  const lastQuery = useRef(typeof restored.query === 'string' ? restored.query : '')
  const searchInputRef = useRef(null)

  /** 搜索状态持久化：与 keyed route-view 同批交付，离开再返回时原样恢复。 */
  useEffect(() => {
    if (!hasSearched) {
      clearSearchState()
      return
    }
    writeSearchState({ input, query, items, warnings, hasSearched, error, errorHref, searchDegraded })
  }, [input, query, items, warnings, hasSearched, error, errorHref, searchDegraded])

  /** 输入停止 300ms 后才更新查询词，避免每敲一个字就请求一次。 */
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(input.trim())
    }, 300)
    return () => clearTimeout(timer)
  }, [input])

  /** 带 ?q= 进来时同步输入框与查询词；下方的 query effect 复用原有搜索链路。 */
  useEffect(() => {
    if (!passedQuery) {
      return
    }
    setInput(passedQuery)
    setQuery((current) => (current === passedQuery ? current : passedQuery))
  }, [passedQuery])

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

  useEffect(() => {
    const timer = window.setInterval(() => {
      const key = new Date().toDateString()
      setTodayKey((previous) => (previous === key ? previous : key))
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setWeeklyUpdates(calendarService.getUpcoming(7).slice(0, 2))
  }, [todayKey])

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
    setErrorHref('')
    setWarnings([])
    setSearchDegraded(false)
    setHasSearched(true)

    try {
      const rules = ruleService.list().filter((rule) => rule && rule.enabled !== false)
      if (rules.length === 0) {
        // 「没有可用规则」是阻断错误：清空结果并给出前往规则页的 CTA。
        if (seq === requestSeq.current) {
          setItems([])
          setError('请先到「规则」页导入并启用一条规则，再开始搜索。')
          setErrorHref('/rules')
        }
        return
      }
      // 同步装饰：只在本地缓存里已有 TMDB 海报且该剧没有封面时补 coverUrl，不改变防抖 / 竞态逻辑。
      const results = metadataService.decorateDramas(await contentService.search(text, rules))
      if (seq !== requestSeq.current) {
        return
      }
      /*
       * contentService.search 用 Promise.allSettled，把单条 API 失败吞成 warnings，
       * 所有规则都失败时 resolve 成空数组 + allFailed=true。此时成功分支不能清空旧结果：
       * 保留旧结果（渲染为 .is-stale）并显示错误条，降级为 partial-warning。
       * 部分规则失败（allFailed=false）仍按正常结果更新，走 partial-warning 保留结果。
       * 「规则为空」分支的 setItems([]) 是另一种语义，不在此列。
       */
      const allFailed = Boolean(results.allFailed) && results.length === 0
      setSearchDegraded(allFailed)
      setItems((previous) =>
        allFailed && Array.isArray(previous) && previous.length > 0 ? previous : results,
      )
      setWarnings(Array.isArray(results.warnings) ? results.warnings : [])
    } catch (searchError) {
      if (seq === requestSeq.current) {
        // 有数据时失败降级为 partial-warning：保留旧结果 + 错误条并存，不清空。
        // 注意：上面「规则为空」分支的 setItems([]) 是另一种语义，保持不变。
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
      setErrorHref('')
      setSearchDegraded(false)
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

  /** 打开详情：稳定引用交给 memo 的 DramaCard，避免每次 render 都失效。 */
  const handleOpenDrama = useCallback((drama) => {
    navigate(`/detail/${encodeURIComponent(drama.id)}`, {
      state: { drama, ruleId: drama.ruleId, from: 'search' },
    })
  }, [navigate])

  /**
   * 从「我在追」进入详情：优先用追剧档案里的自包含信息（含详情地址与季集），
   * 搜索缓存只作补充。这样即使缓存被新搜索挤掉，追剧卡片也不会变成死链。
   */
  const handleOpenFollowing = useCallback((item) => {
    const cached = contentService.getCachedDrama(item.dramaId)
    const archive = progressService.getFollowingArchive(item.dramaId) || {}
    const drama = {
      ...(cached || {}),
      id: item.dramaId,
      title: archive.title || item.title || (cached && cached.title) || '未命名剧集',
      coverUrl: archive.coverUrl || item.coverUrl || (cached && cached.coverUrl) || '',
      updateStatus: archive.updateStatus || item.updateStatus || (cached && cached.updateStatus) || '',
      detailUrl: archive.detailUrl || (cached && cached.detailUrl) || '',
      seasons: (archive.seasons && archive.seasons.length ? archive.seasons : (cached && cached.seasons)) || [],
      ruleId: archive.ruleId || item.ruleId || (cached && cached.ruleId) || '',
    }
    navigate(`/detail/${encodeURIComponent(item.dramaId)}`, {
      state: { drama, ruleId: drama.ruleId, from: 'following' },
    })
  }, [navigate])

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
      // 首页是 keyed 路由，跳走后会卸载；提示必须交给详情页显示，否则用户看不到原因。
      navigate(`/detail/${encodeURIComponent(entry.dramaId)}`, {
        state: { notice: '这一集的播放信息已过期，已带你回到详情页，请重新进入。' },
      })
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

  // following 组装对象 previously 在 render 里新建，会让 memo 的 DramaCard 每次重渲染。
  const followingCards = useMemo(
    () => following.map((item) => {
      const cached = contentService.getCachedDrama(item.dramaId)
      const progress = recentMap.get(item.dramaId) || null
      return {
        key: item.dramaId,
        progress,
        drama: {
          ...(cached || {}),
          id: item.dramaId,
          title: item.title || (cached && cached.title) || '未命名剧集',
          coverUrl: item.coverUrl || (cached && cached.coverUrl) || '',
          year: item.year || (cached && cached.year) || 0,
          region: item.region || (cached && cached.region) || '',
          version: item.version || (cached && cached.version) || '',
          updateStatus: item.updateStatus || (cached && cached.updateStatus) || '',
          ruleId: item.ruleId || (cached && cached.ruleId) || '',
        },
      }
    }),
    [following, recentMap],
  )

  const { skeletonVisible, skeletonLeaving } = useSkeletonExit(loading)
  const resultsStagger = useStaggerReady(items.length)
  const followingStagger = useStaggerReady(followingCards.length)
  const continueStagger = useStaggerReady(recent.length)
  const showLibrary = query === ''

  // 结果数、部分失败与整体降级合成一句播报：同一 live region 连写两次会丢前一句。
  // 视觉上的 warning 行对读屏用户不可见，降级原因必须一起读出来。
  const searchAnnouncement = useMemo(
    () => (hasSearched && !loading && !error
      ? buildSearchAnnouncement({ count: items.length, warnings, degraded: searchDegraded })
      : ''),
    [hasSearched, loading, error, items.length, warnings, searchDegraded],
  )
  useEffect(() => {
    if (searchAnnouncement) {
      announceStatus(searchAnnouncement)
    }
  }, [searchAnnouncement])

  /** 次级操作「换个关键词」：聚焦搜索框，不改路由。 */
  function focusSearch() {
    if (searchInputRef.current && typeof searchInputRef.current.focus === 'function') {
      searchInputRef.current.focus({ preventScroll: true })
      searchInputRef.current.select()
    }
  }

  /** 一键清空：输入词与已执行查询同时归零，立刻回到资料区，不等待 300ms 防抖。 */
  function clearSearch() {
    setInput('')
    setQuery('')
    announceStatus('已清空搜索词。')
    if (searchInputRef.current && typeof searchInputRef.current.focus === 'function') {
      searchInputRef.current.focus({ preventScroll: true })
    }
  }

  // 禁用原因必须同时出现在 title 与读屏关联的文本里，否则用户只遇到一个点不动的按钮。
  const searchHint = describeSearchDisabled(input, loading)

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
            ref={searchInputRef}
            className={`search-input${input ? ' has-clear' : ''}`}
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="输入剧名，比如 The Office"
            aria-label="搜索剧集"
            autoComplete="off"
          />
          {input ? (
            <button
              type="button"
              className="search-clear"
              onClick={clearSearch}
              aria-label="清空搜索词"
              title="清空搜索词"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z" />
              </svg>
            </button>
          ) : null}
        </div>
        <button
          className="btn btn-primary search-button"
          type="submit"
          disabled={Boolean(searchHint)}
          aria-describedby={searchHint ? 'search-hint' : undefined}
          title={searchHint || undefined}
        >
          {loading ? '正在搜索…' : '搜索'}
        </button>
        <span id="search-hint" className="sr-only">{searchHint}</span>
      </form>

      {error ? (
        <ErrorNotice
          message={error}
          onRetry={errorHref ? null : handleRetry}
          to={errorHref || undefined}
          toLabel="前往规则页"
          autoFocus
        />
      ) : null}

      {!error && localNotice ? (
        <StatusMessage variant="info" description={localNotice} autoDismiss />
      ) : null}

      {!error && searchDegraded ? (
        <StatusMessage
          variant="warning"
          title={items.length > 0 ? '搜索未完成，以下显示上次结果' : '搜索未完成'}
          description={warnings.length > 0 ? warnings.join('；') : '搜索服务暂时不可用，请稍后重试。'}
          primary={{ label: '重试搜索', onClick: handleRetry }}
        />
      ) : !error && warnings.length > 0 ? (
        <div className="warning-list" role="status">
          {warnings.map((warning, index) => (
            <p className="warning-item" key={`${index}-${warning}`}>{warning}</p>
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
            <div className={`continue-grid${continueStagger ? ' stagger-list' : ''}${recent.length > 30 ? ' long-list' : ''}`}>
              {recent.map((entry) => (
                <button
                  type="button"
                  className="continue-card"
                  key={entry.dramaId}
                  onClick={() => handleContinue(entry)}
                  aria-label={buildContinueCardLabel(entry)}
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
            <StatusMessage
              variant="empty"
              compact
              title="还没有观看记录"
              description="看一集之后，这里会帮你记住看到哪里，随时一键续看。"
              primary={{ label: '去搜索', onClick: focusSearch }}
            />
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
          {followingCards.length > 0 ? (
            <div className={`drama-grid${followingStagger ? ' stagger-list' : ''}${followingCards.length > 30 ? ' long-list' : ''}`}>
              {followingCards.map((card) => (
                <DramaCard
                  key={card.key}
                  drama={card.drama}
                  progress={card.progress}
                  onClick={handleOpenFollowing}
                />
              ))}
            </div>
          ) : (
            <StatusMessage
              variant="empty"
              compact
              title="还没有在追的剧"
              description="搜到剧后进入详情页，点一下「我在追」，它就会出现在这里。"
              primary={{ label: '去搜索', onClick: focusSearch }}
            />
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

      {/* 搜索中保留上一次结果（opacity .6），骨架与真实卡片同规格，aria-busy 明确加载态 */}
      {skeletonVisible ? (
        <div className="drama-grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              className={`skeleton-card${skeletonLeaving ? ' is-leaving' : ''}`}
              key={index}
              aria-hidden="true"
            >
              <div className="skeleton-cover skeleton-shimmer" />
              <div className="skeleton-line skeleton-shimmer" />
              <div className="skeleton-line skeleton-line-short skeleton-shimmer" />
            </div>
          ))}
        </div>
      ) : null}

      {loading && items.length > 0 ? (
        <div className="drama-grid is-stale" aria-hidden="true">
          {items.map((drama) => (
            <DramaCard key={drama.id} drama={drama} onClick={handleOpenDrama} />
          ))}
        </div>
      ) : null}

      {!loading && items.length > 0 ? (
        <div
          className={`drama-grid${searchDegraded ? ' is-stale' : ''}${resultsStagger && !searchDegraded ? ' stagger-list' : ''}${items.length > 30 ? ' long-list' : ''}`}
        >
          {items.map((drama) => (
            <DramaCard key={drama.id} drama={drama} onClick={handleOpenDrama} />
          ))}
        </div>
      ) : null}

      {!loading && hasSearched && !error && !searchDegraded && items.length === 0 ? (
        <StatusMessage
          variant="empty"
          title={`没有找到《${query}》相关剧集`}
          description="可能是关键词不匹配，或规则已停用、选择器失效。"
          primary={{ label: '检查规则', to: '/rules' }}
          secondary={{ label: '换个关键词', onClick: focusSearch }}
          autoFocus
        />
      ) : null}

      {!hasSearched && showLibrary && following.length === 0 && recent.length === 0 ? (
        <StatusMessage
          variant="empty"
          className="home-guide"
          title="从一条规则开始"
          description="先到「规则」页载入示例规则，再改成你自己的站点；回到这里输入剧名即可搜索。"
          primary={{ label: '前往规则页', to: '/rules' }}
          autoFocus
        >
          <p className="guide-note">本应用不内置任何站点或片源。</p>
        </StatusMessage>
      ) : null}
    </div>
  )
}
