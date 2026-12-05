import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ErrorNotice from '../components/ErrorNotice.jsx'
import RuleInstallDialog from '../components/RuleInstallDialog.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import {
  MARKET_EMPTY_CTA_EDITOR,
  MARKET_EMPTY_CTA_JSON,
  MARKET_EMPTY_CTA_REPO,
  MARKET_EMPTY_DESCRIPTION,
  MARKET_EMPTY_PATHS,
  MARKET_EMPTY_TITLE,
  MAX_RULES,
  RULE_REPOSITORY_DISCLAIMER_TEXT,
} from '../models/schemas.js'
import repoService from '../services/repoService.js'
import ruleService from '../services/ruleService.js'
import { announceStatus } from '../utils/announcer.js'
import {
  buildMarketItems,
  countMarketStates,
  describeMarketEmpty,
  describeMarketSearchHint,
  describeRefreshDisabled,
  filterMarketItems,
  findLocalMatch,
  normalizeSite,
  originText,
  pickMatchingRule,
  safeLinkHref,
  toText,
} from '../utils/ruleMarket.js'
import useStaggerReady from '../utils/useStaggerReady.js'
import { describeTemplateEnableDisabled } from '../utils/controlHints.js'

/** 纯本地读取快照：页面首屏零网络请求，只有用户点刷新才拉取仓库。 */
function readSnapshot() {
  let repos = []
  let localRules = []
  const caches = {}
  try {
    repos = repoService.listRepos()
  } catch (error) {
    console.warn('读取仓库订阅失败，已按空列表处理：', error)
  }
  try {
    localRules = ruleService.list()
  } catch (error) {
    console.warn('读取本地规则失败，已按空列表处理：', error)
  }
  repos.forEach((repo) => {
    const url = toText(repo && repo.url)
    if (!url) {
      return
    }
    try {
      const cached = repoService.getCached(url)
      if (cached) {
        caches[url] = cached
      }
    } catch (error) {
      console.warn('读取仓库本地缓存失败：', error)
    }
  })
  return { repos, localRules, caches }
}

/** 拼图图标：仓库与规则的中性图形，不含任何站点品牌。 */
function PuzzleIcon({ size = 36 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 3.5a1.8 1.8 0 0 1 3.6 0V5h3.1a1 1 0 0 1 1 1v3h1.5a1.8 1.8 0 0 1 0 3.6H16.7v3.1a1 1 0 0 1-1 1h-3.1v1.5a1.8 1.8 0 0 1-3.6 0V16.7H5.9a1 1 0 0 1-1-1v-3.1H3.4a1.8 1.8 0 0 1 0-3.6H4.9V6a1 1 0 0 1 1-1H9V3.5Z" />
    </svg>
  )
}

/** 搜索图标。 */
function SearchIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  )
}

/** 刷新图标。 */
function RefreshIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M20 11a8 8 0 1 0-2.4 5.7" />
      <path d="M20 5v6h-6" />
    </svg>
  )
}

/**
 * 规则仓库（规则市场）：浏览用户自己订阅的仓库内容，一键安装 / 更新规则。
 *
 * 只做展示与交互：不内置仓库、不推荐站点、不主动联网、不改数据模型；
 * 所有写入都走现有 repoService / ruleService，且必须由用户确认。
 */
