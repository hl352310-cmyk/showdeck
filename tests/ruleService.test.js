import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

const originalWindow = globalThis.window
const originalWarn = console.warn
let map
let caseNo = 0

/** 每个用例载入独立的规则服务实例，避免模块状态互相干扰。 */
function freshService() {
  caseNo += 1
  return import(`../src/services/ruleService.js?case=${caseNo}`)
}

function seed(rules) {
  map = new Map([['drama_hub:rules', JSON.stringify(rules)]])
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
    },
  }
}

function rule(id, name, enabled = false) {
  return {
    id,
    name,
    siteUrl: 'https://example.com',
    enabled,
    selectors: {
      search: { urlTemplate: 'https://example.com/search?q={keyword}', list: '.item', title: 'h3', link: 'a@href' },
      detail: { seasons: '.season', episodes: '.ep', episodeTitle: 'a@text', episodeLink: 'a@href' },
      play: { videoSrc: 'video@src' },
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

beforeEach(() => { console.warn = () => {} })

afterEach(() => {
  console.warn = originalWarn
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('规则启停状态', () => {
  it('缺少 enabled 字段时首次点击正确停用', async () => {
    const legacy = rule('legacy', '旧版本规则')
    delete legacy.enabled
    seed([legacy])
    const service = await freshService()
    assert.equal(service.list()[0].enabled, undefined)
    assert.equal(service.toggle('legacy').enabled, false)
    assert.equal(service.toggle('legacy').enabled, true)
  })

  it('显式 false 与 true 正常互换', async () => {
    seed([rule('off', '停用中', false), rule('on', '启用中', true)])
    const service = await freshService()
    assert.equal(service.toggle('off').enabled, true)
    assert.equal(service.toggle('on').enabled, false)
  })
})

describe('本地规则读取去重', () => {
  it('重复 id 只保留第一条，启停不会写错规则', async () => {
    seed([rule('same', '先导入的'), rule('same', '重复副本', true), rule('other', '另一条')])
    const service = await freshService()
    const listed = service.list()
    assert.equal(listed.length, 2)
    assert.deepEqual(listed.map((item) => item.name), ['先导入的', '另一条'])

    const toggled = service.toggle('same')
    assert.equal(toggled.name, '先导入的')
    assert.equal(toggled.enabled, true)
    assert.equal(service.list().length, 2)
  })

  it('损坏条目与重复 id 同时存在时逐个跳过', async () => {
    seed([null, '坏数据', rule('dup', '一'), rule('dup', '二'), rule('keep', '三')])
    const service = await freshService()
    assert.deepEqual(service.list().map((item) => item.name), ['一', '三'])
  })

  it('正常规则列表不受影响', async () => {
    seed([rule('a', 'A'), rule('b', 'B')])
    const service = await freshService()
    assert.deepEqual(service.list().map((item) => item.id), ['a', 'b'])
  })
})
