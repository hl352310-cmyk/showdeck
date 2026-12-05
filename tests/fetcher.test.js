import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import {
  FetchError,
  createPinnedAgents,
  decodeHtml,
  resolvePublicTarget,
} from '../server/fetcher.js'

/** 测试期间强制生产模式，避免本地 fixture 端口放行干扰 SSRF 断言；结束后恢复原值。 */
async function inProduction(run) {
  const previous = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    return await run()
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV
    } else {
      process.env.NODE_ENV = previous
    }
  }
}

/** 当前运行时的 TextDecoder 是否支持 GBK，避免不同 Node 构建导致测试误判。 */
function supportsGbk() {
  try {
    new TextDecoder('gbk')
    return true
  } catch (error) {
    return false
  }
}

/** 断言异步调用抛出指定 kind 的 FetchError，且对外文案为中文。 */
async function expectFetchError(run, kind) {
  let caught = null
  try {
    await run()
  } catch (error) {
    caught = error
  }
  assert.ok(caught instanceof FetchError, '应抛出 FetchError')
  assert.equal(caught.kind, kind)
  assert.match(caught.message, /[\u4e00-\u9fa5]/, '对外错误文案必须是中文')
  return caught
}

describe('resolvePublicTarget 的 SSRF 边界', () => {
  it('拒绝回环、链路本地、IPv6 回环与内网地址', async () => {
    await inProduction(async () => {
      const targets = [
        'http://127.0.0.1:9/',
        'http://169.254.169.254/',
        'http://[::1]/',
        'http://10.0.0.1/',
      ]
      for (const target of targets) {
        const error = await expectFetchError(() => resolvePublicTarget(target), 'unsafe-target')
        assert.ok(error.message.length > 0)
      }
    })
  })

  it('拒绝 IPv4 映射 IPv6 的内网十六进制写法，放行公网映射写法', async () => {
    await inProduction(async () => {
      for (const target of [
        'http://[::ffff:c0a8:101]/',
        'http://[::ffff:7f00:1]/',
        'http://[::ffff:a9fe:a9fe]/',
      ]) {
        await expectFetchError(() => resolvePublicTarget(target), 'unsafe-target')
      }
      const publicTarget = await resolvePublicTarget('http://[::ffff:0808:0808]/')
      assert.equal(publicTarget.url.hostname, '[::ffff:808:808]')
    })
  })

  it('拒绝 IPv4 兼容 IPv6 写法里的内网地址，放行公网写法', async () => {
    await inProduction(async () => {
      for (const target of [
        'http://[::192.168.1.1]/',
        'http://[::127.0.0.1]/',
        'http://[::169.254.169.254]/',
      ]) {
        await expectFetchError(() => resolvePublicTarget(target), 'unsafe-target')
      }
      const publicTarget = await resolvePublicTarget('http://[::8.8.8.8]/')
      assert.equal(net.isIP(publicTarget.url.hostname.slice(1, -1)), 6)
    })
  })

  it('拒绝 NAT64 前缀里嵌入的内网 IPv4，放行公网映射写法', async () => {
    await inProduction(async () => {
      for (const target of [
        'http://[64:ff9b::c0a8:101]/',
        'http://[64:ff9b::7f00:1]/',
        'http://[64:ff9b::a9fe:a9fe]/',
        'http://[64:ff9b:1::c0a8:101]/',
      ]) {
        await expectFetchError(() => resolvePublicTarget(target), 'unsafe-target')
      }
      await expectFetchError(() => resolvePublicTarget('http://[64:ff9b::xyz]/'), 'invalid-url')
      const publicTarget = await resolvePublicTarget('http://[64:ff9b::0808:0808]/')
      assert.equal(net.isIP(publicTarget.url.hostname.slice(1, -1)), 6)
    })
  })

  it('拒绝 RFC 5737 文档示例网段', async () => {
    await inProduction(async () => {
      const targets = [
        'http://192.0.2.10/',
        'http://192.88.99.10/',
        'http://198.51.100.10/',
        'http://203.0.113.10/',
      ]
      for (const target of targets) {
        await expectFetchError(() => resolvePublicTarget(target), 'unsafe-target')
      }
    })
  })

  it('拒绝云元数据主机名', async () => {
    await inProduction(async () => {
      await expectFetchError(
        () => resolvePublicTarget('http://metadata.google.internal/computeMetadata/v1/'),
        'unsafe-target',
      )
    })
  })

  it('拒绝结尾带点的本机 / 局域网 / 元数据域名', async () => {
    await inProduction(async () => {
      const targets = [
        'http://localhost./video',
        'http://printer.local./video',
        'http://host.internal./video',
        'http://metadata./latest/meta-data',
      ]
      for (const target of targets) {
        await expectFetchError(() => resolvePublicTarget(target), 'unsafe-target')
      }
    })
  })

  it('公网 IP 字面量直接返回且不触发 DNS 查询', async () => {
    await inProduction(async () => {
      const resolved = await resolvePublicTarget('http://1.1.1.1/x')
      assert.equal(resolved.url.toString(), 'http://1.1.1.1/x')
      assert.deepEqual(resolved.addresses, ['1.1.1.1'])
    })
  })

  it('rejectIpLiteral 开启时拒绝 IP 字面量并给出中文提示', async () => {
    await inProduction(async () => {
      const error = await expectFetchError(
        () => resolvePublicTarget('http://1.1.1.1/x', { rejectIpLiteral: true }),
        'unsafe-target',
      )
      assert.match(error.message, /IP 地址/)
    })
  })

  it('非法地址与协议错误均使用中文文案', async () => {
    await expectFetchError(() => resolvePublicTarget(''), 'invalid-url')
    await expectFetchError(() => resolvePublicTarget('not a url'), 'invalid-url')
    await expectFetchError(() => resolvePublicTarget('ftp://1.1.1.1/x'), 'invalid-url')
    await expectFetchError(() => resolvePublicTarget('http://user:pass@1.1.1.1/x'), 'invalid-url')
  })
})

