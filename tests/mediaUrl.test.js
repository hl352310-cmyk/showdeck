import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateMediaUrl, isSafeMediaUrl } from '../src/utils/mediaUrl.js'

const CHINESE = /[\u4e00-\u9fff]/

/** 断言一个地址被拒绝，且提示是中文、url 为空。 */
function assertRejected(rawUrl, expectedFragment) {
  const result = validateMediaUrl(rawUrl)
  assert.equal(result.ok, false, `应当拒绝：${String(rawUrl)}`)
  assert.equal(result.url, '')
  assert.match(result.message, CHINESE)
  if (expectedFragment) {
    assert.ok(result.message.includes(expectedFragment), `提示应包含「${expectedFragment}」：${result.message}`)
  }
  assert.equal(isSafeMediaUrl(rawUrl), false)
}

describe('validateMediaUrl - 允许的公网地址', () => {
  it('http(s) 公网地址放行并返回规范化地址与中文成功提示', () => {
    const result = validateMediaUrl('https://example.com/video/episode-01.mp4')
    assert.equal(result.ok, true)
    assert.equal(result.url, 'https://example.com/video/episode-01.mp4')
    assert.equal(result.message, '校验通过')
    assert.match(result.message, CHINESE)
    assert.equal(isSafeMediaUrl('https://example.com/video/episode-01.mp4'), true)
  })

  it('带端口、查询参数与公网 IP 的地址放行', () => {
    assert.equal(validateMediaUrl('http://media.example.org:8080/v/1.m3u8?token=abc').ok, true)
    assert.equal(validateMediaUrl('https://8.8.8.8/subtitle.vtt').ok, true)
    assert.equal(validateMediaUrl('  https://example.com/a.mp4  ').url, 'https://example.com/a.mp4')
  })
})

describe('validateMediaUrl - 空值与协议边界', () => {
  it('空值与非字符串被拒绝', () => {
    assertRejected('', '地址不能为空')
    assertRejected('   ', '地址不能为空')
    assertRejected(null, '地址不能为空')
    assertRejected(undefined, '地址不能为空')
  })

  it('格式不完整的地址被拒绝', () => {
    assertRejected('not-a-url', '地址格式不正确')
    assertRejected('/relative/path.mp4', '地址格式不正确')
    assertRejected('example.com/video.mp4', '地址格式不正确')
  })

  it('非 http(s) 协议被拒绝', () => {
    assertRejected('ftp://example.com/video.mp4', '只支持 http:// 或 https://')
    assertRejected('file:///etc/passwd', '只支持 http:// 或 https://')
    assertRejected('javascript:alert(1)', '只支持 http:// 或 https://')
  })

  it('带账号密码的地址被拒绝', () => {
    assertRejected('https://user:pass@example.com/video.mp4', '账号和密码')
    assertRejected('http://admin@example.com/video.mp4', '账号和密码')
  })
})

