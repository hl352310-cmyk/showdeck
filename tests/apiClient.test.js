import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { get, post, getData, postData } from '../src/api/client.js'

/** 构造一个最小 fetch Response 替身，不发任何真实请求。 */
function fakeResponse(body, ok = true) {
  return { ok, json: async () => body }
}

/** 固定 fetch 替身；每个用例结束自动恢复，避免污染其它测试文件。 */
const originalFetch = globalThis.fetch
function stubFetch(handler) {
  globalThis.fetch = async (...args) => handler(...args)
}
afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('apiClient 请求拼装', () => {
  it('GET 跳过空值、把对象参数 JSON 序列化并追加到已有查询串', async () => {
    let seen = null
    stubFetch(async (url, options) => {
      seen = { url, options }
      return fakeResponse({ code: 0, data: [], message: 'ok' })
    })
    await get('/api/search?from=home', {
      q: '老友记',
      rule: { id: 'r1', enabled: true },
      empty: null,
      missing: undefined,
    })
    assert.equal(seen.options.method, 'GET')
    assert.equal(seen.options.cache, 'no-store')
    assert.equal(seen.options.headers.Accept, 'application/json')
    const url = new URL(seen.url, 'http://localhost')
    assert.equal(url.searchParams.get('from'), 'home')
    assert.equal(url.searchParams.get('q'), '老友记')
    assert.deepEqual(JSON.parse(url.searchParams.get('rule')), { id: 'r1', enabled: true })
    assert.equal(url.searchParams.has('empty'), false)
    assert.equal(url.searchParams.has('missing'), false)
  })

  it('POST 以 JSON 请求体发送，并透传用户自带的请求头', async () => {
    let seen = null
    stubFetch(async (url, options) => {
      seen = options
      return fakeResponse({ code: 0, data: { ok: true }, message: 'ok' })
    })
    const result = await post('/api/repo', { url: 'https://example.com/index.json' }, {
      headers: { Authorization: 'Bearer local-token' },
    })
    assert.equal(seen.method, 'POST')
    assert.equal(seen.headers.Authorization, 'Bearer local-token')
    assert.equal(seen.headers['Content-Type'], 'application/json;charset=utf-8')
    assert.deepEqual(JSON.parse(seen.body), { url: 'https://example.com/index.json' })
    assert.equal(result.code, 0)
  })

  it('非法 options.headers 被忽略，不影响默认请求头', async () => {
    let seen = null
    stubFetch(async (url, options) => {
      seen = options
      return fakeResponse({ code: 0, data: null, message: 'ok' })
    })
    await get('/api/ping', {}, { headers: ['不是对象'] })
    assert.deepEqual(seen.headers, { Accept: 'application/json' })
  })
})

describe('apiClient 响应解包', () => {
  it('code 为 0 时返回完整信封，快捷方法只取 data', async () => {
    const envelope = { code: 0, data: { id: 'd1' }, message: 'ok' }
    stubFetch(async () => fakeResponse(envelope))
    assert.deepEqual(await get('/api/x'), envelope)
    assert.deepEqual(await getData('/api/x'), envelope.data)
    assert.deepEqual(await postData('/api/x', {}), envelope.data)
  })

  it('code 非 0 与非 2xx 都抛中文错误，消息非字符串时回退', async () => {
    stubFetch(async () => fakeResponse({ code: 1, message: '规则地址无效。' }))
    await assert.rejects(get('/api/x'), /规则地址无效/)
    stubFetch(async () => fakeResponse({ code: 1, message: { detail: '英文对象' } }))
    await assert.rejects(get('/api/x'), /^Error: 请求失败，请稍后重试。$/)
    stubFetch(async () => fakeResponse({ code: 0, message: '服务开小差了。' }, false))
    await assert.rejects(get('/api/x'), /服务开小差了/)
    stubFetch(async () => fakeResponse({}, false))
    await assert.rejects(get('/api/x'), /请求失败，请稍后重试/)
  })

  it('JSON 解析失败与原始值响应都报数据格式错误，不误报成连接失败', async () => {
    stubFetch(async () => ({
      ok: true,
      json: async () => { throw new SyntaxError('bad json') },
    }))
    await assert.rejects(get('/api/x'), /服务返回的数据格式不正确/)
    for (const body of ['"oops"', 42, null, [], true]) {
      stubFetch(async () => fakeResponse(body))
      await assert.rejects(get('/api/x'), (error) => {
        assert.equal(error.message, '服务返回的数据格式不正确，请稍后重试。')
        assert.equal(error.message.includes('无法连接本地服务'), false)
        return true
      })
    }
  })

  it('缺少 code 字段时按契约错误提示', async () => {
    stubFetch(async () => fakeResponse({ data: [], message: 'ok' }))
    await assert.rejects(get('/api/x'), /服务返回的数据格式不正确/)
  })

  it('网络异常与超时分别给中文提示，POST 也走同一归一化', async () => {
    stubFetch(async () => { throw new TypeError('Failed to fetch') })
    await assert.rejects(get('/api/x'), /无法连接本地服务/)
    await assert.rejects(post('/api/x', {}), /无法连接本地服务/)
    const timeout = new Error('aborted')
    timeout.name = 'AbortError'
    stubFetch(async () => { throw timeout })
    await assert.rejects(get('/api/x'), /请求超时，请稍后重试/)
  })

  it('抛出非 Error 值时也返回带中文 message 的普通错误', async () => {
    for (const thrown of ['boom', 42, { detail: 'oops' }, null, undefined]) {
      stubFetch(async () => { throw thrown })
      for (const request of [() => get('/api/x'), () => post('/api/x', {})]) {
        await assert.rejects(request(), (error) => {
          assert.ok(error instanceof Error)
          assert.equal(error.message, '请求失败，请稍后重试。')
          return true
        })
      }
    }
  })

  it('参数序列化失败时给中文提示，且不会发出请求', async () => {
    let called = false
    stubFetch(async () => { called = true; return fakeResponse({ code: 0, data: null, message: 'ok' }) })
    const circular = {}
    circular.self = circular
    await assert.rejects(get('/api/x', { rule: circular }), /请求参数格式不正确/)
    await assert.rejects(post('/api/x', { size: 1n }), /请求参数格式不正确/)
    assert.equal(called, false)
  })
})
