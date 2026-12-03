import * as cheerio from 'cheerio'

/**
 * cheerio 解析层：把规则的「CSS 选择器」和「CSS选择器@属性」统一解释成文本 / 链接。
 * 解析失败一律抛中文 ParserError，交给路由转成统一响应。
 */

export class ParserError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ParserError'
  }
}

/** 判断是不是 URL 类属性，需要按当前页面地址补全相对路径。 */
function isUrlAttribute(attribute) {
  return attribute === 'href' || attribute === 'src' || attribute === 'url' || attribute === 'poster'
}

/** 把选择器表达式拆成 { css, attr }；"text" 表示取当前节点文本。 */
function splitExpression(expression) {
  const text = typeof expression === 'string' ? expression.trim() : ''
  const at = text.lastIndexOf('@')
  if (at > 0) {
    const attribute = text.slice(at + 1).trim()
    if (/^[a-zA-Z_:][\w:.-]*$/.test(attribute)) {
      return { css: text.slice(0, at).trim(), attr: attribute.toLowerCase() }
    }
  }
  return { css: text, attr: '' }
}

/** 文本压掉多余空白；属性值只去掉首尾空格。 */
function normalizeValue(value, attributeMode) {
  if (typeof value !== 'string') {
    return ''
  }
  return attributeMode ? value.trim() : value.replace(/\s+/g, ' ').trim()
}

/**
 * 相对地址转绝对地址。只允许 http(s)，视频额外允许 data:video/...。
 */
export function resolveUrl(value, baseUrl, allowData = false) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) {
    return ''
  }
  try {
    const url = new URL(text, baseUrl || 'https://example.com/')
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.toString()
    }
    if (allowData && url.protocol === 'data:' && /^data:video\//i.test(text)) {
      return text
    }
  } catch (error) {
    return ''
  }
  return ''
}

/** 在给定节点范围内安全查找，cheerio 选择器语法错误时给中文提示。 */
function findNodes($, scope, selector) {
  if (typeof selector !== 'string' || selector.trim() === '') {
    return $()
  }
  try {
    const nodes = scope ? $(scope).find(selector) : $(selector)
    if (scope && nodes.length === 0 && $(scope).is(selector)) {
      return $(scope)
    }
    return nodes
  } catch (error) {
    throw new ParserError(`选择器写法不正确：${selector}。请检查规则中的 CSS 选择器。`)
  }
}

/**
 * 按一个表达式读取值。
 * @param {Function} $ cheerio 实例
 * @param {object|null} scope 查找范围，null 表示整篇文档
 * @param {string} expression 例如 "h3 a"、"h3 a@href"、"text"
 * @param {string} baseUrl 当前页面地址，用于补全相对链接
 * @param {boolean} allowData 视频地址是否允许 data:video
 * @returns {string} 解析出的文本或绝对地址，取不到时返回 ''
 */
export function readValue($, scope, expression, baseUrl = '', allowData = false) {
  const { css, attr } = splitExpression(expression)
  if (!css) {
    return ''
  }
  const attributeMode = Boolean(attr) && attr !== 'text'
  const scopeNode = scope ? $(scope).first() : null

  // "text" 用当前节点的直属文本，避免把子元素（分集）的文字也一起吞进来；
  // 若直属文本为空，再退回完整文本，兼容标题放在子标签里的页面。
  if (css === 'text' && scopeNode) {
    const ownText = scopeNode
      .contents()
      .filter((index, child) => child.type === 'text')
      .text()
      .replace(/\s+/g, ' ')
      .trim()
    return ownText || normalizeValue(scopeNode.text(), false)
  }

  let node = null
  if (!css || css === 'text' || css === ':self' || css === '*') {
    node = scopeNode || $('body').first()
  } else {
    node = findNodes($, scope, css).first()
  }
  if (!node || node.length === 0) {
    return ''
  }

  const raw = attributeMode ? node.attr(attr) : node.text()
  const value = normalizeValue(raw, attributeMode)
  return isUrlAttribute(attr) ? resolveUrl(value, baseUrl, allowData) : value
}

/** 稳定且不含中文 / 特殊字符的 id，便于放进路由参数。 */
function makeId(seed) {
  let hash = 2166136261
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `d_${(hash >>> 0).toString(36)}`
}

