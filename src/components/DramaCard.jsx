import React, { memo, useEffect, useState } from 'react'
import { dedupeMeta, formatEpisodeLabel, formatPercent } from '../utils/format.js'
import { buildDramaCardLabel } from '../utils/accessibility.js'

/**
 * 剧集卡片：封面 + 标题 + 年份/地区/版本消歧信息。
 * 传入 progress 时额外显示「已看」角标与进度百分比；不传则与 T2 表现一致。
 * 用 memo 减少列表重渲染。
 */
function DramaCard({ drama, onClick, progress = null }) {
  const [coverFailed, setCoverFailed] = useState(false)
  // 切换剧集后重置封面失败态，避免上一张封面的占位残留到新剧集。
  useEffect(() => {
    setCoverFailed(false)
  }, [drama.id, drama.coverUrl])

  const meta = dedupeMeta([
    drama.year ? `${drama.year} 年` : '',
    drama.region || '',
    drama.version || '',
  ])

  const hasProgress = progress !== null && typeof progress === 'object'
  const percent = hasProgress ? formatPercent(progress.percent) : 0
  const watched = Boolean(hasProgress && (progress.completed || percent >= 95))
  const showProgressBar = Boolean(hasProgress && !watched && percent > 0)

  function handleClick() {
    if (typeof onClick === 'function') {
      onClick(drama)
    }
  }

  return (
    <button type="button" className="drama-card" onClick={handleClick} aria-label={buildDramaCardLabel(drama, progress)}>
      <div className={`drama-card-cover${showProgressBar ? ' has-progress' : ''}`}>
        {drama.coverUrl && !coverFailed ? (
          <img
            className="drama-card-image"
            src={drama.coverUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setCoverFailed(true)}
          />
        ) : (
          <div className="drama-card-placeholder" aria-hidden="true">
            <span>{String(drama.title || '剧').slice(0, 1)}</span>
          </div>
        )}
        {watched ? <span className="drama-card-watched">✓ 已看</span> : null}
        {drama.updateStatus ? <span className="drama-card-badge">{drama.updateStatus}</span> : null}
        {Array.isArray(drama.sources) && drama.sources.length > 1 ? (
          <span className="drama-card-sources">{drama.sources.length} 个来源</span>
        ) : null}
        {/* 读屏名称由外层按钮统一播报；普通 div 上的 aria-label 不会被可靠朗读。 */}
        {showProgressBar ? (
          <div className="drama-card-progress" aria-hidden="true">
            <span className="drama-card-progress-bar"><i style={{ width: `${percent}%` }} /></span>
            <span className="drama-card-progress-text">{percent}%</span>
          </div>
        ) : null}
      </div>
      <div className="drama-card-body">
        <span className="drama-card-title" title={drama.title}>{drama.title}</span>
        {hasProgress ? (
          <span className={`drama-card-episode${watched ? ' is-watched' : ''}`}>
            {formatEpisodeLabel(progress.season, progress.episode)} · {watched ? '已看完' : `${percent}%`}
          </span>
        ) : null}
        {meta.length > 0 ? (
          <span className="drama-card-meta">
            {meta.map((item) => (
              <span className="meta-chip" key={item}>{item}</span>
            ))}
          </span>
        ) : (
          <span className="drama-card-source">{drama.sourceName || '来源未标注'}</span>
        )}
      </div>
    </button>
  )
}

export default memo(DramaCard)
