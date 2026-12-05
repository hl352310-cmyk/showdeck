import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ConfirmButton from '../components/ConfirmButton.jsx'
import ErrorNotice from '../components/ErrorNotice.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import { announceStatus } from '../utils/announcer.js'
import { describeCalendarImportDisabled, describeNoticeDisabled } from '../utils/controlHints.js'
import useStaggerReady from '../utils/useStaggerReady.js'
import calendarService, { WEEKDAY_FULL_LABELS, WEEKDAY_LABELS } from '../services/calendarService.js'
import notificationService from '../services/notificationService.js'
import progressService from '../services/progressService.js'
import settingsService from '../services/settingsService.js'
import metadataService from '../services/metadataService.js'

/** 添加 / 编辑表单的初始值。 */
const EMPTY_FORM = {
  id: '',
  dramaId: '',
  title: '',
  weekday: '1',
  time: '',
  note: '',
}

/**
 * 更新日历页：未来 7 天的追剧更新，按天分组展示。
 * 日程与提醒数据全部在本机浏览器；通知权限只在用户主动点击后申请。
 */
export default function CalendarPage() {
  const [entries, setEntries] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [message, setMessage] = useState({ type: 'info', text: '' })
  const [permission, setPermission] = useState(() => notificationService.getPermission())
  const [noticeMessage, setNoticeMessage] = useState({ type: 'info', text: '' })
  const [requesting, setRequesting] = useState(false)
  const [following, setFollowing] = useState(() => progressService.listFollowing())
  // 可选联网：未配 Token 时导入按钮不渲染，现有日程 CRUD 完全不变。
  const [hasMetaToken, setHasMetaToken] = useState(() => settingsService.hasMetadataToken())
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState(null)
  // 页面可能从早上一直开到深夜：跨过零点后重算「今天 / 明天」与未来 7 天。
  const [todayKey, setTodayKey] = useState(() => new Date().toDateString())
  const formRef = useRef(null)
  const titleInputRef = useRef(null)
  const editTriggerRef = useRef(null)

  /** 从本地重新读取日程、追剧列表与通知权限，不触发任何网络请求。 */
  const refresh = useCallback(() => {
    try {
      setEntries(calendarService.list())
    } catch (error) {
      setMessage({ type: 'error', text: `读取日程失败：${error.message || '请刷新页面重试。'}` })
    }
    setFollowing(progressService.listFollowing())
    setPermission(notificationService.getPermission())
    setHasMetaToken(settingsService.hasMetadataToken())
  }, [])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [refresh])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const key = new Date().toDateString()
      setTodayKey((previous) => (previous === key ? previous : key))
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const upcoming = useMemo(() => calendarService.getUpcoming(7), [entries, todayKey])
  const groupStagger = useStaggerReady(upcoming.length)

  /** 按本地日期分组，空日期不显示，保持界面紧凑。 */
  const groups = useMemo(() => {
    const grouped = new Map()
    for (const item of upcoming) {
      if (!grouped.has(item.dateKey)) {
        grouped.set(item.dateKey, {
          key: item.dateKey,
          dayLabel: item.dayLabel,
          dateLabel: item.dateLabel,
          items: [],
        })
      }
      grouped.get(item.dateKey).items.push(item)
    }
    return Array.from(grouped.values())
  }, [upcoming])

  /** 表单字段变更时清掉上一次的校验错误。 */
  function updateField(field, value) {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFormError('')
  }

  /** 从「我在追」里快速带入剧名和剧集 ID。 */
  function handleFollowingSelect(event) {
    const dramaId = event.target.value
    if (!dramaId) {
      return
    }
    const item = following.find((entry) => entry.dramaId === dramaId)
    if (item) {
      setForm((previous) => ({
        ...previous,
        dramaId: item.dramaId,
        title: previous.title || item.title || '',
      }))
      setFormError('')
    }
  }

  /** 保存 / 取消后把焦点还给该条目的「编辑」按钮。 */
  function restoreEditFocus() {
    const trigger = editTriggerRef.current
    if (trigger && typeof trigger.focus === 'function' && document.contains(trigger)) {
      trigger.focus({ preventScroll: true })
    }
    editTriggerRef.current = null
  }

  /** 新增或保存一条日程；失败只显示中文提示，不写本地。 */
  function handleSubmit(event) {
    event.preventDefault()
    const payload = {
      dramaId: form.dramaId,
      title: form.title,
      weekday: Number(form.weekday),
      time: form.time,
      note: form.note,
    }
    let successText = ''
    try {
      if (form.id) {
        calendarService.update(form.id, payload)
        successText = `已更新《${payload.title}》的更新日程。`
      } else {
        calendarService.add(payload)
        successText = `已添加《${payload.title}》的更新日程。`
      }
      setMessage({ type: 'success', text: successText })
      setForm(EMPTY_FORM)
      setFormError('')
      refresh()
      announceStatus(successText)
      restoreEditFocus()
    } catch (error) {
      const text = error.message || '保存失败，请检查填写内容。'
      setFormError(text)
      setMessage({ type: 'error', text })
    }
  }

  /**
   * 进入编辑：先 focus({preventScroll:true}) 再滚动一次；
   * reduced-motion 下用 auto，避免二次滚动造成双段跳动。
   */
  function handleEdit(entry, event) {
    if (event && event.currentTarget) {
      editTriggerRef.current = event.currentTarget
    }
    setForm({
      id: entry.id,
      dramaId: entry.dramaId || '',
      title: entry.title,
      weekday: String(entry.weekday),
      time: entry.time || '',
      note: entry.note || '',
    })
    setFormError('')
    setMessage({ type: 'info', text: `正在编辑《${entry.title}》，修改后点「保存日程」。` })
    focusCalendarForm()
  }

  /** 把焦点与视口一起交给表单输入框；移动端空态按钮也能直接定位到表单。 */
  function focusCalendarForm() {
    const input = titleInputRef.current
    if (!input || typeof input.focus !== 'function') {
      return
    }
    input.focus({ preventScroll: true })
    if (typeof input.scrollIntoView !== 'function') {
      return
    }
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    input.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
  }

  /** 取消编辑，不写本地。 */
  function handleCancelEdit() {
    setForm(EMPTY_FORM)
    setFormError('')
    restoreEditFocus()
  }

  /** 删除：两步确认由 ConfirmButton 承担；这里只执行真正删除。 */
  function handleRemove(entry) {
    try {
      calendarService.remove(entry.id)
      if (form.id === entry.id) {
        setForm(EMPTY_FORM)
        setFormError('')
      }
      refresh()
      const text = `已删除《${entry.title}》的更新日程。`
      setMessage({ type: 'success', text })
      announceStatus(text)
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '删除失败，请重试。' })
    }
  }

  /**
   * 用户主动开启本地提醒：先展示中文说明，点击后才向浏览器申请权限。
   * 用户拒绝时保持静默，日程功能完全不受影响。
   */
  async function handleEnableNotice() {
    if (requesting) {
      return
    }
    setRequesting(true)
    try {
      const status = await notificationService.requestPermission()
      setPermission(status)
      setNoticeMessage({
        type: 'success',
        text: '已开启本地提醒。应用打开时若今天有更新，会显示一条浏览器通知；不联网、不后台运行。',
      })
      notificationService.notifyOnAppOpen()
    } catch (error) {
      setPermission(notificationService.getPermission())
      setNoticeMessage({ type: 'error', text: error.message || '通知授权失败，日程功能不受影响。' })
    } finally {
      setRequesting(false)
    }
  }

  /**
   * 可选联网：把「我在追」的剧在 TMDB 上的下一集播出日转成周更日程。
   * TMDB 只给日期不给时刻，时间留空即现有「时间待定」；重复导入由服务层去重。
   */
  async function handleImportAiring() {
    if (importing) {
      return
    }
    setImporting(true)
    setImportResult(null)
    try {
      const result = await metadataService.importAiringDates(progressService.listFollowing())
      const details = result.warnings.length > 0 ? `：${result.warnings.slice(0, 3).join('；')}` : ''
      const text = `已导入 ${result.added} 条，跳过 ${result.skipped} 条${details}。`
      setImportResult({ variant: result.added > 0 ? 'success' : 'warning', text })
      refresh()
      announceStatus(text)
    } catch (error) {
      setImportResult({ variant: 'warning', text: error.message || '导入失败，请稍后重试。' })
    } finally {
      setImporting(false)
    }
  }

  const importHint = describeCalendarImportDisabled(importing, following.length)
  const noticeHint = describeNoticeDisabled(requesting, permission)

  // denied 是终态而非错误：静态指引，按钮保持禁用，不出现「请重试」。
  const permissionText = permission === 'denied'
    ? '已拒绝：请在浏览器站点设置中允许通知；日程功能不受影响。'
    : notificationService.describePermission(permission)

  // 同屏只展示一条阻断错误，由唯一 assertive live region 播报。
  const blockingError =
    message.type === 'error' ? message.text
      : noticeMessage.type === 'error' ? noticeMessage.text
        : formError || ''

  useEffect(() => {
    if (noticeMessage.type === 'success') {
      announceStatus(noticeMessage.text)
    }
  }, [noticeMessage.type, noticeMessage.text])

  return (
    <div className="page calendar-page">
      <header className="page-header">
        <h1>更新日程</h1>
        <p className="page-subtitle">手动记录追剧的周更时间，未来 7 天的更新一眼看完。</p>
      </header>

      <div className="disclaimer-banner" role="note">
        日程与提醒只保存在这台设备的浏览器里，不上传、不联网，也不收集任何数据。
      </div>

      {hasMetaToken ? (
        <section className="panel calendar-import-panel" aria-labelledby="calendar-import-title">
          <div className="meta-brand-row">
            <img src="/tmdb-logo.svg" alt="TMDB" className="tmdb-logo tmdb-logo-small" />
            <h2 id="calendar-import-title">从 TMDB 导入播出日期</h2>
          </div>
          <p className="setting-desc">
            按你配置的 Token 读取「我在追」剧集的下一集播出日，生成周更日程（时间为待定）；已导入过的剧会自动跳过。
          </p>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-small btn-secondary"
              onClick={handleImportAiring}
              disabled={Boolean(importHint)}
              aria-describedby={importHint ? 'calendar-import-hint' : undefined}
              title={importHint || undefined}
            >
              {importing ? '正在导入…' : '从 TMDB 导入播出日期'}
            </button>
            <span className="notice-hint">
              {following.length > 0 ? `当前在追 ${following.length} 部剧` : '还没有在追的剧'}
            </span>
          </div>
          <span id="calendar-import-hint" className="sr-only">{importHint}</span>
          {importResult ? (
            <StatusMessage variant={importResult.variant} description={importResult.text} autoDismiss={false} />
          ) : null}
        </section>
      ) : null}

      {blockingError ? <ErrorNotice message={blockingError} autoFocus /> : null}

      <section className="panel notice-panel" aria-labelledby="notice-title">
        <div className="notice-head">
          <div>
            <h2 id="notice-title">本地更新提醒</h2>
            <p className="setting-desc">
              开启后，只有在应用打开且浏览器已授权时，才会用系统通知提示今天的更新。
              我们不会在后台运行，也不会联网推送；不开启也能正常使用日程。
            </p>
          </div>
          {permission === 'granted' ? (
            <span className="notice-status is-on">已开启</span>
          ) : (
            <span className="notice-status is-off">未开启</span>
          )}
        </div>
        <p className={`notice-state ${permission === 'granted' ? 'is-on' : 'is-off'}`}>{permissionText}</p>
        {permission === 'granted' ? null : (
          <div className="notice-actions">
            <button
              type="button"
              className="btn btn-small btn-secondary"
              onClick={handleEnableNotice}
              disabled={Boolean(noticeHint)}
              aria-describedby={noticeHint ? 'calendar-notice-hint' : undefined}
              title={noticeHint || undefined}
            >
              {requesting ? '正在等待授权…' : '开启本地提醒'}
            </button>
            <span className="notice-hint">点击后浏览器会弹出授权提示，由你决定是否允许。</span>
            <span id="calendar-notice-hint" className="sr-only">{noticeHint}</span>
          </div>
        )}
        {noticeMessage.text && noticeMessage.type !== 'error' ? (
          <StatusMessage
            variant={noticeMessage.type}
            description={noticeMessage.text}
            autoDismiss={noticeMessage.type !== 'warning'}
          />
        ) : null}
      </section>

      <section
        className="panel scroll-anchor"
        ref={formRef}
        aria-labelledby="calendar-form-title"
      >
        <h2 id="calendar-form-title">{form.id ? '编辑日程' : '添加更新日程'}</h2>
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label className="field-label" htmlFor="calendar-title">剧名</label>
              <input
                id="calendar-title"
                ref={titleInputRef}
                className="text-input"
                type="text"
                value={form.title}
                onChange={(event) => updateField('title', event.target.value)}
                placeholder="例如：某某剧 第二季"
                maxLength={80}
                autoComplete="off"
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="calendar-following">从「我在追」快速选择</label>
              <select
                id="calendar-following"
                className="select-input"
                value=""
                onChange={handleFollowingSelect}
              >
                <option value="">手动填写剧名</option>
                {following.map((item) => (
                  <option key={item.dramaId} value={item.dramaId}>
                    {item.title || '未命名剧集'}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="calendar-weekday">每周几更新</label>
              <select
                id="calendar-weekday"
                className="select-input"
                value={form.weekday}
                onChange={(event) => updateField('weekday', event.target.value)}
              >
                {WEEKDAY_FULL_LABELS.map((label, index) =>
                  index === 0 ? null : (
                    <option key={label} value={index}>
                      {label}（{WEEKDAY_LABELS[index]}）
                    </option>
                  ),
                )}
              </select>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="calendar-time">更新时间（可留空）</label>
              <input
                id="calendar-time"
                className="text-input time-input"
                type="time"
                value={form.time}
                onChange={(event) => updateField('time', event.target.value)}
              />
            </div>
            <div className="form-field form-field-wide">
              <label className="field-label" htmlFor="calendar-note">备注（可留空）</label>
              <input
                id="calendar-note"
                className="text-input"
                type="text"
                value={form.note}
                onChange={(event) => updateField('note', event.target.value)}
                placeholder="例如：每周更新一集"
                maxLength={200}
                autoComplete="off"
              />
            </div>
          </div>
          <div className="button-row">
            <button type="submit" className="btn btn-primary">
              {form.id ? '保存日程' : '添加日程'}
            </button>
            {form.id ? (
              <button type="button" className="btn" onClick={handleCancelEdit}>
                取消编辑
              </button>
            ) : null}
          </div>
        </form>
      </section>

      {message.text && message.type !== 'error' ? (
        <StatusMessage variant={message.type} description={message.text} autoDismiss={message.type !== 'warning'} />
      ) : null}

      <section className="panel calendar-list-panel" aria-labelledby="calendar-list-title">
        <div className="home-section-header">
          <h2 id="calendar-list-title">未来 7 天更新</h2>
          <span className="section-hint">共 {entries.length} 条日程</span>
        </div>

        {entries.length === 0 ? (
          <StatusMessage
            variant="empty"
            title="还没有更新日程"
            description="在上方填一次剧名和星期，就能把周更时间记在这里；日程只保存在本机。"
            primary={{ label: '添加日程', onClick: focusCalendarForm }}
          />
        ) : groups.length === 0 ? (
          <StatusMessage
            variant="empty"
            title="未来 7 天没有更新"
            description="你的日程都在，下周同一时间会再出现在这里。"
            primary={{ label: '添加日程', onClick: focusCalendarForm }}
          />
        ) : (
          <div className={`calendar-days${groupStagger ? ' stagger-group' : ''}`}>
            {groups.map((group) => (
              <article className="calendar-day" key={group.key}>
                <header className="calendar-day-head">
                  <span className={`calendar-day-label${group.dayLabel === '今天' ? ' is-today' : ''}`}>
                    {group.dayLabel}
                  </span>
                  <span className="calendar-day-date">{group.dateLabel}</span>
                  <span className="calendar-day-count">{group.items.length} 条</span>
                </header>
                <ul className="calendar-entry-list">
                  {group.items.map((item) => (
                    <li
                      className={`calendar-entry${form.id === item.id ? ' is-editing' : ''}`}
                      aria-current={form.id === item.id ? 'true' : undefined}
                      key={item.id}
                    >
                      <span className={`calendar-entry-time${item.allDay ? ' is-allday' : ''}`}>
                        {item.timeLabel}
                      </span>
                      <div className="calendar-entry-main">
                        <strong className="calendar-entry-title">
                          {item.title}
                          {form.id === item.id ? <span className="editing-badge">编辑中</span> : null}
                        </strong>
                        <span className="calendar-entry-meta">
                          {WEEKDAY_LABELS[item.weekday]}
                          {item.note ? ` · ${item.note}` : ''}
                        </span>
                      </div>
                      <div className="calendar-entry-actions">
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={(event) => handleEdit(item, event)}
                          aria-label={`编辑《${item.title}》的更新日程`}
                        >
                          编辑
                        </button>
                        <ConfirmButton
                          message={`确认删除《${item.title}》的这条更新日程？`}
                          ariaLabel={`删除《${item.title}》的更新日程`}
                          onConfirm={() => handleRemove(item)}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
