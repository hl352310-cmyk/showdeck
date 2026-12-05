import axios from 'axios'
import net from 'node:net'
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns/promises'

/**
 * HTTP 抓取层：只访问公网 http(s) 地址，带超时、重试、重定向校验和错误分类。
 * 所有抛给上层的错误都是中文 FetchError，避免英文报错直接出现在界面上。
 */

const DEFAULT_TIMEOUT_MS = 10000
const MAX_REDIRECTS = 3
const MAX_BYTES = 5 * 1024 * 1024
const SAFE_PROTOCOLS = new Set(['http:', 'https:'])

/** 云厂商元数据服务的固定主机名；规则仓库代理也必须拒绝这些地址。 */
const METADATA_HOSTNAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
  'kubernetes.default',
  'kubernetes.default.svc',
])
/** 与前端 mediaUrl.js 保持同一口径：本机 / 局域网专用域名与后缀都不访问。 */
const LOCAL_HOSTNAMES = new Set(['localhost', 'local', 'internal', 'home.arpa'])
const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa']
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/122.0 Safari/537.36 DramaHubLocal/0.1'

/** 抓取错误：kind 便于上层区分「地址错 / 超时 / 网络错 / 状态码错」。 */
export class FetchError extends Error {
  constructor(message, kind = 'unknown', retryable = false) {
    super(message)
    this.name = 'FetchError'
    this.kind = kind
    this.retryable = retryable
  }
}

/**
 * 仅供本地验证使用的临时放行端口。未设置时完全不信任内网地址。
 * 生产模式（NODE_ENV=production）下无论环境变量如何设置都返回 0，
 * 确保测试 fixture 永远不会在真实运行环境留下 SSRF 缺口。
 */
function fixturePort() {
  if (process.env.NODE_ENV === 'production') {
    return 0
  }
  const port = Number(process.env.DRAMA_HUB_FIXTURE_PORT)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 0
}

/** 判断一个地址是否恰好是本地验证用的回环端口；路由层与抓取层共用同一口径。 */
export function isFixtureTarget(rawUrl) {
  try {
    const url = new URL(rawUrl)
    const port = fixturePort()
    return port > 0 && url.hostname === '127.0.0.1' && Number(url.port) === port
  } catch (error) {
    return false
  }
}

/**
 * 把已经通过安全校验的解析结果固定到本次连接上，防止 DNS 重绑定：
 * 校验时解析出公网 IP，真正连接时若域名被改成内网 IP，仍只连之前校验过的地址。
 */
export function createPinnedAgents(addresses) {
  const candidates = Array.isArray(addresses) ? addresses.filter((item) => net.isIP(item) !== 0) : []
  if (candidates.length === 0) {
    return {}
  }
  const lookup = (hostname, options, callback) => {
    const wantedFamily = options && options.family
    const available = wantedFamily
      ? candidates.filter((item) => net.isIP(item) === wantedFamily)
      : candidates
    const list = available.length > 0 ? available : candidates
    if (options && options.all === true) {
      callback(null, list.map((address) => ({ address, family: net.isIP(address) })))
      return
    }
    const address = list[0]
    callback(null, address, net.isIP(address))
  }
  return {
    httpAgent: new http.Agent({ lookup, keepAlive: false }),
    httpsAgent: new https.Agent({ lookup, keepAlive: false }),
  }
}

/** 把可能带括号的 IPv6 主机名转成裸地址。 */
function stripBrackets(hostname) {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

/** 判断 IPv4 是否属于私网 / 保留地址段（SSRF 防护的核心）。 */
function isPrivateIpv4(address) {
  const parts = address.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true
  }
  const [a, b, c] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 192 && b === 0) return true // 含 RFC 5737 文档示例段 192.0.2.0/24
  // RFC 5737 文档示例网段与遗留保留段仅供示例使用，不作为合法公网目标，防止被当成可访问站点。
  if (a === 192 && b === 88 && c === 99) return true // 192.88.99.0/24
  if (a === 198 && b === 51 && c === 100) return true // 198.51.100.0/24（可按需扩大到 198.51.0.0/16）
  if (a === 203 && b === 0 && c === 113) return true // 203.0.113.0/24
  if (a >= 224) return true
  return false
}

