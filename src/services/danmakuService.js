import storage from './storage.js'
import { nowIso } from '../models/schemas.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'

/**
 * 弹幕服务（P1c）：只管理「用户自己提供的弹幕源」和「弹幕显示设置」。
 *
 * 合规边界：
 * - 应用不内置任何弹幕站点，不自动从视频站点抓取，不遥测；
 * - 用户手动填写的 http(s) 地址与视频/字幕共用同一套安全校验；
 * - 本地文件只在内存里保存解析结果，localStorage 里只存来源名称与设置；
 * - 远程弹幕只在用户主动添加地址后按需读取一次（等同字幕轨加载），结果缓存在内存。
 *
 * 所有对外返回的错误都是中文提示，损坏数据一律回退默认值，绝不抛给页面。
 */

/** 界面固定合规提示，不内置、不下载、不托管、不遥测。 */
export const DANMAKU_DISCLAIMER =
  '弹幕由你自行添加，应用不内置、不下载、不托管任何弹幕内容。请仅使用你有权限的弹幕来源。'

/** 每集最多 10 个弹幕源（URL 与本地文件合计），URL 去重。 */
export const MAX_DANMAKU_SOURCES = 10

/** 设置键：storage 会自动补 drama_hub: 前缀 → drama_hub:danmaku:settings。 */
export const DANMAKU_SETTINGS_KEY = 'danmaku:settings'
export const DANMAKU_AREAS = ['scroll', 'top', 'bottom']
export const DANMAKU_FONT_MIN = 14
export const DANMAKU_FONT_MAX = 32
export const DANMAKU_OPACITY_MIN = 0.2
export const DANMAKU_OPACITY_MAX = 1
export const DANMAKU_COUNT_MIN = 10
export const DANMAKU_COUNT_MAX = 150

/** 单个弹幕源最多保留的条目数，避免异常文件把内存撑爆。 */
export const DANMAKU_ITEM_LIMIT = 3000
const MAX_DANMAKU_TEXT = 200
/** 单条弹幕时间上限：超过一天的时间戳不是正常剧集内容，按无效条目跳过。 */
export const MAX_DANMAKU_SECONDS = 24 * 60 * 60
const MAX_LOCAL_FILE_BYTES = 2 * 1024 * 1024
const SAFE_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** 本地文件内容只在本会话内存中，不写 localStorage。 */
const localContentCache = new Map()
/** 远程地址解析结果缓存（含进行中的 Promise），刷新页面即失效。 */
const remoteContentCache = new Map()

/** 把任意值收敛到 [min, max] 区间；非法值回退默认值。 */
function clampNumber(value, min, max, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) {
    return fallback
  }
  return Math.min(max, Math.max(min, number))
}

/** 判断是不是普通对象。 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 弹幕显示设置的默认值：默认关闭，不打扰未添加弹幕的用户。 */
export function createDefaultDanmakuSettings() {
  return {
    enabled: false,
    opacity: 0.85,
    fontSize: 20,
    area: 'scroll',
    blockedKeywords: '',
    maxCount: 60,
    updatedAt: '',
  }
}

/** 用默认值补齐缺字段并纠正类型，脏数据不会带崩页面。 */
export function normalizeDanmakuSettings(raw) {
  const defaults = createDefaultDanmakuSettings()
  if (!isPlainObject(raw)) {
    return defaults
  }
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    opacity: clampNumber(raw.opacity, DANMAKU_OPACITY_MIN, DANMAKU_OPACITY_MAX, defaults.opacity),
    fontSize: Math.round(clampNumber(raw.fontSize, DANMAKU_FONT_MIN, DANMAKU_FONT_MAX, defaults.fontSize)),
    area: DANMAKU_AREAS.includes(raw.area) ? raw.area : defaults.area,
    blockedKeywords:
      typeof raw.blockedKeywords === 'string' ? raw.blockedKeywords.slice(0, 200) : defaults.blockedKeywords,
    maxCount: Math.round(clampNumber(raw.maxCount, DANMAKU_COUNT_MIN, DANMAKU_COUNT_MAX, defaults.maxCount)),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : defaults.updatedAt,
  }
}

