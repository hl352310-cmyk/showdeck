import storage from './storage.js'
import settingsService from './settingsService.js'
import { buildProgressKey, nowIso, STORAGE_KEYS } from '../models/schemas.js'

/**
 * 观看进度服务：统一管理「进度 / 最近观看 / 我在追」三份本地数据。
 *
 * - 进度唯一键：dramaId:季:集（系统设计第 8 节第 7 条）
 * - 时间：ISO 8601 字符串；位置与时长：秒数
 * - 关闭「记住播放进度」后：save 不写盘、get 不返回进度（不续看）
 * - 追剧标记兼容 T2 的旧格式（字符串 id 数组），读出来统一变成对象
 *
 * 页面只调用这里的方法，不再直接操作 STORAGE_KEYS.PROGRESS / FOLLOWING / HISTORY。
 */

const HISTORY_LIMIT = 20
/** 追剧档案上限：每部剧自包含详情地址与季集，限量防止撑爆 localStorage。 */
const FOLLOWING_LIMIT = 100

/** 读取一个对象表（localStorage 里存的是 JSON 对象，数组/脏数据一律回退空表）。 */
function readMap(key) {
  const value = storage.get(key, {})
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {}
}

/** 写入一个对象表。 */
function writeMap(key, value) {
  return storage.set(key, value)
}

/** 把任意值转成非负有限数字。 */
function toNonNegativeNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : fallback
}

/** 由百分比与完成状态补齐进度字段。 */
function withDerived(progress) {
  const positionSeconds = Math.floor(toNonNegativeNumber(progress.positionSeconds))
  const durationSeconds = Math.floor(toNonNegativeNumber(progress.durationSeconds))
  const percent = durationSeconds > 0 ? Math.min(100, Math.round((positionSeconds / durationSeconds) * 100)) : 0
  return {
    ...progress,
    positionSeconds,
    durationSeconds,
    percent,
    completed: Boolean(progress.completed) || (durationSeconds > 0 && percent >= 95),
  }
}

/** 解析进度键；dramaId 自身可能含冒号，因此从右往左取季和集。 */
export function parseProgressKey(key) {
  const parts = String(key || '').split(':')
  if (parts.length < 3) {
    return { dramaId: '', season: 0, episode: 0 }
  }
  const rawEpisode = parts.pop()
  const rawSeason = parts.pop()
  const episode = Number(rawEpisode)
  const season = Number(rawSeason)
  const dramaId = parts.join(':')
  // 季 / 集必须是正整数；空串会被 Number 当成 0，小数会让进度键和 UI 集号对不上。
  const validNumber = (value, text) =>
    Number.isSafeInteger(value) && value > 0 && String(value) === String(text)
  if (!dramaId || !validNumber(season, rawSeason) || !validNumber(episode, rawEpisode)) {
    return { dramaId: '', season: 0, episode: 0 }
  }
  return { dramaId, season, episode }
}

/** 把外部传入的进度数据归一化成 WatchProgress（key 一律重新生成，杜绝不一致）。 */
function normalizeProgress(input) {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const parsed = raw.key ? parseProgressKey(raw.key) : { dramaId: '', season: 0, episode: 0 }
  const has = (field) => raw[field] !== undefined && raw[field] !== null
  const dramaId = String(has('dramaId') ? raw.dramaId : parsed.dramaId)
  const season = Math.floor(toNonNegativeNumber(has('season') ? raw.season : parsed.season))
  const episode = Math.floor(toNonNegativeNumber(has('episode') ? raw.episode : parsed.episode))
  return withDerived({
    key: buildProgressKey(dramaId, season, episode),
    dramaId,
    season,
    episode,
    positionSeconds: raw.positionSeconds,
    durationSeconds: raw.durationSeconds,
    title: typeof raw.title === 'string' ? raw.title : '',
    coverUrl: typeof raw.coverUrl === 'string' ? raw.coverUrl : '',
    completed: Boolean(raw.completed),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso(),
  })
}

/** 同步最近观看表：一部剧只保留一条，记录最新观看的季、集与秒数。 */
function updateHistory(progress, context) {
  const history = readMap(STORAGE_KEYS.HISTORY)
  const previous = history[progress.dramaId]
  const entry = {
    dramaId: progress.dramaId,
    title: progress.title || (previous && previous.title) || '',
    coverUrl: progress.coverUrl || (previous && previous.coverUrl) || '',
    season: progress.season,
    episode: progress.episode,
    positionSeconds: progress.positionSeconds,
    durationSeconds: progress.durationSeconds,
    percent: progress.percent,
    completed: progress.completed,
    watchedAt: progress.updatedAt,
    // 带上播放上下文，首页「继续观看」即使搜索缓存被清理也能直接续看
    context:
      context !== null && context !== undefined && typeof context === 'object' && !Array.isArray(context)
        ? context
        : previous && previous.context
          ? previous.context
          : null,
  }
  history[progress.dramaId] = entry

  const sorted = Object.values(history)
    .filter((item) => item && typeof item.dramaId === 'string' && item.dramaId)
    .sort((a, b) => String(b.watchedAt || '').localeCompare(String(a.watchedAt || '')))
  const trimmed = {}
  sorted.slice(0, HISTORY_LIMIT).forEach((item) => {
    trimmed[item.dramaId] = item
  })
  writeMap(STORAGE_KEYS.HISTORY, trimmed)
}

