import apiClient from '../api/client.js'
import calendarService from './calendarService.js'
import settingsService from './settingsService.js'
import storage from './storage.js'
import { NO_METADATA_TOKEN_HINT } from '../models/schemas.js'

/**
 * 元数据适配层（可选联网）：封装 /api/meta/search|detail|similar 三个只读接口。
 *
 * - Token 由用户在设置页自带，只经 X-TMDB-Token 请求头传给本地后端；不落盘到源码、不写日志、不回显。
 * - 缓存键 drama_hub:meta:<tmdbId>；ISO 时间 + fetchedAt，超过 6 个月视为过期并删除，下次调用重新拉取。
 * - 无 Token 时所有方法返回 null / [] 并给出中文提示，不抛错、不白屏、不发任何网络请求。
 * - 只补充本地剧集缺失的字段，绝不覆盖用户已有数据。
 */

const CACHE_PREFIX = 'meta:'
const CACHE_INDEX_KEY = 'meta:index'
/** 6 个月按 180 天保守计算，保证「不超过 6 个月」。 */
const CACHE_TTL_MS = 180 * 24 * 60 * 60 * 1000
const MAX_INDEX_ENTRIES = 200
const MAX_IMPORT_ITEMS = 10

/** 最近一次中文提示（供页面在非阻断场景下取用）。 */
let lastHint = ''

function setHint(text) {
  lastHint = typeof text === 'string' ? text : ''
  return lastHint
}

function describeError(error, fallback) {
  return error && typeof error.message === 'string' && error.message ? error.message : fallback
}

function hasToken() {
  return settingsService.hasMetadataToken()
}

/** 请求头只带 Token；每次调用都重新读取设置，清除后立刻生效。 */
function authHeaders(tokenOverride = null) {
  const token =
    typeof tokenOverride === 'string' && tokenOverride.trim()
      ? tokenOverride.trim()
      : settingsService.getMetadataToken()
  return token ? { 'X-TMDB-Token': token } : {}
}