/** 读取弹幕设置，永远是完整对象。 */
export function getSettings() {
  return normalizeDanmakuSettings(storage.get(DANMAKU_SETTINGS_KEY, null))
}

/**
 * 局部更新设置并立即写盘。
 * @returns {{ ok: boolean, message: string, settings: object }} 结果与中文提示
 */
export function saveSettings(patch) {
  const extra = isPlainObject(patch) ? patch : {}
  const current = getSettings()
  const next = normalizeDanmakuSettings({ ...current, ...extra, updatedAt: nowIso() })
  if (!storage.set(DANMAKU_SETTINGS_KEY, next)) {
    return { ok: false, message: '弹幕设置保存失败，请检查浏览器存储设置后重试。', settings: current }
  }
  return { ok: true, message: '弹幕设置已保存。', settings: next }
}

/** 每集弹幕源的存储键（storage 会自动补 drama_hub: 前缀）。 */
export function buildDanmakuSourcesKey(dramaId, season, episode) {
  return `danmaku:sources:${dramaId || ''}:${Number(season) || 0}:${Number(episode) || 0}`
}

/** 解码文件名片段；残缺的百分号编码保留原文，不让整条来源退化成默认名。 */
function decodeNameSegment(segment) {
  try {
    return decodeURIComponent(segment)
  } catch (error) {
    return segment
  }
}

/** 从弹幕地址里取一个可读的短名字。 */
export function labelFromUrl(url) {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = segments.length > 0 ? decodeNameSegment(segments[segments.length - 1]) : ''
    const label = last && last !== '/' ? last : parsed.hostname
    return label.slice(0, 80)
  } catch (error) {
    return '弹幕地址'
  }
}

/** 本地文件内容在内存里的键：与来源存储键同源，刷新页面即失效。 */
function localContentKey(dramaId, season, episode, name) {
  return `${buildDanmakuSourcesKey(dramaId, season, episode)}::${name}`
}

/** 把一条脏来源记录规整成统一结构；不安全的 URL 直接丢弃。 */
function normalizeSource(raw) {
  if (!isPlainObject(raw)) {
    return null
  }
  const addedAt = typeof raw.addedAt === 'string' ? raw.addedAt : nowIso()
  if (raw.kind === 'local') {
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : ''
    if (!name) {
      return null
    }
    return { id: `local:${name}`, kind: 'local', name, addedAt }
  }
  const checked = validateMediaUrl(raw.url)
  if (!checked.ok) {
    return null
  }
  return {
    id: checked.url,
    kind: 'url',
    url: checked.url,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : labelFromUrl(checked.url),
    addedAt,
  }
}

/** 读取某一集的弹幕源，永远返回去重后的数组，最多 10 条。 */
export function listSources(dramaId, season, episode) {
  const raw = storage.get(buildDanmakuSourcesKey(dramaId, season, episode), [])
  if (!Array.isArray(raw)) {
    return []
  }
  const seen = new Set()
  const result = []
  raw.forEach((item) => {
    const source = normalizeSource(item)
    if (!source || seen.has(source.id)) {
      return
    }
    seen.add(source.id)
    result.push(source)
  })
  return result.slice(0, MAX_DANMAKU_SOURCES)
}

/**
 * 添加一条弹幕地址：安全校验、去重、10 条上限。
 * @returns {{ ok: boolean, message: string, sources: Array }} 结果与中文提示
 */
export function addUrlSource(dramaId, season, episode, rawUrl) {
  const key = buildDanmakuSourcesKey(dramaId, season, episode)
  const current = listSources(dramaId, season, episode)
  const checked = validateMediaUrl(rawUrl)
  if (!checked.ok) {
    return { ok: false, message: checked.message, sources: current }
  }
  if (current.some((source) => source.kind === 'url' && source.url.toLowerCase() === checked.url.toLowerCase())) {
    return { ok: false, message: '这条弹幕地址已经添加过了。', sources: current }
  }
  if (current.length >= MAX_DANMAKU_SOURCES) {
    return {
      ok: false,
      message: `每集最多添加 ${MAX_DANMAKU_SOURCES} 个弹幕源，请先删除不用的。`,
      sources: current,
    }
  }
  const next = [
    ...current,
    { id: checked.url, kind: 'url', url: checked.url, name: labelFromUrl(checked.url), addedAt: nowIso() },
  ]
  if (!storage.set(key, next)) {
    return { ok: false, message: '弹幕源保存失败，请检查浏览器存储设置后重试。', sources: current }
  }
  return { ok: true, message: '弹幕地址已添加，正在加载。', sources: next }
}

