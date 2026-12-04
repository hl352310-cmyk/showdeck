import storage from './storage.js'
import {
  createDefaultCalendarEntry,
  nowIso,
  STORAGE_KEYS,
  validateCalendarEntry,
} from '../models/schemas.js'

/**
 * 追剧日程服务：管理用户为「我在追」的剧手动添加的每周更新时间。
 *
 * - 数据只保存在本机 localStorage（drama_hub:calendar），不上传、不联网。
 * - 时间戳统一用 ISO 8601 字符串；星期用 1–7（周一到周日），时间为本地 24 小时制 HH:mm。
 * - 损坏的条目会被跳过，其余日程照常可用；写盘失败时抛带中文 message 的 Error。
 */

/** 星期短标签，下标即 weekday（1 = 周一，7 = 周日）。 */
export const WEEKDAY_LABELS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

/** 星期完整标签，下标即 weekday。 */
export const WEEKDAY_FULL_LABELS = [
  '',
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
  '星期日',
]

/** 安全地取星期中文标签。 */
export function getWeekdayLabel(weekday) {
  const value = Number(weekday)
  return Number.isInteger(value) && value >= 1 && value <= 7 ? WEEKDAY_LABELS[value] : '未知'
}

/** 生成日程 ID，避免多条日程互相覆盖。 */
function generateId() {
  return `cal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** Date 的周日（0）转换成内部的 7。 */
function toInternalWeekday(date) {
  const day = date.getDay()
  return day === 0 ? 7 : day
}

/** 本地日期的 YYYY-MM-DD，用于按天分组和通知去重。 */
export function toDateKey(date) {
  const value = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

/**
 * 由输入对象和已有条目拼出一条完整日程。
 * 只有显式传入的字段才覆盖旧值，保证局部更新不会丢字段。
 */
function buildEntry(raw, existing = null) {
  const base =
    existing !== null && typeof existing === 'object' && !Array.isArray(existing)
      ? existing
      : createDefaultCalendarEntry()
  const data = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const has = (field) => Object.prototype.hasOwnProperty.call(data, field)
  const asText = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')

  return {
    id: base.id || generateId(),
    dramaId: asText(has('dramaId') ? data.dramaId : base.dramaId).trim(),
    title: asText(has('title') ? data.title : base.title).trim(),
    weekday: has('weekday') ? Number(data.weekday) : Number(base.weekday),
    time: asText(has('time') ? data.time : base.time).trim(),
    note: asText(has('note') ? data.note : base.note).trim(),
    createdAt: typeof base.createdAt === 'string' && base.createdAt ? base.createdAt : nowIso(),
    updatedAt: typeof base.updatedAt === 'string' && base.updatedAt ? base.updatedAt : nowIso(),
  }
}

/** 读取时归一化一条日程；缺 id 或关键字段不合法时返回 null（跳过）。 */
function normalizeStoredEntry(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  if (typeof raw.id !== 'string' || raw.id.trim() === '') {
    return null
  }
  // 把原条目整体作为基准传入，保留存储里的 createdAt / updatedAt；
  // 否则 buildEntry 会把空默认值当成缺失时间戳，每次读取都重新生成 nowIso()。
  const entry = buildEntry(raw, { ...createDefaultCalendarEntry(), ...raw, id: raw.id })
  const check = validateCalendarEntry(entry)
  return check.ok ? entry : null
}

/** 从本地读取全部日程，永远返回数组。 */
function readEntries() {
  const stored = storage.get(STORAGE_KEYS.CALENDAR, [])
  const source = Array.isArray(stored) ? stored : []
  const entries = []
  for (const item of source) {
    const entry = normalizeStoredEntry(item)
    if (entry) {
      entries.push(entry)
    } else {
      console.warn('已跳过一条损坏的本地日程，其余日程不受影响。')
    }
  }
  return entries
}

/** 写回本地；存储不可用时抛中文错误，交由页面提示。 */
function writeEntries(entries) {
  if (!storage.set(STORAGE_KEYS.CALENDAR, entries)) {
    throw new Error('日程保存失败，请检查浏览器存储设置后重试。')
  }
  return true
}

/** 全部日程，按星期、时间、剧名排序。 */
export function list() {
  return readEntries().sort(
    (a, b) =>
      a.weekday - b.weekday ||
      a.time.localeCompare(b.time) ||
      a.title.localeCompare(b.title, 'zh-CN'),
  )
}

/** 读取单条日程；不存在或数据损坏时返回 null。 */
export function get(id) {
  if (typeof id !== 'string' || id === '') {
    return null
  }
  return readEntries().find((entry) => entry.id === id) || null
}

/** 新增一条日程；校验失败或写盘失败时抛中文 Error，不写入本地。 */
export function add(input) {
  const entry = buildEntry(input, {
    ...createDefaultCalendarEntry(),
    id: generateId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  })
  const check = validateCalendarEntry(entry)
  if (!check.ok) {
    throw new Error(check.msg)
  }
  const entries = readEntries()
  entries.push(entry)
  writeEntries(entries)
  return { ...entry }
}

/** 更新一条日程（支持局部补丁）；id 与 createdAt 保持不变。 */
export function update(id, patch) {
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('没有找到这条日程，可能已经被删除了。')
  }
  const entries = readEntries()
  const index = entries.findIndex((entry) => entry.id === id)
  if (index === -1) {
    throw new Error('没有找到这条日程，可能已经被删除了。')
  }
  const entry = buildEntry(patch, entries[index])
  entry.id = id
  entry.updatedAt = nowIso()
  const check = validateCalendarEntry(entry)
  if (!check.ok) {
    throw new Error(check.msg)
  }
  const next = [...entries]
  next[index] = entry
  writeEntries(next)
  return { ...entry }
}

/** 删除一条日程。 */
export function remove(id) {
  if (typeof id !== 'string' || id === '') {
    throw new Error('没有找到这条日程，可能已经被删除了。')
  }
  const entries = readEntries()
  const next = entries.filter((entry) => entry.id !== id)
  if (next.length === entries.length) {
    throw new Error('没有找到这条日程，可能已经被删除了。')
  }
  writeEntries(next)
  return true
}

/**
 * 未来 N 天（含今天）的更新记录，按发生时间升序。
 *
 * 每个星期几在 7 天窗口内只出现一次；没有填写时间时视为「时间待定」，
 * 以当天 00:00 的本地时间生成 ISO occursAt，仅用于排序。
 * 返回的条目保留原日程字段，并额外带 dateKey / dayLabel / dateLabel / occursAt / allDay / timeLabel。
 */
export function getUpcoming(days = 7, now = new Date()) {
  const size = Number.isInteger(days) && days > 0 ? Math.min(days, 31) : 7
  const reference = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate())
  const entries = readEntries()
  const occurrences = []

  for (let offset = 0; offset < size; offset += 1) {
    const day = new Date(start)
    day.setDate(start.getDate() + offset)
    const weekday = toInternalWeekday(day)
    const dateKey = toDateKey(day)
    const dateLabel = `${day.getMonth() + 1}月${day.getDate()}日`
    const dayLabel = offset === 0 ? '今天' : offset === 1 ? '明天' : getWeekdayLabel(weekday)

    for (const entry of entries) {
      if (entry.weekday !== weekday) {
        continue
      }
      const allDay = entry.time === ''
      const hour = allDay ? 0 : Number(entry.time.slice(0, 2))
      const minute = allDay ? 0 : Number(entry.time.slice(3, 5))
      const occursAt = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        hour,
        minute,
        0,
        0,
      ).toISOString()

      occurrences.push({
        ...entry,
        dateKey,
        offset,
        dayLabel,
        dateLabel,
        occursAt,
        allDay,
        timeLabel: allDay ? '时间待定' : entry.time,
      })
    }
  }

  return occurrences.sort(
    (a, b) => a.occursAt.localeCompare(b.occursAt) || a.title.localeCompare(b.title, 'zh-CN'),
  )
}

/** 今天的更新（供本地通知使用，不请求任何权限）。 */
export function listToday(now = new Date()) {
  return getUpcoming(1, now)
}

/** 清空所有日程（供用户日后清理数据用；当前界面未暴露入口）。 */
export function clear() {
  return writeEntries([])
}

const calendarService = { list, get, add, update, remove, getUpcoming, listToday, clear }
export default calendarService
