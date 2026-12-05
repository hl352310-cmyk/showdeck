/**
 * 媒体地址安全校验（前端等价实现）。
 *
 * 与后端 server/fetcher.js 的 validatePublicHttpUrl 保持同一思路：
 * 只允许 http(s)、禁止账号密码、拒绝本机 / 内网 / 回环 / 云元数据地址。
 * 浏览器无法在校验阶段做 DNS 解析，因此这里额外拒绝常见的本地域名、
 * .local / .internal 后缀与所有私网 IP 字面量；不做任何网络请求。
 */

const SAFE_PROTOCOLS = new Set(['http:', 'https:'])
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/
const IPV6_PATTERN = /^[0-9a-f:.]+$/i

/** 本机 / 局域网专用域名后缀。 */
const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa']

/** 云厂商元数据服务的固定主机名。 */
const METADATA_HOSTNAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
  'kubernetes.default',
  'kubernetes.default.svc',
])

/** 去掉 IPv6 字面量外层的方括号。 */
function stripBrackets(hostname) {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

/** 判断 IPv4 是否私网 / 保留地址段。 */
function isPrivateIpv4(address) {
  const parts = address.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true
  }
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true // 含 169.254.169.254 / 169.254.170.2 云元数据
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // 含阿里云 100.100.100.200
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 192 && b === 0) return true
  if (a >= 224) return true
  return false
}

/** 判断 IPv6 是否回环 / 私网 / 链路本地 / 文档示例地址。 */
function isPrivateIpv6(address) {
  const value = address.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice(7)
    return IPV4_PATTERN.test(mapped) ? isPrivateIpv4(mapped) : true
  }
  if (/^f[cd][0-9a-f]*:/.test(value)) return true // fc00::/7
  if (/^fe[89ab][0-9a-f]*:/.test(value)) return true // fe80::/10
  if (value.startsWith('2001:db8')) return true
  return false
}

/** 判断一个 IP 字面量是否不安全；非 IP 返回 false。 */
function isPrivateIp(address) {
  if (IPV4_PATTERN.test(address)) {
    return isPrivateIpv4(address)
  }
  if (address.includes(':') && IPV6_PATTERN.test(address)) {
    return isPrivateIpv6(address)
  }
  return false
}

/**
 * 校验一条媒体直链（视频或字幕）。
 * @param {string} rawUrl 用户或规则提供的原始地址
 * @returns {{ ok: boolean, url: string, message: string }} 校验结果与中文提示
 */
export function validateMediaUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return { ok: false, url: '', message: '地址不能为空，请填写 http:// 或 https:// 开头的地址。' }
  }
  const text = rawUrl.trim()
  let parsed
  try {
    parsed = new URL(text)
  } catch (error) {
    return { ok: false, url: '', message: '地址格式不正确，请填写完整的 http:// 或 https:// 地址。' }
  }
  if (!SAFE_PROTOCOLS.has(parsed.protocol)) {
    return { ok: false, url: '', message: '只支持 http:// 或 https:// 开头的地址。' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, url: '', message: '地址不允许包含账号和密码。' }
  }

  // DNS 的绝对域名写法允许结尾带点（如 localhost. / printer.local.），
  // 但 URL 解析器不会把它归一化；若只按字面量判断就会绕过本机与内网拦截。
  const hostname = stripBrackets(parsed.hostname.toLowerCase()).replace(/\.+$/, '')
  if (hostname === '' || hostname === 'localhost' || METADATA_HOSTNAMES.has(hostname)) {
    return { ok: false, url: '', message: '为了安全，不支持本机、内网或云元数据地址。' }
  }
  if (LOCAL_SUFFIXES.some((suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix))) {
    return { ok: false, url: '', message: '为了安全，不支持本机或局域网地址。' }
  }
  if (isPrivateIp(hostname)) {
    return { ok: false, url: '', message: '为了安全，不支持内网、回环或云元数据地址。' }
  }
  return { ok: true, url: parsed.toString(), message: '校验通过' }
}

/** 只判断地址是否安全可用。 */
export function isSafeMediaUrl(rawUrl) {
  return validateMediaUrl(rawUrl).ok
}

export default { validateMediaUrl, isSafeMediaUrl }