/** 删除一个弹幕源；本地文件的内存内容同时释放。 */
export function removeSource(dramaId, season, episode, sourceId) {
  const key = buildDanmakuSourcesKey(dramaId, season, episode)
  const current = listSources(dramaId, season, episode)
  const target = current.find((source) => source.id === sourceId)
  if (!target) {
    return { ok: false, message: '没有找到这个弹幕源。', sources: current }
  }
  const next = current.filter((source) => source.id !== sourceId)
  if (!storage.set(key, next)) {
    return { ok: false, message: '删除失败，请检查浏览器存储设置后重试。', sources: current }
  }
  if (target.kind === 'local') {
    localContentCache.delete(localContentKey(dramaId, season, episode, target.name))
  }
  return { ok: true, message: '已删除该弹幕源。', sources: next }
}

/** 把「逗号 / 中文逗号」分隔的屏蔽词拆成小写数组，并去掉重复词。 */
export function parseKeywords(raw) {
  if (typeof raw !== 'string') {
    return []
  }
  const seen = new Set()
  const result = []
  raw.split(/[,，]/).forEach((piece) => {
    const word = piece.trim().toLocaleLowerCase()
    if (!word || seen.has(word)) {
      return
    }
    seen.add(word)
    result.push(word)
  })
  return result
}

/**
 * 屏蔽词是否需要提交。
 * 控件里回车与失焦都会触发提交，而父组件的 props 更新可能慢一拍；
 * 组件用「上次已提交值」比较本函数，避免同一次编辑连写两次本地记录与重复播报。
 */
export function shouldCommitKeywords(next, previous) {
  const value = typeof next === 'string' ? next.trim() : ''
  const before = typeof previous === 'string' ? previous.trim() : ''
  return value !== before
}

/** 按屏蔽词过滤弹幕，大小写不敏感；无关键词时原样返回。 */
export function filterDanmakuItems(items, settings) {
  const source = Array.isArray(items) ? items : []
  const keywords = parseKeywords(settings && settings.blockedKeywords)
  if (keywords.length === 0) {
    return source
  }
  return source.filter((item) => {
    const text = String(item.text || '').toLocaleLowerCase()
    return !keywords.some((word) => text.includes(word))
  })
}

/** 把一条原始弹幕规整成 { time, text, color }；非法条目返回 null。 */
function normalizeDanmakuItem(raw) {
  if (!isPlainObject(raw)) {
    return null
  }
  let time = raw.time === undefined || raw.time === null ? raw.t : raw.time
  if (typeof time === 'string' && time.trim() !== '') {
    time = Number(time.trim())
  }
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
    return null
  }
  let text = raw.text === undefined || raw.text === null ? raw.content : raw.text
  if (typeof text !== 'string') {
    text = text === undefined || text === null ? '' : String(text)
  }
  text = text.trim()
  if (!text) {
    return null
  }
  if (text.length > MAX_DANMAKU_TEXT) {
    text = `${text.slice(0, MAX_DANMAKU_TEXT)}…`
  }
  const rawColor = typeof raw.color === 'string' ? raw.color.trim() : ''
  const color = SAFE_COLOR.test(rawColor) ? rawColor : ''
  // 先取整再检查：1e308 这类超大值乘 100 后会变成 Infinity，
  // 一旦进入列表就会出现时间无穷的弹幕，排序与定位都失去意义。
  const rounded = Math.round(time * 100) / 100
  if (!Number.isFinite(rounded) || rounded > MAX_DANMAKU_SECONDS) {
    return null
  }
  return { time: rounded, text, color }
}

/** 先按时间排序再限量：超出上限时保留最早出现的弹幕，而不是先到先得的来源顺序。 */
export function sortAndLimitDanmakuItems(items, limit = DANMAKU_ITEM_LIMIT) {
  const source = Array.isArray(items) ? items : []
  return source.slice().sort((left, right) => left.time - right.time).slice(0, limit)
}

