import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import calendarService, { WEEKDAY_FULL_LABELS, WEEKDAY_LABELS } from '../services/calendarService.js'
import notificationService from '../services/notificationService.js'
import progressService from '../services/progressService.js'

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
  const formRef = useRef(null)
  const titleInputRef = useRef(null)

  /** 从本地重新读取日程、追剧列表与通知权限，不触发任何网络请求。 */
  const refresh = useCallback(() => {
    try {
      setEntries(calendarService.list())
    } catch (error) {
      setMessage({ type: 'error', text: `读取日程失败：${error.message || '请刷新页面重试。'}` })
    }
    setFollowing(progressService.listFollowing())
    setPermission(notificationService.getPermission())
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

  const upcoming = useMemo(() => calendarService.getUpcoming(7), [entries])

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
    try {
      if (form.id) {
        calendarService.update(form.id, payload)
        setMessage({ type: 'success', text: `已更新《${payload.title}》的更新日程。` })
      } else {
        calendarService.add(payload)
        setMessage({ type: 'success', text: `已添加《${payload.title}》的更新日程。` })
      }
      setForm(EMPTY_FORM)
      setFormError('')
      refresh()
    } catch (error) {
      const text = error.message || '保存失败，请检查填写内容。'
      setFormError(text)
      setMessage({ type: 'error', text })
    }
  }

  /** 进入编辑：把原日程填回表单并滚动到表单，方便直接修改。 */
  function handleEdit(entry) {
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
    if (formRef.current && typeof formRef.current.scrollIntoView === 'function') {
      formRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    if (titleInputRef.current) {
      titleInputRef.current.focus()
    }
  }

  /** 取消编辑，不写本地。 */
  function handleCancelEdit() {
    setForm(EMPTY_FORM)
    setFormError('')
  }

  /** 删除前二次确认，避免误触；删除后立刻刷新界面。 */
  function handleRemove(entry) {
    const confirmed = window.confirm(`确定删除《${entry.title}》的这条更新日程吗？删除后可在页面重新添加。`)
    if (!confirmed) {
      return
    }
    try {
      calendarService.remove(entry.id)
      if (form.id === entry.id) {
        handleCancelEdit()
      }
      refresh()
      setMessage({ type: 'success', text: `已删除《${entry.title}》的更新日程。` })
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

  const permissionText = notificationService.describePermission(permission)

  return (
    <div className="page calendar-page">
      <header className="page-header">
        <h1>更新日程</h1>
        <p className="page-subtitle">手动记录追剧的周更时间，未来 7 天的更新一眼看完。</p>
      </header>

      <div className="disclaimer-banner" role="note">
        日程与提醒只保存在这台设备的浏览器里，不上传、不联网，也不收集任何数据。
      </div>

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
              disabled={requesting || permission === 'unsupported' || permission === 'denied'}
            >
              {requesting ? '正在等待授权…' : '开启本地提醒'}
            </button>
            <span className="notice-hint">点击后浏览器会弹出授权提示，由你决定是否允许。</span>
          </div>
        )}
        {noticeMessage.text ? (
          <p
            className={`message message-${noticeMessage.type}`}
            role={noticeMessage.type === 'error' ? 'alert' : 'status'}
          >
            {noticeMessage.text}
          </p>
        ) : null}
      </section>

      <section className="panel" ref={formRef} aria-labelledby="calendar-form-title">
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
          {formError ? (
            <p className="message message-error" role="alert">{formError}</p>
          ) : null}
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

      {message.text ? (
        <p
          className={`message message-${message.type}`}
          role={message.type === 'error' ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      ) : null}

      <section className="panel calendar-list-panel" aria-labelledby="calendar-list-title">
        <div className="home-section-header">
          <h2 id="calendar-list-title">未来 7 天更新</h2>
          <span className="section-hint">共 {entries.length} 条日程</span>
        </div>

        {entries.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">还没有更新日程</p>
            <p>在上方填一次剧名和星期，就能把周更时间记在这里。</p>
            <p>日程只保存在本机，随时可以添加、修改或删除。</p>
          </div>
        ) : groups.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">未来 7 天没有更新</p>
            <p>你的日程都在，下周同一时间会再出现在这里。</p>
          </div>
        ) : (
          <div className="calendar-days">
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
                    <li className="calendar-entry" key={item.id}>
                      <span className={`calendar-entry-time${item.allDay ? ' is-allday' : ''}`}>
                        {item.timeLabel}
                      </span>
                      <div className="calendar-entry-main">
                        <strong className="calendar-entry-title">{item.title}</strong>
                        <span className="calendar-entry-meta">
                          {WEEKDAY_LABELS[item.weekday]}
                          {item.note ? ` · ${item.note}` : ''}
                        </span>
                      </div>
                      <div className="calendar-entry-actions">
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => handleEdit(item)}
                          aria-label={`编辑《${item.title}》的更新日程`}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="btn btn-small btn-danger"
                          onClick={() => handleRemove(item)}
                          aria-label={`删除《${item.title}》的更新日程`}
                        >
                          删除
                        </button>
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
