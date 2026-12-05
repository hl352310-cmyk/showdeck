import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import ErrorNotice from '../components/ErrorNotice.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import useSkeletonExit from '../utils/useSkeletonExit.js'
import useStaggerReady from '../utils/useStaggerReady.js'
import { announceStatus } from '../utils/announcer.js'
import { describeMetaRefreshDisabled, describeSourceSwitchDisabled } from '../utils/controlHints.js'
import contentService from '../services/contentService.js'
import ruleService from '../services/ruleService.js'
import progressService from '../services/progressService.js'
import settingsService from '../services/settingsService.js'
import metadataService from '../services/metadataService.js'
import { buildProgressKey, TMDB_ATTRIBUTION_TEXT } from '../models/schemas.js'
import { formatEpisodeLabel, formatTime } from '../utils/format.js'
import { findEpisode, findSeason, getSeasonEpisodes } from '../utils/episodes.js'

/**
 * 剧集详情：季 Tab → 分集列表 的三级导航。
 * 每集显示「已看 / 进度百分比」，可按「我在追」收藏，任意集可续看。
 */
export default function DetailPage() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const passed = location.state || {}
  const fromSearch = Boolean(passed.from === 'search')
  const backLink = fromSearch ? (
    <button type="button" className="btn btn-ghost back-link" onClick={() => navigate(-1)}>
      ← 返回搜索结果
    </button>
  ) : (
    <Link className="btn btn-ghost back-link" to="/">← 返回首页</Link>
  )

  const localRules = ruleService.list()
  const initialDrama = passed.drama || contentService.getCachedDrama(id) || null
  const cachedRules = initialDrama ? contentService.getCachedRules(initialDrama.id) : []
  const initialRule =
    localRules.find((rule) => rule.id === (passed.ruleId || initialDrama?.ruleId)) ||
    cachedRules.find((rule) => rule.id === (passed.ruleId || initialDrama?.ruleId)) ||
    cachedRules[0] ||
    (initialDrama ? contentService.getCachedRule(initialDrama.id) : null) ||
    localRules.find((rule) => rule.enabled !== false) ||
    null

  const dramaId = initialDrama ? initialDrama.id : id
  const [drama, setDrama] = useState(initialDrama)
  const [rule, setRule] = useState(initialRule)
  const [activeDetailUrl, setActiveDetailUrl] = useState(initialDrama ? initialDrama.detailUrl : '')
  const [switchingSource, setSwitchingSource] = useState(false)
  const [activeSeason, setActiveSeason] = useState(1)
  const [loading, setLoading] = useState(Boolean(initialDrama && initialRule))
  const [error, setError] = useState('')
  // 播放器切来源失败后返回这里时，把中文原因带过来，避免用户不知道发生了什么
  const [notice, setNotice] = useState(() => (typeof passed.notice === 'string' ? passed.notice : ''))
  const [reloadToken, setReloadToken] = useState(0)
  const [localToken, setLocalToken] = useState(0)
  const [following, setFollowing] = useState(() => progressService.isFollowing(dramaId))
  // 可选联网元数据：未配置 Token 时下面的区块完全不渲染，页面与离线时一致。
  const [hasMetaToken, setHasMetaToken] = useState(() => settingsService.hasMetadataToken())
  const [metaInfo, setMetaInfo] = useState(null)
  const [related, setRelated] = useState([])
  const [metaLoading, setMetaLoading] = useState(false)
  const [metaError, setMetaError] = useState('')
  const [metaReloadToken, setMetaReloadToken] = useState(0)

  const seasonInitialized = useRef(false)
  const tabRefs = useRef([])
  const { skeletonVisible, skeletonLeaving } = useSkeletonExit(loading)

  const ruleId = rule ? rule.id : ''
  const sources = Array.isArray(drama && drama.sources)
    ? drama.sources
    : Array.isArray(initialDrama && initialDrama.sources) ? initialDrama.sources : []
  const seasons = drama && Array.isArray(drama.seasons) ? drama.seasons : []
  const currentSeason = findSeason(seasons, activeSeason) || seasons[0] || null
  const seasonEpisodes = getSeasonEpisodes(currentSeason)
  const episodeStagger = useStaggerReady(seasonEpisodes.length)

  // 从播放器带回来的中文提示需要播报一次，之后本地操作照常覆盖它。
  useEffect(() => {
    if (typeof passed.notice === 'string' && passed.notice) {
      announceStatus(passed.notice)
    }
  }, [passed.notice])

  // 播放器返回 / 其它标签页改动后刷新本地状态，保证角标和追剧按钮不滞后。
  useEffect(() => {
    function refreshLocal() {
      setFollowing(progressService.isFollowing(dramaId))
      setLocalToken((value) => value + 1)
      setHasMetaToken(settingsService.hasMetadataToken())
    }
    refreshLocal()
    window.addEventListener('focus', refreshLocal)
    window.addEventListener('storage', refreshLocal)
    return () => {
      window.removeEventListener('focus', refreshLocal)
      window.removeEventListener('storage', refreshLocal)
    }
  }, [dramaId])

  const progressList = useMemo(
    () => progressService.listByDrama(dramaId),
    [dramaId, localToken],
  )
  const progressMap = useMemo(
    () => new Map(progressList.map((item) => [item.key, item])),
    [progressList],
  )
  const latest = progressList.length > 0 ? progressList[0] : null

  // 记录一份轻量上下文，播放器刷新后也能找到剧 / 规则 / 分集。
  useEffect(() => {
    if (drama && rule) {
      contentService.savePlaybackContext({ dramaId, ruleId, drama, seasons })
    }
  }, [drama, rule, dramaId, ruleId, seasons])

  useEffect(() => {
    let active = true
    if (!initialDrama || !rule) {
      setLoading(false)
      return () => {
        active = false
      }
    }
    setLoading(true)
    setError('')
    const detailInput = {
      ...initialDrama,
      detailUrl: activeDetailUrl || initialDrama.detailUrl,
      ruleId: rule.id,
    }
    contentService
      .getDetail(detailInput, rule)
      .then((fullDrama) => {
        if (!active) {
          return
        }
        setDrama(fullDrama)
        // 回填季 / 集到缓存，首页「继续观看」才能直接跳到播放器
        contentService.rememberDetail(fullDrama)
        // 多来源时按规则分别记录，播放页切换来源后仍能定位同一集
        if (Array.isArray(fullDrama.sources) && fullDrama.sources.length > 1) {
          contentService.rememberSourceDetail(dramaId, rule.id, fullDrama.seasons)
        }
        setSwitchingSource(false)
        setLoading(false)
      })
      .catch((detailError) => {
        if (!active) {
          return
        }
        // 联网失败时保留追剧档案里的季集，让「我在追」离线也能看到已存的分集信息。
        setDrama({
          ...initialDrama,
          detailUrl: detailInput.detailUrl,
          seasons: (initialDrama.seasons && initialDrama.seasons.length)
            ? initialDrama.seasons
            : (drama.seasons || []),
        })
        setError(detailError.message || '加载详情失败，请稍后重试。')
        setSwitchingSource(false)
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [dramaId, ruleId, reloadToken, activeDetailUrl])

  // 首次拿到季列表时，优先落在最近观看的那一季。
  useEffect(() => {
    if (seasons.length === 0 || seasonInitialized.current) {
      return
    }
    seasonInitialized.current = true
    const wanted =
      latest && seasons.some((season) => season.index === latest.season) ? latest.season : seasons[0].index
    setActiveSeason(wanted)
  }, [seasons, latest])

  // 可选联网：只在配置了 Token 时拉取 TMDB 元数据与关联剧集；失败只提示，不影响剧 → 季 → 集。
  useEffect(() => {
    let active = true
    if (!hasMetaToken || !drama || !drama.title) {
      setMetaInfo(null)
      setRelated([])
      setMetaError('')
      setMetaLoading(false)
      return () => {
        active = false
      }
    }
    setMetaLoading(true)
    setMetaError('')
    metadataService
      .loadForDrama(drama, { refresh: metaReloadToken > 0 })
      .then((result) => {
        if (!active) {
          return
        }
        setMetaInfo(result && result.meta ? result.meta : null)
        setRelated(result && Array.isArray(result.similar) ? result.similar : [])
        if (!result || !result.meta) {
          setMetaError(metadataService.getLastHint() || '暂时没有取到 TMDB 元数据，不影响追剧。')
        }
        setMetaLoading(false)
      })
      .catch((metaFailure) => {
        if (!active) {
          return
        }
        setMetaError(metaFailure.message || 'TMDB 元数据加载失败，不影响追剧。')
        setMetaLoading(false)
      })
    return () => {
      active = false
    }
  }, [hasMetaToken, dramaId, drama && drama.title, metaReloadToken])

  /** 手动刷新 TMDB 元数据：超过 6 个月的缓存会被删除后重新拉取。 */
  function handleRefreshMeta() {
    setMetaReloadToken((value) => value + 1)
  }

  /** 关联剧集点击：跳首页带搜索词，复用现有搜索链路。 */
  function handleSearchRelated(title) {
    const text = typeof title === 'string' ? title.trim() : ''
    if (!text) {
      return
    }
    navigate(`/?q=${encodeURIComponent(text)}`)
  }

  /** 追剧开关：真正走 progressService 持久化，可取消。 */
  function handleToggleFollowing() {
    try {
      const next = progressService.toggleFollowing(dramaId, {
        ...(drama || {}),
        ruleId,
      })
      setFollowing(next)
      const nextNotice = next ? '已加入「我在追」，首页可见。' : '已取消「我在追」。'
      setNotice(nextNotice)
      announceStatus(nextNotice)
    } catch (storageError) {
      setNotice(storageError.message || '操作失败，请重试。')
    }
  }

  /**
   * 多来源切换：只改变当前用的规则和详情地址，剩下的加载交给上面的详情 effect。
   * 每个来源的分集结构由 effect 按规则回填缓存，已导入的规则不会被覆盖。
   */
  function handleSwitchSource(source) {
    if (!source || source.ruleId === ruleId) {
      return
    }
    const nextRule =
      localRules.find((item) => item.id === source.ruleId) ||
      contentService.getCachedRules(dramaId).find((item) => item.id === source.ruleId) ||
      null
    if (!nextRule) {
      const text = '没有找到该来源对应的规则，请到「规则」页检查是否已启用。'
      setNotice(text)
      announceStatus(text)
      return
    }
    setSwitchingSource(true)
    setError('')
    seasonInitialized.current = false
    setRule(nextRule)
    setActiveDetailUrl(source.detailUrl || (initialDrama && initialDrama.detailUrl) || '')
    const text = `已切换到来源「${source.ruleName || '未命名来源'}」，正在重新加载分集。`
    setNotice(text)
    announceStatus(text)
  }

  /** 进入播放页；切集上下文提前保存，保证播放器刷新可用。 */
  function openEpisode(seasonIndex, episode) {
    if (!episode || !episode.detailUrl) {
      setNotice('这一集没有可用的播放地址，请检查规则里的分集链接选择器。')
      return
    }
    const context = { dramaId, ruleId, drama, seasons, episode }
    contentService.savePlaybackContext(context)
    navigate(`/play/${encodeURIComponent(dramaId)}/${seasonIndex}/${episode.index}`, {
      state: context,
      // 连看 N 集后按一次返回直达详情/首页，避免历史里堆 N 个播放页
      replace: true,
    })
  }

  /** 季 Tab 的完整键盘模式：方向键 / Home / End 切换并把焦点跟随移动。 */
  function handleTabKeyDown(event, index) {
    let nextIndex = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % seasons.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + seasons.length) % seasons.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = seasons.length - 1
    } else {
      return
    }
    event.preventDefault()
    setActiveSeason(seasons[nextIndex].index)
    if (tabRefs.current[nextIndex]) {
      tabRefs.current[nextIndex].focus({ preventScroll: true })
    }
  }

  const meta = useMemo(() => {
    if (!drama) {
      return []
    }
    return [drama.year ? `${drama.year} 年` : '', drama.region || '', drama.version || ''].filter(Boolean)
  }, [drama])

  const latestEpisode = useMemo(() => {
    if (!latest) {
      return null
    }
    const season = findSeason(seasons, latest.season)
    if (!season || !Array.isArray(season.episodes)) {
      return null
    }
    return findEpisode([season], latest.season, latest.episode)
  }, [latest, seasons])

  if (!drama) {
    return (
      <div className="page detail-page">
        {backLink}
        <StatusMessage
          variant="empty"
          title="没有找到这部剧的信息"
          description="搜索结果可能已过期，请回到首页重新搜索。"
          primary={{ label: '返回首页', to: '/' }}
          autoFocus
        />
      </div>
    )
  }

  // 本地已有封面时绝不覆盖；只有缺封面且配置了 Token 才用 TMDB 海报。
  const heroCoverUrl = drama && (drama.coverUrl || (metaInfo && metaInfo.posterUrl)) || ''
  const metaHint = describeMetaRefreshDisabled(metaLoading)
  const sourceSwitchHint = describeSourceSwitchDisabled(switchingSource, loading)

  return (
    <div className="page detail-page">
      {backLink}

      <section className="detail-hero panel">
        <div className="detail-cover">
          {heroCoverUrl ? (
            <img src={heroCoverUrl} alt="" loading="lazy" decoding="async" />
          ) : (
            <span aria-hidden="true">{drama.title.slice(0, 1)}</span>
          )}
        </div>
        <div className="detail-info">
          <h1 className="detail-title">{drama.title}</h1>
          {meta.length > 0 ? (
            <div className="meta-row">
              {meta.map((item) => (
                <span className="meta-chip" key={item}>{item}</span>
              ))}
            </div>
          ) : null}
          {drama.sourceName ? <p className="detail-source">来源：{drama.sourceName}</p> : null}
          <div className="detail-actions">
            <button
              type="button"
              className={`btn ${following ? 'btn-following is-on' : 'btn-primary'}`}
              onClick={handleToggleFollowing}
              aria-pressed={following}
            >
              {following ? '✓ 我在追' : '+ 我在追'}
            </button>
          </div>
          {latest && latestEpisode ? (
            <div className="detail-continue">
              <div className="detail-continue-info">
                <strong>
                  {formatEpisodeLabel(latest.season, latest.episode)} ·{' '}
                  {latest.completed ? '已看完' : `${latest.percent}%`}
                </strong>
                <span>
                  {formatTime(latest.positionSeconds)} / {formatTime(latest.durationSeconds)}，接着看
                </span>
              </div>
              <button
                type="button"
                className="btn btn-small btn-primary"
                onClick={() => openEpisode(latest.season, latestEpisode)}
              >
                继续播放
              </button>
            </div>
          ) : null}
          {notice ? <StatusMessage variant="info" className="inline-notice" description={notice} autoDismiss /> : null}
        </div>
      </section>

      {sources.length > 1 ? (
        <section className="panel source-panel" aria-labelledby="source-panel-title">
          <div className="home-section-header">
            <h2 id="source-panel-title">切换来源</h2>
            <span className="section-hint">{sources.length} 个来源 · 由你的规则提供</span>
          </div>
          <div className="source-list">
            {sources.map((source, index) => {
              const active = source.ruleId === ruleId
              return (
                <button
                  type="button"
                  className={`source-button${active ? ' is-active' : ''}`}
                  key={`${source.ruleId || 'rule'}-${source.detailUrl || index}`}
                  onClick={() => handleSwitchSource(source)}
                  disabled={switchingSource || loading}
                  aria-pressed={active}
                  aria-describedby={sourceSwitchHint ? 'source-switch-hint' : undefined}
                  title={sourceSwitchHint || undefined}
                >
                  <strong>{source.ruleName || '未命名来源'}</strong>
                  <span>{source.siteUrl || '来源地址未标注'}</span>
                </button>
              )
            })}
          </div>
          <p className="source-hint">切换来源会重新加载这部剧的分集；播放地址由所选来源的规则解析。</p>
          {sourceSwitchHint ? <p id="source-switch-hint" className="sr-only">{sourceSwitchHint}</p> : null}
        </section>
      ) : null}

      {hasMetaToken && (metaLoading || metaInfo || metaError) ? (
        <section className="panel meta-panel" aria-labelledby="meta-panel-title">
          <div className="meta-panel-head">
            <div className="meta-brand-row">
              <img src="/tmdb-logo.svg" alt="TMDB" className="tmdb-logo tmdb-logo-small" />
              <h2 id="meta-panel-title">TMDB 元数据</h2>
            </div>
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={handleRefreshMeta}
              disabled={Boolean(metaHint)}
              aria-describedby={metaHint ? 'meta-refresh-hint' : undefined}
              title={metaHint || undefined}
            >
              {metaLoading ? '加载中…' : '刷新'}
            </button>
          </div>
          <span id="meta-refresh-hint" className="sr-only">{metaHint}</span>
          {metaLoading ? <p className="meta-hint">正在从 TMDB 获取简介与评分…</p> : null}
          {!metaLoading && !metaInfo && metaError ? <p className="meta-hint">{metaError}</p> : null}
          {!metaLoading && metaInfo ? (
            <div className="meta-panel-body">
              {metaInfo.posterUrl ? (
                <img
                  className="meta-poster"
                  src={metaInfo.posterUrl}
                  alt="TMDB 海报"
                  loading="lazy"
                  decoding="async"
                />
              ) : null}
              <div className="meta-content">
                <div className="meta-badges">
                  <span className="meta-source-badge">来源：TMDB</span>
                  {metaInfo.year ? <span className="meta-chip">{metaInfo.year} 年</span> : null}
                  {Number(metaInfo.voteAverage) > 0 ? (
                    <span className="meta-rating">★ {Number(metaInfo.voteAverage).toFixed(1)}</span>
                  ) : null}
                </div>
                <p className="meta-overview">{metaInfo.overview || 'TMDB 暂无简介。'}</p>
                {metaInfo.nextEpisode && metaInfo.nextEpisode.airDate ? (
                  <p className="meta-next">
                    下一集：第{metaInfo.nextEpisode.season}季第{metaInfo.nextEpisode.episode}集 · {metaInfo.nextEpisode.airDate}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {hasMetaToken && related.length > 0 ? (
        <section className="panel related-panel" aria-labelledby="related-title">
          <div className="related-head">
            <h2 id="related-title">相关剧集</h2>
            <span className="related-source">来自 TMDB</span>
          </div>
          <div className="related-grid">
            {related.map((item) => (
              <article className="related-card" key={item.tmdbId}>
                {item.posterUrl ? (
                  <img
                    className="related-poster"
                    src={item.posterUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="related-placeholder" aria-hidden="true">
                    {String(item.title || '剧').slice(0, 1)}
                  </div>
                )}
                <div className="related-body">
                  <strong className="related-title" title={item.title}>{item.title}</strong>
                  <span className="related-meta">
                    {item.year ? `${item.year} 年` : '年份未知'}
                    {Number(item.voteAverage) > 0 ? ` · ★ ${Number(item.voteAverage).toFixed(1)}` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-small btn-secondary"
                    onClick={() => handleSearchRelated(item.title)}
                  >
                    搜索该剧
                  </button>
                </div>
              </article>
            ))}
          </div>
          <p className="meta-attribution"><em>{TMDB_ATTRIBUTION_TEXT}</em></p>
        </section>
      ) : null}

      {error ? (
        <ErrorNotice
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
          retryLabel="重试加载"
          to="/rules"
          toLabel="前往规则页"
          autoFocus
        />
      ) : null}

      <section className="panel episodes-panel">
        <h2>分集列表</h2>
        {!rule ? (
          <StatusMessage
            variant="warning"
            description="没有找到对应规则，请到「规则」页导入并启用规则。"
            primary={{ label: '前往规则页', to: '/rules' }}
          />
        ) : null}

        {seasons.length > 0 ? (
          <div className="season-tabs" role="tablist" aria-label="选择季">
            {seasons.map((season, index) => {
              const active = Boolean(currentSeason && currentSeason.index === season.index)
              return (
                <button
                  ref={(node) => { tabRefs.current[index] = node }}
                  type="button"
                  role="tab"
                  id={`season-tab-${season.index}`}
                  aria-controls="episode-panel"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  className={`season-tab${active ? ' is-active' : ''}`}
                  key={season.index}
                  onClick={() => setActiveSeason(season.index)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  {season.title || `第 ${season.index} 季`}
                  <span className="tab-count">{getSeasonEpisodes(season).length}</span>
                </button>
              )
            })}
          </div>
        ) : null}

        <div
          id="episode-panel"
          role="tabpanel"
          aria-labelledby={currentSeason ? `season-tab-${currentSeason.index}` : undefined}
          tabIndex={0}
        >
        {skeletonVisible ? (
          <div className="episode-list" aria-busy="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div
                className={`episode-skeleton skeleton-shimmer${skeletonLeaving ? ' is-leaving' : ''}`}
                key={index}
                aria-hidden="true"
              />
            ))}
          </div>
        ) : null}

        {!skeletonVisible && currentSeason ? (
          seasonEpisodes.length > 0 ? (
            <ul className={`episode-list${episodeStagger ? ' stagger-list' : ''}${seasonEpisodes.length > 30 ? ' long-list' : ''}`}>
              {seasonEpisodes.map((episode) => {
                const key = buildProgressKey(dramaId, currentSeason.index, episode.index)
                const progress = progressMap.get(key) || null
                const watched = Boolean(progress && (progress.completed || progress.percent >= 95))
                const resumable = Boolean(progress && !watched && progress.percent > 0)
                return (
                  <li
                    className={`episode-item${resumable ? ' has-progress' : ''}${watched ? ' is-watched' : ''}`}
                    key={key}
                  >
                    <span className="episode-index">{String(episode.index).padStart(2, '0')}</span>
                    <span className="episode-title" title={episode.title}>{episode.title}</span>
                    <span className="episode-status">
                      {watched ? <span className="episode-chip is-watched">✓ 已看</span> : null}
                      {resumable ? (
                        <>
                          <span className="episode-chip">{progress.percent}%</span>
                          <span className="episode-mini-bar" aria-hidden="true">
                            <i style={{ width: `${progress.percent}%` }} />
                          </span>
                        </>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-small ${resumable ? 'episode-continue' : 'btn-primary'} episode-play`}
                      onClick={() => openEpisode(currentSeason.index, episode)}
                    >
                      {resumable ? '续看' : '播放'}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <StatusMessage
              variant="empty"
              title="暂无分集"
              description="可能页面结构变了，请到「规则」页检查 detail.episodes 选择器。"
              primary={{ label: '检查规则', to: '/rules' }}
            />
          )
        ) : null}
        </div>
      </section>
    </div>
  )
}
