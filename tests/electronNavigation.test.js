import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { classifyNavigation, formatLoadFailure } = require('../electron/navigation.cjs')

const APP_URL = 'http://127.0.0.1:43210/'
const CHINESE = /[\u4e00-\u9fff]/

describe('Electron 窗口导航判定', () => {
  it('同源页面导航留在窗口内', () => {
    const decision = classifyNavigation(APP_URL, 'http://127.0.0.1:43210/play/1/1/2?from=home')
    assert.equal(decision.action, 'allow')
    assert.match(decision.reason, CHINESE)
  })

  it('外部 http(s) 链接交给系统浏览器', () => {
    const decision = classifyNavigation(APP_URL, 'https://example.com/help?a=1')
    assert.equal(decision.action, 'external')
    assert.equal(decision.url, 'https://example.com/help?a=1')
    assert.match(decision.reason, CHINESE)
  })

  it('非 http(s) 协议与坏地址被拒绝，且不返回可打开的 URL', () => {
    for (const target of ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'not-a-url', '']) {
      const decision = classifyNavigation(APP_URL, target)
      assert.equal(decision.action, 'deny', target)
      assert.equal(decision.url, '')
      assert.match(decision.reason, CHINESE)
    }
  })

  it('当前页面地址不安全时拒绝一切导航', () => {
    const decision = classifyNavigation('file:///C:/index.html', APP_URL)
    assert.equal(decision.action, 'deny')
  })
})

describe('Electron 加载失败中文提示', () => {
  it('已知错误码给出中文解释与错误码', () => {
    const refused = formatLoadFailure(-102)
    assert.match(refused, /本地服务没有启动/)
    assert.match(refused, /错误码 -102/)
    assert.match(refused, CHINESE)
    assert.match(formatLoadFailure(-6), /页面文件不存在/)
  })

  it('未知错误码不回显英文原文', () => {
    const text = formatLoadFailure(undefined)
    assert.match(text, /页面加载失败/)
    assert.match(text, CHINESE)
    assert.doesNotMatch(text, /ERR_/)
  })
})
