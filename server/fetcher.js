import axios from 'axios'
import net from 'node:net'
import dns from 'node:dns/promises'

/**
 * HTTP 抓取层：只访问公网 http(s) 地址，带超时、重试、重定向校验和错误分类。
 * 所有抛给上层的错误都是中文 FetchError，避免英文报错直接出现在界面上。
 */

const DEFAULT_TIMEOUT_MS = 10000
const MAX_REDIRECTS = 3
const MAX_BYTES = 5 * 1024 * 1024
const SAFE_PROTOCOLS = new Set(['http:', 'https:'])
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
 * 正常用户运行时该值为 0，所有私网 / 回环地址都会被拒绝。
 */
function fixturePort() {
  const port = Number(process.env.DRAMA_HUB_FIXTURE_PORT)
  return Number.isInteger(port) && port > 0 ? port : 0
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
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 192 && b === 0) return true
  if (a >= 224) return true
  return false
}

/** 判断 IPv6 是否属于回环 / 私网 / 链路本地地址。 */
function isPrivateIpv6(address) {
  const value = address.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (/^::ffff:/.test(value)) {
    const mapped = value.slice(7)
    return net.isIPv4(mapped) ? isPrivateIpv4(mapped) : true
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

/** 检查域名解析结果，防止域名指向内网（DNS rebinding 的基础防护）。 */
async function assertPublicHostname(hostname) {
  if (net.isIP(hostname) !== 0) {
    return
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
}

/**
 * 校验目标 URL：只允许 http(s)，禁止账号密码、内网 IP、回环地址。
 * 返回 URL 对象，供重定向和搜索地址模板复用。
 */
export async function validatePublicHttpUrl(rawUrl) {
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

  const hostname = stripBrackets(url.hostname.toLowerCase())
  const allowedFixture = hostname === '127.0.0.1' && Number(url.port) === fixturePort() && fixturePort() > 0
  if (allowedFixture) {
    return url
  }
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new FetchError('为了安全，不访问本机或局域网地址，请更换规则中的站点地址。', 'unsafe-target')
  }
  if (net.isIP(hostname) !== 0 && isPrivateAddress(hostname)) {
    throw new FetchError('为了安全，不访问内网地址，请更换规则中的站点地址。', 'unsafe-target')
  }
  await assertPublicHostname(hostname)
  return url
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
async function requestOnce(targetUrl, timeoutMs = DEFAULT_TIMEOUT_MS) {
  try {
    const response = await axios.get(targetUrl, {
      timeout: timeoutMs,
      maxRedirects: 0,
      validateStatus: () => true,
      responseType: 'arraybuffer',
      maxContentLength: MAX_BYTES,
      maxBodyLength: MAX_BYTES,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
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
    if (bytes.length > MAX_BYTES) {
      throw new FetchError('页面内容过大，已停止读取以保护本地资源。', 'http-status', false)
    }
    return { html: decodeHtml(bytes, response.headers['content-type']) }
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
      throw new FetchError('页面内容过大，已停止读取以保护本地资源。', 'http-status', false)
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
      let current = (await validatePublicHttpUrl(url)).toString()
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const result = await requestOnce(current, timeoutMs)
        if (!result.redirect) {
          return result.html
        }
        if (hop === MAX_REDIRECTS) {
          throw new FetchError('页面跳转次数过多，请检查规则地址。', 'too-many-redirects')
        }
        current = (await validatePublicHttpUrl(result.redirect)).toString()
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

const fetcher = { get, validatePublicHttpUrl, decodeHtml, FetchError }
export default fetcher