/** 解析成功的中文提示；无效条目数必须如实带出，不能因为格式自动识别而丢掉。 */
function parsedMessage(count, rejected, nameHint) {
  const prefix = nameHint ? `已解析 ${nameHint} ` : '已解析 '
  const extra = rejected > 0 ? `，忽略 ${rejected} 条无效弹幕` : ''
  return `${prefix}${count} 条弹幕${extra}。`
}

/** 给解析结果统一排序、限量，并给出中文提示。 */
function finishParse(items, rejected, nameHint) {
  if (items.length === 0) {
    return { ok: false, items: [], rejected: 0, message: '没有解析出有效弹幕，请检查 time 与 text 字段。' }
  }
  const limited = sortAndLimitDanmakuItems(items)
  return { ok: true, items: limited, rejected, message: parsedMessage(limited.length, rejected, nameHint) }
}

/** 解析 JSON 弹幕：[{ time: 秒, text: '内容', color: '#fff' }]。 */
export function parseDanmakuJson(text) {
  let data = null
  try {
    data = JSON.parse(text)
  } catch (error) {
    return { ok: false, items: [], message: '弹幕 JSON 格式不正确，请检查文件内容。' }
  }
  let list = null
  if (Array.isArray(data)) {
    list = data
  } else if (isPlainObject(data)) {
    if (Array.isArray(data.danmaku)) {
      list = data.danmaku
    } else if (Array.isArray(data.items)) {
      list = data.items
    }
  }
  if (!list) {
    return { ok: false, items: [], message: '弹幕 JSON 需要是数组，例如 [{ "time": 1, "text": "内容" }]。' }
  }
  const items = []
  let rejected = 0
  list.forEach((raw) => {
    const item = normalizeDanmakuItem(raw)
    if (item) {
      items.push(item)
    } else {
      rejected += 1
    }
  })
  return finishParse(items, rejected, '')
}

/** 解析 B站风格 XML 弹幕：<i><p t="秒">文本</p></i>。 */
export function parseDanmakuXml(text) {
  if (typeof DOMParser === 'undefined') {
    return { ok: false, items: [], message: '当前环境不支持解析 XML 弹幕文件。' }
  }
  let doc = null
  try {
    doc = new DOMParser().parseFromString(text, 'application/xml')
  } catch (error) {
    return { ok: false, items: [], message: '弹幕 XML 格式不正确，请检查文件内容。' }
  }
  if (!doc || doc.getElementsByTagName('parsererror').length > 0 || doc.querySelector('parsererror')) {
    return { ok: false, items: [], message: '弹幕 XML 格式不正确，请检查文件内容。' }
  }
  const nodes = Array.from(doc.getElementsByTagName('p'))
  if (nodes.length === 0) {
    return { ok: false, items: [], message: 'XML 里没有找到 <p> 弹幕节点。' }
  }
  const items = []
  let rejected = 0
  nodes.forEach((node) => {
    const attrT = node.getAttribute('t')
    const attrP = node.getAttribute('p')
    let seconds = attrT
    const raw = { time: seconds, text: node.textContent || '' }
    if (attrP) {
      const fields = String(attrP).split(',')
      if ((seconds === null || seconds === '') && fields.length > 0) {
        raw.time = fields[0]
      }
      // B站 p 属性格式：时间,模式,字号,颜色(十进制),…，颜色在第 4 段（下标 3）。
      // 空字段 / 负数 / 超范围值都不是合法颜色：早期直接 Number('')===0 会把普通弹幕误标成黑色。
      const colorField = (fields[3] || '').trim()
      if (SAFE_COLOR.test(colorField)) {
        // 部分导出工具直接写十六进制颜色，如 #ff0000 / #f00。
        raw.color = colorField.toLowerCase()
      } else {
        const decimalColor = /^\d+$/.test(colorField) ? Number(colorField) : NaN
        if (Number.isSafeInteger(decimalColor) && decimalColor >= 0 && decimalColor <= 0xffffff) {
          raw.color = `#${decimalColor.toString(16).padStart(6, '0')}`
        }
      }
    }
    // 有些 XML 用独立的 color 属性而不是 p[3]；只在 p[3] 没给出合法颜色时采用。
    if (!raw.color) {
      const standaloneColor = (node.getAttribute('color') || '').trim()
      if (SAFE_COLOR.test(standaloneColor)) {
        raw.color = standaloneColor.toLowerCase()
      }
    }
    const item = normalizeDanmakuItem(raw)
    if (item) {
      items.push(item)
    } else {
      rejected += 1
    }
  })
  return finishParse(items, rejected, '')
}