/**
 * 保存一集的观看进度（同时更新最近观看）。
 * 关闭「记住播放进度」时直接返回 false，不写任何数据。
 */
export function save(input) {
  if (!settingsService.isRememberProgress()) {
    return false
  }
  const next = normalizeProgress(input)
  if (!next.dramaId || next.episode <= 0) {
    return false
  }

  const progressMap = readMap(STORAGE_KEYS.PROGRESS)
  const previous = progressMap[next.key]
  if (next.positionSeconds <= 0 && next.durationSeconds <= 0 && !previous) {
    return false
  }

  // 从头播放时沿用上次的总时长，避免进度百分比突然归零
  if (next.durationSeconds <= 0 && previous && typeof previous === 'object') {
    next.durationSeconds = toNonNegativeNumber(previous.durationSeconds)
    if (previous.completed) {
      next.completed = true
    }
    Object.assign(next, withDerived(next))
  }
  if (!next.title && previous && typeof previous.title === 'string') {
    next.title = previous.title
  }
  if (!next.coverUrl && previous && typeof previous.coverUrl === 'string') {
    next.coverUrl = previous.coverUrl
  }

  progressMap[next.key] = next
  if (!writeMap(STORAGE_KEYS.PROGRESS, progressMap)) {
    return false
  }
  updateHistory(next, input && typeof input === 'object' ? input.context : null)
  return true
}

/** 读取某一集的进度；关闭「记住播放进度」时返回 null（不续看）。 */
export function get(key) {
  if (typeof key !== 'string' || key === '' || !settingsService.isRememberProgress()) {
    return null
  }
  const value = readMap(STORAGE_KEYS.PROGRESS)[key]
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? withDerived(value) : null
}

/** 按剧 / 季 / 集读取进度。 */
export function getByEpisode(dramaId, season, episode) {
  return get(buildProgressKey(dramaId, season, episode))
}

/** 某部剧的全部观看记录，按更新时间倒序（详情页分集角标用）。 */
export function listByDrama(dramaId) {
  if (typeof dramaId !== 'string' || dramaId === '') {
    return []
  }
  return Object.values(readMap(STORAGE_KEYS.PROGRESS))
    .filter((item) => item && typeof item === 'object' && item.dramaId === dramaId)
    .map(withDerived)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
}

/** 最近观看，按 watchedAt 倒序。 */
export function listRecent(limit = 12) {
  const size = Number.isFinite(limit) && limit > 0 ? limit : 12
  return Object.values(readMap(STORAGE_KEYS.HISTORY))
    .filter((item) => item && typeof item.dramaId === 'string' && item.dramaId)
    .sort((a, b) => String(b.watchedAt || '').localeCompare(String(a.watchedAt || '')))
    .slice(0, size)
    .map((item) => ({ ...item }))
}

/** 读取最近观看中的某一部剧。 */
export function getRecent(dramaId) {
  const value = readMap(STORAGE_KEYS.HISTORY)[dramaId]
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value } : null
}

/** 归一化追剧列表：兼容 T2 存的「字符串 id 数组」与新的「对象数组」。 */
function readFollowing() {
  const value = storage.get(STORAGE_KEYS.FOLLOWING, [])
  const list = Array.isArray(value) ? value : []
  return list.map((item) => {
    if (typeof item === 'string') {
      return { dramaId: item, title: '', coverUrl: '', year: 0, region: '', version: '', updateStatus: '', ruleId: '', detailUrl: '', seasons: [], followedAt: '' }
    }
    const raw = item !== null && typeof item === 'object' ? item : {}
    return {
      dramaId: String(raw.dramaId || ''),
      title: typeof raw.title === 'string' ? raw.title : '',
      coverUrl: typeof raw.coverUrl === 'string' ? raw.coverUrl : '',
      year: toNonNegativeNumber(raw.year),
      region: typeof raw.region === 'string' ? raw.region : '',
      version: typeof raw.version === 'string' ? raw.version : '',
      updateStatus: typeof raw.updateStatus === 'string' ? raw.updateStatus : '',
      ruleId: typeof raw.ruleId === 'string' ? raw.ruleId : '',
      // 自包含档案：详情地址与季集随追剧标记一起保存，脱离搜索缓存也能打开。
      detailUrl: typeof raw.detailUrl === 'string' ? raw.detailUrl : '',
      seasons: Array.isArray(raw.seasons) ? raw.seasons : [],
      followedAt: typeof raw.followedAt === 'string' ? raw.followedAt : '',
    }
  }).filter((item) => item.dramaId)
}

