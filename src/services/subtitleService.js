import storage from './storage.js'
import { nowIso } from '../models/schemas.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'

/**
 * 字幕轨服务：只管理「用户自己提供的字幕地址」和「每集选中的轨道」。
 *
 * - 应用不内置任何字幕源，不下载、不托管字幕内容；
 * - 字幕地址与视频直链用同一套 http(s) 安全校验；
 * - 只把轨道 URL（不是字幕内容）写进 localStorage。
 */

const MANUAL_URLS_KEY = 'subtitleUrls'
export const MAX_MANUAL_URLS = 20
export const SUBTITLE_DISCLAIMER = '请仅添加你有权限使用的字幕地址。应用不内置、不下载或托管字幕内容。'

/** 每集字幕选择的存储键（storage 会自动补 drama_hub: 前缀）。 */
export function buildSubtitleKey(dramaId, season, episode) {
  return `subtitle:${dramaId || ''}:${Number(season) || 0}:${Number(episode) || 0}`
}

/** 解码文件名；遇到残缺的百分号编码时保留原文，不让整条标签退化成「手动字幕」。 */
function decodeFileName(segment) {
  try {
    return decodeURIComponent(segment)
  } catch (error) {
    return segment
  }
}

/** 从字幕直链里取一个可读的短名字。 */
export function labelFromUrl(url) {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = segments.length > 0 ? decodeFileName(segments[segments.length - 1]) : ''
    const label = last && last !== '/' ? last : parsed.hostname
    // 超长文件名直接切断会让多条轨道看起来一模一样；保留省略号提示还有后半段。
    return label.length > 60 ? `${label.slice(0, 59)}…` : label
  } catch (error) {
    return '手动字幕'
  }
}

/** 构造一条统一结构的字幕轨。 */
export function trackFromUrl(url, options = {}) {
  const cleanUrl = typeof url === 'string' ? url.trim() : ''
  const config = options && typeof options === 'object' && !Array.isArray(options) ? options : {}
  const label = typeof config.label === 'string' && config.label.trim() ? config.label.trim() : labelFromUrl(cleanUrl)
  const lang = typeof config.lang === 'string' && config.lang.trim() ? config.lang.trim() : ''
  return {
    id: cleanUrl,
    url: cleanUrl,
    label,
    lang,
    source: config.source === 'manual' ? 'manual' : 'episode',
  }
}

/** 读取手动添加的字幕地址，永远是去重后的字符串数组。 */
export function listManualUrls() {
  const raw = storage.get(MANUAL_URLS_KEY, [])
  const items = Array.isArray(raw) ? raw : []
  const seen = new Set()
  const result = []
  items.forEach((item) => {
    if (typeof item !== 'string') {
      return
    }
    const checked = validateMediaUrl(item)
    if (!checked.ok) {
      return
    }
    const key = checked.url.toLowerCase()
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    result.push(checked.url)
  })
  return result.slice(0, MAX_MANUAL_URLS)
}

/**
 * 手动添加一条字幕地址。
 * @returns {{ ok: boolean, url: string, message: string }} 结果与中文提示
 */
export function addManualUrl(rawUrl) {
  const checked = validateMediaUrl(rawUrl)
  if (!checked.ok) {
    return { ok: false, url: '', message: checked.message }
  }
  const current = listManualUrls()
  if (current.some((url) => url.toLowerCase() === checked.url.toLowerCase())) {
    return { ok: false, url: checked.url, message: '这条字幕地址已经添加过了。' }
  }
  if (current.length >= MAX_MANUAL_URLS) {
    return { ok: false, url: '', message: `最多保存 ${MAX_MANUAL_URLS} 条字幕地址，请先删除不用的地址。` }
  }
  const next = [...current, checked.url]
  if (!storage.set(MANUAL_URLS_KEY, next)) {
    return { ok: false, url: '', message: '字幕地址保存失败，请检查浏览器存储设置后重试。' }
  }
  return { ok: true, url: checked.url, message: '字幕地址已添加，正在尝试加载。' }
}