/** 判断 IPv6 是否属于回环 / 私网 / 链路本地地址。 */
function isPrivateIpv6(address) {
  const value = address.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (/^::ffff:/.test(value)) {
    const mapped = value.slice(7)
    if (net.isIPv4(mapped)) {
      return isPrivateIpv4(mapped)
    }
    // URL 解析器会把点分写法压成十六进制：::ffff:192.168.1.1 → ::ffff:c0a8:101。
    // 每 16 位组装两个字节（c0a8 → 192.168），与前端媒体地址校验保持同一口径。
    const groups = mapped.split(':')
    if (groups.length === 2 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      const octets = groups.flatMap((group) => {
        const number = parseInt(group, 16)
        return [(number >> 8) & 255, number & 255]
      })
      return isPrivateIpv4(octets.join('.'))
    }
    return true
  }
  // NAT64 良知前缀 64:ff9b::/96（含本地实验前缀 64:ff9b:1::/48）把 IPv4 嵌在末尾 32 位。
  // 与前端媒体地址校验保持同一口径：取出末尾两组还原成 IPv4 后判定，不按前缀整段放行。
  if (value.startsWith('64:ff9b:')) {
    const groups = value.split(':').filter(Boolean)
    const tail = groups.slice(-2)
    if (tail.length === 2 && tail.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      const octets = tail.flatMap((group) => {
        const number = parseInt(group, 16)
        return [(number >> 8) & 255, number & 255]
      })
      return isPrivateIpv4(octets.join('.'))
    }
    return true
  }
  // 已废弃但仍可能被系统接受的 IPv4 兼容写法：::192.168.1.1 → ::c0a8:101。
  // 与前端媒体地址校验保持同一口径，还原末尾两组后再判断，未知 :: 短写法一律拒绝。
  if (value.startsWith('::')) {
    const groups = value.slice(2).split(':').filter(Boolean)
    if (groups.length === 2 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      const octets = groups.flatMap((group) => {
        const number = parseInt(group, 16)
        return [(number >> 8) & 255, number & 255]
      })
      return isPrivateIpv4(octets.join('.'))
    }
    return true
  }
  if (/^f[cd][0-9a-f]*:/.test(value)) return true // fc00::/7
  if (/^fe[89ab][0-9a-f]*:/.test(value)) return true // fe80::/10
  if (value.startsWith('2001:db8')) return true // 文档示例地址
  return false
}

/** 判断一个 IP 字符串是否不安全。 */
function isPrivateAddress(address) {
  const version = net.isIP(address)
  if (version === 4) return isPrivateIpv4(address)
  if (version === 6) return isPrivateIpv6(address)
  return true
}

/** 检查域名解析结果，防止域名指向内网；返回校验通过的公网 IP 列表供连接时固定。 */
async function assertPublicHostname(hostname) {
  if (net.isIP(hostname) !== 0) {
    return [hostname]
  }
  let addresses = []
  try {
    addresses = await dns.lookup(hostname, { all: true })
  } catch (error) {
    throw new FetchError('域名解析失败，请检查规则里的站点地址。', 'network', true)
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new FetchError('为了安全，不访问内网或本机地址，请更换规则中的站点地址。', 'unsafe-target')
  }
  return addresses.map((entry) => entry.address).filter((address) => net.isIP(address) !== 0)
}

/**
 * 校验目标 URL 并返回 { url, addresses }。
 * 只允许 http(s)，禁止账号密码、内网 IP、回环地址；规则仓库额外拒绝所有 IP 字面量。
 */
