import { STORAGE_KEYS } from '../models/schemas.js'
import storage from './storage.js'
import { listToday, toDateKey } from './calendarService.js'

/**
 * 本地更新提醒：只使用浏览器 Notification API。
 *
 * 硬约束：
 * - 绝不主动申请权限，requestPermission 只能由页面上的用户点击触发；
 * - 不联网、不后台推送、不收集数据，只发一条本机通知；
 * - 每天最多提醒一次，记录只存 drama_hub:notification。
 */

/** 浏览器是否支持通知。 */
export function isSupported() {
  return typeof window !== 'undefined' && typeof window.Notification !== 'undefined'
}

/** 当前授权状态：unsupported / granted / denied / default。 */
export function getPermission() {
  if (!isSupported()) {
    return 'unsupported'
  }
  try {
    const permission = window.Notification.permission
    // 老浏览器用 prompt 表示「尚未选择」，与 default 是同一状态；
    // 未知值也归一到 default，避免界面把待授权误报成「浏览器不支持」。
    return permission === 'granted' || permission === 'denied' ? permission : 'default'
  } catch (error) {
    console.warn('读取通知权限失败：', error)
    return 'unsupported'
  }
}

/** 权限状态的中文说明，供界面直接展示。 */
export function describePermission(permission = getPermission()) {
  switch (permission) {
    case 'granted':
      return '已开启：应用打开时，若今天有更新会显示一条本地通知。'
    case 'denied':
      return '已拒绝：浏览器阻止了通知，可在浏览器站点设置中允许后再试。'
    case 'default':
      return '未设置：需要你主动点击「开启本地提醒」并选择允许。'
    default:
      return '当前浏览器不支持本地通知，日程功能不受影响。'
  }
}

/**
 * 请求通知权限。只允许在用户明确点击后调用，绝不自动触发。
 * 返回授权状态；用户拒绝或浏览器不支持时抛中文 Error。
 */
export async function requestPermission() {
  if (!isSupported()) {
    throw new Error('当前浏览器不支持本地通知，日程仍可正常使用。')
  }
  const current = getPermission()
  if (current === 'granted') {
    return current
  }
  if (current === 'denied') {
    throw new Error('浏览器已阻止通知，请在浏览器站点设置中允许通知后再试。')
  }

  let result = ''
  try {
    result = await window.Notification.requestPermission()
  } catch (error) {
    console.warn('申请通知权限失败：', error)
    throw new Error('通知授权失败，请稍后重试；不使用提醒也能正常查看日程。')
  }

  if (result !== 'granted') {
    throw new Error('你未允许通知，已保持静默；随时可以在这里重新开启。')
  }
  return result
}

/** 读取「今天已提醒」标记。 */
function readState() {
  const value = storage.get(STORAGE_KEYS.NOTIFICATION, {})
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

/** 提醒正文里单条剧名 / 备注的最长展示字符数；日程备注最长 200 字，直接塞进通知会挤成一团。 */
const MAX_NOTICE_TITLE = 40
const MAX_NOTICE_NOTE = 30
const MAX_NOTICE_LINES = 3

/** 压掉多余空白并按长度截断，截断处保留省略号。 */
function clipNoticeText(value, max) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/**
 * 生成当天更新的通知正文（纯函数）：最多三条，其余汇总一行。
 * 剧名与备注都做长度限制，避免超长日程把系统通知撑爆；全部中文提示。
 */
export function buildUpdateNoticeBody(entries) {
  const list = Array.isArray(entries) ? entries : []
  if (list.length === 0) {
    return ''
  }
  const lines = list.slice(0, MAX_NOTICE_LINES).map((item) => {
    const entry = item !== null && typeof item === 'object' && !Array.isArray(item) ? item : {}
    const title = clipNoticeText(entry.title, MAX_NOTICE_TITLE) || '未命名剧集'
    const time = entry.allDay || !entry.time ? '时间待定' : clipNoticeText(entry.time, 10)
    const note = clipNoticeText(entry.note, MAX_NOTICE_NOTE)
    return `· ${title}（${time}）${note ? ` — ${note}` : ''}`
  })
  const extra = list.length > MAX_NOTICE_LINES
    ? `\n……另有 ${list.length - MAX_NOTICE_LINES} 条，打开「日程」查看。`
    : ''
  return `${lines.join('\n')}${extra}`
}

/**
 * 应用打开时检查并发送当天的更新提醒。
 * 仅在已授权时运行；不请求权限；同一天只提醒一次；无任何网络请求。
 * 返回是否真的发出了通知。
 */
export function notifyOnAppOpen(now = new Date()) {
  if (getPermission() !== 'granted') {
    return false
  }

  const today = listToday(now)
  if (today.length === 0) {
    return false
  }

  const dateKey = toDateKey(now)
  const state = readState()
  if (state.lastShownDate === dateKey) {
    return false
  }

  const body = buildUpdateNoticeBody(today)

  try {
    const notification = new window.Notification('剧集更新提醒', {
      body,
      tag: 'drama-hub-daily-update',
    })
    if (typeof notification.addEventListener === 'function') {
      notification.addEventListener('click', () => {
        if (typeof window.focus === 'function') {
          window.focus()
        }
      })
    }
  } catch (error) {
    // 某些环境即使已授权也无法弹出通知，静默降级，绝不打断应用
    console.warn('本地通知发送失败：', error)
    return false
  }

  if (!storage.set(STORAGE_KEYS.NOTIFICATION, { ...state, lastShownDate: dateKey })) {
    console.warn('通知去重标记保存失败，今天可能重复提醒一次。')
  }
  return true
}

const notificationService = {
  isSupported,
  getPermission,
  describePermission,
  requestPermission,
  notifyOnAppOpen,
}
export default notificationService