/** 自动识别 JSON / XML 两种格式；首选失败时再试另一种，绝不抛错。 */
export function parseDanmakuText(text, nameHint = '') {
  const content = typeof text === 'string' ? text.trim() : ''
  if (!content) {
    return { ok: false, items: [], message: '弹幕文件是空的。' }
  }
  const looksXml = content.startsWith('<') && !content.startsWith('[') && !content.startsWith('{')
  const primary = looksXml ? parseDanmakuXml(content) : parseDanmakuJson(content)
  if (primary.ok) {
    return {
      ok: true,
      items: primary.items,
      rejected: primary.rejected || 0,
      message: parsedMessage(primary.items.length, primary.rejected || 0, nameHint),
    }
  }
  const fallback = looksXml ? parseDanmakuJson(content) : parseDanmakuXml(content)
  if (fallback.ok) {
    return {
      ok: true,
      items: fallback.items,
      rejected: fallback.rejected || 0,
      message: parsedMessage(fallback.items.length, fallback.rejected || 0, nameHint),
    }
  }
  return primary
}

/** 用 FileReader 读取本地文件，不上传、不联网。 */
function readLocalFile(file) {
  return new Promise((resolve) => {
    if (!file || typeof file !== 'object' || typeof file.name !== 'string') {
      resolve({ ok: false, items: [], message: '没有选择文件，请重试。' })
      return
    }
    const name = file.name.trim()
    if (!/\.(xml|json)$/i.test(name)) {
      resolve({ ok: false, items: [], message: '只支持 .xml 或 .json 格式的弹幕文件。' })
      return
    }
    if (typeof file.size === 'number' && file.size > MAX_LOCAL_FILE_BYTES) {
      resolve({ ok: false, items: [], message: '弹幕文件不能超过 2MB，请先精简内容。' })
      return
    }
    if (typeof FileReader === 'undefined') {
      resolve({ ok: false, items: [], message: '当前浏览器不支持读取本地文件。' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      const parsed = parseDanmakuText(text, name)
      resolve(parsed)
    }
    reader.onerror = () => resolve({ ok: false, items: [], message: '读取本地弹幕文件失败，请重试。' })
    try {
      reader.readAsText(file, 'utf-8')
    } catch (error) {
      resolve({ ok: false, items: [], message: '读取本地弹幕文件失败，请重试。' })
    }
  })
}

/**
 * 导入本地弹幕文件：解析结果只存内存，localStorage 里只记来源名称。
 */
export async function importLocalFile(dramaId, season, episode, file) {
  const current = listSources(dramaId, season, episode)
  const read = await readLocalFile(file)
  if (!read.ok) {
    return { ok: false, message: read.message, sources: current }
  }
  const name = typeof file.name === 'string' ? file.name.trim().slice(0, 120) : ''
  const id = `local:${name}`
  const existingIndex = current.findIndex((source) => source.id === id)
  if (existingIndex < 0 && current.length >= MAX_DANMAKU_SOURCES) {
    return {
      ok: false,
      message: `每集最多添加 ${MAX_DANMAKU_SOURCES} 个弹幕源，请先删除不用的。`,
      sources: current,
    }
  }
  const source = { id, kind: 'local', name, addedAt: nowIso() }
  const next = existingIndex >= 0 ? current.map((item, index) => (index === existingIndex ? source : item)) : [...current, source]
  if (!storage.set(buildDanmakuSourcesKey(dramaId, season, episode), next)) {
    return { ok: false, message: '弹幕源保存失败，请检查浏览器存储设置后重试。', sources: current }
  }
  localContentCache.set(localContentKey(dramaId, season, episode, name), read.items)
  const verb = existingIndex >= 0 ? '已更新' : '已导入'
  return { ok: true, message: `${verb}本地弹幕 ${name}，共 ${read.items.length} 条。`, sources: next }
}

/** 读取用户手动添加的远程弹幕地址；带 8 秒超时，不发送凭据。 */
function fetchRemoteText(url) {
  return new Promise((resolve) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null
    const fail = (message) => {
      if (timer !== null) {
        clearTimeout(timer)
      }
      resolve({ ok: false, message })
    }
    if (typeof fetch !== 'function') {
      fail('当前浏览器不支持加载网络弹幕，请改用本地文件导入。')
      return
    }
    fetch(url, { signal: controller ? controller.signal : undefined, credentials: 'omit' })
      .then((response) => {
        if (!response.ok) {
          fail('弹幕地址加载失败，请检查地址是否有效。')
          return null
        }
        return response.text()
      })
      .then((text) => {
        if (text === null) {
          return
        }
        if (timer !== null) {
          clearTimeout(timer)
        }
        resolve({ ok: true, text })
      })
      .catch(() => fail('弹幕地址加载失败，可能是网络不可用或地址不允许跨域访问。'))
  })
}

/**
 * 读取并解析一个远程弹幕源，结果缓存在内存；同一地址只读取一次。
 * @returns {Promise<{ ok: boolean, items: Array, message: string }>}
 */
export function fetchSourceItems(url) {
  const cached = remoteContentCache.get(url)
  if (cached) {
    return cached
  }
  const pending = fetchRemoteText(url).then((read) => {
    if (!read.ok) {
      // 失败不缓存：网络暂时不可用时，用户点重试就能重新拉取同一地址。
      remoteContentCache.delete(url)
      return { ok: false, items: [], message: read.message }
    }
    const parsed = parseDanmakuText(read.text)
    const result = parsed.ok
      ? { ok: true, items: parsed.items, message: parsed.message }
      : { ok: false, items: [], message: parsed.message }
    remoteContentCache.set(url, Promise.resolve(result))
    return result
  })
  remoteContentCache.set(url, pending)
  return pending
}

/**
 * 汇总某一集的全部弹幕：本地内容取内存，远程地址按需读取。
 * @returns {Promise<{ sources: Array, items: Array, statuses: object }>}
 */
export async function loadEpisodeDanmaku(dramaId, season, episode) {
  const sources = listSources(dramaId, season, episode)
  const items = []
  const statuses = {}
  await Promise.all(
    sources.map(async (source) => {
      if (source.kind === 'local') {
        const cached = localContentCache.get(localContentKey(dramaId, season, episode, source.name)) || []
        statuses[source.id] = cached.length > 0
          ? { status: 'ready', message: `已加载 ${cached.length} 条弹幕。` }
          : { status: 'warning', message: '本地弹幕内容仅保存在当前会话，请重新导入文件。' }
        items.push(...cached)
        return
      }
      const result = await fetchSourceItems(source.url)
      statuses[source.id] = result.ok
        ? { status: 'ready', message: `已加载 ${result.items.length} 条弹幕。` }
        : { status: 'error', message: result.message }
      if (result.ok) {
        items.push(...result.items)
      }
    }),
  )
  const tagged = sortAndLimitDanmakuItems(items).map((item, index) => ({
    ...item,
    id: `${index}::${item.time}::${item.text}`,
  }))
  return { sources, items: tagged, statuses }
}

const danmakuService = {
  DANMAKU_DISCLAIMER,
  MAX_DANMAKU_SOURCES,
  DANMAKU_SETTINGS_KEY,
  DANMAKU_AREAS,
  createDefaultDanmakuSettings,
  normalizeDanmakuSettings,
  getSettings,
  saveSettings,
  buildDanmakuSourcesKey,
  listSources,
  addUrlSource,
  removeSource,
  parseKeywords,
  shouldCommitKeywords,
  filterDanmakuItems,
  parseDanmakuJson,
  parseDanmakuXml,
  parseDanmakuText,
  sortAndLimitDanmakuItems,
  importLocalFile,
  fetchSourceItems,
  loadEpisodeDanmaku,
}
export default danmakuService