export async function resolvePublicTarget(rawUrl, options = {}) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    throw new FetchError('目标地址为空，请检查规则里的站点地址。', 'invalid-url')
  }
  let url
  try {
    url = new URL(rawUrl.trim())
  } catch (error) {
    throw new FetchError('目标地址格式不正确，请检查规则里的站点地址。', 'invalid-url')
  }
  if (!SAFE_PROTOCOLS.has(url.protocol)) {
    throw new FetchError('只支持 http:// 或 https:// 开头的目标地址。', 'invalid-url')
  }
  if (url.username || url.password) {
    throw new FetchError('目标地址不允许包含账号和密码。', 'invalid-url')
  }

  // 绝对域名可写成结尾带点的形式（localhost. / printer.local. / metadata.），
  // WHATWG URL 不会归一化它。校验前统一去掉尾点，避免绕过本机 / 内网拦截。
  const hostname = stripBrackets(url.hostname.toLowerCase()).replace(/\.+$/, '')
  if (isFixtureTarget(url.toString())) {
    return { url, addresses: [hostname] }
  }
  if (METADATA_HOSTNAMES.has(hostname)) {
    throw new FetchError('为了安全，不访问云元数据地址，请更换规则中的站点地址。', 'unsafe-target')
  }
  if (LOCAL_HOSTNAMES.has(hostname) || LOCAL_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    throw new FetchError('为了安全，不访问本机或局域网地址，请更换规则中的站点地址。', 'unsafe-target')
  }
  if (net.isIP(hostname) !== 0) {
    if (isPrivateAddress(hostname)) {
      throw new FetchError('为了安全，不访问内网地址，请更换规则中的站点地址。', 'unsafe-target')
    }
    if (options.rejectIpLiteral) {
      throw new FetchError('为了安全，仓库地址不支持直接使用 IP 地址，请使用域名。', 'unsafe-target')
    }
  }
  const addresses = await assertPublicHostname(hostname)
  return { url, addresses }
}

/**
 * 校验目标 URL：只允许 http(s)，禁止账号密码、内网 IP、回环地址。
 * 返回 URL 对象，供重定向和搜索地址模板复用。
 */
export async function validatePublicHttpUrl(rawUrl, options = {}) {
  return (await resolvePublicTarget(rawUrl, options)).url
}

/** 把 HTTP 状态码转成中文提示。 */
function statusMessage(status) {
  if (status === 400) return '站点拒绝了这次请求，请检查规则地址。'
  if (status === 403) return '站点禁止访问，请检查规则或稍后重试。'
  if (status === 404) return '站点返回的页面不存在，请检查规则地址。'
  if (status === 429) return '访问过于频繁，请稍后重试。'
  if (status >= 500) return '目标站点暂时不可用，请稍后重试。'
  return `站点返回了异常状态码（${status}），请检查规则地址。`
}

/**
 * 从响应头或 HTML meta 中猜出编码，用 TextDecoder 解码。
 * 国内站点常见 GBK，统一转成 UTF-8 字符串再交给 cheerio。
 */
export function decodeHtml(buffer, contentType = '') {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  let charset = ''
  const headerMatch = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(String(contentType || ''))
  if (headerMatch) {
    charset = headerMatch[1].toLowerCase()
  }
  if (!charset) {
    const head = bytes.subarray(0, Math.min(bytes.length, 2048)).toString('latin1')
    const metaMatch = /<meta[^>]+charset\s*=\s*["']?([^"'\s/>]+)/i.exec(head)
    if (metaMatch) {
      charset = metaMatch[1].toLowerCase()
    }
  }
  if (charset === 'gb2312' || charset === 'gbk' || charset === 'gb-2312') {
    charset = 'gbk'
  }
  if (!charset || charset === 'utf8') {
    charset = 'utf-8'
  }
  try {
    return new TextDecoder(charset, { fatal: false }).decode(bytes)
  } catch (error) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  }
}

