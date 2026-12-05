import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from '../server/index.js'

let server = null
let base = ''

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve))
  }
})

/** 所有接口都必须返回统一的 { code, data, message }，且错误文案为中文。 */
async function assertEnvelope(response, expectedStatus) {
  assert.equal(response.status, expectedStatus)
  assert.match(response.headers.get('cache-control') || '', /no-store/)
  const body = await response.json()
  assert.deepEqual(Object.keys(body).sort(), ['code', 'data', 'message'])
  assert.equal(body.code, expectedStatus)
  assert.match(body.message, /[\u4e00-\u9fff]/)
  return body
}

describe('本地 API 统一契约', () => {
  it('启动后先分配空闲端口，健康检查返回中文成功响应', async () => {
    const result = await startServer({ port: 0 })
    server = result.server
    base = `http://127.0.0.1:${result.port}`
    assert.ok(result.port > 0)
    const response = await fetch(`${base}/api/health`)
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.deepEqual(body, { code: 0, data: 'ok', message: '正常' })
  })

  it('未实现的接口返回中文 404，不暴露 HTML', async () => {
    const body = await assertEnvelope(await fetch(`${base}/api/not-here`), 404)
    assert.match(body.message, /接口不存在/)
  })

  it('缺少必填参数时先报中文错误，不会发出抓取请求', async () => {
    const missingKeyword = await assertEnvelope(await fetch(`${base}/api/search`), 400)
    assert.match(missingKeyword.message, /搜索关键词/)
    const missingRule = await assertEnvelope(await fetch(`${base}/api/search?q=test`), 400)
    assert.match(missingRule.message, /规则参数/)
    const missingDetail = await assertEnvelope(await fetch(`${base}/api/detail`), 400)
    assert.match(missingDetail.message, /详情地址/)
    const missingPlay = await assertEnvelope(await fetch(`${base}/api/play`), 400)
    assert.match(missingPlay.message, /播放地址/)
  })

  it('坏规则 JSON 与未配置元数据 Token 都有中文提示', async () => {
    const badRule = await assertEnvelope(
      await fetch(`${base}/api/search?q=test&rule=${encodeURIComponent('{bad')}`),
      400,
    )
    assert.match(badRule.message, /规则 JSON/)
    for (const endpoint of ['/api/meta/search', '/api/meta/detail', '/api/meta/similar']) {
      const body = await assertEnvelope(await fetch(`${base}${endpoint}`), 400)
      assert.match(body.message, /Token/)
    }
  })

  it('仓库代理拒绝 IP 字面量与非法地址，不会触网', async () => {
    const badUrl = await assertEnvelope(
      await fetch(`${base}/api/repo/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'not-a-url' }),
      }),
      400,
    )
    assert.match(badUrl.message, /仓库地址格式不正确/)
    const ipUrl = await assertEnvelope(
      await fetch(`${base}/api/repo/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'http://8.8.8.8/index.json' }),
      }),
      400,
    )
    assert.match(ipUrl.message, /IP 地址/)
  })
})