export default function RuleMarketPage() {
  const navigate = useNavigate()
  const [snapshot, setSnapshot] = useState(readSnapshot)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [dialog, setDialog] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState({ type: 'info', text: '' })
  const [error, setError] = useState(null)
  const [pendingUpdate, setPendingUpdate] = useState(null)
  const searchRef = useRef(null)
  const refreshRef = useRef(false)

  const items = useMemo(
    () => buildMarketItems(snapshot.repos, snapshot.caches, snapshot.localRules),
    [snapshot],
  )
  const counts = useMemo(() => countMarketStates(items), [items])
  const filtered = useMemo(
    () => filterMarketItems(items, filter, debouncedQuery),
    [items, filter, debouncedQuery],
  )
  const staggerReady = useStaggerReady(filtered.length)

  const rulesFull = snapshot.localRules.length >= MAX_RULES
  // 「停用」并不会释放规则名额，旧文案会误导用户；与规则页统一为「删除后再试」。
  const installLimitHint = describeTemplateEnableDisabled(snapshot.localRules.length, MAX_RULES)
  const hasRepos = snapshot.repos.length > 0
  const refreshHint = describeRefreshDisabled(snapshot.repos.length, refreshing)
  const noCacheRepos = snapshot.repos.filter((repo) => !snapshot.caches[toText(repo.url)])
  const searching = toText(query) !== debouncedQuery
  const emptyText = describeMarketEmpty(filter, debouncedQuery)
  const searchHint = describeMarketSearchHint(searching)

  // 300ms 防抖：查询词变化期间保留上一批结果，不清空列表、不显示骨架。
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(toText(query)), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  // 结果数用全局 polite live region 播报，避免同屏多条 aria-live 互相抢读。
  useEffect(() => {
    announceStatus(`规则仓库共 ${filtered.length} 条规则`)
  }, [filtered.length, debouncedQuery, filter])

  /** 跳回规则页并聚焦指定输入框，用 location.state 传递意图，不改现有规则管理逻辑。 */
  function goToRules(focusKey) {
    navigate('/rules', { state: { [focusKey]: true } })
  }

  /** 重新读取本地数据；纯同步，不发请求。 */
  function reload() {
    setSnapshot(readSnapshot())
  }

  /**
   * 安装：只传当前这一条给现有 repoService.importRules，
   * 服务层会做缓存白名单校验、ruleService 校验与 5 条上限；失败由弹层展示中文原因。
   */
  async function installItem(item) {
    await repoService.importRules(item.repoUrl, [item.rawRule])
    reload()
    const text = `已安装规则「${item.name}」，默认停用；请到规则管理确认站点与选择器后再启用。`
    setNotice({ type: 'success', text })
    announceStatus(text)
  }

  /**
   * 更新：重新拉取并校验，然后写回原本地规则。
   * 强制沿用本地的 enabled / source / createdAt，保证启用状态与观看记录不变。
   */
  async function updateItem(item) {
    const parsed = await repoService.fetchManifest(item.repoUrl)
    const expectedSite = normalizeSite(item.siteUrl)
    const candidates = parsed.rules.filter((rule) => normalizeSite(rule.siteUrl) === expectedSite)
    const fresh = candidates.length === 0
      ? null
      : pickMatchingRule({ id: item.id, name: item.name }, candidates)
    if (!fresh) {
      throw new Error(candidates.length === 0
        ? '仓库里已经没有这条规则，可能已被移除，请刷新后重试。'
        : '无法确认仓库里要更新的是哪一条规则，请刷新后重试。')
    }
    const check = ruleService.validate(fresh)
    if (!check.ok) {
      throw new Error(`新版本未通过校验：${check.msg}`)
    }
    // 同源同站可能有多条规则：复用市场的匹配逻辑，按 id / 名称唯一定位，
    // 避免把 A 卡片的新版本写到 B 卡片对应的本地规则上。
    const localMatch = findLocalMatch({
      id: item.id,
      name: item.name,
      version: item.version,
      siteUrl: item.siteUrl,
    }, item.repoUrl, ruleService.list())
    if (!localMatch) {
      throw new Error('无法唯一定位本地规则，请刷新仓库或重新安装后再更新。')
    }
    const local = localMatch.localRule
    ruleService.updateRule(local.id, {
      ...fresh,
      enabled: local.enabled,
      source: local.source,
      createdAt: local.createdAt,
    })
    repoService.saveFetched(parsed)
    reload()
    const text = `已更新规则「${item.name}」到版本 ${fresh.version}，启用状态与观看记录保持不变。`
    setNotice({ type: 'success', text })
    announceStatus(text)
  }

  /** 刷新：只有用户点击时才发请求；失败保留本地缓存与旧列表，不自动重试。 */
  async function handleRefresh() {
    if (refreshRef.current || snapshot.repos.length === 0) {
      return
    }
    refreshRef.current = true
    setRefreshing(true)
    setError(null)
    setNotice({ type: 'info', text: '' })
    const changed = []
    const failures = []
    try {
      for (const repo of snapshot.repos) {
        const url = toText(repo.url)
        try {
          const parsed = await repoService.fetchManifest(url)
          const result = repoService.checkUpdate(parsed)
          if (result.changed) {
            changed.push({ repo, parsed, reasons: result.reasons })
          }
        } catch (caught) {
          failures.push({ repo, message: caught && caught.message ? caught.message : '请稍后重试。' })
        }
      }

      if (failures.length > 0) {
        const first = failures[0]
        setError({
          message: `无法读取仓库「${first.repo.name || first.repo.url}」：${first.message}`,
          retry: handleRefresh,
        })
        if (snapshot.caches[toText(first.repo.url)]) {
          setNotice({ type: 'warning', text: '展示的是上次同步的内容。' })
        }
        // 失败不覆盖任何本地缓存；成功的仓库也只放到待确认区，等用户确认再写。
        return
      }

      if (changed.length > 0) {
        setPendingUpdate({ entries: changed })
        setNotice({
          type: 'warning',
          text: `发现 ${changed.length} 个仓库内容有变化，请确认后再更新本地内容。`,
        })
      } else {
        setNotice({ type: 'success', text: '仓库内容已是最新，无需更新。' })
      }
    } finally {
      refreshRef.current = false
      setRefreshing(false)
    }
  }

  /** 用户确认后才写回本地预览；取消不产生任何写入。 */
  function confirmPendingUpdate() {
    const entries = pendingUpdate && Array.isArray(pendingUpdate.entries) ? pendingUpdate.entries : []
    try {
      entries.forEach((entry) => repoService.saveFetched(entry.parsed))
      setPendingUpdate(null)
      reload()
      const text = `已更新 ${entries.length} 个仓库的本地内容；已安装的规则保持不变，可按需逐条更新。`
      setNotice({ type: 'success', text })
      announceStatus(text)
    } catch (caught) {
      const text = caught && caught.message ? caught.message : '更新失败，请重试。'
      setError({ message: text, retry: confirmPendingUpdate })
    }
  }

  /** 取消刷新发现的变化：丢弃待确认内容，本地缓存原样保留。 */
  function cancelPendingUpdate() {
    setPendingUpdate(null)
    setNotice({ type: 'info', text: '已取消本次仓库更新，原有内容保持不变。' })
  }

  /** 清空搜索词与筛选，恢复完整列表。 */
  function clearFilters() {
    setQuery('')
    setDebouncedQuery('')
    setFilter('all')
    if (searchRef.current) {
      searchRef.current.focus({ preventScroll: true })
    }
  }

  /** 渲染右侧五态动作槽。 */
  function renderAction(item, index) {
    if (item.state === 'invalid') {
      return (
        <button
          type="button"
          className="market-action-btn is-invalid"
          disabled
          aria-describedby={`market-reason-${index}`}
        >
          校验失败
        </button>
      )
    }
    if (item.state === 'installed') {
      return <span className="market-action-installed">✓ 已安装</span>
    }
    if (item.state === 'updatable') {
      return (
        <button
          type="button"
          className="market-action-btn is-update"
          onClick={() => setDialog({ mode: 'update', item })}
        >
          更新
        </button>
      )
    }
    const disabled = rulesFull
    return (
      <button
        type="button"
        className="market-action-btn is-install"
        disabled={disabled}
        aria-describedby={disabled && installLimitHint ? 'market-rule-limit' : undefined}
        title={installLimitHint || undefined}
        onClick={() => setDialog({ mode: 'install', item })}
      >
        安装
      </button>
    )
  }

  return (
    <div className="page market-page">
      <header className="market-header">
        <div className="market-header-left">
          <Link className="market-back" to="/rules" aria-label="返回规则管理">
            <span aria-hidden="true">←</span> 返回
          </Link>
          <h1 className="market-title">规则仓库</h1>
        </div>
        <button type="button" className="market-manage" onClick={() => goToRules('focusRepoUrl')}>
          订阅管理
        </button>
      </header>

      <section className="market-hero" aria-labelledby="market-hero-title">
        <div className="market-hero-text">
          <h2 id="market-hero-title">发现更多来源</h2>
          <p>浏览你订阅的仓库规则，为剧集搜索增加更多选择。</p>
        </div>
        <span className="market-hero-icon" aria-hidden="true">
          <PuzzleIcon size={32} />
        </span>
      </section>

      <div className="disclaimer-banner market-notice" role="note">
        {RULE_REPOSITORY_DISCLAIMER_TEXT}
      </div>

      <div className="market-search" role="search" aria-busy={searching}>
        <span className="market-search-icon" aria-hidden="true"><SearchIcon /></span>
        <input
          ref={searchRef}
          id="market-search-input"
          className={`market-search-input${searching ? ' is-searching' : ''}`}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索规则名称、站点、作者或描述"
          aria-label="搜索规则名称、站点、作者或描述"
          aria-describedby="market-search-hint"
          autoComplete="off"
          spellCheck={false}
        />
        {query ? (
          <button
            type="button"
            className="market-search-clear"
            aria-label="清除搜索"
            onClick={() => {
              setQuery('')
              announceStatus('已清空规则搜索词。')
              if (searchRef.current) {
                searchRef.current.focus({ preventScroll: true })
              }
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        ) : null}
      </div>
      <p id="market-search-hint" className="sr-only">{searchHint}</p>

      <div className="market-toolbar">
        <div className="market-filters" role="group" aria-label="规则筛选">
          <button
            type="button"
            className={`market-chip${filter === 'all' ? ' is-active' : ''}`}
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            全部 {counts.total}
          </button>
          <button
            type="button"
            className={`market-chip${filter === 'installed' ? ' is-active' : ''}`}
            aria-pressed={filter === 'installed'}
            onClick={() => setFilter('installed')}
          >
            已安装 {counts.installed}
          </button>
          <button
            type="button"
            className={`market-chip${filter === 'updatable' ? ' is-active' : ''}`}
            aria-pressed={filter === 'updatable'}
            onClick={() => setFilter('updatable')}
          >
            可更新 {counts.updatable}
          </button>
        </div>
        <div className="market-toolbar-right">
          <span className="market-sort" title="按本地记录的最近同步顺序排列；规则文件不含站点更新时间">
            最近更新
          </span>
          <button
            type="button"
            className="market-refresh"
            aria-label="刷新仓库列表"
            aria-describedby={refreshHint ? 'market-refresh-hint' : undefined}
            title={refreshHint || '刷新仓库列表'}
            onClick={handleRefresh}
            disabled={Boolean(refreshHint)}
          >
            <RefreshIcon />
          </button>
        </div>
      </div>

      {installLimitHint ? <p id="market-rule-limit" className="sr-only">{installLimitHint}</p> : null}
      <p id="market-refresh-hint" className="sr-only">{refreshHint}</p>

      {notice.text && notice.type !== 'error' ? (
        <StatusMessage
          variant={notice.type}
          description={notice.text}
          autoDismiss={notice.type === 'success'}
        />
      ) : null}

      {error ? (
        <ErrorNotice
          message={error.message}
          retryLabel="重试"
          onRetry={error.retry}
        />
      ) : null}

      {pendingUpdate ? (
        <div className="market-update-banner" role="group" aria-label="发现仓库更新">
          <p>
            发现仓库内容变化：
            {pendingUpdate.entries.map((entry) => (
              <span key={toText(entry.repo.url)}>
                「{entry.repo.name}」（{entry.reasons.join('；')}）
              </span>
            ))}
            。确认后只更新本地预览，已安装的规则不会被覆盖。
          </p>
          <div className="market-update-actions">
            <button type="button" className="btn btn-small btn-primary" onClick={confirmPendingUpdate}>
              确认更新
            </button>
            <button type="button" className="btn btn-small" onClick={cancelPendingUpdate}>
              暂不更新
            </button>
          </div>
        </div>
      ) : null}

      {noCacheRepos.length > 0 ? (
        <StatusMessage
          variant="warning"
          compact
          title="有仓库尚未同步"
          description={`「${noCacheRepos.map((repo) => repo.name).join('、')}」还没有本地内容，点右上角刷新按钮拉取。`}
        />
      ) : null}

      {refreshing ? (
        <div className="market-skeleton" aria-busy="true" aria-label="正在刷新仓库列表">
          {[0, 1].map((row) => (
            <div className="market-skeleton-row skeleton-shimmer" key={row}>
              <span className="market-skeleton-icon" />
              <span className="market-skeleton-lines">
                <i />
                <i />
                <i />
              </span>
              <span className="market-skeleton-action" />
            </div>
          ))}
        </div>
      ) : null}

      {!hasRepos ? (
        <StatusMessage
          variant="empty"
          autoFocus
          title={MARKET_EMPTY_TITLE}
          description={MARKET_EMPTY_DESCRIPTION}
          primary={{ label: MARKET_EMPTY_CTA_REPO, onClick: () => goToRules('focusRepoUrl') }}
          secondary={{ label: MARKET_EMPTY_CTA_JSON, onClick: () => goToRules('focusRuleJson') }}
        >
          <ul className="market-empty-paths">
            {MARKET_EMPTY_PATHS.map((path) => (
              <li key={path.label}>
                <strong>{path.label}</strong>
                <span>{path.text}</span>
              </li>
            ))}
          </ul>
          <div className="status-actions">
            <Link className="btn btn-small btn-ghost" to="/rules/editor">
              {MARKET_EMPTY_CTA_EDITOR}
            </Link>
          </div>
        </StatusMessage>
      ) : filtered.length === 0 ? (
        <StatusMessage
          variant="empty"
          autoFocus
          title={emptyText.title}
          description={emptyText.description}
          primary={{ label: '清空筛选', onClick: clearFilters }}
        />
      ) : (
        <ul
          className={`market-list${staggerReady ? ' stagger-list' : ''}`}
          aria-busy={refreshing}
          aria-label="仓库规则列表"
        >
          {filtered.map((item, index) => (
            <li className="market-card" key={item.key}>
              <span className="market-card-icon" aria-hidden="true"><PuzzleIcon size={36} /></span>
              <div className="market-card-body">
                <div className="market-card-title-row">
                  <strong className="market-card-name" title={item.name}>{item.name}</strong>
                  <span className="market-card-version">{item.version}</span>
                  {item.state === 'updatable' ? <span className="market-card-flag">可更新</span> : null}
                </div>
                <div className="market-card-sub">
                  <span className="market-card-host" title={item.siteUrl || undefined}>{item.siteHost}</span>
                  <span aria-hidden="true">·</span>
                  {safeLinkHref(item.repoUrl) ? (
                    <a
                      className="market-card-source"
                      href={safeLinkHref(item.repoUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={item.repoUrl}
                    >
                      {item.source}
                    </a>
                  ) : (
                    <span className="market-card-source" title={item.repoUrl}>
                      {item.source}
                    </span>
                  )}
                  {item.author ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="market-card-author">{item.author}</span>
                    </>
                  ) : null}
                </div>
                <div
                  className="market-card-foot"
                  id={`market-reason-${index}`}
                  title={item.state === 'invalid' ? item.reason : originText(item)}
                >
                  {item.state === 'invalid'
                    ? <span className="market-card-reason">{item.reason}</span>
                    : <span>{item.description || originText(item)}</span>}
                </div>
              </div>
              <div className="market-card-action">
                {renderAction(item, index)}
              </div>
            </li>
          ))}
        </ul>
      )}

      {dialog ? (
        <RuleInstallDialog
          mode={dialog.mode}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onConfirm={() => (dialog.mode === 'update'
            ? updateItem(dialog.item)
            : installItem(dialog.item))}
        />
      ) : null}
    </div>
  )
}
