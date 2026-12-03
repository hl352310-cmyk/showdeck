import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import DramaCard from '../components/DramaCard.jsx'
import contentService from '../services/contentService.js'
import ruleService from '../services/ruleService.js'

/** 首页：300ms 防抖搜索 + 结果卡片 + 加载 / 空 / 错误 / 降级提示。 */
export default function HomePage() {
  const navigate = useNavigate()
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [warnings, setWarnings] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hasSearched, setHasSearched] = useState(false)

  const requestSeq = useRef(0)
  const lastQuery = useRef('')

  /** 输入停止 300ms 后才更新查询词，避免每敲一个字就请求一次。 */
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(input.trim())
    }, 300)
    return () => clearTimeout(timer)
  }, [input])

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

  function handleRetry() {
    const text = input.trim()
    if (text) {
      runSearch(text, true)
    }
  }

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

      {error ? (
        <div className="message message-error error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-small btn-ghost" onClick={handleRetry}>重试</button>
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <div className="warning-list" role="status">
          {warnings.map((warning) => (
            <p className="warning-item" key={warning}>{warning}</p>
          ))}
        </div>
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

      {!hasSearched ? (
        <div className="empty-state home-guide">
          <p className="empty-title">从一条规则开始</p>
          <p>先到「规则」页载入示例规则，再改成你自己的站点；回到这里输入剧名即可搜索。</p>
          <p className="guide-note">本应用不内置任何站点或片源。</p>
        </div>
      ) : null}
    </div>
  )
}
