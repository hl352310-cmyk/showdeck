import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { shouldServeSpaIndex, startServer } from '../server/index.js'

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'showdeck-static-'))
fs.writeFileSync(path.join(tempDir, 'index.html'), '<!doctype html><title>showdeck</title>')
let server = null
let base = ''

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve))
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('桌面端静态资源回落规则', () => {
  it('SPA 页面路径回落 index.html，接口与资源路径不回落', () => {
    assert.equal(shouldServeSpaIndex('/'), true)
    assert.equal(shouldServeSpaIndex('/rules/market'), true)
    assert.equal(shouldServeSpaIndex('/play/1/1/1'), true)
    assert.equal(shouldServeSpaIndex('/api/health'), false)
    assert.equal(shouldServeSpaIndex('/assets/missing.js'), false)
    assert.equal(shouldServeSpaIndex(''), false)
    assert.equal(shouldServeSpaIndex(null), false)
  })

  it('缺失的打包资源返回统一 404 中文响应，而不是 HTML', async () => {
    const result = await startServer({ staticDir: tempDir, port: 0 })
    server = result.server
    base = `http://127.0.0.1:${result.port}`

    const asset = await fetch(`${base}/assets/does-not-exist.js`)
    assert.equal(asset.status, 404)
    const body = await asset.json()
    assert.equal(body.code, 404)
    assert.equal(body.data, null)
    assert.match(body.message, /资源不存在/)
    assert.match(body.message, /[\u4e00-\u9fff]/)

    const page = await fetch(`${base}/rules/market`)
    assert.equal(page.status, 200)
    assert.match(await page.text(), /showdeck/)
  })
})
