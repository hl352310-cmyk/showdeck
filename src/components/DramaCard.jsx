import React, { memo, useState } from 'react'

/** 剧集卡片：封面 + 标题 + 年份/地区/版本消歧信息。用 memo 减少列表重渲染。 */
function DramaCard({ drama, onClick }) {
  const [coverFailed, setCoverFailed] = useState(false)
  const meta = [
    drama.year ? `${drama.year} 年` : '',
    drama.region || '',
    drama.version || '',
  ].filter(Boolean)

  function handleClick() {
    if (typeof onClick === 'function') {
      onClick(drama)
    }
  }

  return (
    <button type="button" className="drama-card" onClick={handleClick} aria-label={`查看《${drama.title}》详情`}>
      <div className="drama-card-cover">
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
            <span>{drama.title.slice(0, 1)}</span>
          </div>
        )}
        {drama.updateStatus ? <span className="drama-card-badge">{drama.updateStatus}</span> : null}
      </div>
      <div className="drama-card-body">
        <span className="drama-card-title" title={drama.title}>{drama.title}</span>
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
