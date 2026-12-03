import React, { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import contentService from '../services/contentService.js'
import ruleService from '../services/ruleService.js'
import storage from '../services/storage.js'
import { STORAGE_KEYS } from '../models/schemas.js'

/** 剧集详情：季 Tab + 平面分集列表 +「我在追」（存 localStorage）。 */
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

  const [drama, setDrama] = useState(initialDrama)
  const [rule, setRule] = useState(initialRule)
  const [activeSeason, setActiveSeason] = useState(1)
  const [loading, setLoading] = useState(Boolean(initialDrama && initialRule))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [following, setFollowing] = useState(() => {
    try {
      const ids = storage.get(STORAGE_KEYS.FOLLOWING, [])
      return Array.isArray(ids) && ids.includes(id)
    } catch (storageError) {
      return false
    }
  })

  const dramaId = initialDrama ? initialDrama.id : id
  const ruleId = rule ? rule.id : ''
  const seasons = drama && Array.isArray(drama.seasons) ? drama.seasons : []
  const currentSeason = seasons.find((season) => season.index === activeSeason) || seasons[0] || null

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

  /** 追剧标记只写 localStorage；失败时给中文提示，不影响其它功能。 */
  function handleToggleFollowing() {
    try {
      const current = storage.get(STORAGE_KEYS.FOLLOWING, [])
      const ids = Array.isArray(current) ? current : []
      const next = following
        ? ids.filter((item) => item !== dramaId)
        : Array.from(new Set([...ids, dramaId]))
      if (!storage.set(STORAGE_KEYS.FOLLOWING, next)) {
        throw new Error('本地存储写入失败，请检查浏览器设置。')
      }
      setFollowing(!following)
      setNotice(following ? '已取消「我在追」。' : '已加入「我在追」。')
    } catch (storageError) {
      setNotice(storageError.message || '操作失败，请重试。')
    }
  }

  /** 进入播放页；切集上下文提前保存，保证播放器刷新可用。 */
  function handlePlayEpisode(episode) {
    if (!episode || !episode.detailUrl) {
      setNotice('这一集没有可用的播放地址，请检查规则里的分集链接选择器。')
      return
    }
    const context = { dramaId, ruleId, drama, seasons, episode }
    contentService.savePlaybackContext(context)
    navigate(`/play/${encodeURIComponent(dramaId)}/${currentSeason ? currentSeason.index : 1}/${episode.index}`, {
      state: context,
    })
  }

  const meta = useMemo(() => {
    if (!drama) {
      return []
    }
    return [drama.year ? `${drama.year} 年` : '', drama.region || '', drama.version || ''].filter(Boolean)
  }, [drama])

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
            >
              {following ? '✓ 我在追' : '+ 我在追'}
            </button>
          </div>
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

        {seasons.length > 1 ? (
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
              {currentSeason.episodes.map((episode) => (
                <li className="episode-item" key={`${currentSeason.index}-${episode.index}`}>
                  <span className="episode-index">{String(episode.index).padStart(2, '0')}</span>
                  <span className="episode-title" title={episode.title}>{episode.title}</span>
                  <button
                    type="button"
                    className="btn btn-small btn-primary episode-play"
                    onClick={() => handlePlayEpisode(episode)}
                  >
                    播放
                  </button>
                </li>
              ))}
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
