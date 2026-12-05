/**
 * 选择器可视化预览（纯前端、纯内存）。
 *
 * 只用浏览器内置 DOMParser 解析用户自己粘贴的 HTML，表达式语义与
 * server/parser.js 保持一致：CSS 选择器 / CSS 选择器@属性 / text。
 * 本模块绝不发起网络请求、绝不读写 localStorage，也不注入 HTML 到页面。
 */

/** 预览失败时抛出的中文错误，由页面显示在 aria-live 结果区。 */
export class PreviewError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PreviewError'
  }
}

const URL_ATTRIBUTES = new Set(['href', 'src', 'url', 'poster'])
const DEFAULT_BASE_URL = 'https://example.com/'
const TEXT_NODE = 3
const MAX_HTML_LENGTH = 2 * 1024 * 1024
/** 预览表格最多渲染的行数；粘贴整页源码时避免一次插入几千行卡住页面。 */
export const MAX_PREVIEW_ROWS = 200

/** 截断后的中文说明，接在原有跳过说明之后。 */
function limitNotice(total) {
  return total > MAX_PREVIEW_ROWS
    ? `结果较多，表格只展示前 ${MAX_PREVIEW_ROWS} 条（共 ${total} 条），请粘贴更小的 HTML 片段。`
    : ''
}

