import apiClient from '../api/client.js'
import storage from './storage.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'

/**
 * 内容服务：组合 ApiClient，负责搜索 / 详情 / 播放地址解析。
 * 每条启用规则独立请求，坏规则跳过并把中文提示挂在结果数组的 warnings 上。
 */

const MAX_RULES_PER_SEARCH = 5
const CACHE_KEY = 'drama_hub:catalog-cache'
const CONTEXT_KEY = 'drama_hub:playback-context'
const CACHE_LIMIT = 60

/** 不允许当缓存键的字符串，避免写入 undefined 项或篡改对象原型。 */
const UNSAFE_CACHE_KEYS = new Set(['__proto__', 'prototype', 'constructor', 'undefined', 'null'])

/** 缓存键必须是非空、长度合理的普通剧集 id。 */
function isSafeCacheKey(id) {
  return typeof id === 'string' && id.trim() !== '' && id.length <= 200 && !UNSAFE_CACHE_KEYS.has(id)
}

/** 读取缓存表（永远是普通对象）。 */
function readCache() {
  const value = storage.get(CACHE_KEY, {})
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

/** 把搜索结果写入本地缓存，供详情页刷新后仍能找到剧与对应规则。 */
function rememberDramas(items, rules) {
  try {
    const cache = readCache()
    const ruleMap = new Map(rules.map((rule) => [rule.id, rule]))
    items.forEach((drama) => {
      // 没有合法 id 的结果不能进缓存：否则所有这类剧都写到同一个 undefined 键下互相覆盖。
      if (!drama || !isSafeCacheKey(drama.id)) {
        return
      }
      const rule = ruleMap.get(drama.ruleId)
      const previous = cache[drama.id]
      const sources = Array.isArray(drama.sources) ? drama.sources : []
      const sourceRules = (sources.length > 0 ? sources.map((source) => ruleMap.get(source.ruleId)) : [rule])
        .filter(Boolean)
        .map((item) => ({
          id: item.id,
          name: item.name,
          siteUrl: item.siteUrl,
          enabled: item.enabled,
          selectors: item.selectors,
        }))
      cache[drama.id] = {
        id: drama.id,
        drama,
        ruleId: drama.ruleId,
        // rule 保留单来源时代的字段，sourceRules 供多来源详情页 / 播放页切换使用
        rule: rule ? { id: rule.id, name: rule.name, siteUrl: rule.siteUrl, enabled: rule.enabled, selectors: rule.selectors } : null,
        rules: sourceRules,
        sourceDetails: previous && previous.sourceDetails && typeof previous.sourceDetails === 'object'
          ? previous.sourceDetails
          : {},
        cachedAt: new Date().toISOString(),
      }
    })
    const entries = Object.values(cache).sort((a, b) => String(b.cachedAt).localeCompare(String(a.cachedAt)))
    const trimmed = {}
    entries.slice(0, CACHE_LIMIT).forEach((entry) => {
      trimmed[entry.id] = entry
    })
    storage.set(CACHE_KEY, trimmed)
  } catch (error) {
    console.warn('搜索缓存写入失败，不影响本次搜索：', error)
  }
}

/** 按 id 读取最近搜索到的剧（刷新页面也能进详情页）。 */
export function getCachedDrama(id) {
  if (!isSafeCacheKey(id)) {
    return null
  }
  const entry = readCache()[id]
  return entry && entry.drama ? entry.drama : null
}

/** 缓存里的规则必须是带 id 的普通对象，否则详情页读 rule.id 会直接白屏。 */
function isValidRule(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value.id === 'string' && value.id !== ''
}

/** 按 id 读取这部剧对应的规则。 */
export function getCachedRule(id) {
  if (!isSafeCacheKey(id)) {
    return null
  }
  const entry = readCache()[id]
  return entry && isValidRule(entry.rule) ? entry.rule : null
}

/** 按 id 读取这部剧的全部来源规则；老缓存没有 rules 字段时退回单条 rule。 */
export function getCachedRules(id) {
  if (!isSafeCacheKey(id)) {
    return []
  }
  const entry = readCache()[id]
  if (!entry) {
    return []
  }
  if (Array.isArray(entry.rules)) {
    const valid = entry.rules.filter(isValidRule)
    if (valid.length > 0) {
      return valid
    }
  }
  return isValidRule(entry.rule) ? [entry.rule] : []
}

/** 读取某个来源已经解析过的季 / 集，用于播放页切换来源。 */
export function getCachedSourceDetail(id, ruleId) {
  if (!isSafeCacheKey(id) || !isSafeCacheKey(ruleId)) {
    return null
  }
  const entry = readCache()[id]
  const details = entry && entry.sourceDetails && typeof entry.sourceDetails === 'object'
    ? entry.sourceDetails
    : {}
  const detail = details[ruleId]
  return detail && Array.isArray(detail.seasons) ? detail : null
}

/**
 * 把详情页解析出的季 / 集按来源回填到搜索缓存。
 * 只更新已有剧目，不改变缓存顺序；没有对应缓存时安安静静跳过。
 */
export function rememberDetail(drama) {
  if (!drama || !isSafeCacheKey(drama.id) || !Array.isArray(drama.seasons)) {
    return false
  }
  const cache = readCache()
  const entry = cache[drama.id]
  if (!entry || !entry.drama || typeof entry.drama !== 'object') {
    return false
  }
  entry.drama = { ...entry.drama, seasons: drama.seasons }
  cache[drama.id] = entry
  return storage.set(CACHE_KEY, cache)
}

/** 记录某个来源的季 / 集结构，供播放页在来源之间切换后仍能定位同一集。 */
export function rememberSourceDetail(id, ruleId, seasons) {
  if (!isSafeCacheKey(id) || !isSafeCacheKey(ruleId) || !Array.isArray(seasons)) {
    return false
  }
  const cache = readCache()
  const entry = cache[id]
  if (!entry || !entry.drama) {
    return false
  }
  const details = entry.sourceDetails && typeof entry.sourceDetails === 'object' ? entry.sourceDetails : {}
  details[ruleId] = { seasons, cachedAt: new Date().toISOString() }
  entry.sourceDetails = details
  cache[id] = entry
  return storage.set(CACHE_KEY, cache)
}

/** 判断一个字段是否有可用于合并的值。 */
function hasValue(value) {
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'string') return value.trim() !== ''
  return Boolean(value)
}

