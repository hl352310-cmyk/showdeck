import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import contentService from '../services/contentService.js'
import ruleService from '../services/ruleService.js'
import progressService from '../services/progressService.js'
import { buildProgressKey } from '../models/schemas.js'
import { formatEpisodeLabel, formatTime } from '../utils/format.js'

/**
 * 剧集详情：季 Tab → 分集列表 的三级导航。
 * 每集显示「已看 / 进度百分比」，可按「我在追」收藏，任意集可续看。
 */
export default function DetailPage() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const passed = location.state || {}

  const initialDrama = passed.drama || contentService.getCachedDrama(id) || null
  const initialRule =
    ruleService.list().find((rule) => rule.id === (passed.ruleId || initialDrama?.ruleId)) ||
    (initialDrama ? contentService.getCachedRule(initialDrama.id) : null) ||
    ruleService.list().find((rule) => rule.enabled !== false) ||
    null

  const dramaId = initialDrama ? initialDrama.id : id
  const [drama, setDrama] = useState(initialDrama)
  const [rule, setRule] = useState(initialRule)
  const [activeSeason, setActiveSeason] = useState(1)
  const [loading, setLoading] = useState(Boolean(initialDrama && initialRule))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [localToken, setLocalToken] = useState(0)
  const [following, setFollowing] = useState(() => progressService.isFollowing(dramaId))

  const seasonInitialized = useRef(false)

  const ruleId = rule ? rule.id : ''
  const seasons = drama && Array.isArray(drama.seasons) ? drama.seasons : []
  const currentSeason = seasons.find((season) => season.index === activeSeason) || seasons[0] || null

  // 播放器返回 / 其它标签页改动后刷新本地状态，保证角标和追剧按钮不滞后。
  useEffect(() => {
    function refreshLocal() {
      setFollowing(progressService.isFollowing(dramaId))
      setLocalToken((value) => value + 1)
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
    if (!initialDrama || !initialRule) {
      setLoading(false)
      return () => {
        active = false
      }
    }
    setLoading(true)
    setError('')
    contentService
      .getDetail(initialDrama, initialRule)
      .then((fullDrama) => {
        if (!active) {
          return
        }
        setDrama(fullDrama)
        // 回填季 / 集到缓存，首页「继续观看」才能直接跳到播放器
        contentService.rememberDetail(fullDrama)
        setLoading(false)
      })
      .catch((detailError) => {
        if (!active) {
          return
        }
        setDrama(initialDrama)
        setError(detailError.message || '加载详情失败，请稍后重试。')
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [dramaId, ruleId, reloadToken])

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

  /** 追剧开关：真正走 progressService 持久化，可取消。 */
  function handleToggleFollowing() {
    try {
      const next = progressService.toggleFollowing(dramaId, {
        ...(drama || {}),
        ruleId,
      })
      setFollowing(next)
      setNotice(next ? '已加入「我在追」，首页可见。' : '已取消「我在追」。')
    } catch (storageError) {
      setNotice(storageError.message || '操作失败，请重试。')
    }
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
    })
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
    const season = seasons.find((item) => item.index === latest.season)
    if (!season || !Array.isArray(season.episodes)) {
      return null
    }
    return season.episodes.find((item) => item && item.index === latest.episode) || null
  }, [latest, seasons])

  if (!drama) {
    return (
      <div className="page detail-page">
        <Link className="btn btn-ghost back-link" to="/">← 返回首页</Link>
        <div className="empty-state">
          <p className="empty-title">没有找到这部剧的信息</p>
          <p>搜索结果可能已过期，请回到首页重新搜索。</p>
        </div>
      </div>
    )
  }

  return (
    <div className="page detail-page">
      <Link className="btn btn-ghost back-link" to="/">← 返回首页</Link>

      <section className="detail-hero panel">
        <div className="detail-cover">
          {drama.coverUrl ? (
            <img src={drama.coverUrl} alt="" loading="lazy" decoding="async" />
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
          {notice ? <p className="message message-info inline-notice" role="status">{notice}</p> : null}
        </div>
      </section>

      {error ? (
        <div className="message message-error error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setReloadToken((value) => value + 1)}>
            重试
          </button>
        </div>
      ) : null}

      <section className="panel episodes-panel">
        <h2>分集列表</h2>
        {!rule ? (
          <p className="message message-error">没有找到对应规则，请到「规则」页导入并启用规则。</p>
        ) : null}

        {seasons.length > 0 ? (
          <div className="season-tabs" role="tablist" aria-label="选择季">
            {seasons.map((season) => (
              <button
                type="button"
                role="tab"
                aria-selected={currentSeason && currentSeason.index === season.index}
                className={`season-tab${currentSeason && currentSeason.index === season.index ? ' is-active' : ''}`}
                key={season.index}
                onClick={() => setActiveSeason(season.index)}
              >
                {season.title || `第 ${season.index} 季`}
                <span className="tab-count">{Array.isArray(season.episodes) ? season.episodes.length : 0}</span>
              </button>
            ))}
          </div>
        ) : null}

        {loading ? (
          <div className="episode-list" aria-busy="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div className="episode-skeleton skeleton-shimmer" key={index} />
            ))}
          </div>
        ) : null}

        {!loading && currentSeason ? (
          currentSeason.episodes.length > 0 ? (
            <ul className="episode-list">
              {currentSeason.episodes.map((episode) => {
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
            <div className="empty-state">
              <p className="empty-title">暂无分集</p>
              <p>可能页面结构变了，请到「规则」页检查 detail.episodes 选择器。</p>
            </div>
          )
        ) : null}
      </section>
    </div>
  )
}
