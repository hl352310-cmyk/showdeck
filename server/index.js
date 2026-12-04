import express from 'express'
import cors from 'cors'
import fetcher, { FetchError } from './fetcher.js'
import parser, { ParserError } from './parser.js'
import { validateRule } from '../src/models/schemas.js'

/**
 * 本地后端入口：健康检查 + 搜索 / 详情 / 播放三个接口。
 * 所有响应统一为 { code, data, message }，失败时 message 一定是中文。
 */
const app = express()
const PORT = Number(process.env.PORT) || 3000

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

app.listen(PORT, () => {
  console.log(`剧集聚合本地后端已启动：http://localhost:${PORT}`)
})
