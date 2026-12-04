import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { resolvePlayUrl } from '../src/services/contentService.js'

const originalFetch = globalThis.fetch
const CHINESE = /[\u4e00-\u9fff]/
const RULE = { id: 'rule-1', name: '示例规则', enabled: true }
const SAFE_URL = 'https://cdn.example.com/videos/s1e1.mp4'

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, data, message: '成功' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

let calls

beforeEach(() => {
  calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    return jsonResponse(SAFE_URL)
  }
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('播放地址安全校验', () => {
  it('集里自带的安全直链直接使用，不发额外请求', async () => {
    const url = await resolvePlayUrl({ playUrl: '  https://cdn.example.com/a.mp4  ' }, RULE)
    assert.equal(url, 'https://cdn.example.com/a.mp4')
    assert.equal(calls.length, 0)
  })

  it('集里自带的不安全直链被拒绝并给出中文提示', async () => {
    const unsafe = [
      'file:///C:/movie.mp4',
      'javascript:alert(1)',
      'http://127.0.0.1/a.mp4',
      'https://192.168.1.9/a.mp4',
      'https://cdn.example.com@127.0.0.1/a.mp4',
      'http://169.254.169.254/latest/meta-data',
      'https://user:pass@cdn.example.com/a.mp4',
    ]
    for (const playUrl of unsafe) {
      await assert.rejects(() => resolvePlayUrl({ playUrl }, RULE), CHINESE, playUrl)
    }
    assert.equal(calls.length, 0)
  })

  it('规则解析出的不安全直链不会交给播放器', async () => {
    globalThis.fetch = async (url) => {
      calls.push({ url })
      return jsonResponse('http://10.0.0.7/secret.mp4')
    }
    await assert.rejects(
      () => resolvePlayUrl({ detailUrl: 'https://example.com/play/1' }, RULE),
      CHINESE,
    )
    assert.equal(calls.length, 1)
  })

  it('规则解析出的公网直链规范化后返回', async () => {
    globalThis.fetch = async () => jsonResponse('https://cdn.example.com/videos/a.mp4?x=1')
    const url = await resolvePlayUrl({ detailUrl: 'https://example.com/play/1' }, RULE)
    assert.equal(url, 'https://cdn.example.com/videos/a.mp4?x=1')
  })

  it('返回空值或非字符串时给出中文错误', async () => {
    for (const data of ['', null, 42, {}, ['url']]) {
      globalThis.fetch = async () => jsonResponse(data)
      await assert.rejects(
        () => resolvePlayUrl({ detailUrl: 'https://example.com/play/1' }, RULE),
        CHINESE,
      )
    }
  })

  it('缺少集 / 详情地址 / 规则时分别给出中文提示', async () => {
    await assert.rejects(() => resolvePlayUrl(null, RULE), CHINESE)
    await assert.rejects(() => resolvePlayUrl({}, RULE), CHINESE)
    await assert.rejects(() => resolvePlayUrl({ detailUrl: 'https://example.com/play/1' }, null), CHINESE)
    assert.equal(calls.length, 0)
  })
})