/** 剧名归一化：去括注、去标点、统一大小写，用于本地剧集与 TMDB 的模糊匹配。 */
export function normalizeTitle(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[（(【\[][^)）】\]]*[)）】\]]/g, '')
    .replace(/[\s·・:：\-—_'"’!！?？.,，、]/g, '')
    .trim()
}

/** 读取标题索引（永远是普通对象）。 */
function readIndex() {
  const value = storage.get(CACHE_INDEX_KEY, {})
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

/** 索引按 fetchedAt 保留最近 200 条，避免 localStorage 无限增长。 */
function writeIndex(index) {
  const entries = Object.entries(index).filter(([, value]) => value && typeof value === 'object')
  entries.sort((a, b) => String(b[1].fetchedAt || '').localeCompare(String(a[1].fetchedAt || '')))
  const trimmed = {}
  entries.slice(0, MAX_INDEX_ENTRIES).forEach(([key, value]) => {
    trimmed[key] = value
  })
  storage.set(CACHE_INDEX_KEY, trimmed)
}

/** 从索引里移除某个 tmdbId 的所有标题入口。 */
function removeIndexFor(tmdbId) {
  const index = readIndex()
  let changed = false
  Object.keys(index).forEach((key) => {
    if (String(index[key] && index[key].tmdbId) === String(tmdbId)) {
      delete index[key]
      changed = true
    }
  })
  if (changed) {
    writeIndex(index)
  }
}

/** 读取一条缓存；超过 6 个月或时间损坏即删除并视为未命中。 */
function readCache(tmdbId) {
  const id = String(tmdbId || '')
  if (!/^\d+$/.test(id)) {
    return null
  }
  const key = `${CACHE_PREFIX}${id}`
  const entry = storage.get(key, null)
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return null
  }
  const fetchedAt = Date.parse(entry.fetchedAt)
  const now = Date.now()
  // 未来时间戳（系统时钟回拨或手工改坏）不能让一条旧缓存永久有效。
  if (!Number.isFinite(fetchedAt) || fetchedAt > now + 5 * 60 * 1000 || now - fetchedAt > CACHE_TTL_MS) {
    storage.remove(key)
    removeIndexFor(id)
    return null
  }
  return entry
}

/** 精简条目（搜索 / 关联结果）没有下一集字段，不能覆盖已有的详情缓存。 */
function isPlainEntry(entry) {
  return !Object.prototype.hasOwnProperty.call(entry, 'nextEpisode') &&
    !Object.prototype.hasOwnProperty.call(entry, 'status') &&
    !Object.prototype.hasOwnProperty.call(entry, 'genres')
}

/**
 * 搜索结果合并进已有详情缓存：只补自己有值的字段，保留 nextEpisode / 用户数据。
 * fetchedAt 沿用旧值，避免一次搜索就把 6 个月的有效期悄悄续期。
 */
function mergeEntry(existing, incoming) {
  const merged = { ...existing }
  Object.keys(incoming).forEach((key) => {
    const value = incoming[key]
    if (value !== '' && value !== null && value !== undefined) {
      merged[key] = value
    }
  })
  merged.tmdbId = Number(incoming.tmdbId) || Number(existing.tmdbId)
  merged.fetchedAt = existing.fetchedAt || incoming.fetchedAt || new Date().toISOString()
  return merged
}

/** 写入一条缓存并同步标题索引。 */
function writeCache(entry) {
  if (!entry || typeof entry !== 'object') {
    return null
  }
  const id = Number(entry.tmdbId)
  if (!Number.isInteger(id) || id <= 0) {
    return null
  }
  const key = `${CACHE_PREFIX}${id}`
  const previous = readCache(id)
  const incoming = {
    ...entry,
    tmdbId: id,
    fetchedAt: typeof entry.fetchedAt === 'string' && entry.fetchedAt ? entry.fetchedAt : new Date().toISOString(),
  }
  const normalized = previous && isPlainEntry(entry) ? mergeEntry(previous, incoming) : incoming
  if (!storage.set(key, normalized)) {
    return null
  }
  const index = readIndex()
  const titleKey = normalizeTitle(normalized.title)
  if (titleKey) {
    index[titleKey] = {
      tmdbId: id,
      fetchedAt: normalized.fetchedAt,
      year: Number(normalized.year) || 0,
    }
    writeIndex(index)
  }
  return normalized
}

/** 剧名 + 年份联合判断，年份缺失或相差不超过 1 年视为同一部。 */
function titleMatches(candidate, title, year) {
  const a = normalizeTitle(candidate && candidate.title)
  const b = normalizeTitle(title)
  if (!a || !b) {
    return false
  }
  if (!(a === b || a.includes(b) || b.includes(a))) {
    return false
  }
  const candidateYear = Number(candidate && candidate.year) || 0
  const wantedYear = Number(year) || 0
  return !wantedYear || !candidateYear || Math.abs(candidateYear - wantedYear) <= 1
}

/** 从搜索结果里挑最像本地剧集的一条：剧名完全一致优先，其次年份一致。 */
function pickBest(list, drama) {
  const candidates = Array.isArray(list) ? list.filter((item) => item && item.tmdbId) : []
  const title = drama && drama.title ? drama.title : ''
  const year = drama && drama.year ? Number(drama.year) : 0
  let best = null
  let bestScore = -1
  candidates.forEach((item) => {
    let score = 0
    if (normalizeTitle(item.title) === normalizeTitle(title)) {
      score += 3
    } else if (titleMatches(item, title, year)) {
      score += 2
    }
    if (year && Number(item.year) === year) {
      score += 2
    } else if (year && item.year && Math.abs(Number(item.year) - year) <= 1) {
      score += 1
    }
    if (item.posterUrl) {
      score += 0.1
    }
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  })
  return best
}

/**
 * 解析 TMDB 的 YYYY-MM-DD 为本地 Date，避免 UTC 解析导致星期偏移。
 * 必须先核对年月日是否真的存在：JS 的 Date 会把 2026-13-45 自动进位到
 * 别的月份，脏日期会被当成正常播出日写进周更日程。
 */
export function parseAirDate(text) {
  const matched = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof text === 'string' ? text : '')
  if (!matched) {
    return null
  }
  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const date = new Date(year, month - 1, day)
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

/** Date 的周日（0）转换成项目内部的 7。 */
function toInternalWeekday(date) {
  const day = date.getDay()
  return day === 0 ? 7 : day
}

/** 最近一次中文提示；没有配置 Token 时给出统一提示。 */
export function getLastHint() {
  return lastHint
}

export function getStatusHint() {
  return hasToken() ? '' : NO_METADATA_TOKEN_HINT
}

export function isConfigured() {
  return hasToken()
}

/**
 * 连接测试：用《Friends》调 /api/meta/search 验证 Token。
 * 允许传草稿 Token（不必先保存）；失败返回中文结果，绝不回显 Token。
 */
export async function testConnection(tokenOverride = null) {
  const token =
    typeof tokenOverride === 'string' ? tokenOverride.trim() : settingsService.getMetadataToken()
  if (!token) {
    setHint(NO_METADATA_TOKEN_HINT)
    return { ok: false, message: NO_METADATA_TOKEN_HINT }
  }
  try {
    const data = await apiClient.getData(
      '/api/meta/search',
      { q: 'Friends' },
      { headers: { 'X-TMDB-Token': token } },
    )
    const count = Array.isArray(data) ? data.length : 0
    const message = `连接成功：TMDB 返回了 ${count} 条《Friends》的搜索结果。`
    setHint('')
    return { ok: true, message }
  } catch (error) {
    const message = describeError(error, '连接 TMDB 失败，请稍后重试。')
    setHint(message)
    return { ok: false, message }
  }
}

/** TMDB 搜索；无 Token / 请求失败时返回空数组并留下中文提示。 */
export async function search(keyword) {
  const text = typeof keyword === 'string' ? keyword.trim() : ''
  if (!text) {
    return []
  }
  if (!hasToken()) {
    setHint(NO_METADATA_TOKEN_HINT)
    return []
  }
  try {
    const data = await apiClient.getData('/api/meta/search', { q: text }, { headers: authHeaders() })
    const list = Array.isArray(data) ? data : []
    list.forEach((item) => {
      if (item && item.tmdbId) {
        writeCache(item)
      }
    })
    setHint('')
    return list
  } catch (error) {
    setHint(describeError(error, 'TMDB 搜索失败，已跳过联网元数据。'))
    return []
  }
}

/**
 * TMDB 详情；命中未过期缓存时直接返回，过期则删除并重新拉取。
 * options.refresh=true 可强制刷新（详情页「刷新」按钮使用）。
 */
export async function detail(tmdbId, options = {}) {
  const id = String(tmdbId || '')
  if (!/^\d+$/.test(id)) {
    setHint('TMDB ID 无效，已跳过联网元数据。')
    return null
  }
  if (!hasToken()) {
    setHint(NO_METADATA_TOKEN_HINT)
    return null
  }
  const refresh = Boolean(options && options.refresh)
  if (!refresh) {
    const cached = readCache(id)
    // 搜索 / 关联写入的是精简条目，没有下一集字段；必须联网取详情，不能被它挡住。
    if (cached && !isPlainEntry(cached)) {
      setHint('')
      return cached
    }
  }
  try {
    const data = await apiClient.getData('/api/meta/detail', { id }, { headers: authHeaders() })
    if (!data || typeof data !== 'object' || !data.tmdbId) {
      throw new Error('TMDB 详情数据格式不正确，已跳过联网元数据。')
    }
    const entry = writeCache({ ...data, tmdbId: Number(data.tmdbId) || Number(id) })
    setHint('')
    return entry || data
  } catch (error) {
    setHint(describeError(error, 'TMDB 详情获取失败，已跳过联网元数据。'))
    return null
  }
}

/** TMDB 相关剧集；无 Token / 失败返回空数组。 */
export async function similar(tmdbId) {
  const id = String(tmdbId || '')
  if (!/^\d+$/.test(id)) {
    setHint('TMDB ID 无效，已跳过关联剧集。')
    return []
  }
  if (!hasToken()) {
    setHint(NO_METADATA_TOKEN_HINT)
    return []
  }
  try {
    const data = await apiClient.getData('/api/meta/similar', { id }, { headers: authHeaders() })
    const list = Array.isArray(data) ? data : []
    list.forEach((item) => {
      if (item && item.tmdbId) {
        writeCache(item)
      }
    })
    setHint('')
    return list
  } catch (error) {
    setHint(describeError(error, 'TMDB 关联剧集获取失败，已跳过。'))
    return []
  }
}

/** 按本地剧名 + 年份在缓存索引里找 TMDB 条目；命中过期缓存会自动清除。 */
export function findCached(title, year = 0) {
  const key = normalizeTitle(title)
  if (!key) {
    return null
  }
  const index = readIndex()
  const ids = new Set()
  Object.keys(index).forEach((indexed) => {
    if (indexed === key || indexed.includes(key) || key.includes(indexed)) {
      const id = index[indexed] && index[indexed].tmdbId
      if (id) {
        ids.add(String(id))
      }
    }
  })
  for (const id of ids) {
    const entry = readCache(id)
    if (entry && titleMatches(entry, title, year)) {
      return entry
    }
  }
  return null
}

/** 详情页一次性取回元数据与关联剧集；任何失败都降级为空结果。 */
export async function loadForDrama(drama, options = {}) {
  const empty = { meta: null, similar: [] }
  if (!drama || typeof drama !== 'object') {
    setHint('没有可匹配的剧集信息，已跳过联网元数据。')
    return empty
  }
  if (!hasToken()) {
    setHint(NO_METADATA_TOKEN_HINT)
    return empty
  }
  const cached = findCached(drama.title, drama.year)
  let meta = cached && cached.tmdbId ? await detail(cached.tmdbId, options) : null
  if (!meta) {
    const found = await search(drama.title)
    const best = pickBest(found, drama)
    if (best) {
      meta = await detail(best.tmdbId, options)
    }
  }
  if (!meta) {
    return empty
  }
  return { meta, similar: await similar(meta.tmdbId) }
}

/**
 * 首页搜索结果装饰：只在本地已有缓存海报、且该剧没有封面时补 coverUrl。
 * 同步、无网络；未配置 Token 时原样返回，页面行为与离线时完全一致。
 */
export function decorateDramas(dramas) {
  const list = Array.isArray(dramas) ? dramas : []
  if (!hasToken()) {
    return dramas
  }
  const decorated = list.map((drama) => {
    if (!drama || typeof drama !== 'object' || drama.coverUrl) {
      return drama
    }
    const cached = findCached(drama.title, drama.year)
    if (!cached || !cached.posterUrl) {
      return drama
    }
    return { ...drama, coverUrl: cached.posterUrl, tmdbId: cached.tmdbId }
  })
  // 保留 contentService.search 挂在数组上的 warnings / failedRules / allFailed 字段
  Object.keys(list).forEach((key) => {
    if (!/^\d+$/.test(key)) {
      decorated[key] = list[key]
    }
  })
  return decorated
}

/**
 * 从「我在追」的剧导入下一集播出日期：TMDB 只给日期，按本项目约定生成周更日程（时间待定）。
 * 复用 calendarService.add；同一部剧已导入过 TMDB 条目则跳过，重复导入不会产生副本。
 */
export async function importAiringDates(following) {
  const result = { added: 0, skipped: 0, failed: 0, warnings: [] }
  if (!hasToken()) {
    setHint(NO_METADATA_TOKEN_HINT)
    result.warnings.push(NO_METADATA_TOKEN_HINT)
    return result
  }
  const list = (Array.isArray(following) ? following : [])
    .filter((item) => item && typeof item.title === 'string' && item.title.trim())
    .slice(0, MAX_IMPORT_ITEMS)
  const existing = calendarService.list()
  const isDuplicate = (dramaId, title) => existing.some((entry) => {
    const note = typeof entry.note === 'string' ? entry.note : ''
    if (!note.startsWith('TMDB 导入')) {
      return false
    }
    return Boolean(dramaId && entry.dramaId === dramaId) || entry.title === title
  })

  for (const item of list) {
    try {
      const cached = findCached(item.title, item.year)
      let meta = cached && cached.tmdbId ? await detail(cached.tmdbId) : null
      if (!meta) {
        const found = await search(item.title)
        const best = pickBest(found, item)
        if (best) {
          meta = await detail(best.tmdbId)
        }
      }
      if (!meta || !meta.nextEpisode || !meta.nextEpisode.airDate) {
        result.skipped += 1
        result.warnings.push(`《${item.title}》暂无 TMDB 播出日期，已跳过。`)
        continue
      }
      const date = parseAirDate(meta.nextEpisode.airDate)
      if (!date) {
        result.skipped += 1
        result.warnings.push(`《${item.title}》的播出日期无法识别，已跳过。`)
        continue
      }
      const dramaId = typeof item.dramaId === 'string' ? item.dramaId : ''
      if (isDuplicate(dramaId, item.title)) {
        result.skipped += 1
        continue
      }
      const note = `TMDB 导入 · 第${meta.nextEpisode.season || 1}季第${meta.nextEpisode.episode || 1}集`
      const entry = calendarService.add({
        dramaId,
        title: item.title,
        weekday: toInternalWeekday(date),
        // TMDB 不公布播出时刻，留空沿用现有「时间待定」约定
        time: '',
        note,
      })
      existing.push(entry)
      result.added += 1
    } catch (error) {
      result.failed += 1
      result.warnings.push(`《${item.title}》导入失败：${describeError(error, '请稍后重试。')}`)
    }
  }
  setHint('')
  return result
}

/** 清除全部元数据缓存（清除 Token 时一并调用，保证离线态干净）。 */
export function clearCache() {
  const index = readIndex()
  Object.values(index).forEach((entry) => {
    if (entry && entry.tmdbId) {
      storage.remove(`${CACHE_PREFIX}${entry.tmdbId}`)
    }
  })
  storage.remove(CACHE_INDEX_KEY)
  setHint('')
  return true
}

const metadataService = {
  isConfigured,
  getStatusHint,
  getLastHint,
  testConnection,
  search,
  detail,
  similar,
  findCached,
  loadForDrama,
  decorateDramas,
  importAiringDates,
  clearCache,
  normalizeTitle,
}
export default metadataService