/** 多来源合并键：剧名 + 年份；剧名缺失时退回 id / 详情地址，避免把不同剧错误合并。 */
function dramaGroupKey(drama) {
  const title = (typeof drama.title === 'string' ? drama.title.trim() : '') ||
    String(drama.id || drama.detailUrl || '')
  const year = Number(drama.year) > 0 ? Number(drama.year) : 0
  return `${title.toLocaleLowerCase('zh-CN')}|${year}`
}

/**
 * 搜索：并发请求最多 5 条启用规则，跳过失败规则。
 * 同一部剧（剧名 + 年份相同）来自不同规则时合并为一张卡片，只在多来源时附 sources。
 * 返回 Drama[]；数组上附带 warnings（中文降级提示）和 failedRules 两个辅助字段。
 */
export async function search(keyword, rules = []) {
  const text = typeof keyword === 'string' ? keyword.trim() : ''
  if (!text) {
    return []
  }
  const enabled = (Array.isArray(rules) ? rules : []).filter((rule) => rule && rule.enabled !== false).slice(0, MAX_RULES_PER_SEARCH)

  if (enabled.length === 0) {
    const empty = []
    empty.warnings = ['没有启用的规则，请先到「规则」页导入并启用一条规则。']
    empty.failedRules = 0
    return empty
  }

  const settled = await Promise.allSettled(
    enabled.map((rule) => apiClient.getData('/api/search', { q: text, rule })),
  )

  const groups = new Map()
  const warnings = []
  let failedRules = 0

  settled.forEach((result, index) => {
    const rule = enabled[index]
    if (result.status === 'rejected') {
      failedRules += 1
      const reason = result.reason && result.reason.message ? result.reason.message : '未知错误'
      warnings.push(`规则「${rule.name || '未命名规则'}」解析失败，已跳过：${reason}`)
      console.warn(`规则「${rule.name}」搜索失败：`, result.reason)
      return
    }
    const items = Array.isArray(result.value) ? result.value : []
    items.forEach((drama) => {
      if (!drama || !drama.detailUrl) {
        return
      }
      const source = {
        ruleId: rule.id || '',
        ruleName: rule.name || '未命名规则',
        siteUrl: rule.siteUrl || '',
        detailUrl: drama.detailUrl,
        sourceName: typeof drama.sourceName === 'string' ? drama.sourceName : '',
      }
      const key = dramaGroupKey(drama)
      const existing = groups.get(key)
      if (!existing) {
        groups.set(key, { drama: { ...drama }, sources: [source] })
        return
      }
      // 「不同来源」指不同规则；同一规则返回的多条同名同年份结果只保留第一条
      if (existing.sources.some((item) => item.ruleId === source.ruleId)) {
        return
      }
      existing.sources.push(source)
      // 不同来源的补充信息取第一个非空值；不覆盖用户从首选来源看到的标题与链接
      for (const field of ['coverUrl', 'year', 'region', 'version', 'updateStatus', 'seasons']) {
        if (!hasValue(existing.drama[field]) && hasValue(drama[field])) {
          existing.drama[field] = drama[field]
        }
      }
    })
  })

  const merged = []
  groups.forEach((group) => {
    const drama = group.drama
    // 只有一条来源时保持与旧版完全一致的对象结构，避免影响 T2/T3 既有行为
    if (group.sources.length > 1) {
      drama.sources = group.sources
      drama.sourceCount = group.sources.length
    }
    merged.push(drama)
  })

  merged.warnings = warnings
  merged.failedRules = failedRules
  // 整体失败标志：所有启用规则都失败（不是部分规则降级）。
  // 供 HomePage 区分「整体失败保留旧结果」与「部分失败走 partial-warning」，不改动后端 API 契约。
  merged.allFailed = enabled.length > 0 && failedRules === enabled.length
  rememberDramas(merged, enabled)
  return merged
}