/** 写入追剧列表。 */
function writeFollowing(list) {
  return storage.set(STORAGE_KEYS.FOLLOWING, list)
}

/** 判断某部剧是否在追。 */
export function isFollowing(dramaId) {
  if (typeof dramaId !== 'string' || dramaId === '') {
    return false
  }
  return readFollowing().some((item) => item.dramaId === dramaId)
}

/** 标记「我在追」，可重复调用（已存在时只补全标题等信息）。 */
export function markFollowing(dramaId, drama = {}) {
  if (typeof dramaId !== 'string' || dramaId === '') {
    throw new Error('缺少剧集标识，无法标记「我在追」。')
  }
  const list = readFollowing()
  const index = list.findIndex((item) => item.dramaId === dramaId)
  const meta = drama !== null && typeof drama === 'object' && !Array.isArray(drama) ? drama : {}
  const previous = index >= 0 ? list[index] : {}
  const entry = {
    dramaId,
    title: meta.title || previous.title || '',
    coverUrl: meta.coverUrl || previous.coverUrl || '',
    year: toNonNegativeNumber(meta.year !== undefined ? meta.year : previous.year),
    region: meta.region || previous.region || '',
    version: meta.version || previous.version || '',
    updateStatus: meta.updateStatus || previous.updateStatus || '',
    ruleId: meta.ruleId || previous.ruleId || '',
    // 详情地址与季集：优先用本次传入的，其次保留已存档案，避免重复标记时把档案清空。
    detailUrl: meta.detailUrl || previous.detailUrl || '',
    seasons: Array.isArray(meta.seasons) && meta.seasons.length > 0
      ? meta.seasons
      : (Array.isArray(previous.seasons) ? previous.seasons : []),
    followedAt: previous.followedAt || nowIso(),
  }
  if (index >= 0) {
    list[index] = entry
  } else {
    list.push(entry)
  }
  // 超出上限时丢弃最早追剧的档案（按 followedAt 升序），保留最近关注的。
  if (list.length > FOLLOWING_LIMIT) {
    list.sort((a, b) => String(a.followedAt).localeCompare(String(b.followedAt)))
    list.splice(0, list.length - FOLLOWING_LIMIT)
  }
  if (!writeFollowing(list)) {
    throw new Error('追剧标记保存失败，请检查浏览器存储设置后重试。')
  }
  return true
}

/** 取消「我在追」。 */
export function unmarkFollowing(dramaId) {
  if (typeof dramaId !== 'string' || dramaId === '') {
    throw new Error('缺少剧集标识，无法取消「我在追」。')
  }
  const list = readFollowing()
  const next = list.filter((item) => item.dramaId !== dramaId)
  if (next.length === list.length) {
    return true
  }
  if (!writeFollowing(next)) {
    throw new Error('取消追剧失败，请检查浏览器存储设置后重试。')
  }
  return true
}

/** 切换「我在追」，返回切换后的状态。 */
export function toggleFollowing(dramaId, drama = {}) {
  const wasFollowing = isFollowing(dramaId)
  if (wasFollowing) {
    unmarkFollowing(dramaId)
  } else {
    markFollowing(dramaId, drama)
  }
  return !wasFollowing
}

/** 读取单部剧的追剧档案（自包含详情地址与季集），未追或不存在返回 null。 */
export function getFollowingArchive(dramaId) {
  if (typeof dramaId !== 'string' || dramaId === '') {
    return null
  }
  const entry = readFollowing().find((item) => item.dramaId === dramaId)
  return entry ? { ...entry } : null
}

/** 全部在追的剧，按标记时间倒序。 */
export function listFollowing() {
  return readFollowing().sort((a, b) => String(b.followedAt || '').localeCompare(String(a.followedAt || '')))
}

/**
 * 清理本地数据。kind 支持 'progress' / 'history' / 'following' / 'all'。
 */
export function clear(kind = 'all') {
  const results = []
  if (kind === 'all' || kind === 'progress') {
    results.push(writeMap(STORAGE_KEYS.PROGRESS, {}))
  }
  if (kind === 'all' || kind === 'history') {
    results.push(writeMap(STORAGE_KEYS.HISTORY, {}))
  }
  if (kind === 'all' || kind === 'following') {
    results.push(writeFollowing([]))
  }
  return results.length > 0 && results.every(Boolean)
}

/** 是否记住播放进度（供页面显示提示文案）。 */
export function isRememberProgress() {
  return settingsService.isRememberProgress()
}

const progressService = {
  save,
  get,
  getByEpisode,
  listByDrama,
  listRecent,
  getRecent,
  markFollowing,
  unmarkFollowing,
  toggleFollowing,
  isFollowing,
  listFollowing,
  parseProgressKey,
  isRememberProgress,
  clear,
}
export default progressService
