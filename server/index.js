import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import axios from 'axios'
import net from 'node:net'
import fetcher, { FetchError, isFixtureTarget } from './fetcher.js'
import parser, { ParserError } from './parser.js'
import { validateRule } from '../src/models/schemas.js'

/**
 * 本地后端入口：健康检查 + 搜索 / 详情 / 播放三个接口。
 * 所有响应统一为 { code, data, message }，失败时 message 一定是中文。
 */
const app = express()
const PORT = Number(process.env.PORT) || 3000

/* ------------------------------------------------------------------ *
 * 元数据代理（TMDB，只读）
 * Token 由用户在设置页自带，只经请求头传入；不写日志、不回显、不持久化。
 * 下面两个环境变量仅供本地离线联调 mock 使用，不含任何 Key；默认始终走官方只读 API。
 * ------------------------------------------------------------------ */
const TMDB_BASE = (process.env.DRAMA_HUB_TMDB_BASE || 'https://api.themoviedb.org/3').replace(/\/+$/, '')
const TMDB_IMAGE_BASE = (process.env.DRAMA_HUB_TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p/w500').replace(/\/+$/, '')
const META_TIMEOUT_MS = 10000
const META_RETRY_MS = 250
const MAX_META_ITEMS = 10

app.use(cors())
app.use(express.json())
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

/** 路由层错误：status 用于 HTTP 状态码，message 直接展示给用户。 */
class RouteError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'RouteError'
    this.status = status
  }
}

/** 成功响应：统一 { code, data, message }，message 一律中文。 */
function ok(res, data) {
  res.json({ code: 0, data, message: '正常' })
}

/** 把不同类型的错误统一成中文响应，详细堆栈只留在本地控制台。 */
function fail(res, error) {
  let status = 500
  let message = '处理请求时出错，请稍后重试。'
  if (error instanceof RouteError) {
    status = error.status
    message = error.message
  } else if (error instanceof FetchError || error instanceof ParserError) {
    status = error.kind === 'invalid-url' || error.kind === 'unsafe-target' ? 400 : 502
    message = error.message
  }
  console.warn('接口处理失败：', error && error.message ? error.message : error)
  if (!res.headersSent) {
    res.status(status).json({ code: status, data: null, message })
  }
}

/** 解析并校验 query 里的规则 JSON。 */
function readRule(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new RouteError('请求缺少规则参数，请先到「规则」页导入规则。')
  }
  let rule
  try {
    rule = JSON.parse(raw)
  } catch (error) {
    throw new RouteError('规则 JSON 格式不正确，请重新导入规则。')
  }
  const check = validateRule(rule)
  if (!check.ok) {
    throw new RouteError(`规则无效：${check.msg}`)
  }
  return rule
}

/** 读取必填的字符串参数。 */
function readRequired(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RouteError(`请求缺少${label}参数。`)
  }
  return value.trim()
}

/** 从请求头（或请求体）读取用户自带 Token；不打印、不回显、不持久化。 */
function readMetaToken(req) {
  const header = req.headers['x-tmdb-token']
  const auth = req.headers.authorization
  const bodyToken = req.body && typeof req.body === 'object' ? req.body.token : ''
  let token = ''
  if (Array.isArray(header)) {
    token = header[0] || ''
  } else if (typeof header === 'string') {
    token = header
  }
  if (!token && typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    token = auth.replace(/^Bearer\s+/i, '')
  }
  if (!token && typeof bodyToken === 'string') {
    token = bodyToken
  }
  token = token.trim()
  if (!token) {
    throw new RouteError('尚未配置 TMDB Read Access Token，请先在「设置 → 元数据」填写。', 400)
  }
  if (token.length > 512 || /\s/.test(token)) {
    throw new RouteError('TMDB Token 格式不正确，请检查后重新填写。', 400)
  }
  return token
}

/** 只接受纯数字 TMDB ID，避免把用户可控字符串拼进第三方 URL。 */
function readTmdbId(raw) {
  const value = readRequired(raw, 'TMDB ID')
  if (!/^\d+$/.test(value)) {
    throw new RouteError('TMDB ID 格式不正确。', 400)
  }
  return value
}