describe('createPinnedAgents 固定解析结果', () => {
  it('lookup 在指定 family 4 时只返回固定 IP', () => {
    const agents = createPinnedAgents(['1.1.1.1'])
    assert.equal(typeof agents.httpAgent.options.lookup, 'function')
    assert.equal(typeof agents.httpsAgent.options.lookup, 'function')
    agents.httpAgent.options.lookup('example.com', { family: 4 }, (error, address, family) => {
      assert.equal(error, null)
      assert.equal(address, '1.1.1.1')
      assert.equal(family, 4)
      assert.equal(net.isIP(address), 4)
    })
  })

  it('lookup 在 all:true 时只返回固定 IP 列表', () => {
    const agents = createPinnedAgents(['1.1.1.1'])
    agents.httpAgent.options.lookup('example.com', { all: true }, (error, list) => {
      assert.equal(error, null)
      assert.deepEqual(list, [{ address: '1.1.1.1', family: 4 }])
    })
  })

  it('空地址列表不创建自定义 agent', () => {
    assert.deepEqual(createPinnedAgents([]), {})
    assert.deepEqual(createPinnedAgents(['not-an-ip']), {})
  })
})

describe('decodeHtml 中文解码', () => {
  it('按 UTF-8 解码中文 Buffer', () => {
    assert.equal(decodeHtml(Buffer.from('追剧指南', 'utf8'), 'text/html; charset=utf-8'), '追剧指南')
  })

  it('按 charset=gbk 解码中文 Buffer', () => {
    // “中文” 两字的 GBK 字节为 D6 D0 CE C4。
    const bytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4])
    let decoded = ''
    assert.doesNotThrow(() => {
      decoded = decodeHtml(bytes, 'text/html; charset=gbk')
    })
    if (supportsGbk()) {
      assert.equal(decoded, '中文')
    }
  })

  it('从 HTML meta 中识别 GBK 编码', () => {
    const html = Buffer.from(
      '<meta charset="gbk">\xd6\xd0\xce\xc4',
      'latin1',
    )
    let decoded = ''
    assert.doesNotThrow(() => {
      decoded = decodeHtml(html)
    })
    if (supportsGbk()) {
      assert.ok(decoded.includes('中'))
    }
  })
})
