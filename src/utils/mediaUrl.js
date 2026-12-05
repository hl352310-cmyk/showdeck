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
  const [a, b, c] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true // 含 169.254.169.254 / 169.254.170.2 云元数据
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // 含阿里云 100.100.100.200
  if (a === 198 && (b === 18 || b === 19)) return true
  // 192.0.0.0/24 是 IETF 协议分配段（含 RFC 5737 的 192.0.2.0/24），
  // 抓取层 server/fetcher.js 已整体拦截，这里必须保持同一口径。
  if (a === 192 && b === 0) return true
  // RFC 5737 文档示例段：与服务端 server/fetcher.js 保持同一口径。
  // 这类地址不是真实公网目标，放行只会得到无效播放 / 字幕链接。
  if (a === 192 && b === 88 && c === 99) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

/** 判断 IPv6 是否回环 / 私网 / 链路本地 / 文档示例地址。 */
function isPrivateIpv6(address) {
  const value = address.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice(7)
    if (IPV4_PATTERN.test(mapped)) {
      return isPrivateIpv4(mapped)
    }
    // WHATWG URL 会把点分十进制压成十六进制：::ffff:192.168.1.1 → ::ffff:c0a8:101。
    // 只看点分写法会让内网地址通过前端校验，这里把两组十六进制还原成 IPv4 再判断。
    const groups = mapped.split(':')
    if (groups.length === 2 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      // 每组 16 位装两个字节：c0a8 → 192.168，0808 → 8.8。
      const octets = groups.flatMap((group) => {
        const value = parseInt(group, 16)
        return [(value >> 8) & 255, value & 255]
      })
      return isPrivateIpv4(octets.join('.'))
    }
    // 不是可识别的 IPv4 映射形式时一律拒绝，不给未知写法留缝隙。
    return true
  }
  // NAT64 良知前缀 64:ff9b::/96（含本地实验前缀 64:ff9b:1::/48）把 IPv4 嵌在末尾 32 位。
  // 只按 IPv6 前缀判断会让 ::ffff 之外的内网 IPv4 绕过校验，必须取出末尾两组还原成 IPv4。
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
    // 不是可识别的 NAT64 映射写法一律拒绝，不给未知格式留缝隙。
    return true
  }
  // 已废弃但仍被部分系统接受的 IPv4 兼容写法：::192.168.1.1 → ::c0a8:101。
  // 只按 :: 前缀放行会让内网地址绕过校验，必须还原末尾两组再判断。
  if (value.startsWith('::')) {
    const groups = value.slice(2).split(':').filter(Boolean)
    if (groups.length === 2 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
      const octets = groups.flatMap((group) => {
        const number = parseInt(group, 16)
        return [(number >> 8) & 255, number & 255]
      })
      return isPrivateIpv4(octets.join('.'))
    }
    // 其它无法识别的 :: 短写法一律拒绝，不给未知格式留缝隙。
    return true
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