/** 极简延时，用于限流 / 服务端错误的一次重试。 */
function metaDelay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * 调 TMDB 只读接口：10s 超时，网络错误 / 429 / 5xx 重试一次，失败一律给中文提示。
 * Token 只放在 Authorization 头里，不进 URL、不进日志、不进错误文案。
 */
async function tmdbRequest(path, token, params = {}) {
  let lastError = new RouteError('TMDB 暂时不可用，请稍后重试。', 502)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response = null
    try {
      response = await axios.get(`${TMDB_BASE}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { language: 'zh-CN', ...params },
        timeout: META_TIMEOUT_MS,
        maxContentLength: 2 * 1024 * 1024,
        validateStatus: () => true,
      })
    } catch (error) {
      // 统一替换底层英文报错，避免 axios 把请求细节带到日志里
      lastError = new RouteError('连接 TMDB 失败，请检查网络后重试。', 504)
    }
    if (response) {
      const status = response.status
      if (status >= 200 && status < 300) {
        if (!response.data || typeof response.data !== 'object') {
          throw new RouteError('TMDB 返回的数据格式不正确，请稍后重试。', 502)
        }
        return response.data
      }
      if (status === 401 || status === 403) {
        throw new RouteError('TMDB Token 无效或已过期，请在设置页重新填写。', 401)
      }
      if (status === 429) {
        lastError = new RouteError('TMDB 请求过于频繁，请稍后再试。', 429)
      } else if (status >= 500) {
        lastError = new RouteError('TMDB 服务暂时不可用，请稍后再试。', 502)
      } else {
        throw new RouteError('TMDB 请求失败，请稍后重试。', 502)
      }
    }
    if (attempt === 0) {
      await metaDelay(META_RETRY_MS)
    }
  }
  throw lastError
}

/** TMDB 海报只接受以 / 开头的安全路径，避免把任意外链当成图片地址。 */
function toPosterUrl(posterPath) {
  if (typeof posterPath !== 'string' || !/^\/[A-Za-z0-9_.-]+$/.test(posterPath)) {
    return ''
  }
  return `${TMDB_IMAGE_BASE}${posterPath}`
}

/** 从 YYYY-MM-DD 取年份。 */
function toYear(dateText) {
  const matched = /^(\d{4})/.exec(typeof dateText === 'string' ? dateText : '')
  return matched ? Number(matched[1]) : 0
}

/** 评分保留一位小数，非数字统一记 0。 */
function toScore(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : 0
}

/** 搜索 / 关联共用的精简剧集结构，绝不包含 Token 或请求细节。 */
function normalizeTv(item) {
  if (!item || typeof item !== 'object') {
    return null
  }
  const id = Number(item.id)
  if (!Number.isInteger(id) || id <= 0) {
    return null
  }
  return {
    tmdbId: id,
    title: typeof item.name === 'string' ? item.name : typeof item.title === 'string' ? item.title : '',
    originalTitle: typeof item.original_name === 'string' ? item.original_name : '',
    year: toYear(item.first_air_date),
    overview: typeof item.overview === 'string' ? item.overview : '',
    posterUrl: toPosterUrl(item.poster_path),
    voteAverage: toScore(item.vote_average),
    firstAirDate: typeof item.first_air_date === 'string' ? item.first_air_date : '',
  }
}

/** 详情在精简结构之上补下一集播出日期，供详情页展示与日程导入使用。 */
function normalizeDetail(item) {
  const base = normalizeTv(item)
  if (!base) {
    return null
  }
  const next = item.next_episode_to_air
  const nextEpisode = next && typeof next === 'object' ? {
    airDate: typeof next.air_date === 'string' ? next.air_date : '',
    season: Number(next.season_number) || 0,
    episode: Number(next.episode_number) || 0,
    title: typeof next.name === 'string' ? next.name : '',
  } : null
  return {
    ...base,
    status: typeof item.status === 'string' ? item.status : '',
    genres: Array.isArray(item.genres)
      ? item.genres
        .map((genre) => (genre && typeof genre.name === 'string' ? genre.name : ''))
        .filter(Boolean)
        .slice(0, 5)
      : [],
    nextEpisode,
  }
}

/** 按规则模板生成搜索地址，并做一次安全校验（不真正请求）。 */
async function buildSearchUrl(rule, keyword) {
  const site = String(rule.siteUrl).replace(/\/+$/, '')
  const encodedKeyword = encodeURIComponent(keyword)
  const raw = String(rule.selectors.search.urlTemplate)
    .replaceAll('{site}', site)
    .replaceAll('{keyword}', encodedKeyword)
  return (await fetcher.validatePublicHttpUrl(raw)).toString()
}

/** 常见直链视频后缀；命中时无需再抓 HTML，直接把地址交给前端播放器。 */
const DIRECT_MEDIA = /\.(mp4|m4v|webm|ogg|ogv|mov)(?:[?#].*)?$/i

/** 健康检查：确认后端进程已经正常启动。 */
app.get('/api/health', (req, res) => {
  ok(res, 'ok')
})

/**
 * 搜索：抓取搜索页 → 按规则解析剧集列表。
 * 单条规则失败时返回非 0；前端对多条规则并发、跳过坏规则。
 */
app.get('/api/search', async (req, res) => {
  try {
    const keyword = readRequired(req.query.q, '搜索关键词')
    const rule = readRule(req.query.rule)
    const target = await buildSearchUrl(rule, keyword)
    const html = await fetcher.get(target)
    ok(res, parser.parseSearch(html, rule, target))
  } catch (error) {
    fail(res, error)
  }
})

/** 详情：抓取详情页 → 按规则解析季 / 集列表。 */
app.get('/api/detail', async (req, res) => {
  try {
    const target = readRequired(req.query.url, '详情地址')
    const rule = readRule(req.query.rule)
    const safeUrl = (await fetcher.validatePublicHttpUrl(target)).toString()
    if (DIRECT_MEDIA.test(safeUrl)) {
      throw new RouteError('这个地址是视频直链，没有可解析的分集信息。')
    }
    const html = await fetcher.get(safeUrl)
    ok(res, parser.parseDetail(html, rule, safeUrl))
  } catch (error) {
    fail(res, error)
  }
})

/** 播放：抓播放页解析视频直链；如果传入的本身就是直链则直接返回。 */
app.get('/api/play', async (req, res) => {
  try {
    const target = readRequired(req.query.url, '播放地址')
    const rule = readRule(req.query.rule)
    const safeUrl = (await fetcher.validatePublicHttpUrl(target)).toString()
    if (DIRECT_MEDIA.test(safeUrl)) {
      ok(res, safeUrl)
      return
    }
    const html = await fetcher.get(safeUrl)
    ok(res, parser.parsePlay(html, rule, safeUrl))
  } catch (error) {
    fail(res, error)
  }
})

/**
 * 规则仓库代理：只按用户提供的地址拉取 index.json 并原样返回。
 * - 复用 fetcher 的 SSRF 防护：仅 http(s)，拒绝本机 / 内网 / 回环 / 元数据地址，重定向逐跳校验；
 * - 10s 超时、响应体最多 1 MB；不写服务端缓存、不写日志中的仓库内容；
 * - 应用不内置、不推荐任何仓库，返回内容由前端校验后才允许预览 / 导入。
 */
app.post('/api/repo/fetch', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const url = readRequired(body.url, '仓库地址')
    // 仓库地址额外拒绝 IP 字面量（含公网 IP）：只接受域名，避免 DNS 重绑定与绕过域名白名单。
    let parsedUrl
    try {
      parsedUrl = new URL(url)
    } catch (error) {
      throw new RouteError('仓库地址格式不正确，请填写完整的 http:// 或 https:// 地址。', 400)
    }
    const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, '')
    // 与抓取层共用同一个 fixture 判定：生产模式下这个例外永远关闭。
    if (net.isIP(hostname) !== 0 && !isFixtureTarget(url)) {
      throw new RouteError('为了安全，仓库地址不支持直接使用 IP 地址，请使用域名。', 400)
    }
    const manifest = await fetcher.getJson(url, { timeoutMs: 10000, maxBytes: 1024 * 1024 })
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      throw new RouteError('仓库文件内容必须是一个 JSON 对象，请检查 index.json。', 400)
    }
    ok(res, manifest)
  } catch (error) {
    fail(res, error)
  }
})

/**
 * TMDB 搜索：用户自带 Token 经 header 传入；只返回精简字段，最多 10 条。
 * 未配置 Token / 限流 / 网络失败都由 tmdbRequest 转成中文错误，沿用统一响应格式。
 */
app.get('/api/meta/search', async (req, res) => {
  try {
    const token = readMetaToken(req)
    const keyword = readRequired(req.query.q, '搜索关键词')
    const data = await tmdbRequest('/search/tv', token, { query: keyword, include_adult: 'false', page: 1 })
    const results = Array.isArray(data.results) ? data.results : []
    ok(res, results.slice(0, MAX_META_ITEMS).map(normalizeTv).filter(Boolean))
  } catch (error) {
    fail(res, error)
  }
})

/** TMDB 详情：含下一集播出日期，供详情页展示与「在追剧」日程导入使用。 */
app.get('/api/meta/detail', async (req, res) => {
  try {
    const token = readMetaToken(req)
    const id = readTmdbId(req.query.id)
    const data = await tmdbRequest(`/tv/${id}`, token)
    const detail = normalizeDetail(data)
    if (!detail) {
      throw new RouteError('TMDB 详情数据格式不正确，请稍后重试。', 502)
    }
    ok(res, detail)
  } catch (error) {
    fail(res, error)
  }
})

/** TMDB 相关剧集：同语言精简列表，最多 10 条。 */
app.get('/api/meta/similar', async (req, res) => {
  try {
    const token = readMetaToken(req)
    const id = readTmdbId(req.query.id)
    const data = await tmdbRequest(`/tv/${id}/similar`, token, { page: 1 })
    const results = Array.isArray(data.results) ? data.results : []
    ok(res, results.slice(0, MAX_META_ITEMS).map(normalizeTv).filter(Boolean))
  } catch (error) {
    fail(res, error)
  }
})

// 未实现的 /api 路径也返回统一格式，避免前端收到一段 HTML 难以排查。
app.use('/api', (req, res) => {
  res.status(404).json({ code: 404, data: null, message: '接口不存在，请检查请求地址。' })
})

// 兜底错误处理：只把中文提示返回前端，详细堆栈留在本地控制台。
app.use((error, req, res, next) => {
  fail(res, error)
  if (res.headersSent) {
    next(error)
  }
})

/**
 * 判断是否属于应回落到 index.html 的 SPA 路由。
 * 缺失的 /assets/ 资源不能再返回 HTML：那会让浏览器把它们当脚本解析，
 * 看到的是含糊的 MIME 报错而不是清晰的 404，也不利于定位打包问题。
 */
export function shouldServeSpaIndex(pathname) {
  if (typeof pathname !== 'string' || pathname === '' || pathname.startsWith('/api')) {
    return false
  }
  return !pathname.startsWith('/assets/')
}

/**
 * 启动后端。dev 模式只提供 API；打包模式（传入 staticDir）时同时托管前端静态文件，
 * 让 Electron 窗口可以用同一个 origin 访问页面和 /api，无需 Vite 代理。
 */
export function startServer({ staticDir = '', port = PORT } = {}) {
  if (staticDir) {
    const resolved = path.resolve(staticDir)
    app.use(express.static(resolved))
    // SPA 路由兜底：非 /api 且找不到静态文件时返回 index.html。
    app.get('*', (req, res) => {
      if (!shouldServeSpaIndex(req.path)) {
        res.status(404).json({ code: 404, data: null, message: '请求的资源不存在，请检查地址后重试。' })
        return
      }
      res.sendFile(path.join(resolved, 'index.html'))
    })
  }
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      const address = server.address()
      const actualPort = address && typeof address === 'object' ? address.port : port
      console.log(`剧集聚合本地后端已启动：http://localhost:${actualPort}`)
      resolve({ server, port: actualPort })
    })
  })
}

// 直接 `node server/index.js` 启动时自动监听；被 Electron 导入时由主进程调用 startServer。
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  startServer()
}