/** 发一次请求；3xx 返回跳转地址，由 get() 重新做安全校验后再跟随。 */
async function requestOnce(targetUrl, timeoutMs = DEFAULT_TIMEOUT_MS, options = {}) {
  const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_BYTES
  const sizeLabel = typeof options.sizeLabel === 'string' ? options.sizeLabel : '页面内容'
  const accept = typeof options.accept === 'string' ? options.accept
    : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
  const agents = createPinnedAgents(options.addresses)
  try {
    const response = await axios.get(targetUrl, {
      timeout: timeoutMs,
      maxRedirects: 0,
      validateStatus: () => true,
      responseType: 'arraybuffer',
      maxContentLength: maxBytes,
      maxBodyLength: maxBytes,
      ...agents,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept,
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    })

    const status = Number(response.status) || 0
    if (status >= 300 && status < 400 && response.headers.location) {
      return { redirect: new URL(response.headers.location, targetUrl).toString() }
    }
    if (status < 200 || status >= 300) {
      const retryable = status >= 500 || status === 429
      throw new FetchError(statusMessage(status), 'http-status', retryable)
    }

    const bytes = Buffer.from(response.data || [])
    if (bytes.length > maxBytes) {
      throw new FetchError(`${sizeLabel}过大，已停止读取以保护本地资源。`, 'http-status', false)
    }
    // JSON 规范要求 UTF-8；不按 HTML 的 content-type / meta 猜编码，避免中文被解码错。
    const html = options.utf8
      ? new TextDecoder('utf-8', { fatal: false }).decode(bytes)
      : decodeHtml(bytes, response.headers['content-type'])
    return { html }
  } catch (error) {
    if (error instanceof FetchError) {
      throw error
    }
    if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message || '')) {
      throw new FetchError('访问站点超时，请稍后重试。', 'timeout', true)
    }
    if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') {
      throw new FetchError('找不到目标站点，请检查网络或规则地址。', 'network', true)
    }
    if (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
      throw new FetchError('无法连接到目标站点，请稍后重试。', 'network', true)
    }
    if (error.response && error.response.status) {
      throw new FetchError(statusMessage(error.response.status), 'http-status', error.response.status >= 500)
    }
    if (/maxcontentlength|maxbodylength/i.test(error.message || '')) {
      throw new FetchError(`${sizeLabel}过大，已停止读取以保护本地资源。`, 'http-status', false)
    }
    throw new FetchError('抓取页面失败，请检查网络或规则地址。', 'network', true)
  }
}

/**
 * 抓取一个页面，返回 HTML 字符串。
 * - 最多重试一次（仅超时 / 网络 / 5xx）
 * - 重定向每一跳都重新做安全校验，杜绝被跳转到内网
 */
export async function get(url, options = {}) {
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS

  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      // 先解析并校验目标，拿到公网 IP 列表，连接时固定这些地址以防 DNS 重绑定。
      let resolved = await resolvePublicTarget(url)
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const result = await requestOnce(resolved.url.toString(), timeoutMs, {
          addresses: resolved.addresses,
        })
        if (!result.redirect) {
          return result.html
        }
        if (hop === MAX_REDIRECTS) {
          throw new FetchError('页面跳转次数过多，请检查规则地址。', 'too-many-redirects')
        }
        // 每一跳重定向都重新解析、校验并固定公网 IP，杜绝被跳转到内网。
        resolved = await resolvePublicTarget(result.redirect)
      }
    } catch (error) {
      lastError = error
      if (!(error instanceof FetchError) || !error.retryable || attempt === 1) {
        throw error
      }
      // 短暂等待后重试一次，不阻塞太久。
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  }
  throw lastError || new FetchError('抓取页面失败，请稍后重试。', 'network')
}

/**
 * 抓取规则仓库 manifest JSON。
 * - 复用校验层的全部 SSRF 防护，每跳重定向都重新解析、校验并固定公网 IP；
 * - 仓库地址只接受域名（拒绝 IP 字面量），超时严格 10 秒且不重试；
 * - 响应体最多 1 MB，按 UTF-8 解码（兼容 BOM），不做服务端缓存；
 * - 解析失败统一给中文 FetchError，绝不把英文异常直接透给用户。
 */
export async function getJson(url, options = {}) {
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS
  const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : 1024 * 1024
  const jsonOptions = {
    maxBytes,
    utf8: true,
    sizeLabel: '仓库文件',
    accept: 'application/json,text/plain;q=0.9,*/*;q=0.8',
  }
  const validationOptions = { rejectIpLiteral: true }

  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const resolved = await resolvePublicTarget(current, validationOptions)
    const result = await requestOnce(resolved.url.toString(), timeoutMs, {
      ...jsonOptions,
      addresses: resolved.addresses,
    })
    if (!result.redirect) {
      const text = result.html.charCodeAt(0) === 0xfeff ? result.html.slice(1) : result.html
      try {
        return JSON.parse(text)
      } catch (error) {
        throw new FetchError('仓库文件不是有效的 JSON，请检查 index.json 内容。', 'invalid-json')
      }
    }
    if (hop === MAX_REDIRECTS) {
      throw new FetchError('仓库地址跳转次数过多，请检查地址。', 'too-many-redirects')
    }
    current = result.redirect
  }
  throw new FetchError('读取仓库失败，请稍后重试。', 'network')
}

const fetcher = { get, getJson, validatePublicHttpUrl, isFixtureTarget, decodeHtml, FetchError }
export default fetcher