/** 获取详情：后端返回 Season[]，这里回填到 Drama 上。 */
export async function getDetail(drama, rule) {
  if (!drama || !drama.detailUrl) {
    throw new Error('这部剧没有详情地址，请检查规则里的搜索链接选择器。')
  }
  if (!rule) {
    throw new Error('没有找到对应的规则，请到「规则」页检查规则是否已启用。')
  }
  const seasons = await apiClient.getData('/api/detail', { url: drama.detailUrl, rule })
  if (!Array.isArray(seasons)) {
    throw new Error('详情数据格式不正确，请稍后重试。')
  }
  return { ...drama, seasons }
}

/**
 * 解析某一集的播放直链。集里若已带直链则直接用，省掉一次请求。
 * 规则解析出的地址来自第三方页面，交给 video 元素前必须再做一次安全校验：
 * 只接受公网 http(s) 直链，拒绝内网 / 本机 / 云元数据地址与脚本协议。
 */
export async function resolvePlayUrl(episode, rule) {
  if (!episode) {
    throw new Error('没有找到这一集，请返回详情页重试。')
  }
  if (typeof episode.playUrl === 'string' && episode.playUrl) {
    const checked = validateMediaUrl(episode.playUrl)
    if (!checked.ok) {
      throw new Error('这一集的播放地址不符合安全要求，已拒绝打开；请检查规则里的播放选择器。')
    }
    return checked.url
  }
  if (!episode.detailUrl) {
    throw new Error('这一集没有播放地址，请检查规则里的分集链接选择器。')
  }
  if (!rule) {
    throw new Error('没有找到对应的规则，请到「规则」页检查规则是否已启用。')
  }
  const playUrl = await apiClient.getData('/api/play', { url: episode.detailUrl, rule })
  if (typeof playUrl !== 'string' || !playUrl) {
    throw new Error('没有找到可播放的视频地址，请检查规则里的播放选择器。')
  }
  const checked = validateMediaUrl(playUrl)
  if (!checked.ok) {
    throw new Error('规则解析出的播放地址不符合安全要求，已拒绝打开；请检查规则里的播放选择器。')
  }
  return checked.url
}

/** 保存播放上下文，刷新播放器页面后仍能定位剧 / 规则 / 分集。 */
export function savePlaybackContext(context) {
  try {
    storage.set(CONTEXT_KEY, context || {})
  } catch (error) {
    console.warn('播放上下文保存失败：', error)
  }
}

/** 读取播放上下文。 */
export function loadPlaybackContext() {
  const value = storage.get(CONTEXT_KEY, null)
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

const contentService = {
  search,
  getDetail,
  resolvePlayUrl,
  getCachedDrama,
  getCachedRule,
  getCachedRules,
  getCachedSourceDetail,
  rememberDetail,
  rememberSourceDetail,
  savePlaybackContext,
  loadPlaybackContext,
}
export default contentService