/** 从一段文本中取四位年份，取不到返回 0。 */
function parseYear(text) {
  const match = /(?:19|20)\d{2}/.exec(String(text || ''))
  return match ? Number(match[0]) : 0
}

/**
 * 解析搜索结果页，返回 Drama[]（附带 ruleId / sourceName 供页面定位规则）。
 */
export function parseSearch(html, rule, baseUrl = '') {
  if (typeof html !== 'string' || html.trim() === '') {
    throw new ParserError('页面内容为空，无法解析搜索结果。')
  }
  const selectors = rule && rule.selectors && rule.selectors.search ? rule.selectors.search : {}
  const $ = cheerio.load(html)
  const items = findNodes($, null, selectors.list)
  const results = []
  const seen = new Set()

  items.each((index, element) => {
    const title = readValue($, element, selectors.title, baseUrl)
    const detailUrl = readValue($, element, selectors.link, baseUrl)
    if (!title || !detailUrl || seen.has(detailUrl)) {
      return
    }
    seen.add(detailUrl)
    results.push({
      id: makeId(`${rule.id || 'rule'}|${detailUrl}`),
      title,
      year: parseYear(readValue($, element, selectors.year, baseUrl)),
      region: readValue($, element, selectors.region, baseUrl),
      version: readValue($, element, selectors.version, baseUrl),
      coverUrl: readValue($, element, selectors.cover, baseUrl),
      detailUrl,
      updateStatus: '',
      following: false,
      seasons: [],
      ruleId: rule.id || '',
      sourceName: rule.name || '',
    })
  })
  return results
}

/** 解析一组分集节点。 */
function parseEpisodes($, nodes, selectors, baseUrl) {
  const episodes = []
  nodes.each((index, element) => {
    const title =
      readValue($, element, selectors.episodeTitle, baseUrl) ||
      readValue($, element, 'text', baseUrl) ||
      `第 ${index + 1} 集`
    const detailUrl = readValue($, element, selectors.episodeLink, baseUrl)
    episodes.push({
      index: index + 1,
      title,
      detailUrl,
      playUrl: '',
    })
  })
  return episodes
}

/**
 * 解析详情页，返回 Season[]。
 * 优先按 seasons 选择器分成多季；找不到季节点时退回「单季平面列表」。
 */
export function parseDetail(html, rule, baseUrl = '') {
  if (typeof html !== 'string' || html.trim() === '') {
    throw new ParserError('页面内容为空，无法解析分集信息。')
  }
  const selectors = rule && rule.selectors && rule.selectors.detail ? rule.selectors.detail : {}
  const $ = cheerio.load(html)
  const seasons = []
  const seasonNodes = findNodes($, null, selectors.seasons)

  if (seasonNodes.length > 0) {
    seasonNodes.each((index, element) => {
      const title = readValue($, element, selectors.seasonTitle, baseUrl) || `第 ${index + 1} 季`
      const episodeNodes = findNodes($, element, selectors.episodes)
      seasons.push({
        index: index + 1,
        title,
        episodes: parseEpisodes($, episodeNodes, selectors, baseUrl),
      })
    })
  } else {
    const episodeNodes = findNodes($, null, selectors.episodes)
    seasons.push({
      index: 1,
      title: '第 1 季',
      episodes: parseEpisodes($, episodeNodes, selectors, baseUrl),
    })
  }

  if (seasons.every((season) => season.episodes.length === 0)) {
    throw new ParserError('没有解析到任何分集，请检查规则的 detail.episodes 选择器。')
  }
  return seasons
}

/**
 * 解析播放页里的视频直链。
 */
export function parsePlay(html, rule, baseUrl = '') {
  if (typeof html !== 'string' || html.trim() === '') {
    throw new ParserError('页面内容为空，无法解析播放地址。')
  }
  const selectors = rule && rule.selectors && rule.selectors.play ? rule.selectors.play : {}
  const $ = cheerio.load(html)
  const scope = $('body').length > 0 ? $('body')[0] : $.root()[0]
  const playUrl = readValue($, scope, selectors.videoSrc, baseUrl, true)
  if (!playUrl) {
    throw new ParserError('没有找到可播放的视频地址，请检查规则的 play.videoSrc 选择器。')
  }
  return playUrl
}

const parser = { parseSearch, parseDetail, parsePlay, readValue, resolveUrl, ParserError }
export default parser