/** 与后端一致：把「CSS选择器@属性」拆成 { css, attr }；attr='text' 表示取文字。 */
export function splitExpression(expression) {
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

/** 校验一段 CSS 选择器语法；不合法时抛中文错误。 */
export function validateSelectorExpression(expression, label = '选择器') {
  const { css } = splitExpression(expression)
  if (!css || css === 'text' || css === ':self' || css === '*') {
    return true
  }
  try {
    document.createElement('div').querySelector(css)
    return true
  } catch (error) {
    throw new PreviewError(
      `「${label}」的选择器写法不正确：${css}。请检查点号、括号和引号有没有写对。`,
    )
  }
}

/** 文本压掉多余空白；属性值只去首尾空格，与后端解析层一致。 */
function normalizeValue(value, attributeMode) {
  if (typeof value !== 'string') {
    return ''
  }
  return attributeMode ? value.trim() : value.replace(/\s+/g, ' ').trim()
}

/** 相对地址按站点首页补全；只允许 http(s)，视频额外允许 data:video。 */
function resolveUrl(value, baseUrl, allowData) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) {
    return ''
  }
  try {
    const url = new URL(text, baseUrl || DEFAULT_BASE_URL)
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

/** 把粘贴的 HTML 解析成内存中的文档；不注入页面、不加载外部资源。 */
function parseDocument(html) {
  if (typeof html !== 'string' || html.trim() === '') {
    throw new PreviewError('请先粘贴一段目标网页的 HTML，再点「测试解析」。')
  }
  if (html.length > MAX_HTML_LENGTH) {
    throw new PreviewError('粘贴的 HTML 超过 2 MB，请先截取包含目标内容的片段再测试。')
  }
  if (typeof DOMParser === 'undefined') {
    throw new PreviewError('当前浏览器不支持网页解析，请换用较新的浏览器再试。')
  }
  const documentObject = new DOMParser().parseFromString(html, 'text/html')
  if (!documentObject || !documentObject.documentElement) {
    throw new PreviewError('这段 HTML 无法解析，请重新从浏览器复制页面源码。')
  }
  return documentObject
}

/** 在文档或某个元素范围内查找节点；语法错误转换为中文提示。 */
function findNodes(root, scope, selector, label) {
  const text = typeof selector === 'string' ? selector.trim() : ''
  if (!text) {
    return []
  }
  validateSelectorExpression(text, label)
  // 表达式小抄把 :self 当作合法的「当前节点」，但浏览器并不支持把它交给
  // querySelectorAll；这里直接使用调用方传进来的范围，避免抛英文 DOMException。
  if (text === ':self') {
    const target = scope || root.body || root.documentElement
    return target ? [target] : []
  }
  try {
    const nodes = scope ? Array.from(scope.querySelectorAll(text)) : Array.from(root.querySelectorAll(text))
    if (scope && nodes.length === 0 && typeof scope.matches === 'function' && scope.matches(text)) {
      return [scope]
    }
    return nodes
  } catch (error) {
    throw new PreviewError(
      `「${label}」的选择器写法不正确：${text}。请检查点号、括号和引号有没有写对。`,
    )
  }
}

/**
 * 按一个表达式取值。
 * @param {Document} root DOMParser 解析出的文档
 * @param {Element|null} scope 查找范围，null 表示整篇文档
 * @param {string} expression 例如 'h3 a@href'、'a@text'、'text'
 * @param {string} baseUrl 站点首页，用于补全相对链接
 * @param {boolean} allowData 视频地址是否允许 data:video
 * @param {string} label 字段中文名，用于错误提示
 * @returns {string} 取到的文本或地址，取不到返回空字符串
 */
function readValue(root, scope, expression, baseUrl, allowData = false, label = '选择器') {
  const { css, attr } = splitExpression(expression)
  if (!css) {
    return ''
  }
  const attributeMode = Boolean(attr) && attr !== 'text'

  // text 取当前节点的直属文字，避免把子元素（例如分集列表）的文字一起吞进来。
  if (css === 'text' && scope) {
    const ownText = Array.from(scope.childNodes)
      .filter((child) => child.nodeType === TEXT_NODE)
      .map((child) => child.nodeValue || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    return ownText || normalizeValue(scope.textContent || '', false)
  }

  let node = null
  if (css === 'text' || css === ':self' || css === '*') {
    node = scope || root.body || root.documentElement
  } else {
    node = findNodes(root, scope, css, label)[0] || null
  }
  if (!node) {
    return ''
  }

  const raw = attributeMode ? node.getAttribute(attr) : node.textContent || ''
  const value = normalizeValue(raw, attributeMode)
  return URL_ATTRIBUTES.has(attr) ? resolveUrl(value, baseUrl, allowData) : value
}

/** 测试搜索选择器：返回每条结果的标题、链接与选填字段。 */
export function extractSearch(html, selectors, baseUrl = '') {
  const root = parseDocument(html)
  const group = selectors && typeof selectors === 'object' ? selectors : {}
  const items = findNodes(root, null, group.list, '列表项')
  if (items.length === 0) {
    return {
      rows: [],
      notice: '选择器没匹配到任何元素，检查「列表项」里的 .xxx 是否写对；也可以把页面 HTML 复制得更完整一点。',
    }
  }

  const rows = []
  const seen = new Set()
  let skippedDuplicates = 0
  let skippedIncomplete = 0
  // 把被跳过的条目数说清楚，否则用户看到 3 个列表项只出 1 行会以为选择器坏了。
  const skippedNotice = () => {
    const parts = []
    if (skippedIncomplete > 0) {
      parts.push(`已跳过 ${skippedIncomplete} 条缺少剧名或详情链接的结果。`)
    }
    if (skippedDuplicates > 0) {
      parts.push(`已跳过 ${skippedDuplicates} 条重复链接的结果。`)
    }
    return parts.join('')
  }
  items.forEach((item, index) => {
    const title = readValue(root, item, group.title, baseUrl, false, '剧名')
    const link = readValue(root, item, group.link, baseUrl, false, '详情链接')
    if (!title || !link) {
      skippedIncomplete += 1
      return
    }
    if (seen.has(link)) {
      skippedDuplicates += 1
      return
    }
    seen.add(link)
    rows.push({
      index: index + 1,
      title,
      link,
      cover: readValue(root, item, group.cover, baseUrl, false, '封面图'),
      year: readValue(root, item, group.year, baseUrl, false, '年份'),
      region: readValue(root, item, group.region, baseUrl, false, '地区'),
      version: readValue(root, item, group.version, baseUrl, false, '版本'),
    })
  })

  if (rows.length === 0) {
    return {
      rows,
      notice: `找到了 ${items.length} 个列表项，但「剧名」或「详情链接」没取到值。检查这两个字段是不是写在列表项里面。${skippedNotice()}`,
    }
  }
  return {
    rows: rows.slice(0, MAX_PREVIEW_ROWS),
    notice: `${skippedNotice()}${limitNotice(rows.length)}`,
  }
}

/** 测试详情选择器：按 季 → 集 展开，兼容没有季标签的单季页面。 */
export function extractDetail(html, selectors, baseUrl = '') {
  const root = parseDocument(html)
  const group = selectors && typeof selectors === 'object' ? selectors : {}
  const seasonNodes = findNodes(root, null, group.seasons, '季列表')
  const rows = []
  const seenLinks = new Set()
  let skippedDuplicates = 0

  function appendEpisodes(scope, seasonTitle, offset) {
    const episodeNodes = findNodes(root, scope, group.episodes, '分集列表')
    episodeNodes.forEach((episodeNode, index) => {
      const title =
        readValue(root, episodeNode, group.episodeTitle, baseUrl, false, '分集标题') ||
        readValue(root, episodeNode, 'text', baseUrl, false, '分集标题') ||
        `第 ${index + 1} 集`
      const link = readValue(root, episodeNode, group.episodeLink, baseUrl, false, '分集链接')
      // 站点常在多个季节点里重复挂同一集；没有链接的条目仍保留，避免误删可播放内容。
      if (link && seenLinks.has(link)) {
        skippedDuplicates += 1
        return
      }
      if (link) {
        seenLinks.add(link)
      }
      rows.push({
        season: seasonTitle || '第 1 季',
        episode: offset + index + 1,
        episodeTitle: title,
        episodeLink: link,
      })
    })
  }

  if (seasonNodes.length > 0) {
    seasonNodes.forEach((seasonNode, index) => {
      const title =
        readValue(root, seasonNode, group.seasonTitle, baseUrl, false, '季名称') || `第 ${index + 1} 季`
      appendEpisodes(seasonNode, title, 0)
    })
  } else {
    appendEpisodes(null, '第 1 季', 0)
  }

  if (rows.length === 0) {
    return {
      rows,
      notice: '没有解析到任何分集，请检查「分集列表」的选择器是否指向每一集所在的那一块。',
    }
  }
  // 没有分集链接的条目仍保留在表格里，但要说明它无法进入播放页，
  // 否则用户看到一整列「—」会以为预览坏了。
  const missingLinks = rows.filter((row) => !row.episodeLink).length
  const linkNotice = missingLinks > 0 ? `其中 ${missingLinks} 集没有分集链接，无法进入播放页。` : ''
  const duplicateNotice = skippedDuplicates > 0 ? `已跳过 ${skippedDuplicates} 条重复分集链接。` : ''
  return {
    rows: rows.slice(0, MAX_PREVIEW_ROWS),
    notice: `${linkNotice}${duplicateNotice}${limitNotice(rows.length)}`,
  }
}

/** 测试播放选择器：取视频直链（相对地址会按站点首页补全）。 */
export function extractPlay(html, selectors, baseUrl = '') {
  const root = parseDocument(html)
  const group = selectors && typeof selectors === 'object' ? selectors : {}
  const scope = root.body || root.documentElement
  const videoSrc = readValue(root, scope, group.videoSrc, baseUrl, true, '播放地址')
  if (!videoSrc) {
    return {
      rows: [],
      notice: '没有找到可播放的视频地址，请检查「播放地址」的选择器；如果写成 @src，要确认标签上确实有这个属性。',
    }
  }
  return { rows: [{ videoSrc }], notice: '' }
}

/** 按当前标签页调用对应的提取函数。 */
export function runPreview(group, html, selectors, baseUrl = '') {
  if (group === 'detail') {
    return extractDetail(html, selectors, baseUrl)
  }
  if (group === 'play') {
    return extractPlay(html, selectors, baseUrl)
  }
  return extractSearch(html, selectors, baseUrl)
}

const selectorPreview = {
  PreviewError,
  splitExpression,
  validateSelectorExpression,
  extractSearch,
  extractDetail,
  extractPlay,
  runPreview,
}
export default selectorPreview