/** 删除一条手动添加的字幕地址。 */
export function removeManualUrl(rawUrl) {
  const checked = validateMediaUrl(rawUrl)
  // 与列表中的规范化地址比较：大小写或默认端口写法不同也应视为同一条。
  const text = checked.ok
    ? checked.url.toLowerCase()
    : typeof rawUrl === 'string' ? rawUrl.trim().toLowerCase() : ''
  const current = listManualUrls()
  const next = current.filter((url) => url.toLowerCase() !== text)
  if (next.length === current.length) {
    return { ok: false, message: '没有找到这条字幕地址。' }
  }
  if (!storage.set(MANUAL_URLS_KEY, next)) {
    return { ok: false, message: '删除失败，请检查浏览器存储设置后重试。' }
  }
  return { ok: true, message: '已删除这条字幕地址。' }
}

/** 读取某一集选中的字幕 URL；没选或已失效时返回空字符串。 */
export function getSelection(dramaId, season, episode) {
  const raw = storage.get(buildSubtitleKey(dramaId, season, episode), '')
  const candidates = []
  if (typeof raw === 'string') {
    candidates.push(raw)
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.url === 'string') {
    candidates.push(raw.url)
  }
  for (const candidate of candidates) {
    // 用与轨道列表相同的规范化结果，避免大小写 / 默认端口差异让选中项莫名失效。
    const checked = validateMediaUrl(candidate)
    if (checked.ok) {
      return checked.url
    }
  }
  return ''
}

/** 保存某一集选中的字幕 URL；传空字符串表示关闭字幕。 */
export function saveSelection(dramaId, season, episode, rawUrl) {
  const text = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!text) {
    return storage.set(buildSubtitleKey(dramaId, season, episode), '')
  }
  const checked = validateMediaUrl(text)
  if (!checked.ok) {
    return false
  }
  const value = { url: checked.url, selectedAt: nowIso() }
  return storage.set(buildSubtitleKey(dramaId, season, episode), value)
}

/**
 * 把详情 / 播放解析结果里的字幕字段与手动地址合并成统一轨道列表。
 * 识别 subtitles / subtitleTracks / subtitle 三种字段；数组项可含 url、label、lang。
 * @returns {{ tracks: Array, rejected: number }} 轨道列表与被忽略的不安全地址数量
 */
export function normalizeSubtitleTracks(episode, manualUrls = []) {
  const tracks = []
  const seen = new Set()
  let rejected = 0

  function addCandidate(candidate, source) {
    let url = ''
    let config = {}
    if (typeof candidate === 'string') {
      url = candidate
    } else if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      url = typeof candidate.url === 'string'
        ? candidate.url
        : typeof candidate.src === 'string' ? candidate.src : ''
      config = candidate
    }
    if (!url) {
      return
    }
    const checked = validateMediaUrl(url)
    if (!checked.ok) {
      rejected += 1
      return
    }
    const key = checked.url.toLowerCase()
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    tracks.push(trackFromUrl(checked.url, {
      label: config.label || config.name || '',
      lang: config.lang || config.language || '',
      source,
    }))
  }

  const source = episode && typeof episode === 'object' && !Array.isArray(episode) ? episode : {}
  const fields = [source.subtitles, source.subtitleTracks, source.subtitle]
  fields.forEach((field) => {
    if (Array.isArray(field)) {
      field.forEach((item) => addCandidate(item, 'episode'))
    } else if (field) {
      addCandidate(field, 'episode')
    }
  })

  const manual = Array.isArray(manualUrls) ? manualUrls : []
  manual.forEach((url) => addCandidate(url, 'manual'))

  return { tracks, rejected }
}

const subtitleService = {
  buildSubtitleKey,
  labelFromUrl,
  trackFromUrl,
  listManualUrls,
  addManualUrl,
  removeManualUrl,
  getSelection,
  saveSelection,
  normalizeSubtitleTracks,
}
export default subtitleService