describe('validateMediaUrl - SSRF 防护边界', () => {
  it('本机域名、.local/.internal 与元数据主机名被拒绝', () => {
    assertRejected('http://localhost:8080/video.mp4', '本机')
    assertRejected('http://printer.local/video.mp4', '局域网')
    assertRejected('http://host.internal/video.mp4', '局域网')
    assertRejected('http://metadata/latest/meta-data', '云元数据')
    assertRejected('http://metadata.google.internal/computeMetadata/v1/', '云元数据')
    assertRejected('http://instance-data/latest/meta-data', '云元数据')
  })

  it('私网、回环与保留 IPv4 段被拒绝', () => {
    assertRejected('http://127.0.0.1/video.mp4', '内网')
    assertRejected('http://10.0.0.1/video.mp4', '内网')
    assertRejected('http://192.168.1.1/video.mp4', '内网')
    assertRejected('http://169.254.169.254/latest/meta-data/', '内网')
    assertRejected('http://100.100.100.200/latest/meta-data', '内网')
    assertRejected('http://172.16.0.1/video.mp4', '内网')
    assertRejected('http://0.0.0.0/video.mp4', '内网')
  })

  it('RFC 5737 文档示例网段与抓取层口径一致地被拒绝', () => {
    assertRejected('http://192.0.0.1/video.mp4', '内网') // IETF 协议分配段 192.0.0.0/24
    assertRejected('http://192.0.0.9/subtitle.vtt', '内网')
    assertRejected('http://192.0.2.10/video.mp4', '内网')
    assertRejected('http://192.88.99.10/video.mp4', '内网')
    assertRejected('http://198.51.100.10/video.mp4', '内网')
    assertRejected('http://203.0.113.10/video.mp4', '内网')
  })

  it('IPv6 回环与私网字面量被拒绝', () => {
    assertRejected('http://[::1]/video.mp4', '内网')
    assertRejected('http://[fd00::1]/video.mp4', '内网')
    assertRejected('http://[fe80::1]/video.mp4', '内网')
    assertRejected('http://[::ffff:127.0.0.1]/video.mp4', '内网')
  })

  it('IPv4 兼容 IPv6 写法里的内网地址被拒绝，公网写法放行', () => {
    assertRejected('http://[::192.168.1.1]/video.mp4', '内网')
    assertRejected('http://[::127.0.0.1]/video.mp4', '内网')
    assertRejected('http://[::169.254.169.254]/latest/meta-data', '内网')
    assert.equal(validateMediaUrl('http://[::8.8.8.8]/video.mp4').ok, true)
    assertRejected('http://[::2]/video.mp4', '内网')
  })

  it('IPv4 映射 IPv6 的十六进制写法也被拒绝（浏览器会归一化点分写法）', () => {
    assertRejected('http://[::ffff:c0a8:101]/video.mp4', '内网') // 192.168.1.1
    assertRejected('http://[::ffff:7f00:1]/video.mp4', '内网') // 127.0.0.1
    assertRejected('http://[::ffff:a9fe:a9fe]/latest/meta-data', '内网') // 169.254.169.254
    assertRejected('http://[0:0:0:0:0:ffff:c0a8:1]/video.mp4', '内网') // 192.168.0.1
    assertRejected('http://[::ffff:1234]/video.mp4', '内网') // 无法识别的映射形式同样拒绝
    assert.equal(validateMediaUrl('http://[::ffff:0808:0808]/video.mp4').ok, true) // 8.8.8.8 公网放行
  })

  it('NAT64 前缀里嵌入的内网 IPv4 也被拒绝', () => {
    assertRejected('http://[64:ff9b::c0a8:101]/video.mp4', '内网') // 192.168.1.1
    assertRejected('http://[64:ff9b::7f00:1]/video.mp4', '内网') // 127.0.0.1
    assertRejected('http://[64:ff9b::a9fe:a9fe]/latest/meta-data', '内网') // 169.254.169.254
    assertRejected('http://[64:ff9b:1::c0a8:101]/video.mp4', '内网') // 本地实验前缀
    assertRejected('http://[64:ff9b::xyz]/video.mp4', '地址格式') // 畸形写法由 URL 解析器先行拒绝
    assert.equal(validateMediaUrl('http://[64:ff9b::0808:0808]/video.mp4').ok, true) // 8.8.8.8 公网放行
  })

  it('结尾带点的本机 / 内网 / 元数据域名同样被拒绝', () => {
    assertRejected('http://localhost./video.mp4', '本机')
    assertRejected('http://printer.local./video.mp4', '局域网')
    assertRejected('http://host.internal./video.mp4', '局域网')
    assertRejected('http://metadata./latest/meta-data', '云元数据')
  })

  it('与本地域名相似的公网域名不被误杀', () => {
    assert.equal(validateMediaUrl('https://example.localhost.site/video.mp4').ok, true)
    assert.equal(validateMediaUrl('https://localhost.example.com/video.mp4').ok, true)
  })
})
